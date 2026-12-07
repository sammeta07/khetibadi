import { pool } from '../../config/db.js';
import { requireFarmSupervisorOrOwner } from '../../authorization/guards.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { withTransaction } from '../shared/transaction.js';

const MAX_WEIGHT_CENTS = 9_999_999_999;
const MAX_AMOUNT_CENTS = 999_999_999_999;
const PAYMENT_STATUSES = new Set(['PENDING', 'PARTIAL', 'PAID']);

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
            hb.notes, hb.created_by, hb.created_at::text AS created_at,
            p.chunk_code, cp.plant_name AS plantation_name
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

async function attachDispatchItems(client, dispatches) {
  if (!dispatches.length) {
    return dispatches;
  }
  const dispatchIds = dispatches.map((dispatch) => dispatch.id);
  const result = await client.query(
    `SELECT item.id, item.dispatch_id, item.harvest_batch_id, item.chunk_id,
            item.crop_name, item.grade_name, item.boxes_sold,
            item.weight_kg::float8 AS weight_kg,
            item.rate_per_kg::float8 AS rate_per_kg,
            item.line_amount::float8 AS line_amount, p.chunk_code
     FROM export_dispatch_items item
     LEFT JOIN plots p ON p.id = item.chunk_id
     WHERE item.dispatch_id = ANY($1::int[])
     ORDER BY item.dispatch_id, item.id`,
    [dispatchIds],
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
  return dispatch;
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
                hb.notes, hb.created_by, hb.created_at::text AS created_at,
                p.chunk_code, cp.plant_name AS plantation_name
         FROM harvest_batches hb
         JOIN plots p ON p.id = hb.chunk_id
         LEFT JOIN chunk_plantations cp ON cp.id = hb.plantation_id
         WHERE hb.farm_id = $1
           AND (NOT $2::boolean OR (hb.remaining_boxes > 0 AND hb.remaining_weight_kg > 0))
         ORDER BY hb.harvest_date DESC, hb.id DESC`,
        [id, Boolean(onlyAvailable)],
      );
      return result.rows;
    },

    exportDispatches: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT id, farm_id, buyer_id, TO_CHAR(dispatch_date, 'YYYY-MM-DD') AS dispatch_date,
                company_name, location, contact_person, contact_mobile, total_boxes,
                total_weight_kg::float8 AS total_weight_kg,
                total_amount::float8 AS total_amount,
                amount_received::float8 AS amount_received, payment_status, notes,
                created_by, created_at::text AS created_at
         FROM export_dispatches
         WHERE farm_id = $1
         ORDER BY dispatch_date DESC, id DESC`,
        [id],
      );
      return attachDispatchItems(pool, result.rows);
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
      return result.rows;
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
           WHERE id = $1 AND farm_id = $2 AND is_active = TRUE AND is_disabled = FALSE`,
          [chunkId, farmId],
        );
        if (!chunkResult.rows[0]) {
          throw fail('An active chunk was not found for this farm.', 'NOT_FOUND');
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
              total_boxes, remaining_boxes, total_weight_kg, remaining_weight_kg, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $9, $10)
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
      const companyName = requiredText(input.companyName, 'Company name', 150);
      const contactPerson = requiredText(input.contactPerson, 'Contact person', 150);
      const location = requiredText(input.location, 'Location', 200);
      const contactMobile = optionalText(input.contactMobile, 'Contact mobile', 32);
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
      return result.rows[0];
    },

    createExportDispatch: async (_, { input }, context) => {
      const farmId = positiveId(input.farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, farmId);
      const buyerId = requiredUuid(input.buyerId, 'Buyer ID');
      const dispatchDate = validateDate(input.dispatchDate, 'Dispatch date');
      const notes = optionalText(input.notes, 'Notes', 2000);
      if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
        throw fail('Add between 1 and 100 dispatch items.');
      }
      const items = input.items.map((item) => {
        const harvestBatchId = positiveId(item.harvestBatchId, 'Harvest batch ID');
        const boxesSold = Number(item.boxesSold);
        if (!Number.isSafeInteger(boxesSold) || boxesSold < 1) {
          throw fail('Boxes dispatched must be a positive whole number.');
        }
        return {
          harvestBatchId,
          boxesSold,
          weightCents: amountInCents(item.weightKg, 'Dispatched weight', MAX_WEIGHT_CENTS),
          rateCents: amountInCents(item.ratePerKg, 'Rate per kg', MAX_WEIGHT_CENTS),
        };
      });
      if (new Set(items.map((item) => item.harvestBatchId)).size !== items.length) {
        throw fail('A stock batch can only be added once per dispatch.');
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
        const ids = items.map((item) => item.harvestBatchId);
        const batchResult = await client.query(
          `SELECT id, chunk_id, crop_name, grade_name, remaining_boxes,
                  remaining_weight_kg::float8 AS remaining_weight_kg
           FROM harvest_batches
           WHERE farm_id = $1 AND id = ANY($2::int[])
           ORDER BY id
           FOR UPDATE`,
          [farmId, ids],
        );
        const batches = new Map(batchResult.rows.map((batch) => [batch.id, batch]));
        if (batches.size !== items.length) {
          throw fail('One or more stock batches were not found for this farm.', 'NOT_FOUND');
        }

        const preparedItems = items.map((item) => {
          const batch = batches.get(item.harvestBatchId);
          const remainingWeightCents = Math.round(Number(batch.remaining_weight_kg) * 100);
          if (item.boxesSold > batch.remaining_boxes || item.weightCents > remainingWeightCents) {
            throw fail(`Insufficient stock in ${batch.crop_name} • ${batch.grade_name}.`);
          }
          const lineAmountCents = Math.round((item.weightCents / 100) * (item.rateCents / 100) * 100);
          return {
            ...item,
            batch,
            lineAmountCents,
          };
        });
        const totalBoxes = preparedItems.reduce((sum, item) => sum + item.boxesSold, 0);
        if (!Number.isSafeInteger(totalBoxes) || totalBoxes > 2_147_483_647) {
          throw fail('Total dispatch boxes are too large.');
        }
        const totalWeightCents = preparedItems.reduce((sum, item) => sum + item.weightCents, 0);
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

        for (const item of preparedItems) {
          await client.query(
            `INSERT INTO export_dispatch_items
               (dispatch_id, harvest_batch_id, chunk_id, crop_name, grade_name,
                boxes_sold, weight_kg, rate_per_kg, line_amount)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              dispatchId,
              item.harvestBatchId,
              item.batch.chunk_id,
              item.batch.crop_name,
              item.batch.grade_name,
              item.boxesSold,
              item.weightCents / 100,
              item.rateCents / 100,
              item.lineAmountCents / 100,
            ],
          );
          const updated = await client.query(
            `UPDATE harvest_batches
             SET remaining_boxes = remaining_boxes - $1,
                 remaining_weight_kg = remaining_weight_kg - $2
             WHERE id = $3 AND farm_id = $4
               AND remaining_boxes >= $1 AND remaining_weight_kg >= $2
             RETURNING id`,
            [item.boxesSold, item.weightCents / 100, item.harvestBatchId, farmId],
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
