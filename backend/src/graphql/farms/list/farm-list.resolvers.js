import { pool } from '../../../config/db.js';
import { getFarmChunkAccess, requireFarmMember } from '../../../authorization/guards.js';
import { positiveId } from '../../shared/validation.js';
import { fail } from '../../shared/errors.js';
import { getFertilizersWithStock } from '../masters/fertilizers.resolvers.js';

export const farmListResolvers = {
  Query: {
    getFarmMasterData: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const accessibleChunks = getFarmChunkAccess(context, id);

      const farmResult = await pool.query(
        `SELECT id, owner_id, farm_name, location, total_area::float8 AS total_area
         FROM farms WHERE id = $1`,
        [id],
      );
      const farm = farmResult.rows[0];
      if (!farm) {
        throw fail('Farm was not found.', 'NOT_FOUND');
      }

      const [chunks, fertilizers, members] = await Promise.all([
        pool.query(
          `SELECT id, farm_id, chunk_code, area_size::float8 AS area_size,
                  notes, created_by, is_active, is_disabled AS "isDisabled",
                  COALESCE((
                    SELECT json_agg(
                      json_build_object(
                        'id', action.id,
                        'code', action.code,
                        'label', action.label,
                        'sortOrder', action.sort_order,
                        'isActive', action.is_active
                      ) ORDER BY action.sort_order, action.id
                    )
                    FROM chunk_actions assigned
                    JOIN chunk_actions_master action ON action.id = assigned.action_id
                    WHERE assigned.chunk_id = plots.id AND action.is_active = TRUE
                  ), '[]'::json) AS actions
           FROM plots
           WHERE farm_id = $1
             AND ($2::int[] IS NULL OR id = ANY($2::int[]))
           ORDER BY id`,
          [id, accessibleChunks === null ? null : [...accessibleChunks]],
        ),
        getFertilizersWithStock(pool, id),
        pool.query(
          `SELECT u.id AS user_id, u.name, u.email, fm.role, fm.is_active,
                  fm.joined_at::text AS joined_at
           FROM farm_members fm
           JOIN users u ON u.id = fm.user_id
           WHERE fm.farm_id = $1
           ORDER BY CASE fm.role WHEN 'OWNER' THEN 0 WHEN 'SUPERVISOR' THEN 1 ELSE 2 END,
                    u.name, u.id`,
          [id],
        ),
      ]);
      return {
        farm,
        chunks: Array.isArray(chunks.rows) ? chunks.rows : [],
        fertilizers: Array.isArray(fertilizers) ? fertilizers : [],
        members: Array.isArray(members.rows) ? members.rows : [],
      };
    },
  },
};
