import { pool } from '../../config/db.js';
import {
  requireFarmChunkAccess,
  requireFarmSupervisorOrOwner,
} from '../../authorization/guards.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { withTransaction } from '../shared/transaction.js';

const MAX_WEIGHT_CENTS = 9_999_999_999;
const MAX_AMOUNT_CENTS = 999_999_999_999;
const PAYMENT_STATUSES = new Set(['PENDING', 'PARTIAL', 'PAID']);

function toTitleCase(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatBuyerFields(buyer) {
  if (!buyer) {
    return buyer;
  }
  return {
    ...buyer,
    company_name: toTitleCase(buyer.company_name),
    contact_person: toTitleCase(buyer.contact_person),
    location: toTitleCase(buyer.location),
  };
}

function allocateQuantityFifo(batches, requestedQuantityCents) {
  let quantityRemainingCents = requestedQuantityCents;
  const slices = [];
  for (const batch of batches) {
    if (quantityRemainingCents <= 0) {
      break;
    }
    const availableCents = Math.round(Number(batch.remaining_quantity) * 100);
    const quantityCents = Math.min(quantityRemainingCents, availableCents);
    if (quantityCents > 0) {
      slices.push({ batch, quantityCents });
      quantityRemainingCents -= quantityCents;
    }
  }
  if (quantityRemainingCents > 0) {
    throw fail('Insufficient stock in the selected crop, grade, and unit.');
  }
  return slices;
}

function allocateAmountByQuantity(slices, totalAmountCents, totalQuantityCents) {
  let amountRemainingCents = totalAmountCents;
  return slices.map((slice, index) => {
    const lineAmountCents = index === slices.length - 1
      ? amountRemainingCents
      : Math.min(
        amountRemainingCents,
        Number(
          (
            BigInt(totalAmountCents) * BigInt(slice.quantityCents) +
            BigInt(totalQuantityCents) / 2n
          ) / BigInt(totalQuantityCents),
        ),
      );
    amountRemainingCents -= lineAmountCents;
    return { ...slice, lineAmountCents };
  });
}

function lineAmountInCents(quantityCents, rateCents) {
  const amountCents = (BigInt(quantityCents) * BigInt(rateCents) + 50n) / 100n;
  if (amountCents > BigInt(MAX_AMOUNT_CENTS)) {
    throw fail('Dispatch line total exceeds the supported maximum.');
  }
  return Number(amountCents);
}

function amountInCents(value, label, maximum, { allowZero = false } = {}) {
  const amount = Number(value);
  const cents = Math.round(amount * 100);
  if (
    !Number.isFinite(amount) ||
    (allowZero ? amount < 0 : amount <= 0) ||
    amount > maximum / 100 ||
    Math.abs(amount * 100 - cents) > 1e-8
  ) {
    throw fail(`${label} must be ${allowZero ? 'non-negative' : 'greater than zero'} with at most two decimal places.`);
  }
  return cents;
}

function optionalText(value, label, maxLength) {
  if (value == null || value.trim() === '') {
    return null;
  }
  return requiredText(value, label, maxLength);
}

function requiredUuid(value, label) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw fail(`${label} must be a valid UUID.`);
  }
  return value;
}

function validateDate(value, label) {
  if (!isValidDate(value)) {
    throw fail(`${label} must be a valid date.`);
  }
  return value;
}

function validatePastOrTodayDispatchDate(value) {
  const dispatchDate = validateDate(value, 'Dispatch date');
  const today = new Date().toISOString().slice(0, 10);
  if (dispatchDate > today) {
    throw fail('Dispatch date cannot be in the future.');
  }
  return dispatchDate;
}

function groupedStockKey(cropName, gradeName) {
  return `${normalizeKeyText(cropName)}\u0000${normalizeKeyText(gradeName)}`;
}

function normalizeKeyText(value) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function paymentStatusFor(amountReceivedCents, totalAmountCents) {
  return amountReceivedCents === 0
    ? 'PENDING'
    : amountReceivedCents === totalAmountCents
      ? 'PAID'
      : 'PARTIAL';
}

