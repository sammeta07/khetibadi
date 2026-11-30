import { pool } from '../../../config/db.js';
import { requireAuth, requireFarmOwner } from '../../../authorization/guards.js';
import { withTransaction } from '../../shared/transaction.js';
import { fail } from '../../shared/errors.js';
import { positiveId, requiredText } from '../../shared/validation.js';
import { normalizeLower } from '../../../utils/sanitize.js';

export const farmCreateResolvers = {
  Mutation: {
    createFarm: async (_, { farmName, location, totalArea }, context) => {
      const owner = requireAuth(context);
      const normalizedName = requiredText(normalizeLower(farmName), 'Farm name', 150);
      const normalizedLocation = normalizeLower(location);
      const farmLocation = normalizedLocation == null || normalizedLocation === ''
        ? null
        : requiredText(normalizedLocation, 'Location', 150);
      if (
        totalArea != null &&
        (!Number.isFinite(totalArea) || totalArea < 0 || totalArea > 9999999999.99)
      ) {
        throw fail('Total area must be a non-negative number within the supported range.');
      }

      return withTransaction(async (client) => {
        const inserted = await client.query(
          `INSERT INTO farms (owner_id, farm_name, location, total_area)
           VALUES ($1, $2, $3, $4)
           RETURNING id, owner_id, farm_name, location, total_area::float8 AS total_area`,
          [owner.id, normalizedName, farmLocation, totalArea ?? null],
        );
        const farm = inserted.rows[0];
        await client.query(
          `INSERT INTO farm_members (farm_id, user_id, role, invited_by)
           VALUES ($1, $2, 'OWNER', $2)
           ON CONFLICT (farm_id, user_id)
           DO UPDATE SET role = 'OWNER', is_active = TRUE`,
          [farm.id, owner.id],
        );
        return farm;
      });
    },

    updateFarm: async (_, args, context) => {
      const id = positiveId(args.farmId, 'Farm ID');
      requireFarmOwner(context, id);
      const farmName = requiredText(normalizeLower(args.farmName), 'Farm name', 150);
      const hasLocation = Object.prototype.hasOwnProperty.call(args, 'location');
      const hasTotalArea = Object.prototype.hasOwnProperty.call(args, 'totalArea');
      const normalizedLocation = normalizeLower(args.location);
      const location = !hasLocation || normalizedLocation == null || normalizedLocation === ''
        ? null
        : requiredText(normalizedLocation, 'Location', 150);
      const totalArea = hasTotalArea ? args.totalArea : null;
      if (
        totalArea != null &&
        (!Number.isFinite(totalArea) || totalArea < 0 || totalArea > 9999999999.99)
      ) {
        throw fail('Total area must be a non-negative number within the supported range.');
      }
      const result = await pool.query(
        `UPDATE farms
         SET farm_name = $2,
             location = CASE WHEN $3::boolean THEN $4 ELSE location END,
             total_area = CASE WHEN $5::boolean THEN $6 ELSE total_area END
         WHERE id = $1
         RETURNING id, owner_id, farm_name, location, total_area::float8 AS total_area`,
        [id, farmName, hasLocation, location, hasTotalArea, totalArea],
      );
      if (!result.rows[0]) {
        throw fail('Farm was not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    },

    deleteFarm: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmOwner(context, id);
      const result = await pool.query('DELETE FROM farms WHERE id = $1', [id]);
      if (result.rowCount === 0) {
        throw fail('Farm was not found.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
