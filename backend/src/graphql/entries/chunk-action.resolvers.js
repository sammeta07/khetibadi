import {
  getFarmChunkAccess,
  requireFarmChunkAccess,
  requireFarmMember,
  requireFarmSupervisorOrOwner,
} from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';

const actionCodes = new Set([
  'SETUP',
  'IRRIGATION',
  'FERTILIZER',
  'SPRAY',
  'PRUNING',
  'COVERING',
  'HARVESTING',
  'PACKING',
  'CLEARING',
]);
const materialRequiredActions = new Set([
  'SETUP',
  'IRRIGATION',
  'FERTILIZER',
  'SPRAY',
  'PRUNING',
  'COVERING',
  'PACKING',
]);
const materialAllowedActions = new Set([
  'SETUP',
  'IRRIGATION',
  'FERTILIZER',
  'SPRAY',
  'PRUNING',
  'COVERING',
  'PACKING',
  'CLEARING',
]);
const waterUnits = new Set(['litre', 'ml']);
const inventoryCategoriesByAction = {
  SETUP: ['SETUP', 'FIELD_SUPPLY', 'OTHER'],
  IRRIGATION: ['IRRIGATION'],
  FERTILIZER: ['FERTILIZER', 'FERTILIZER_PESTICIDE', 'OTHER'],
  SPRAY: ['SPRAY', 'FERTILIZER_PESTICIDE', 'OTHER'],
  PRUNING: ['PRUNING', 'FIELD_SUPPLY', 'OTHER'],
  COVERING: ['COVERING', 'FIELD_SUPPLY', 'OTHER'],
  PACKING: ['PACKING', 'PACKAGING', 'OTHER'],
  CLEARING: ['CLEARING', 'FIELD_SUPPLY', 'OTHER'],
};

function optionalQuantity(value, label) {
  if (value == null) return null;
  const quantity = Number(value);
  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    quantity > 9999999999.99 ||
    Math.abs(quantity * 100 - Math.round(quantity * 100)) > 1e-8
  ) {
    throw fail(`${label} must be greater than zero with at most two decimal places.`);
  }
  return quantity;
}

function optionalText(value, label, maxLength) {
  if (value == null || value.trim() === '') return null;
  return requiredText(value, label, maxLength);
}