function validatePayment(amountReceivedCents, totalAmountCents, paymentStatus) {
  if (!PAYMENT_STATUSES.has(paymentStatus)) {
    throw fail('Payment status must be PENDING, PARTIAL, or PAID.');
  }
  if (amountReceivedCents > totalAmountCents) {
    throw fail('Amount received cannot exceed the dispatch total.');
  }
  if (paymentStatus !== paymentStatusFor(amountReceivedCents, totalAmountCents)) {
    throw fail('Payment status must match the amount received.');
  }
}

async function loadHarvestBatch(client, batchId) {
  const result = await client.query(
    `SELECT hb.id, hb.farm_id, hb.chunk_id, hb.plantation_id, hb.crop_name, hb.grade_name,
            TO_CHAR(hb.harvest_date, 'YYYY-MM-DD') AS harvest_date,
            hb.total_boxes, hb.remaining_boxes,
            hb.total_weight_kg::float8 AS total_weight_kg,
            hb.remaining_weight_kg::float8 AS remaining_weight_kg,
            hb.quantity::float8 AS quantity,
            hb.remaining_quantity::float8 AS remaining_quantity,
            hb.unit,
            hb.notes, hb.created_by, hb.created_at::text AS created_at,
            p.chunk_code, cp.output_name AS plantation_name
     FROM harvest_batches hb
     JOIN plots p ON p.id = hb.chunk_id
     LEFT JOIN chunk_plantations cp ON cp.id = hb.plantation_id
     WHERE hb.id = $1`,
    [batchId],
  );
  if (!result.rows[0]) {
    throw fail('Harvest batch was not found.', 'NOT_FOUND');
  }
  return result.rows[0];
}

async function attachDispatchItems(client, dispatches, chunkId = null, fromDate = null, toDate = null) {
  if (!dispatches.length) {
    return dispatches;
  }
  const dispatchIds = dispatches.map((dispatch) => dispatch.id);
  const result = await client.query(
    `SELECT item.id, item.dispatch_id, item.harvest_batch_id,
            COALESCE(item.chunk_id, batch.chunk_id) AS chunk_id,
            item.crop_name, item.grade_name,
            item.quantity::float8 AS quantity, item.unit,
            item.rate_per_unit::float8 AS rate_per_unit, item.boxes_sold,
            item.weight_kg::float8 AS weight_kg,
            item.rate_per_kg::float8 AS rate_per_kg,
            item.line_amount::float8 AS line_amount, plot.chunk_code
     FROM export_dispatch_items item
     JOIN export_dispatches dispatch ON dispatch.id = item.dispatch_id
     LEFT JOIN harvest_batches batch
       ON batch.id = item.harvest_batch_id AND batch.farm_id = dispatch.farm_id
     LEFT JOIN plots plot ON plot.id = COALESCE(item.chunk_id, batch.chunk_id)
     WHERE item.dispatch_id = ANY($1::int[])
       AND ($2::int IS NULL OR COALESCE(item.chunk_id, batch.chunk_id) = $2)
       AND ($3::date IS NULL OR COALESCE(batch.harvest_date, dispatch.dispatch_date) >= $3::date)
       AND ($4::date IS NULL OR COALESCE(batch.harvest_date, dispatch.dispatch_date) <= $4::date)
     ORDER BY item.dispatch_id, item.id`,
    [dispatchIds, chunkId, fromDate, toDate],
  );
  const itemsByDispatch = new Map();
  for (const item of result.rows) {
    const items = itemsByDispatch.get(item.dispatch_id) ?? [];
    items.push(item);
    itemsByDispatch.set(item.dispatch_id, items);
  }
  return dispatches.map((dispatch) => ({
    ...dispatch,
    items: itemsByDispatch.get(dispatch.id) ?? [],
  }));
}

async function loadExportDispatch(client, dispatchId) {
  const result = await client.query(
    `SELECT id, farm_id, buyer_id, TO_CHAR(dispatch_date, 'YYYY-MM-DD') AS dispatch_date,
            company_name, location, contact_person, contact_mobile, total_boxes,
            total_weight_kg::float8 AS total_weight_kg,
            total_amount::float8 AS total_amount,
            amount_received::float8 AS amount_received, payment_status, notes,
            created_by, created_at::text AS created_at
     FROM export_dispatches
     WHERE id = $1`,
    [dispatchId],
  );
  if (!result.rows[0]) {
    throw fail('Dispatch was not found.', 'NOT_FOUND');
  }
  const [dispatch] = await attachDispatchItems(client, result.rows);
  return formatBuyerFields(dispatch);
}

