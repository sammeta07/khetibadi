import { requiredText } from '../../shared/validation.js';
import { pool } from '../../../config/db.js';
import { requireFarmSupervisor } from '../../../authorization/guards.js';
import { fail } from '../../shared/errors.js';
import { positiveId } from '../../shared/validation.js';
import { normalizeLower } from '../../../utils/sanitize.js';

const stockSelect = `
  SELECT fertilizer.id, fertilizer.farm_id, fertilizer.name, fertilizer.default_unit,
         fertilizer.is_active,
         fertilizer.total_quantity::float8 AS "totalQuantity",
         COALESCE(SUM(entry.quantity), 0)::float8 AS "usedQuantity",
         GREATEST(
           fertilizer.total_quantity - COALESCE(SUM(entry.quantity), 0),
           0
         )::float8 AS "remainingQuantity"
  FROM fertilizers AS fertilizer
  LEFT JOIN daily_fertilizer_entries AS entry
    ON entry.fertilizer_id = fertilizer.id
   AND entry.farm_id = fertilizer.farm_id
`;

function quantityOrZero(value) {
  const quantity = Number(value ?? 0);
  return Number.isFinite(quantity) ? quantity : 0;
}

export async function getFertilizersWithStock(client, farmId, fertilizerId = null) {
  const whereId = fertilizerId == null ? '' : ' AND fertilizer.id = $2';
  const values = fertilizerId == null ? [farmId] : [farmId, fertilizerId];
  const result = await client.query(
    `${stockSelect}
     WHERE fertilizer.farm_id = $1${whereId}
     GROUP BY fertilizer.id
     ORDER BY fertilizer.id`,
    values,
  );
  return result.rows;
}

function stockQuantity(value, label, { allowZero = true } = {}) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < (allowZero ? 0 : 0.01) ||
    value > 9999999999.99 ||
    Math.abs(value * 100 - Math.round(value * 100)) > 1e-8
  ) {
    throw fail(`${label} must be ${allowZero ? 'a non-negative' : 'greater than zero'} number with at most two decimal places.`);
  }
  return value;
}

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
          totalQuantity: fertilizer.totalQuantity == null
            ? 0
            : stockQuantity(fertilizer.totalQuantity, 'Initial fertilizer stock'),
        },
      ];
    })).values(),
  ];
  if (normalized.length === 0) {
    return;
  }
  await client.query(
    `INSERT INTO fertilizers (farm_id, name, default_unit, total_quantity)
     SELECT $1, input.name, input.default_unit, input.total_quantity
     FROM unnest($2::text[], $3::text[], $4::numeric[])
       AS input(name, default_unit, total_quantity)
     ON CONFLICT (farm_id, name) DO NOTHING`,
    [
      farmId,
      normalized.map((fertilizer) => fertilizer.name),
      normalized.map((fertilizer) => fertilizer.unit),
      normalized.map((fertilizer) => fertilizer.totalQuantity),
    ],
  );
}

async function saveFertilizer(_, { farmId, name, defaultUnit, totalQuantity }, context) {
  const id = positiveId(farmId, 'Farm ID');
  requireFarmSupervisor(context, id);
  const fertilizerName = requiredText(normalizeLower(name), 'Fertilizer name', 100);
  const unit = defaultUnit == null || normalizeLower(defaultUnit) === ''
    ? 'kg'
    : requiredText(normalizeLower(defaultUnit), 'Fertilizer unit', 20);
  const initialStock = totalQuantity == null
    ? null
    : stockQuantity(totalQuantity, 'Initial fertilizer stock');
  const result = await pool.query(
    `INSERT INTO fertilizers (farm_id, name, default_unit, total_quantity)
     VALUES ($1, $2, $3, COALESCE($4::numeric, 0))
     ON CONFLICT (farm_id, name)
     DO UPDATE SET default_unit = EXCLUDED.default_unit,
                   is_active = TRUE
     RETURNING id`,
    [id, fertilizerName, unit, initialStock],
  );
  return (await getFertilizersWithStock(pool, id, result.rows[0].id))[0];
}

export const fertilizerResolvers = {
  Fertilizer: {
    totalQuantity: (fertilizer) => quantityOrZero(fertilizer.totalQuantity ?? fertilizer.total_quantity),
    usedQuantity: (fertilizer) => quantityOrZero(fertilizer.usedQuantity ?? fertilizer.used_quantity),
    remainingQuantity: (fertilizer) => Math.max(
      0,
      quantityOrZero(
        fertilizer.remainingQuantity ??
        quantityOrZero(fertilizer.totalQuantity ?? fertilizer.total_quantity) -
        quantityOrZero(fertilizer.usedQuantity ?? fertilizer.used_quantity),
      ),
    ),
  },
  Mutation: {
    createFertilizer: saveFertilizer,
    addFertilizer: saveFertilizer,

    addFertilizerStock: async (_, { id: fertilizerId, addedQuantity }, context) => {
      const fertilizer = positiveId(fertilizerId, 'Fertilizer ID');
      const quantity = stockQuantity(addedQuantity, 'Added fertilizer stock', { allowZero: false });
      const existing = await pool.query(
        'SELECT farm_id FROM fertilizers WHERE id = $1',
        [fertilizer],
      );
      if (!existing.rows[0]) {
        throw fail('Fertilizer was not found.', 'NOT_FOUND');
      }
      const farmId = Number(existing.rows[0].farm_id);
      requireFarmSupervisor(context, farmId);
      const updated = await pool.query(
        `UPDATE fertilizers
         SET total_quantity = total_quantity + $3::numeric
         WHERE farm_id = $1 AND id = $2
           AND total_quantity + $3::numeric <= 9999999999.99
         RETURNING id`,
        [farmId, fertilizer, quantity],
      );
      if (!updated.rows[0]) {
        throw fail('Total fertilizer stock cannot exceed 9999999999.99.', 'INVALID_INPUT');
      }
      return (await getFertilizersWithStock(pool, farmId, fertilizer))[0];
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