function validateInput(input) {
  const actionCode = typeof input.actionCode === 'string'
    ? input.actionCode.trim().toUpperCase()
    : '';
  if (!actionCodes.has(actionCode)) {
    throw fail('Choose an active chunk action other than Plantation.');
  }
  if (!isValidDate(input.entryDate)) throw fail('Enter a valid activity date.');

  const itemId = input.itemId == null ? null : positiveId(input.itemId, 'Godown item');
  let quantity = optionalQuantity(input.quantity, actionCode === 'HARVESTING' ? 'Harvest quantity' : 'Item quantity');
  let unit = input.unit == null || input.unit.trim() === ''
    ? null
    : requiredText(normalizeLower(input.unit), 'Harvest unit', 20);
  if (actionCode !== 'HARVESTING' && (itemId === null) !== (quantity === null)) {
    throw fail('Select a Godown item and enter its quantity together.');
  }
  if (actionCode === 'HARVESTING' && itemId !== null) {
    throw fail('Harvest quantities cannot be recorded as Godown usage.');
  }
  if (itemId !== null && !materialAllowedActions.has(actionCode)) {
    throw fail('Godown materials are not supported for this action.');
  }
  if (materialRequiredActions.has(actionCode) && itemId === null) {
    throw fail('Select a Godown item and enter the quantity used.');
  }

  const waterQuantity = optionalQuantity(input.waterQuantity, 'Water quantity');
  const waterUnit = input.waterUnit == null || input.waterUnit.trim() === ''
    ? null
    : requiredText(normalizeLower(input.waterUnit), 'Water unit', 20);
  if ((waterQuantity === null) !== (waterUnit === null)) {
    throw fail('Enter both the water quantity and its unit.');
  }
  if (waterUnit !== null && !waterUnits.has(waterUnit)) {
    throw fail('Water unit must be litre or ml.');
  }
  const durationMinutes = optionalQuantity(input.durationMinutes, 'Irrigation duration');
  const notes = optionalText(input.notes, 'Work details', 2000);

  const plantationId = input.plantationId == null
    ? null
    : positiveId(input.plantationId, 'Plantation');
  let cropName = optionalText(input.cropName, 'Crop name', 150);
  let gradeName = optionalText(input.gradeName, 'Grade', 80);
  const totalBoxes = input.totalBoxes == null ? null : Number(input.totalBoxes);
  const weightKg = optionalQuantity(input.weightKg, 'Harvest weight');
  if (actionCode === 'HARVESTING') {
    if (plantationId === null || !gradeName) {
      throw fail('Select a planted crop and enter a harvest grade.');
    }
    if (quantity === null && weightKg !== null) {
      quantity = weightKg;
      unit ??= 'kg';
      if (!Number.isSafeInteger(totalBoxes) || totalBoxes < 1 || totalBoxes > 2147483647) {
        throw fail('Harvest boxes must be a positive whole number.');
      }
    }
    if (quantity === null) throw fail('Enter a positive harvest quantity.');
    if (totalBoxes !== null &&
      (!Number.isSafeInteger(totalBoxes) || totalBoxes < 1 || totalBoxes > 2147483647)) {
      throw fail('Harvest boxes must be a positive whole number.');
    }
  } else if (
    plantationId !== null || unit !== null || cropName !== null || gradeName !== null ||
    totalBoxes !== null || weightKg !== null
  ) {
    throw fail('Harvest details can only be recorded for the Harvesting action.');
  }

  return {
    farmId: positiveId(input.farmId, 'Farm ID'),
    chunkId: positiveId(input.chunkId, 'Chunk ID'),
    actionCode,
    entryDate: input.entryDate,
    itemId,
    quantity,
    waterQuantity,
    waterUnit,
    durationMinutes,
    plantationId,
    unit,
    cropName,
    gradeName,
    totalBoxes,
    weightKg,
    notes,
  };
}

async function loadChunkActionEntry(client, farmId, entryId) {
  const result = await client.query(
    `SELECT entry.id, entry.farm_id AS "farmId", entry.chunk_id AS "chunkId",
            plot.chunk_code AS "chunkCode", entry.action_code AS "actionCode",
            action.label AS "actionLabel",
            TO_CHAR(entry.entry_date, 'YYYY-MM-DD') AS "entryDate",
            entry.item_id AS "itemId", item.name AS "itemName",
            entry.quantity::float8 AS quantity, entry.unit,
            entry.water_quantity::float8 AS "waterQuantity", entry.water_unit AS "waterUnit",
            entry.duration_minutes::float8 AS "durationMinutes",
            entry.plantation_id AS "plantationId", entry.crop_name AS "cropName",
            entry.grade_name AS "gradeName", entry.total_boxes AS "totalBoxes",
            entry.weight_kg::float8 AS "weightKg", entry.harvest_batch_id AS "harvestBatchId",
            entry.material_cost::float8 AS "materialCost", entry.notes,
            entry.created_by AS "createdBy", entry.created_at::text AS "createdAt"
     FROM chunk_action_entries entry
     JOIN plots plot ON plot.id = entry.chunk_id
     JOIN chunk_actions_master action ON action.code = entry.action_code
     LEFT JOIN godown_items item ON item.id = entry.item_id
     WHERE entry.farm_id = $1 AND entry.id = $2`,
    [farmId, entryId],
  );
  return result.rows[0] ?? null;
}