export const exportsResolvers = {
  Query: {
    harvestBatches: async (_, { farmId, onlyAvailable }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT hb.id, hb.farm_id, hb.chunk_id, hb.plantation_id, hb.crop_name, hb.grade_name,
                TO_CHAR(hb.harvest_date, 'YYYY-MM-DD') AS harvest_date,
                hb.total_boxes, hb.remaining_boxes,
                hb.total_weight_kg::float8 AS total_weight_kg,
                hb.remaining_weight_kg::float8 AS remaining_weight_kg,
                hb.quantity::float8 AS quantity,
                hb.remaining_quantity::float8 AS remaining_quantity,
                hb.unit,
                hb.notes, hb.created_by, hb.created_at::text AS created_at,
                p.chunk_code, cp.output_name AS plantation_name
         FROM harvest_batches hb
         JOIN plots p ON p.id = hb.chunk_id
         LEFT JOIN chunk_plantations cp ON cp.id = hb.plantation_id
         WHERE hb.farm_id = $1
           AND (NOT $2::boolean OR hb.remaining_quantity > 0)
         ORDER BY hb.harvest_date DESC, hb.id DESC`,
        [id, Boolean(onlyAvailable)],
      );
      return result.rows;
    },

    groupedAvailableStock: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT hb.crop_name, hb.grade_name, hb.chunk_id, p.chunk_code,
                hb.remaining_boxes,
                hb.remaining_weight_kg::float8 AS remaining_weight_kg
         FROM harvest_batches hb
         JOIN plots p ON p.id = hb.chunk_id
         WHERE hb.farm_id = $1 AND hb.remaining_boxes > 0
         ORDER BY LOWER(BTRIM(hb.crop_name)), LOWER(BTRIM(hb.grade_name)),
                  hb.harvest_date ASC, hb.created_at ASC, hb.id ASC`,
        [id],
      );
      const groups = new Map();
      for (const batch of result.rows) {
        const key = groupedStockKey(batch.crop_name, batch.grade_name);
        let group = groups.get(key);
        if (!group) {
          group = {
            cropName: toTitleCase(batch.crop_name),
            gradeName: toTitleCase(batch.grade_name),
            totalRemainingBoxes: 0,
            totalRemainingWeightKg: 0,
            chunkBreakdown: [],
            chunks: new Map(),
          };
          groups.set(key, group);
        }
        group.totalRemainingBoxes += batch.remaining_boxes;
        group.totalRemainingWeightKg += Number(batch.remaining_weight_kg);
        let chunk = group.chunks.get(batch.chunk_id);
        if (!chunk) {
          chunk = {
            chunkId: batch.chunk_id,
            chunkName: batch.chunk_code,
            remainingBoxes: 0,
            remainingWeightKg: 0,
          };
          group.chunks.set(batch.chunk_id, chunk);
          group.chunkBreakdown.push(chunk);
        }
        chunk.remainingBoxes += batch.remaining_boxes;
        chunk.remainingWeightKg += Number(batch.remaining_weight_kg);
      }
      return [...groups.values()].map(({ chunks, ...group }) => group);
    },

    exportDispatches: async (_, { farmId, chunkId, fromDate, toDate }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedChunkId = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
      if (selectedChunkId !== null) {
        requireFarmChunkAccess(context, id, [selectedChunkId]);
        if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
          throw fail('Export date range is invalid.');
        }
        const chunkResult = await pool.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [selectedChunkId, id],
        );
        if (!chunkResult.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
      }
      const result = await pool.query(
        `SELECT dispatch.id, dispatch.farm_id, dispatch.buyer_id,
                TO_CHAR(dispatch.dispatch_date, 'YYYY-MM-DD') AS dispatch_date,
                dispatch.company_name, dispatch.location, dispatch.contact_person,
                dispatch.contact_mobile,
                dispatch.total_boxes, dispatch.total_weight_kg::float8 AS total_weight_kg,
                dispatch.total_amount::float8 AS total_amount,
                dispatch.amount_received::float8 AS amount_received,
                dispatch.payment_status, dispatch.notes, dispatch.created_by,
                dispatch.created_at::text AS created_at
         FROM export_dispatches dispatch
         WHERE dispatch.farm_id = $1
           AND (
             $2::int IS NULL
             OR EXISTS (
               SELECT 1
               FROM export_dispatch_items item
               LEFT JOIN harvest_batches batch
                 ON batch.id = item.harvest_batch_id AND batch.farm_id = dispatch.farm_id
               WHERE item.dispatch_id = dispatch.id
                 AND COALESCE(item.chunk_id, batch.chunk_id) = $2
                 AND COALESCE(batch.harvest_date, dispatch.dispatch_date) >= $3::date
                 AND COALESCE(batch.harvest_date, dispatch.dispatch_date) <= $4::date
             )
           )
         ORDER BY dispatch.dispatch_date DESC, dispatch.id DESC`,
        [id, selectedChunkId, fromDate ?? null, toDate ?? null],
      );
      let dispatches = await attachDispatchItems(
        pool,
        result.rows,
        selectedChunkId,
        selectedChunkId === null ? null : fromDate,
        selectedChunkId === null ? null : toDate,
      );
      if (selectedChunkId !== null) {
        dispatches = dispatches.map((dispatch) => {
          const totalBoxes = dispatch.items.reduce((total, item) => total + Number(item.boxes_sold ?? 0), 0);
          const totalWeightKg = dispatch.items.reduce((total, item) => total + Number(item.weight_kg ?? 0), 0);
          const totalAmount = dispatch.items.reduce((total, item) => total + Number(item.line_amount ?? 0), 0);
          const fullAmountCents = Math.round(Number(dispatch.total_amount) * 100);
          const scopedAmountCents = Math.round(totalAmount * 100);
          const receivedCents = fullAmountCents > 0
            ? Math.min(
              scopedAmountCents,
              Math.round(Number(dispatch.amount_received) * 100 * scopedAmountCents / fullAmountCents),
            )
            : 0;
          return {
            ...dispatch,
            total_boxes: totalBoxes,
            total_weight_kg: totalWeightKg,
            total_amount: scopedAmountCents / 100,
            amount_received: receivedCents / 100,
            payment_status: paymentStatusFor(receivedCents, scopedAmountCents),
          };
        });
      }
      return dispatches.map(formatBuyerFields);
    },

    dispatchBuyers: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT id, farm_id, company_name, location, contact_person, contact_mobile,
                created_at::text AS created_at, updated_at::text AS updated_at
         FROM dispatch_buyers
         WHERE farm_id = $1
         ORDER BY updated_at DESC, id DESC`,
        [id],
      );
      return result.rows.map(formatBuyerFields);
    },
  },

  Mutation: {
    createHarvestBatch: async (_, { input }, context) => {
      const farmId = positiveId(input.farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, farmId);
      const chunkId = positiveId(input.chunkId, 'Chunk ID');
      const plantationId = input.plantationId == null
        ? null
        : positiveId(input.plantationId, 'Plantation ID');
      const cropName = requiredText(input.cropName, 'Crop name', 150);
      const gradeName = requiredText(input.gradeName, 'Grade name', 80);
      const harvestDate = validateDate(input.harvestDate, 'Harvest date');
      const totalBoxes = Number(input.totalBoxes);
      if (!Number.isSafeInteger(totalBoxes) || totalBoxes < 1 || totalBoxes > 2_147_483_647) {
        throw fail('Packed boxes must be a positive whole number.');
      }
      const totalWeightCents = amountInCents(input.totalWeightKg, 'Total weight', MAX_WEIGHT_CENTS);
      const notes = optionalText(input.notes, 'Notes', 2000);

      return withTransaction(async (client) => {
        const chunkResult = await client.query(
          `SELECT id FROM plots
           WHERE id = $1 AND farm_id = $2`,
          [chunkId, farmId],
        );
        if (!chunkResult.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        if (plantationId !== null) {
          const plantationResult = await client.query(
            `SELECT id FROM chunk_plantations
             WHERE id = $1 AND farm_id = $2 AND chunk_id = $3`,
            [plantationId, farmId, chunkId],
          );
          if (!plantationResult.rows[0]) {
            throw fail('Plantation was not found in the selected chunk.', 'NOT_FOUND');
          }
        }
        const inserted = await client.query(
          `INSERT INTO harvest_batches
             (farm_id, chunk_id, plantation_id, crop_name, grade_name, harvest_date,
              total_boxes, remaining_boxes, total_weight_kg, remaining_weight_kg,
              quantity, remaining_quantity, unit, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $8, $8, 'kg', $9, $10)
           RETURNING id`,
          [
            farmId,
            chunkId,
            plantationId,
            cropName,
            gradeName,
            harvestDate,
            totalBoxes,
            totalWeightCents / 100,
            notes,
            user.id,
          ],
        );
        return loadHarvestBatch(client, inserted.rows[0].id);
      });
    },

    createDispatchBuyer: async (_, { input }, context) => {
      const farmId = positiveId(input.farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, farmId);
      const companyName = requiredText(input.companyName, 'Company name', 150).trim().toLowerCase();
      const contactPerson = requiredText(input.contactPerson, 'Contact person', 150).trim().toLowerCase();
      const location = requiredText(input.location, 'Location', 200).trim().toLowerCase();
      const contactMobile = optionalText(input.contactMobile, 'Contact mobile', 32)?.trim() ?? null;
      const result = await pool.query(
        `INSERT INTO dispatch_buyers
           (farm_id, company_name, contact_person, location, contact_mobile)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT
           (farm_id, (LOWER(BTRIM(company_name))), (LOWER(BTRIM(contact_person))))
         DO UPDATE SET
           location = EXCLUDED.location,
           contact_mobile = EXCLUDED.contact_mobile,
           updated_at = NOW()
         RETURNING id, farm_id, company_name, contact_person, location, contact_mobile,
                   created_at::text AS created_at, updated_at::text AS updated_at`,
        [farmId, companyName, contactPerson, location, contactMobile],
      );
      return formatBuyerFields(result.rows[0]);
    },

    updateDispatchBuyer: async (_, { id: buyerId, input }, context) => {
      const id = requiredUuid(buyerId, 'Buyer ID');
      const companyName = requiredText(input.companyName, 'Company name', 150).trim().toLowerCase();
      const contactPerson = requiredText(input.contactPerson, 'Contact person', 150).trim().toLowerCase();
      const location = requiredText(input.location, 'Location', 200).trim().toLowerCase();
      const contactMobile = optionalText(input.contactMobile, 'Contact mobile', 32)?.trim() ?? null;

      try {
        return await withTransaction(async (client) => {
          const currentResult = await client.query(
            `SELECT id, farm_id
             FROM dispatch_buyers
             WHERE id = $1
             FOR UPDATE`,
            [id],
          );
          const current = currentResult.rows[0];
          if (!current) {
            throw fail('Company was not found.', 'NOT_FOUND');
          }
          requireFarmSupervisorOrOwner(context, current.farm_id);

          const result = await client.query(
            `UPDATE dispatch_buyers
             SET company_name = $2, contact_person = $3, location = $4,
                 contact_mobile = $5, updated_at = NOW()
             WHERE id = $1 AND farm_id = $6
             RETURNING id, farm_id, company_name, contact_person, location, contact_mobile,
                       created_at::text AS created_at, updated_at::text AS updated_at`,
            [id, companyName, contactPerson, location, contactMobile, current.farm_id],
          );
          return formatBuyerFields(result.rows[0]);
        });
      } catch (error) {
        if (error?.code === '23505') {
          throw fail('A company with this name and contact already exists for this farm.');
        }
        throw error;
      }
    },

    deleteDispatchBuyer: async (_, { id: buyerId }, context) => {
      const id = requiredUuid(buyerId, 'Buyer ID');
      return withTransaction(async (client) => {
        const buyerResult = await client.query(
          `SELECT id, farm_id
           FROM dispatch_buyers
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );
        const buyer = buyerResult.rows[0];
        if (!buyer) throw fail('Buyer was not found.', 'NOT_FOUND');
        requireFarmSupervisorOrOwner(context, buyer.farm_id);
        const deleted = await client.query(
          `DELETE FROM dispatch_buyers
           WHERE id = $1 AND farm_id = $2
           RETURNING id`,
          [id, buyer.farm_id],
        );
        if (!deleted.rows[0]) throw fail('Buyer was not found.', 'NOT_FOUND');
        return true;
      });
    },

    createExportDispatch: async (_, { input }, context) => {
      const farmId = positiveId(input.farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, farmId);
      const buyerId = requiredUuid(input.buyerId, 'Buyer ID');
      const dispatchDate = validatePastOrTodayDispatchDate(input.dispatchDate);
      const notes = optionalText(input.notes, 'Notes', 2000);
      const packagingItemId = input.packagingItemId == null
        ? null
        : positiveId(input.packagingItemId, 'Packaging item');
      const packagingQuantity = input.packagingQuantity == null
        ? null
        : Number(input.packagingQuantity);
      if ((packagingItemId === null) !== (packagingQuantity === null)) {
        throw fail('Select packaging and enter its quantity together.');
      }
      if (
        packagingQuantity !== null &&
        (!Number.isSafeInteger(packagingQuantity) || packagingQuantity < 1)
      ) {
        throw fail('Packaging quantity must be a positive whole number of boxes.');
      }
      if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
        throw fail('Add between 1 and 100 dispatch items.');
      }
      const items = input.items.map((item) => {
        const quantityCents = amountInCents(item.quantity, 'Dispatched quantity', MAX_AMOUNT_CENTS);
        const rateCents = amountInCents(item.ratePerUnit, 'Rate per unit', MAX_AMOUNT_CENTS);
        const unit = requiredText(item.unit, 'Unit', 20);
        if (unit.length > 20) {
          throw fail('Unit must be 20 characters or fewer.');
        }
        return {
          harvestBatchId: item.harvestBatchId == null
            ? null
            : positiveId(item.harvestBatchId, 'Harvest batch ID'),
          cropName: requiredText(item.cropName, 'Crop name', 150),
          gradeName: requiredText(item.gradeName, 'Grade name', 80),
          unit,
          quantityCents,
          rateCents,
        };
      });
      const batchIds = items.filter((item) => item.harvestBatchId != null).map((item) => item.harvestBatchId);
      if (new Set(batchIds).size !== batchIds.length) {
        throw fail('A stock batch can only be added once per dispatch.');
      }
      if (batchIds.length && batchIds.length !== items.length) {
        throw fail('Use either specific stock batches or grouped stock, not both in one dispatch.');
      }
      if (!batchIds.length) {
        const groupKeys = items.map((item) => (
          `${normalizeKeyText(item.cropName)}\u0000${normalizeKeyText(item.gradeName)}\u0000${normalizeKeyText(item.unit)}`
        ));
        if (new Set(groupKeys).size !== groupKeys.length) {
          throw fail('A crop, grade, and unit can only be added once per dispatch.');
        }
      }

      const requestedPaymentStatus = String(input.paymentStatus ?? 'PENDING').toUpperCase();
      const amountReceivedCents = amountInCents(
        input.amountReceived ?? 0,
        'Amount received',
        MAX_AMOUNT_CENTS,
        { allowZero: true },
      );

      return withTransaction(async (client) => {
        const buyerResult = await client.query(
          `SELECT id, company_name, location, contact_person, contact_mobile
           FROM dispatch_buyers
           WHERE id = $1 AND farm_id = $2
           FOR KEY SHARE`,
          [buyerId, farmId],
        );
        const buyer = buyerResult.rows[0];
        if (!buyer) {
          throw fail('Selected buyer was not found for this farm.', 'NOT_FOUND');
        }
        const preparedItems = [];
        for (const item of items) {
          let batches;
          if (item.harvestBatchId != null) {
            const batchResult = await client.query(
              `SELECT id, chunk_id, crop_name, grade_name,
                      remaining_quantity::float8 AS remaining_quantity, unit
               FROM harvest_batches
               WHERE farm_id = $1 AND id = $2
                 AND LOWER(BTRIM(unit)) = LOWER(BTRIM($3))
               FOR UPDATE`,
              [farmId, item.harvestBatchId, item.unit],
            );
            batches = batchResult.rows;
            if (!batches.length) {
              throw fail('One or more stock batches were not found for this farm and unit.', 'NOT_FOUND');
            }
          } else {
            const batchResult = await client.query(
              `SELECT id, chunk_id, crop_name, grade_name,
                      remaining_quantity::float8 AS remaining_quantity, unit
               FROM harvest_batches
               WHERE farm_id = $1
                 AND LOWER(REGEXP_REPLACE(BTRIM(crop_name), '[[:space:]]+', ' ', 'g'))
                     = LOWER(REGEXP_REPLACE(BTRIM($2), '[[:space:]]+', ' ', 'g'))
                 AND LOWER(REGEXP_REPLACE(BTRIM(grade_name), '[[:space:]]+', ' ', 'g'))
                     = LOWER(REGEXP_REPLACE(BTRIM($3), '[[:space:]]+', ' ', 'g'))
                 AND LOWER(BTRIM(unit)) = LOWER(BTRIM($4))
                 AND remaining_quantity > 0
               ORDER BY harvest_date ASC, created_at ASC, id ASC
               FOR UPDATE`,
              [farmId, item.cropName, item.gradeName, item.unit],
            );
            batches = batchResult.rows;
            if (!batches.length) {
              throw fail(`No available stock for ${item.cropName} • ${item.gradeName} (${item.unit}).`, 'NOT_FOUND');
            }
          }

          if (batches.some((batch) =>
            normalizeKeyText(batch.crop_name) !== normalizeKeyText(item.cropName) ||
            normalizeKeyText(batch.grade_name) !== normalizeKeyText(item.gradeName)
          )) {
            throw fail('The selected stock does not match the crop and grade.');
          }
          const slices = allocateQuantityFifo(batches, item.quantityCents);
          const totalLineAmountCents = lineAmountInCents(item.quantityCents, item.rateCents);
          for (const slice of allocateAmountByQuantity(slices, totalLineAmountCents, item.quantityCents)) {
            preparedItems.push({
              batch: slice.batch,
              quantityCents: slice.quantityCents,
              unit: item.unit,
              rateCents: item.rateCents,
              lineAmountCents: slice.lineAmountCents,
            });
          }
        }
        const totalBoxQuantityCents = preparedItems.reduce(
          (sum, item) => sum + (
            ['box', 'boxes'].includes(item.unit.trim().toLowerCase()) ? item.quantityCents : 0
          ),
          0,
        );
        const totalBoxes = totalBoxQuantityCents % 100 === 0 ? totalBoxQuantityCents / 100 : 0;
        if (!Number.isSafeInteger(totalBoxes) || totalBoxes > 2_147_483_647) {
          throw fail('Total dispatch boxes are too large.');
        }
        const totalWeightCents = preparedItems.reduce(
          (sum, item) => sum + (item.unit.trim().toLowerCase() === 'kg' ? item.quantityCents : 0),
          0,
        );
        const totalAmountCents = preparedItems.reduce((sum, item) => sum + item.lineAmountCents, 0);
        if (totalWeightCents > MAX_WEIGHT_CENTS || totalAmountCents > MAX_AMOUNT_CENTS) {
          throw fail('Dispatch totals exceed the supported maximum.');
        }
        validatePayment(amountReceivedCents, totalAmountCents, requestedPaymentStatus);

        const dispatchResult = await client.query(
          `INSERT INTO export_dispatches
             (farm_id, buyer_id, dispatch_date, company_name, location, contact_person, contact_mobile,
              total_boxes, total_weight_kg, total_amount, amount_received, payment_status,
              notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING id`,
          [
            farmId,
            buyerId,
            dispatchDate,
            buyer.company_name,
            buyer.location,
            buyer.contact_person,
            buyer.contact_mobile,
            totalBoxes,
            totalWeightCents / 100,
            totalAmountCents / 100,
            amountReceivedCents / 100,
            requestedPaymentStatus,
            notes,
            user.id,
          ],
        );
        const dispatchId = dispatchResult.rows[0].id;

        if (packagingItemId !== null) {
          const itemResult = await client.query(
            `SELECT id, name, unit FROM godown_items
              WHERE id = $1 AND farm_id = $2 AND category IN ('PACKING', 'PACKAGING')
               AND is_active = TRUE
             FOR UPDATE`,
            [packagingItemId, farmId],
          );
          const packaging = itemResult.rows[0];
          if (!packaging || packaging.unit !== 'box') {
            throw fail('Select an active packaging item measured in boxes for this farm.', 'NOT_FOUND');
          }
          const stockResult = await client.query(
            `SELECT COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0)
                    - COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'OUT'), 0)
                    + COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'ADJUSTMENT'), 0)
                    AS available,
                    COALESCE(
                      SUM(quantity * unit_cost) FILTER (WHERE movement_type = 'IN')
                      / NULLIF(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0), 0
                    ) AS average_cost
             FROM godown_stock_movements WHERE farm_id = $1 AND item_id = $2`,
            [farmId, packagingItemId],
          );
          const stock = stockResult.rows[0];
          if (packagingQuantity > Number(stock.available) + 1e-8) {
            throw fail(`${packaging.name} has ${stock.available} boxes available.`, 'INSUFFICIENT_GODOWN_STOCK');
          }
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type,
                reference_id, movement_date, notes)
             VALUES ($1, $2, 'OUT', $3, $4, 'EXPORT_DISPATCH', $5, $6, $7)`,
            [
              farmId, packagingItemId, packagingQuantity, Number(stock.average_cost),
              dispatchId, dispatchDate, `Packaging for dispatch #${dispatchId}`,
            ],
          );
        }

        for (const item of preparedItems) {
          await client.query(
            `INSERT INTO export_dispatch_items
               (dispatch_id, harvest_batch_id, chunk_id, crop_name, grade_name,
                quantity, unit, rate_per_unit, boxes_sold, weight_kg, rate_per_kg, line_amount)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10, $11)`,
            [
              dispatchId,
              item.batch.id,
              item.batch.chunk_id,
              item.batch.crop_name,
              item.batch.grade_name,
              item.quantityCents / 100,
              item.unit,
              item.rateCents / 100,
              item.unit.trim().toLowerCase() === 'kg' ? item.quantityCents / 100 : null,
              item.unit.trim().toLowerCase() === 'kg' ? item.rateCents / 100 : null,
              item.lineAmountCents / 100,
            ],
          );
          const updated = await client.query(
            `UPDATE harvest_batches
             SET remaining_boxes = CASE
                   WHEN LOWER(BTRIM(unit)) IN ('box', 'boxes') AND $1::numeric = TRUNC($1::numeric)
                     THEN GREATEST(0, remaining_boxes - $1::int)
                   ELSE remaining_boxes
                 END,
                 remaining_weight_kg = CASE
                   WHEN LOWER(BTRIM(unit)) = 'kg'
                     THEN GREATEST(0, remaining_weight_kg - $1)
                   ELSE remaining_weight_kg
                 END,
                 remaining_quantity = remaining_quantity - $1
             WHERE id = $3 AND farm_id = $4
               AND LOWER(BTRIM(unit)) = LOWER(BTRIM($2))
               AND remaining_quantity >= $1
             RETURNING id`,
            [item.quantityCents / 100, item.unit, item.batch.id, farmId],
          );
          if (!updated.rows[0]) {
            throw fail('Stock changed while creating this dispatch. Please refresh and try again.');
          }
        }
        return loadExportDispatch(client, dispatchId);
      });
    },

    updateDispatchPayment: async (_, { dispatchId, amountReceived, paymentStatus }, context) => {
      const id = positiveId(dispatchId, 'Dispatch ID');
      const receivedCents = amountInCents(
        amountReceived,
        'Amount received',
        MAX_AMOUNT_CENTS,
        { allowZero: true },
      );
      const status = String(paymentStatus).toUpperCase();
      return withTransaction(async (client) => {
        const result = await client.query(
          `SELECT id, farm_id, total_amount::float8 AS total_amount
           FROM export_dispatches
           WHERE id = $1
           FOR UPDATE`,
          [id],
        );
        const dispatch = result.rows[0];
        if (!dispatch) {
          throw fail('Dispatch was not found.', 'NOT_FOUND');
        }
        requireFarmSupervisorOrOwner(context, dispatch.farm_id);
        const totalAmountCents = Math.round(Number(dispatch.total_amount) * 100);
        validatePayment(receivedCents, totalAmountCents, status);
        await client.query(
          `UPDATE export_dispatches
           SET amount_received = $2, payment_status = $3
           WHERE id = $1`,
          [id, receivedCents / 100, status],
        );
        return loadExportDispatch(client, id);
      });
    },
  },
};
