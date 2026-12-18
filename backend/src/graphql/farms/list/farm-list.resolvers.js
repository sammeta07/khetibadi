import { pool } from '../../../config/db.js';
import { getFarmChunkAccess, requireAuth, requireFarmMember } from '../../../authorization/guards.js';
import { positiveId } from '../../shared/validation.js';
import { fail } from '../../shared/errors.js';
import { getFertilizersWithStock } from '../masters/fertilizers.resolvers.js';

function farmDashboardSummaryQuery(role) {
  const isSupervisor = role === 'SUPERVISOR';
  const membershipJoin = isSupervisor
    ? `JOIN farm_members membership
         ON membership.farm_id = f.id
        AND membership.user_id = $1
        AND membership.role = 'SUPERVISOR'
        AND membership.is_active = TRUE`
    : '';
  const farmFilter = isSupervisor ? '' : 'f.owner_id = $1';
  const supervisorChunkFilter = isSupervisor
    ? `AND (
         NOT membership.chunk_access_enabled
         OR EXISTS (
           SELECT 1
           FROM farm_member_chunks assigned_chunk
           WHERE assigned_chunk.farm_id = f.id
             AND assigned_chunk.user_id = $1
             AND assigned_chunk.chunk_id = chunk.id
         )
       )`
    : '';

  return `
    SELECT f.id,
           f.farm_name AS name,
           f.location,
           '${role}'::text AS role,
           f.total_area::float8 AS acres,
           (
             SELECT COUNT(*)::int
             FROM plots chunk
             WHERE chunk.farm_id = f.id
             ${supervisorChunkFilter}
           ) AS "chunksCount",
           (
             SELECT COUNT(*)::int
             FROM farm_members supervisor
             WHERE supervisor.farm_id = f.id
               AND supervisor.role = 'SUPERVISOR'
               AND supervisor.is_active = TRUE
           ) AS "supervisorsCount",
           (
             SELECT COUNT(*)::int
             FROM farm_workers worker
             WHERE worker.farm_id = f.id
           ) AS "workersCount",
           COALESCE((
             SELECT SUM(item_stock.stock_value)
             FROM (
               SELECT GREATEST(
                        COALESCE(SUM(movement.quantity) FILTER (
                          WHERE movement.movement_type = 'IN'
                        ), 0)
                        - COALESCE(SUM(movement.quantity) FILTER (
                          WHERE movement.movement_type = 'OUT'
                        ), 0)
                        + COALESCE(SUM(movement.quantity) FILTER (
                          WHERE movement.movement_type = 'ADJUSTMENT'
                        ), 0),
                        0
                      ) * COALESCE(
                        SUM(movement.quantity * movement.unit_cost) FILTER (
                          WHERE movement.movement_type = 'IN'
                        ) / NULLIF(SUM(movement.quantity) FILTER (
                          WHERE movement.movement_type = 'IN'
                        ), 0),
                        0
                      ) AS stock_value
               FROM godown_items item
               LEFT JOIN godown_stock_movements movement
                 ON movement.item_id = item.id
                AND movement.farm_id = item.farm_id
               WHERE item.farm_id = f.id
                 AND item.is_active = TRUE
               GROUP BY item.id
             ) item_stock
           ), 0)::float8 AS "godownStockValue"
    FROM farms f
    ${membershipJoin}
    WHERE ${isSupervisor ? 'membership.user_id = $1' : farmFilter}
    ORDER BY f.id
  `;
}

async function getFarmDashboardSummaries(role, context) {
  const user = requireAuth(context);
  const result = await pool.query(farmDashboardSummaryQuery(role), [user.id]);
  return result.rows;
}

export const farmListResolvers = {
  Query: {
    getOwnedFarms: async (_, __, context) => getFarmDashboardSummaries('OWNER', context),
    getSupervisedFarms: async (_, __, context) => getFarmDashboardSummaries('SUPERVISOR', context),

    getFarmChunks: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const accessibleChunks = getFarmChunkAccess(context, id);
      const result = await pool.query(
        `SELECT id, farm_id, chunk_code, area_size::float8 AS area_size
         FROM plots
         WHERE farm_id = $1
           AND ($2::int[] IS NULL OR id = ANY($2::int[]))
         ORDER BY id`,
        [id, accessibleChunks === null ? null : [...accessibleChunks]],
      );
      return result.rows;
    },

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

      const [chunks, fertilizers, members, effectiveActions, actionUsageCounts] = await Promise.all([
        pool.query(
          `SELECT id, farm_id, chunk_code, area_size::float8 AS area_size,
                  notes, created_by,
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
        pool.query(
          `SELECT DISTINCT action.id, action.code, action.label,
                  action.sort_order AS "sortOrder", action.is_active AS "isActive"
           FROM chunk_actions assigned
           JOIN chunk_actions_master action ON action.id = assigned.action_id
           JOIN plots plot ON plot.id = assigned.chunk_id
           WHERE plot.farm_id = $1 AND action.is_active = TRUE
           ORDER BY action.sort_order, action.id`,
          [id],
        ),
        pool.query(
          `SELECT action.code,
                  CASE
                    WHEN action.code = 'PLANTATION' THEN (
                      SELECT COUNT(*)::int
                      FROM chunk_plantations plantation
                      WHERE plantation.farm_id = $1
                    )
                    ELSE (
                      SELECT COUNT(*)::int
                      FROM chunk_action_entries entry
                      WHERE entry.farm_id = $1 AND entry.action_code = action.code
                    )
                  END AS "recordedEntryCount"
           FROM chunk_actions_master action
           WHERE action.is_active = TRUE
           ORDER BY action.sort_order, action.id`,
          [id],
        ),
      ]);
      return {
        farm,
        chunks: Array.isArray(chunks.rows) ? chunks.rows : [],
        effectiveActions: Array.isArray(effectiveActions.rows) ? effectiveActions.rows : [],
        actionUsageCounts: Array.isArray(actionUsageCounts.rows) ? actionUsageCounts.rows : [],
        fertilizers: Array.isArray(fertilizers) ? fertilizers : [],
        members: Array.isArray(members.rows) ? members.rows : [],
      };
    },

    getFarmInsightsContext: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const accessibleChunks = getFarmChunkAccess(context, id);
      const [farmResult, chunks, members] = await Promise.all([
        pool.query(
          `SELECT id, owner_id, farm_name, location, total_area::float8 AS total_area
           FROM farms WHERE id = $1`,
          [id],
        ),
        pool.query(
          `SELECT id, farm_id, chunk_code, area_size::float8 AS area_size
           FROM plots
           WHERE farm_id = $1
             AND ($2::int[] IS NULL OR id = ANY($2::int[]))
           ORDER BY id`,
          [id, accessibleChunks === null ? null : [...accessibleChunks]],
        ),
        pool.query(
          `SELECT person.id AS user_id, person.name, person.email, membership.role,
                  membership.is_active, membership.joined_at::text AS joined_at
           FROM farm_members membership
           JOIN users person ON person.id = membership.user_id
           WHERE membership.farm_id = $1
           ORDER BY CASE membership.role WHEN 'OWNER' THEN 0 WHEN 'SUPERVISOR' THEN 1 ELSE 2 END,
                    person.name, person.id`,
          [id],
        ),
      ]);
      const farm = farmResult.rows[0];
      if (!farm) {
        throw fail('Farm was not found.', 'NOT_FOUND');
      }
      return {
        farm,
        chunks: chunks.rows,
        members: members.rows,
      };
    },
  },
};
