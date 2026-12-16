import { pool } from '../../config/db.js';
import {
  getFarmChunkAccess,
  requireFarmSupervisorOrOwner,
  requireFarmMember,
} from '../../authorization/guards.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';

const yieldUnits = new Set(['kg', 'quintal', 'ton', 'litre', 'pieces', 'crates', 'box']);

function validatePlantationInput(input, { requireMaterial = false } = {}) {
  const plantName = requiredText(normalizeLower(input.plantName), 'Plant name', 100);
  const outputName = requiredText(input.outputName, 'Output name', 150);
  const requestedPlantCount = input.plantCount == null ? null : Number(input.plantCount);
  const expectedYieldQty = Number(input.expectedYieldQty);
  const expectedYieldUnit = requiredText(normalizeLower(input.expectedYieldUnit), 'Expected yield unit', 20);
  const plantedDate = input.plantedDate == null || input.plantedDate.trim() === ''
    ? null
    : input.plantedDate;

  if (
    !Number.isFinite(expectedYieldQty) ||
    expectedYieldQty < 0 ||
    expectedYieldQty > 9999999999.99 ||
    Math.abs(expectedYieldQty * 100 - Math.round(expectedYieldQty * 100)) > 1e-8
  ) {
    throw fail('Expected yield must be non-negative with at most two decimal places.');
  }
  if (!yieldUnits.has(expectedYieldUnit)) {
    throw fail('Expected yield unit must be kg, quintal, ton, litre, pieces, crates, or box.');
  }
  if (plantedDate !== null && !isValidDate(plantedDate)) {
    throw fail('Enter a valid planted date.');
  }
  const materialItemId = input.materialItemId == null
    ? null
    : positiveId(input.materialItemId, 'Planting material');
  const materialQuantity = input.materialQuantity == null ? null : Number(input.materialQuantity);
  if ((materialItemId === null) !== (materialQuantity === null)) {
    throw fail('Select a planting material and enter its quantity together.');
  }
  if (requireMaterial && materialItemId === null) {
    throw fail('Planting material must be selected from available Godown stock.');
  }
  if (
    materialQuantity !== null &&
    (!Number.isFinite(materialQuantity) || materialQuantity <= 0 ||
      materialQuantity > 9999999999.99 ||
      Math.abs(materialQuantity * 100 - Math.round(materialQuantity * 100)) > 1e-8)
  ) {
    throw fail('Planting material quantity must be greater than zero with at most two decimal places.');
  }
  if (requireMaterial && !Number.isSafeInteger(materialQuantity)) {
    throw fail('Planting quantity must be a whole number because it also sets the plant count.');
  }
  const plantCount = requireMaterial ? materialQuantity : requestedPlantCount;
  if (!Number.isSafeInteger(plantCount) || plantCount < 0) {
    throw fail('Plant count must be a non-negative whole number.');
  }
  return {
    chunkId: positiveId(input.chunkId, 'Chunk ID'),
    plantName,
    outputName,
    plantCategory: input.plantCategory ?? null,
    plantCount,
    expectedYieldType: input.expectedYieldType,
    expectedYieldQty,
    expectedYieldUnit,
    plantedDate,
    materialItemId,
    materialQuantity,
  };
}

async function validatePlantationOutputLock(client, farmId, values, excludePlantationId = null) {
  const result = await client.query(
    `SELECT expected_yield_type, expected_yield_unit
     FROM chunk_plantations
     WHERE farm_id = $1 AND chunk_id = $2
       AND LOWER(BTRIM(output_name)) = LOWER(BTRIM($3))
       AND ($4::int IS NULL OR id <> $4)
     ORDER BY id
     FOR UPDATE`,
    [farmId, values.chunkId, values.outputName, excludePlantationId],
  );
  if (
    result.rows.some((existing) =>
      existing.expected_yield_type !== values.expectedYieldType ||
      existing.expected_yield_unit !== values.expectedYieldUnit,
    )
  ) {
    throw fail('Output type and unit are locked to match earlier plantations for this output in this chunk.');
  }
}

async function loadPlantation(client, farmId, plantationId) {
  const result = await client.query(
    `SELECT cp.id, cp.chunk_id, cp.farm_id, cp.plant_name, cp.output_name,
            cp.plant_category, cp.plant_count,
            expected_yield_type, expected_yield_qty::float8 AS expected_yield_qty,
            expected_yield_unit, TO_CHAR(planted_date, 'YYYY-MM-DD') AS planted_date,
            cp.material_item_id,
            CASE WHEN cp.material_item_id IS NULL THEN NULL
                 ELSE cp.material_quantity::float8 END AS material_quantity,
            CASE WHEN cp.material_item_id IS NULL THEN NULL
                 ELSE cp.material_cost::float8 END AS material_cost,
            cp.created_by, p.chunk_code
     FROM chunk_plantations cp
     JOIN plots p ON p.id = cp.chunk_id
     WHERE cp.farm_id = $1 AND cp.id = $2`,
    [farmId, plantationId],
  );
  return result.rows[0] ?? null;
}

