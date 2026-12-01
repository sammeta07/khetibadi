import { requiredText } from '../../shared/validation.js';
import { pool } from '../../../config/db.js';
import { requireFarmSupervisor } from '../../../authorization/guards.js';
import { fail } from '../../shared/errors.js';
import { positiveId } from '../../shared/validation.js';
import { normalizeLower } from '../../../utils/sanitize.js';

export async function insertFarmFertilizers(client, farmId, fertilizers) {
  const normalized = [
    ...new Map(fertilizers.map((fertilizer) => {
      const name = requiredText(normalizeLower(fertilizer.name), 'Fertilizer name', 100);
      return [
        name,
        {
          name,
          unit: fertilizer.default_unit == null || normalizeLower(fertilizer.default_unit) === ''
            ? 'kg'
            : requiredText(normalizeLower(fertilizer.default_unit), 'Fertilizer unit', 20),
        },
      ];
    })).values(),
  ];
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
      requireFarmSupervisor(context, id);
      const fertilizerName = requiredText(normalizeLower(name), 'Fertilizer name', 100);
      const unit = defaultUnit == null || normalizeLower(defaultUnit) === ''
        ? 'kg'
        : requiredText(normalizeLower(defaultUnit), 'Fertilizer unit', 20);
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
      requireFarmSupervisor(context, id);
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
