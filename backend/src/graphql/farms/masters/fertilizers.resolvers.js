import { requiredText } from '../../shared/validation.js';
import { pool } from '../../../config/db.js';
import { requireFarmLeaderOrOwner } from '../../../authorization/guards.js';
import { fail } from '../../shared/errors.js';
import { positiveId } from '../../shared/validation.js';

export async function insertFarmFertilizers(client, farmId, fertilizers) {
  const normalized = fertilizers.map((fertilizer) => ({
    name: requiredText(fertilizer.name, 'Fertilizer name', 100),
    unit: fertilizer.default_unit == null || fertilizer.default_unit.trim() === ''
      ? 'kg'
      : requiredText(fertilizer.default_unit, 'Fertilizer unit', 20),
  }));
  if (normalized.length === 0) {
    return;
  }
  await client.query(
    `INSERT INTO fertilizers (farm_id, name, default_unit)
     SELECT $1, input.name, input.default_unit
     FROM unnest($2::text[], $3::text[]) AS input(name, default_unit)
     ON CONFLICT (farm_id, name) DO NOTHING`,
    [
      farmId,
      normalized.map((fertilizer) => fertilizer.name),
      normalized.map((fertilizer) => fertilizer.unit),
    ],
  );
}

export const fertilizerResolvers = {
  Mutation: {
    addFertilizer: async (_, { farmId, name, defaultUnit }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmLeaderOrOwner(context, id);
      const fertilizerName = requiredText(name, 'Fertilizer name', 100);
      const unit = defaultUnit == null || defaultUnit.trim() === ''
        ? 'kg'
        : requiredText(defaultUnit, 'Fertilizer unit', 20);
      const result = await pool.query(
        `INSERT INTO fertilizers (farm_id, name, default_unit)
         VALUES ($1, $2, $3)
         ON CONFLICT (farm_id, name)
         DO UPDATE SET default_unit = EXCLUDED.default_unit, is_active = TRUE
         RETURNING id, farm_id, name, default_unit, is_active`,
        [id, fertilizerName, unit],
      );
      return result.rows[0];
    },

    setFertilizerActive: async (_, { farmId, fertilizerId, isActive }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const fertilizer = positiveId(fertilizerId, 'Fertilizer ID');
      requireFarmLeaderOrOwner(context, id);
      const result = await pool.query(
        'UPDATE fertilizers SET is_active = $3 WHERE farm_id = $1 AND id = $2',
        [id, fertilizer, isActive],
      );
      if (result.rowCount === 0) {
        throw fail('Fertilizer was not found for this farm.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