export const plantationResolvers = {
  ChunkPlantation: {
    material_item_id: (plantation) => plantation.material_item_id ?? plantation.materialItemId ?? null,
    material_quantity: (plantation) => (
      plantation.material_item_id == null && plantation.materialItemId == null
        ? null
        : plantation.material_quantity ?? plantation.materialQuantity ?? null
    ),
    material_cost: (plantation) => (
      plantation.material_item_id == null && plantation.materialItemId == null
        ? null
        : plantation.material_cost ?? plantation.materialCost ?? null
    ),
    materialItemId: (plantation) => plantation.material_item_id ?? plantation.materialItemId ?? null,
    materialQuantity: (plantation) => (
      plantation.material_item_id == null && plantation.materialItemId == null
        ? null
        : plantation.material_quantity ?? plantation.materialQuantity ?? null
    ),
    materialCost: (plantation) => (
      plantation.material_item_id == null && plantation.materialItemId == null
        ? null
        : plantation.material_cost ?? plantation.materialCost ?? null
    ),
  },

  Query: {
    getChunkPlantations: async (_, { farmId, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedChunk = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
      const accessibleChunks = getFarmChunkAccess(context, id);
      if (
        selectedChunk !== null &&
        accessibleChunks !== null &&
        !accessibleChunks.has(selectedChunk)
      ) {
        throw fail('You do not have permission to access this chunk.', 'FORBIDDEN');
      }
      if (selectedChunk !== null) {
        const chunkResult = await pool.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [selectedChunk, id],
        );
        if (!chunkResult.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
      }
      const result = await pool.query(
        `SELECT cp.id, cp.chunk_id, cp.farm_id, cp.plant_name, cp.output_name,
                cp.plant_category, cp.plant_count,
                expected_yield_type, expected_yield_qty::float8 AS expected_yield_qty,
                expected_yield_unit, TO_CHAR(planted_date, 'YYYY-MM-DD') AS planted_date,
                cp.material_item_id,
                CASE WHEN cp.material_item_id IS NULL THEN NULL
                     ELSE cp.material_quantity::float8 END AS material_quantity,
                CASE WHEN cp.material_item_id IS NULL THEN NULL
                     ELSE cp.material_cost::float8 END AS material_cost,
                cp.created_by, p.chunk_code
         FROM chunk_plantations cp
         JOIN plots p ON p.id = cp.chunk_id
         WHERE cp.farm_id = $1
           AND ($2::int IS NULL OR cp.chunk_id = $2)
           AND ($3::int[] IS NULL OR cp.chunk_id = ANY($3::int[]))
         ORDER BY cp.chunk_id, cp.id`,
        [id, selectedChunk, accessibleChunks === null ? null : [...accessibleChunks]],
      );
      return result.rows;
    },
  },

  Mutation: {
    addChunkPlantation: async (_, { farmId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, id);
      const values = validatePlantationInput(input, { requireMaterial: true });
      const plantationId = await withTransaction(async (client) => {
        const chunk = await client.query(
          `SELECT id FROM plots
           WHERE id = $1 AND farm_id = $2 AND is_active = TRUE AND is_disabled = FALSE
           FOR UPDATE`,
          [values.chunkId, id],
        );
        if (!chunk.rows[0]) throw fail('Enabled chunk was not found for this farm.', 'NOT_FOUND');

        await validatePlantationOutputLock(client, id, values);

        let unitCost = 0;
        if (values.materialItemId !== null) {
          const itemResult = await client.query(
            `SELECT id, name, unit, is_returnable AS "isReturnable"
             FROM godown_items
             WHERE id = $1 AND farm_id = $2 AND category = 'PLANTATION' AND is_active = TRUE
             FOR UPDATE`,
            [values.materialItemId, id],
          );
          const item = itemResult.rows[0];
          if (!item) throw fail('Selected planting material is unavailable for this farm.', 'NOT_FOUND');
          if (normalizeLower(item.name) !== values.plantName) {
            throw fail('Plant name must match the selected item in Godown.');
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
            [id, values.materialItemId],
          );
          const stock = stockResult.rows[0];
          if (values.materialQuantity > Number(stock.available) + 1e-8) {
            throw fail(`${item.name} has ${stock.available} ${item.unit} available.`, 'INSUFFICIENT_GODOWN_STOCK');
          }
          unitCost = Number(stock.average_cost);
          if (item.isReturnable) {
            await client.query(
              `UPDATE godown_items
               SET issued_quantity = issued_quantity + $3
               WHERE farm_id = $1 AND id = $2`,
              [id, values.materialItemId, values.materialQuantity],
            );
          }
        }

        const materialCost = Math.round(values.materialQuantity * unitCost * 100) / 100;
        const inserted = await client.query(
          `INSERT INTO chunk_plantations
             (chunk_id, farm_id, plant_name, output_name, plant_category, plant_count,
              expected_yield_type, expected_yield_qty, expected_yield_unit,
              planted_date, created_by, material_item_id, material_quantity, material_cost)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING id`,
          [
            values.chunkId, id, values.plantName, values.outputName,
            values.plantCategory, values.plantCount, values.expectedYieldType,
            values.expectedYieldQty, values.expectedYieldUnit, values.plantedDate,
            user.id, values.materialItemId, values.materialQuantity, materialCost,
          ],
        );
        const createdId = inserted.rows[0].id;
        if (values.materialItemId !== null) {
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type,
                reference_id, chunk_id, movement_date, notes)
             VALUES ($1, $2, 'OUT', $3, $4, 'PLANTATION', $5, $6, COALESCE($7::date, CURRENT_DATE), $8)`,
            [
              id, values.materialItemId, values.materialQuantity, unitCost, createdId,
              values.chunkId, values.plantedDate, `Plantation: ${values.plantName}`,
            ],
          );
        }
        return createdId;
      });
      return loadPlantation(pool, id, plantationId);
    },

    updateChunkPlantation: async (_, { farmId, plantationId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const plantation = positiveId(plantationId, 'Plantation ID');
      const values = validatePlantationInput(input);
      if (values.materialItemId !== null || values.materialQuantity !== null) {
        throw fail('Planting material can only be recorded when creating a plantation.');
      }
      await withTransaction(async (client) => {
        const current = await client.query(
          `SELECT chunk_id FROM chunk_plantations WHERE farm_id = $1 AND id = $2`,
          [id, plantation],
        );
        if (!current.rows[0]) {
          throw fail('Plantation was not found for this farm.', 'NOT_FOUND');
        }
        const chunkIds = [...new Set([Number(current.rows[0].chunk_id), values.chunkId])].sort((a, b) => a - b);
        const chunks = await client.query(
          `SELECT id, is_active, is_disabled FROM plots
           WHERE farm_id = $1 AND id = ANY($2::int[])
           ORDER BY id
           FOR UPDATE`,
          [id, chunkIds],
        );
        const targetChunk = chunks.rows.find((chunk) => Number(chunk.id) === values.chunkId);
        if (
          chunks.rows.length !== chunkIds.length ||
          !targetChunk ||
          !targetChunk.is_active ||
          targetChunk.is_disabled
        ) {
          throw fail('Enabled chunk was not found for this farm.', 'NOT_FOUND');
        }
        const lockedPlantation = await client.query(
          `SELECT chunk_id FROM chunk_plantations
           WHERE farm_id = $1 AND id = $2
           FOR UPDATE`,
          [id, plantation],
        );
        if (
          !lockedPlantation.rows[0] ||
          Number(lockedPlantation.rows[0].chunk_id) !== Number(current.rows[0].chunk_id)
        ) {
          throw fail('Plantation changed while it was being edited. Refresh and try again.');
        }
        await validatePlantationOutputLock(client, id, values, plantation);
        await client.query(
          `UPDATE chunk_plantations
           SET chunk_id = $3, plant_name = $4, output_name = $5,
               plant_category = $6, plant_count = $7,
               expected_yield_type = $8, expected_yield_qty = $9,
               expected_yield_unit = $10, planted_date = $11,
               updated_at = CURRENT_TIMESTAMP
           WHERE farm_id = $1 AND id = $2`,
          [
            id,
            plantation,
            values.chunkId,
            values.plantName,
            values.outputName,
            values.plantCategory,
            values.plantCount,
            values.expectedYieldType,
            values.expectedYieldQty,
            values.expectedYieldUnit,
            values.plantedDate,
          ],
        );
      });
      return loadPlantation(pool, id, plantation);
    },

    deleteChunkPlantation: async (_, { farmId, plantationId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const plantation = positiveId(plantationId, 'Plantation ID');
      const deleted = await pool.query(
        'DELETE FROM chunk_plantations WHERE farm_id = $1 AND id = $2',
        [id, plantation],
      );
      if (deleted.rowCount === 0) {
        throw fail('Plantation was not found for this farm.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
