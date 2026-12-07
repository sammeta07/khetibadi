import { pool } from '../../config/db.js';
import {
  requireFarmSupervisor,
  requireFarmMember,
} from '../../authorization/guards.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';

const yieldUnits = new Set(['kg', 'quintal', 'ton', 'litre', 'pieces', 'crates', 'box']);

function validatePlantationInput(input) {
  const plantName = requiredText(normalizeLower(input.plantName), 'Plant name', 100);
  const plantCount = Number(input.plantCount);
  const expectedYieldQty = Number(input.expectedYieldQty);
  const expectedYieldUnit = requiredText(normalizeLower(input.expectedYieldUnit), 'Expected yield unit', 20);
  const plantedDate = input.plantedDate == null || input.plantedDate.trim() === ''
    ? null
    : input.plantedDate;

  if (!Number.isSafeInteger(plantCount) || plantCount < 0) {
    throw fail('Plant count must be a non-negative whole number.');
  }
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
  return {
    chunkId: positiveId(input.chunkId, 'Chunk ID'),
    plantName,
    plantCategory: input.plantCategory,
    plantCount,
    expectedYieldType: input.expectedYieldType,
    expectedYieldQty,
    expectedYieldUnit,
    plantedDate,
  };
}

async function loadPlantation(client, farmId, plantationId) {
  const result = await client.query(
    `SELECT cp.id, cp.chunk_id, cp.farm_id, cp.plant_name, cp.plant_category, cp.plant_count,
            expected_yield_type, expected_yield_qty::float8 AS expected_yield_qty,
            expected_yield_unit, TO_CHAR(planted_date, 'YYYY-MM-DD') AS planted_date,
            cp.created_by, p.chunk_code
     FROM chunk_plantations cp
     JOIN plots p ON p.id = cp.chunk_id
     WHERE cp.farm_id = $1 AND cp.id = $2`,
    [farmId, plantationId],
  );
  return result.rows[0] ?? null;
}

export const plantationResolvers = {
  Query: {
    getChunkPlantations: async (_, { farmId, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedChunk = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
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
        `SELECT cp.id, cp.chunk_id, cp.farm_id, cp.plant_name, cp.plant_category, cp.plant_count,
                expected_yield_type, expected_yield_qty::float8 AS expected_yield_qty,
                expected_yield_unit, TO_CHAR(planted_date, 'YYYY-MM-DD') AS planted_date,
                cp.created_by, p.chunk_code
         FROM chunk_plantations cp
         JOIN plots p ON p.id = cp.chunk_id
         WHERE cp.farm_id = $1 AND ($2::int IS NULL OR cp.chunk_id = $2)
         ORDER BY cp.chunk_id, cp.id`,
        [id, selectedChunk],
      );
      return result.rows;
    },
  },

  Mutation: {
    addChunkPlantation: async (_, { farmId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisor(context, id);
      const values = validatePlantationInput(input);
      const chunk = await pool.query(
        `SELECT id FROM plots
         WHERE id = $1 AND farm_id = $2 AND is_active = TRUE AND is_disabled = FALSE`,
        [values.chunkId, id],
      );
      if (!chunk.rows[0]) {
        throw fail('Enabled chunk was not found for this farm.', 'NOT_FOUND');
      }
      const inserted = await pool.query(
        `INSERT INTO chunk_plantations
           (chunk_id, farm_id, plant_name, plant_category, plant_count,
            expected_yield_type, expected_yield_qty, expected_yield_unit,
            planted_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          values.chunkId,
          id,
          values.plantName,
          values.plantCategory,
          values.plantCount,
          values.expectedYieldType,
          values.expectedYieldQty,
          values.expectedYieldUnit,
          values.plantedDate,
          user.id,
        ],
      );
      return loadPlantation(pool, id, inserted.rows[0].id);
    },

    updateChunkPlantation: async (_, { farmId, plantationId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisor(context, id);
      const plantation = positiveId(plantationId, 'Plantation ID');
      const values = validatePlantationInput(input);
      const chunk = await pool.query(
        `SELECT id FROM plots
         WHERE id = $1 AND farm_id = $2 AND is_active = TRUE AND is_disabled = FALSE`,
        [values.chunkId, id],
      );
      if (!chunk.rows[0]) {
        throw fail('Enabled chunk was not found for this farm.', 'NOT_FOUND');
      }
      const updated = await pool.query(
        `UPDATE chunk_plantations
         SET chunk_id = $3, plant_name = $4, plant_category = $5, plant_count = $6,
             expected_yield_type = $7, expected_yield_qty = $8,
             expected_yield_unit = $9, planted_date = $10,
             updated_at = CURRENT_TIMESTAMP
         WHERE farm_id = $1 AND id = $2`,
        [
          id,
          plantation,
          values.chunkId,
          values.plantName,
          values.plantCategory,
          values.plantCount,
          values.expectedYieldType,
          values.expectedYieldQty,
          values.expectedYieldUnit,
          values.plantedDate,
        ],
      );
      if (updated.rowCount === 0) {
        throw fail('Plantation was not found for this farm.', 'NOT_FOUND');
      }
      return loadPlantation(pool, id, plantation);
    },

    deleteChunkPlantation: async (_, { farmId, plantationId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisor(context, id);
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