export const chunkActionResolvers = {
  Query: {
    chunkActionEntries: async (_, { farmId, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedChunkId = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
      const accessibleChunks = getFarmChunkAccess(context, id);
      if (selectedChunkId !== null) {
        requireFarmChunkAccess(context, id, [selectedChunkId]);
        const chunkResult = await pool.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [selectedChunkId, id],
        );
        if (!chunkResult.rows[0]) throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
      }
      const result = await pool.query(
        `SELECT entry.id, entry.farm_id AS "farmId", entry.chunk_id AS "chunkId",
                plot.chunk_code AS "chunkCode", entry.action_code AS "actionCode",
                action.label AS "actionLabel",
                TO_CHAR(entry.entry_date, 'YYYY-MM-DD') AS "entryDate",
                entry.item_id AS "itemId", item.name AS "itemName",
                entry.quantity::float8 AS quantity, entry.unit,
                entry.water_quantity::float8 AS "waterQuantity",
                entry.water_unit AS "waterUnit",
                entry.duration_minutes::float8 AS "durationMinutes",
                entry.plantation_id AS "plantationId", entry.crop_name AS "cropName",
                entry.grade_name AS "gradeName", entry.total_boxes AS "totalBoxes",
                entry.weight_kg::float8 AS "weightKg",
                entry.harvest_batch_id AS "harvestBatchId",
                entry.material_cost::float8 AS "materialCost", entry.notes,
                entry.created_by AS "createdBy", entry.created_at::text AS "createdAt"
         FROM chunk_action_entries entry
         JOIN plots plot ON plot.id = entry.chunk_id
         JOIN chunk_actions_master action ON action.code = entry.action_code
         LEFT JOIN godown_items item ON item.id = entry.item_id
         WHERE entry.farm_id = $1
           AND ($2::int IS NULL OR entry.chunk_id = $2)
           AND ($3::int[] IS NULL OR entry.chunk_id = ANY($3::int[]))
         ORDER BY entry.entry_date DESC, entry.created_at DESC, entry.id DESC`,
        [id, selectedChunkId, accessibleChunks === null ? null : [...accessibleChunks]],
      );
      return result.rows;
    },
  },

  Mutation: {
    saveChunkActionEntry: async (_, { input }, context) => {
      const user = requireFarmSupervisorOrOwner(context, input.farmId);
      const values = validateInput(input);
      requireFarmChunkAccess(context, values.farmId, [values.chunkId]);

      const entryId = await withTransaction(async (client) => {
        const chunkResult = await client.query(
          `SELECT plot.id
           FROM plots plot
           JOIN chunk_actions assigned ON assigned.chunk_id = plot.id
           JOIN chunk_actions_master action ON action.id = assigned.action_id
           WHERE plot.id = $1 AND plot.farm_id = $2
             AND plot.is_active = TRUE AND plot.is_disabled = FALSE
             AND action.code = $3 AND action.is_active = TRUE
           FOR UPDATE OF plot`,
          [values.chunkId, values.farmId, values.actionCode],
        );
        if (!chunkResult.rows[0]) {
          throw fail('This action is not enabled for the selected active chunk.', 'NOT_FOUND');
        }

        if (values.plantationId !== null) {
          const plantationResult = await client.query(
            `SELECT id, output_name, expected_yield_unit
             FROM chunk_plantations
             WHERE id = $1 AND farm_id = $2 AND chunk_id = $3 AND plant_count > 0`,
            [values.plantationId, values.farmId, values.chunkId],
          );
          const plantation = plantationResult.rows[0];
          if (!plantation) throw fail('Plantation was not found in the selected chunk.', 'NOT_FOUND');
          values.cropName = plantation.output_name;
          if (values.actionCode === 'HARVESTING') {
            const plantationUnit = normalizeLower(plantation.expected_yield_unit);
            if (values.unit !== null && values.unit !== plantationUnit) {
              throw fail('Harvest unit must match the unit defined by plantation in this chunk.');
            }
            values.unit = plantationUnit;
          }
        }

        let item = null;
        let materialCost = 0;
        let unitCost = 0;
        if (values.itemId !== null) {
          const itemResult = await client.query(
            `SELECT id, name, category, unit, is_returnable AS "isReturnable"
             FROM godown_items
             WHERE id = $1 AND farm_id = $2 AND is_active = TRUE
             FOR UPDATE`,
            [values.itemId, values.farmId],
          );
          item = itemResult.rows[0];
          if (!item || !inventoryCategoriesByAction[values.actionCode]?.includes(item.category)) {
            throw fail('Select an active Godown item from this action category.', 'NOT_FOUND');
          }
          const balanceResult = await client.query(
            `SELECT
               COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0)
                 - COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'OUT'), 0)
                 + COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'ADJUSTMENT'), 0)
                 AS available_quantity,
               COALESCE(
                 SUM(quantity * unit_cost) FILTER (WHERE movement_type = 'IN')
                   / NULLIF(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0),
                 0
               ) AS average_unit_cost
             FROM godown_stock_movements
             WHERE farm_id = $1 AND item_id = $2`,
            [values.farmId, values.itemId],
          );
          const balance = balanceResult.rows[0];
          if (values.quantity > Number(balance.available_quantity) + 1e-8) {
            throw fail(
              `${item.name} has ${balance.available_quantity} ${item.unit} available.`,
              'INSUFFICIENT_GODOWN_STOCK',
            );
          }
          unitCost = Number(balance.average_unit_cost);
          materialCost = item.isReturnable
            ? 0
            : Math.round(values.quantity * unitCost * 100) / 100;
        }

        let harvestBatchId = null;
        if (values.actionCode === 'HARVESTING') {
          const batchResult = await client.query(
            `INSERT INTO harvest_batches
               (farm_id, chunk_id, plantation_id, crop_name, grade_name, harvest_date,
                total_boxes, remaining_boxes, total_weight_kg, remaining_weight_kg,
                quantity, remaining_quantity, unit, notes, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $9, $9, $10, $11, $12)
             RETURNING id`,
            [
              values.farmId, values.chunkId, values.plantationId, values.cropName,
              values.gradeName, values.entryDate, values.totalBoxes ?? 0, values.weightKg ?? 0,
              values.quantity, values.unit, values.notes, user.id,
            ],
          );
          harvestBatchId = batchResult.rows[0].id;
        }

        const inserted = await client.query(
          `INSERT INTO chunk_action_entries
             (farm_id, chunk_id, action_code, entry_date, item_id, quantity, unit,
              water_quantity, water_unit, duration_minutes, plantation_id, crop_name,
              grade_name, total_boxes, weight_kg, harvest_batch_id, material_cost,
              notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
                   $16, $17, $18, $19)
           RETURNING id`,
          [
            values.farmId, values.chunkId, values.actionCode, values.entryDate,
            values.itemId, values.quantity, item?.unit ?? values.unit, values.waterQuantity,
            values.waterUnit, values.durationMinutes, values.plantationId, values.cropName,
            values.gradeName, values.totalBoxes, values.weightKg, harvestBatchId,
            materialCost, values.notes, user.id,
          ],
        );
        const createdEntryId = inserted.rows[0].id;
        if (item) {
          if (item.isReturnable) {
            await client.query(
              `UPDATE godown_items
               SET issued_quantity = issued_quantity + $3
               WHERE farm_id = $1 AND id = $2`,
              [values.farmId, item.id, values.quantity],
            );
          }
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type,
                reference_id, chunk_id, movement_date, notes)
             VALUES ($1, $2, 'OUT', $3, $4, 'CHUNK_ACTION', $5, $6, $7, $8)`,
            [
              values.farmId, item.id, values.quantity, unitCost, createdEntryId,
              values.chunkId, values.entryDate, `${values.actionCode}: ${item.name}`,
            ],
          );
        }
        return createdEntryId;
      });

      return loadChunkActionEntry(pool, values.farmId, entryId);
    },
  },
};
