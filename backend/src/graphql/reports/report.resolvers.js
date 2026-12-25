import { pool } from '../../config/db.js';
import {
  getFarmChunkAccess,
  requireFarmMember,
  requireFarmChunkAccess,
} from '../../authorization/guards.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId } from '../shared/validation.js';

export const reportResolvers = {
  Query: {
    farmStartYear: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        'SELECT EXTRACT(YEAR FROM created_at)::int AS year FROM farms WHERE id = $1',
        [id],
      );
      if (!result.rows[0]) {
        throw fail('Farm was not found.', 'NOT_FOUND');
      }
      return result.rows[0].year;
    },

    getFarmReport: async (_, { farmId, fromDate, toDate, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      if (
        (fromDate != null && !isValidDate(fromDate)) ||
        (toDate != null && !isValidDate(toDate)) ||
        (fromDate && toDate && fromDate > toDate)
      ) {
        throw fail('Enter a valid date range.');
      }
      const accessibleChunks = getFarmChunkAccess(context, id);
      const selectedChunkId = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
      if (selectedChunkId !== null) {
        requireFarmChunkAccess(context, id, [selectedChunkId]);
        const chunkResult = await pool.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [selectedChunkId, id],
        );
        if (!chunkResult.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
      }
      const [plantations, dailyEntries] = await Promise.all([
        pool.query(
          `SELECT cp.id, cp.chunk_id, cp.farm_id, cp.plant_name, cp.plant_category, cp.plant_count,
                  cp.expected_yield_type, cp.expected_yield_qty::float8 AS expected_yield_qty,
                  cp.expected_yield_unit, TO_CHAR(cp.planted_date, 'YYYY-MM-DD') AS planted_date,
                  cp.created_by, p.chunk_code
           FROM chunk_plantations cp
           JOIN plots p ON p.id = cp.chunk_id
           WHERE cp.farm_id = $1
             AND (
               cp.planted_date IS NULL
               OR (($2::date IS NULL OR cp.planted_date >= $2::date)
                   AND ($3::date IS NULL OR cp.planted_date <= $3::date))
             )
             AND ($4::int IS NULL OR cp.chunk_id = $4)
             AND ($5::int[] IS NULL OR cp.chunk_id = ANY($5::int[]))
           ORDER BY cp.chunk_id, cp.id`,
          [id, fromDate ?? null, toDate ?? null, selectedChunkId, accessibleChunks === null ? null : [...accessibleChunks]],
        ),
        pool.query(
          `SELECT d.id, TO_CHAR(d.entry_date, 'YYYY-MM-DD') AS entry_date,
                  p.chunk_code, f.name AS fertilizer_name, d.unit,
                  d.quantity::float8 AS quantity,
                  u.name AS entered_by
           FROM daily_fertilizer_entries d
           JOIN plots p ON p.id = d.chunk_id
           LEFT JOIN fertilizers f ON f.id = d.fertilizer_id
           JOIN users u ON u.id = d.entered_by
           WHERE d.farm_id = $1
             AND ($2::date IS NULL OR d.entry_date >= $2::date)
             AND ($3::date IS NULL OR d.entry_date <= $3::date)
             AND ($4::int IS NULL OR d.chunk_id = $4)
             AND ($5::int[] IS NULL OR d.chunk_id = ANY($5::int[]))
           ORDER BY d.entry_date DESC, p.chunk_code, f.name NULLS FIRST, d.id`,
          [id, fromDate ?? null, toDate ?? null, selectedChunkId, accessibleChunks === null ? null : [...accessibleChunks]],
        ),
      ]);
      return {
        plantations: plantations.rows,
        dailyEntries: dailyEntries.rows,
      };
    },

    getFarmCycleSummary: async (_, { farmId, fromDate, toDate }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      if (
        (fromDate != null && !isValidDate(fromDate)) ||
        (toDate != null && !isValidDate(toDate)) ||
        (fromDate && toDate && fromDate > toDate)
      ) {
        throw fail('Enter a valid date range.');
      }

      const accessibleChunks = getFarmChunkAccess(context, id);
      const canViewLaborCost = Boolean(
        context.ownedFarmIds?.has(id) ||
        context.farmRoles?.get(id)?.has('OWNER') ||
        context.farmRoles?.get(id)?.has('SUPERVISOR'),
      );
      const result = await pool.query(
        `WITH accessible_chunks AS (
           SELECT plot.id AS chunk_id,
                  plot.chunk_code AS chunk_code
           FROM plots plot
           WHERE plot.farm_id = $1
             AND ($4::int[] IS NULL OR plot.id = ANY($4::int[]))
         ),
         input_movements AS (
           SELECT movement.reference_type,
                  movement.reference_id,
                  movement.chunk_id,
                  CASE
                    WHEN action_entry.action_code = 'USAGE' THEN 'OTHER'
                    ELSE COALESCE(item.category, 'OTHER')
                  END AS category,
                  movement.quantity,
                  movement.unit_cost
           FROM godown_stock_movements movement
           JOIN accessible_chunks chunk ON chunk.chunk_id = movement.chunk_id
           JOIN godown_items item
             ON item.id = movement.item_id AND item.farm_id = movement.farm_id
           LEFT JOIN chunk_action_entries action_entry
             ON movement.reference_type = 'CHUNK_ACTION'
            AND action_entry.id = movement.reference_id
            AND action_entry.farm_id = movement.farm_id
           WHERE movement.farm_id = $1
             AND ($2::date IS NULL OR movement.movement_date >= $2::date)
             AND ($3::date IS NULL OR movement.movement_date <= $3::date)
             AND movement.movement_type = 'OUT'
             AND movement.reference_type IN ('DAILY_ENTRY', 'PLANTATION', 'CHUNK_ACTION')
             AND (
               movement.reference_type <> 'DAILY_ENTRY'
               OR NOT EXISTS (
                 SELECT 1
                 FROM godown_stock_movements reversal
                 WHERE reversal.farm_id = movement.farm_id
                   AND reversal.item_id = movement.item_id
                   AND reversal.movement_type = 'ADJUSTMENT'
                   AND reversal.reference_type = 'DAILY_ENTRY'
                   AND reversal.reference_id IS NOT DISTINCT FROM movement.reference_id
                   AND reversal.chunk_id IS NOT DISTINCT FROM movement.chunk_id
                   AND reversal.quantity = movement.quantity
                   AND reversal.notes = 'Reversal: daily entry deleted'
               )
             )
         ),
         input_totals AS (
           SELECT chunk_id,
                  COALESCE(SUM(quantity * unit_cost), 0)::float8 AS total_input_cost,
                  COUNT(DISTINCT (reference_type, reference_id))::int AS input_entry_count
           FROM input_movements
           GROUP BY chunk_id
         ),
         labor_totals AS (
           SELECT COALESCE(SUM(attendance.wage_earned), 0)::float8 AS labor_cost
           FROM worker_attendance attendance
           WHERE attendance.farm_id = $1
             AND $5::boolean
             AND ($2::date IS NULL OR attendance.date >= $2::date)
             AND ($3::date IS NULL OR attendance.date <= $3::date)
         ),
         category_totals AS (
           SELECT category, SUM(total_cost)::float8 AS total_cost
           FROM (
             SELECT category, SUM(quantity * unit_cost)::float8 AS total_cost
             FROM input_movements
             GROUP BY category

             UNION ALL

             SELECT 'LABOR' AS category, labor_cost AS total_cost
             FROM labor_totals
           ) costs
           GROUP BY category
           HAVING SUM(total_cost) > 0
         ),
         dispatch_totals AS (
           SELECT chunk.chunk_id,
                  COALESCE(SUM(item.boxes_sold), 0)::int AS dispatch_boxes,
                  COALESCE(SUM(item.line_amount), 0)::float8 AS dispatch_value
           FROM export_dispatch_items item
           JOIN export_dispatches dispatch
             ON dispatch.id = item.dispatch_id AND dispatch.farm_id = $1
           LEFT JOIN harvest_batches batch
             ON batch.id = item.harvest_batch_id AND batch.farm_id = dispatch.farm_id
           JOIN accessible_chunks chunk
             ON chunk.chunk_id = COALESCE(item.chunk_id, batch.chunk_id)
           WHERE ($2::date IS NULL OR COALESCE(batch.harvest_date, dispatch.dispatch_date) >= $2::date)
             AND ($3::date IS NULL OR COALESCE(batch.harvest_date, dispatch.dispatch_date) <= $3::date)
           GROUP BY chunk.chunk_id
         ),
         chunk_totals AS (
           SELECT chunk.chunk_id,
                  chunk.chunk_code,
                  COALESCE(input.total_input_cost, 0)::float8 AS total_input_cost,
                  COALESCE(input.input_entry_count, 0)::int AS input_entry_count,
                  COALESCE(dispatch.dispatch_boxes, 0)::int AS dispatch_boxes,
                  COALESCE(dispatch.dispatch_value, 0)::float8 AS dispatch_value
           FROM accessible_chunks chunk
           LEFT JOIN input_totals input ON input.chunk_id = chunk.chunk_id
           LEFT JOIN dispatch_totals dispatch ON dispatch.chunk_id = chunk.chunk_id
         ),
         farm_totals AS (
           SELECT (COALESCE(SUM(total_input_cost), 0) + (SELECT labor_cost FROM labor_totals))::float8 AS total_input_cost,
                  COALESCE(SUM(input_entry_count), 0)::int AS input_entry_count,
                  COALESCE(SUM(dispatch_boxes), 0)::int AS dispatch_boxes,
                  COALESCE(SUM(dispatch_value), 0)::float8 AS dispatch_value
           FROM chunk_totals
         )
         SELECT farm_totals.total_input_cost AS "totalInputCost",
                farm_totals.input_entry_count AS "inputEntryCount",
                farm_totals.dispatch_boxes AS "dispatchBoxes",
                farm_totals.dispatch_value AS "dispatchValue",
                COALESCE(
                  (SELECT json_agg(json_build_object(
                    'category', category,
                    'totalCost', total_cost
                  ) ORDER BY total_cost DESC, category) FROM category_totals),
                  '[]'::json
                ) AS "inputCategories",
                COALESCE(
                  (SELECT json_agg(json_build_object(
                    'chunkId', chunk_id,
                    'chunkCode', chunk_code,
                    'totalInputCost', total_input_cost,
                    'dispatchBoxes', dispatch_boxes,
                    'dispatchValue', dispatch_value
                  ) ORDER BY chunk_code) FROM chunk_totals),
                  '[]'::json
                ) AS chunks,
                COALESCE(
                  (SELECT EXTRACT(YEAR FROM farm.created_at)::int FROM farms farm WHERE farm.id = $1),
                  EXTRACT(YEAR FROM CURRENT_DATE)::int
                ) AS "farmStartYear"
         FROM farm_totals`,
        [
          id,
          fromDate ?? null,
          toDate ?? null,
          accessibleChunks === null ? null : [...accessibleChunks],
          canViewLaborCost,
        ],
      );
      return result.rows[0];
    },

    getFarmCurrentCycleInsights: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const accessibleChunks = getFarmChunkAccess(context, id);
      const result = await pool.query(
        `WITH chunk_activity_dates AS (
           SELECT entry.chunk_id, entry.entry_date AS activity_date
           FROM chunk_action_entries entry
           WHERE entry.farm_id = $1

           UNION ALL

           SELECT entry.chunk_id, entry.entry_date
           FROM daily_fertilizer_entries entry
           WHERE entry.farm_id = $1

           UNION ALL

           SELECT plantation.chunk_id, plantation.planted_date
           FROM chunk_plantations plantation
           WHERE plantation.farm_id = $1
             AND plantation.planted_date IS NOT NULL
         ),
         last_clearings AS (
           SELECT chunk_id, MAX(entry_date) AS clearing_date
           FROM chunk_action_entries
           WHERE farm_id = $1
             AND action_code = 'CLEARING'
             AND entry_date <= CURRENT_DATE
           GROUP BY chunk_id
         ),
         current_cycles AS (
           SELECT plot.id AS chunk_id,
                  plot.chunk_code AS "chunkCode",
                  COALESCE(
                    clearings.clearing_date + 1,
                    MIN(activity.activity_date) FILTER (
                      WHERE activity.activity_date <= CURRENT_DATE
                    ),
                    CURRENT_DATE
                  ) AS start_date
           FROM plots plot
           LEFT JOIN chunk_activity_dates activity ON activity.chunk_id = plot.id
           LEFT JOIN last_clearings clearings ON clearings.chunk_id = plot.id
           WHERE plot.farm_id = $1
             AND ($2::int[] IS NULL OR plot.id = ANY($2::int[]))
           GROUP BY plot.id, plot.chunk_code, clearings.clearing_date
         ),
         input_movements AS (
           SELECT movement.chunk_id,
                  movement.reference_type,
                  movement.reference_id,
                  movement.quantity,
                  movement.unit_cost
           FROM godown_stock_movements movement
           JOIN current_cycles cycle ON cycle.chunk_id = movement.chunk_id
           WHERE movement.farm_id = $1
             AND movement.movement_date >= cycle.start_date
             AND movement.movement_date <= CURRENT_DATE
             AND movement.movement_type = 'OUT'
             AND movement.reference_type IN ('DAILY_ENTRY', 'PLANTATION', 'CHUNK_ACTION')
             AND (
               movement.reference_type <> 'DAILY_ENTRY'
               OR NOT EXISTS (
                 SELECT 1
                 FROM godown_stock_movements reversal
                 WHERE reversal.farm_id = movement.farm_id
                   AND reversal.item_id = movement.item_id
                   AND reversal.movement_type = 'ADJUSTMENT'
                   AND reversal.reference_type = 'DAILY_ENTRY'
                   AND reversal.reference_id IS NOT DISTINCT FROM movement.reference_id
                   AND reversal.chunk_id IS NOT DISTINCT FROM movement.chunk_id
                   AND reversal.quantity = movement.quantity
                   AND reversal.notes = 'Reversal: daily entry deleted'
               )
             )
         ),
         input_totals AS (
           SELECT chunk_id,
                  COALESCE(SUM(quantity * unit_cost), 0)::float8 AS "totalInputCost",
                  COUNT(DISTINCT (reference_type, reference_id))::int AS "inputEntryCount"
           FROM input_movements
           GROUP BY chunk_id
         ),
         dispatch_totals AS (
           SELECT COALESCE(item.chunk_id, batch.chunk_id) AS chunk_id,
                  COALESCE(SUM(item.boxes_sold), 0)::int AS "dispatchBoxes",
                  COALESCE(SUM(item.line_amount), 0)::float8 AS "dispatchValue"
           FROM export_dispatch_items item
           JOIN export_dispatches dispatch
             ON dispatch.id = item.dispatch_id AND dispatch.farm_id = $1
           LEFT JOIN harvest_batches batch
             ON batch.id = item.harvest_batch_id AND batch.farm_id = dispatch.farm_id
           JOIN current_cycles cycle
             ON cycle.chunk_id = COALESCE(item.chunk_id, batch.chunk_id)
           WHERE COALESCE(batch.harvest_date, dispatch.dispatch_date) >= cycle.start_date
             AND COALESCE(batch.harvest_date, dispatch.dispatch_date) <= CURRENT_DATE
           GROUP BY COALESCE(item.chunk_id, batch.chunk_id)
         ),
         chunk_totals AS (
           SELECT cycle.chunk_id AS "chunkId",
                  cycle."chunkCode",
                  TO_CHAR(cycle.start_date, 'YYYY-MM-DD') AS "cycleStartDate",
                  COALESCE(input."totalInputCost", 0)::float8 AS "totalInputCost",
                  COALESCE(input."inputEntryCount", 0)::int AS "inputEntryCount",
                  COALESCE(dispatch."dispatchBoxes", 0)::int AS "dispatchBoxes",
                  COALESCE(dispatch."dispatchValue", 0)::float8 AS "dispatchValue"
           FROM current_cycles cycle
           LEFT JOIN input_totals input ON input.chunk_id = cycle.chunk_id
           LEFT JOIN dispatch_totals dispatch ON dispatch.chunk_id = cycle.chunk_id
         )
         SELECT COALESCE(SUM("totalInputCost"), 0)::float8 AS "totalInputCost",
                COALESCE(SUM("inputEntryCount"), 0)::int AS "inputEntryCount",
                COALESCE(SUM("dispatchBoxes"), 0)::int AS "dispatchBoxes",
                COALESCE(SUM("dispatchValue"), 0)::float8 AS "dispatchValue",
                COALESCE(
                  json_agg(json_build_object(
                    'chunkId', "chunkId",
                    'chunkCode', "chunkCode",
                    'cycleStartDate', "cycleStartDate",
                    'totalInputCost', "totalInputCost",
                    'inputEntryCount', "inputEntryCount",
                    'dispatchBoxes', "dispatchBoxes",
                    'dispatchValue', "dispatchValue"
                  ) ORDER BY "chunkCode"),
                  '[]'::json
                ) AS chunks
         FROM chunk_totals`,
        [id, accessibleChunks === null ? null : [...accessibleChunks]],
      );
      return result.rows[0] ?? {
        totalInputCost: 0,
        inputEntryCount: 0,
        dispatchBoxes: 0,
        dispatchValue: 0,
        chunks: [],
      };
    },

    getChunkCycles: async (_, { farmId, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedChunkId = positiveId(chunkId, 'Chunk ID');
      requireFarmChunkAccess(context, id, [selectedChunkId]);
      const chunkResult = await pool.query(
        'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
        [selectedChunkId, id],
      );
      if (!chunkResult.rows[0]) {
        throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
      }

      const result = await pool.query(
        `WITH chunk_activity_dates AS (
           SELECT entry.chunk_id, entry.entry_date AS activity_date
           FROM chunk_action_entries entry
           WHERE entry.farm_id = $1 AND entry.chunk_id = $2

           UNION ALL

           SELECT entry.chunk_id, entry.entry_date
           FROM daily_fertilizer_entries entry
           WHERE entry.farm_id = $1 AND entry.chunk_id = $2

           UNION ALL

           SELECT plantation.chunk_id, plantation.planted_date
           FROM chunk_plantations plantation
           WHERE plantation.farm_id = $1
             AND plantation.chunk_id = $2
             AND plantation.planted_date IS NOT NULL
         ),
         earliest_activity AS (
           SELECT MIN(activity_date) AS start_date
           FROM chunk_activity_dates
           WHERE activity_date <= CURRENT_DATE
         ),
         clearing_dates AS (
           SELECT DISTINCT entry_date AS clearing_date
           FROM chunk_action_entries
           WHERE farm_id = $1 AND chunk_id = $2
             AND action_code = 'CLEARING'
             AND entry_date <= CURRENT_DATE
         ),
         ordered_clearings AS (
           SELECT clearing_date,
                  ROW_NUMBER() OVER (ORDER BY clearing_date)::int AS cycle_number,
                  LAG(clearing_date) OVER (ORDER BY clearing_date) AS previous_clearing_date
           FROM clearing_dates
         ),
         clearing_summary AS (
           SELECT COUNT(clearing_date)::int AS clearing_count,
                  MAX(clearing_date) AS last_clearing_date
           FROM clearing_dates
         ),
         cycles AS (
           SELECT $2::int AS chunk_id,
                  cycle_number,
                  COALESCE(previous_clearing_date + 1, earliest_activity.start_date, clearing_date)
                    AS start_date,
                  clearing_date AS end_date,
                  FALSE AS is_ongoing
           FROM ordered_clearings
           CROSS JOIN earliest_activity

           UNION ALL

           SELECT $2::int AS chunk_id,
                  clearing_summary.clearing_count + 1 AS cycle_number,
                  COALESCE(clearing_summary.last_clearing_date + 1,
                           earliest_activity.start_date, CURRENT_DATE) AS start_date,
                  GREATEST(
                    CURRENT_DATE,
                    COALESCE(clearing_summary.last_clearing_date + 1, CURRENT_DATE)
                  ) AS end_date,
                  TRUE AS is_ongoing
           FROM clearing_summary
           CROSS JOIN earliest_activity
         )
         SELECT chunk_id AS "chunkId",
                ('chunk-' || chunk_id || '-cycle-' || cycle_number) AS id,
                cycle_number AS "cycleNumber",
                TO_CHAR(start_date, 'YYYY-MM-DD') AS "startDate",
                TO_CHAR(end_date, 'YYYY-MM-DD') AS "endDate",
                is_ongoing AS "isOngoing"
         FROM cycles
         ORDER BY cycle_number DESC`,
        [id, selectedChunkId],
      );
      return result.rows;
    },

    getChunkCycleInsights: async (_, { farmId, chunkId, fromDate, toDate }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedChunkId = positiveId(chunkId, 'Chunk ID');
      requireFarmChunkAccess(context, id, [selectedChunkId]);
      if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
        throw fail('Input cost date range is invalid.');
      }
      const chunkResult = await pool.query(
        'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
        [selectedChunkId, id],
      );
      if (!chunkResult.rows[0]) {
        throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
      }

      const result = await pool.query(
        `WITH input_movements AS (
           SELECT movement.item_id,
                  item.name AS item_name,
                 CASE
                   WHEN action_entry.action_code = 'USAGE' THEN 'OTHERS'
                   ELSE COALESCE(item.category, 'Uncategorized')
                 END AS category,
                  item.unit,
                  movement.quantity,
                  movement.unit_cost,
                  movement.reference_type,
                  movement.reference_id
           FROM godown_stock_movements movement
           JOIN godown_items item
             ON item.id = movement.item_id AND item.farm_id = movement.farm_id
           LEFT JOIN chunk_action_entries action_entry
             ON movement.reference_type = 'CHUNK_ACTION'
            AND action_entry.id = movement.reference_id
            AND action_entry.farm_id = movement.farm_id
           WHERE movement.farm_id = $1
             AND movement.chunk_id = $2
             AND movement.movement_date >= $3::date
             AND movement.movement_date <= $4::date
             AND movement.movement_type = 'OUT'
             AND movement.reference_type IN ('DAILY_ENTRY', 'PLANTATION', 'CHUNK_ACTION')
             AND (
               movement.reference_type <> 'DAILY_ENTRY'
               OR NOT EXISTS (
                 SELECT 1
                 FROM godown_stock_movements reversal
                 WHERE reversal.farm_id = movement.farm_id
                   AND reversal.item_id = movement.item_id
                   AND reversal.movement_type = 'ADJUSTMENT'
                   AND reversal.reference_type = 'DAILY_ENTRY'
                   AND reversal.reference_id IS NOT DISTINCT FROM movement.reference_id
                   AND reversal.chunk_id IS NOT DISTINCT FROM movement.chunk_id
                   AND reversal.quantity = movement.quantity
                   AND reversal.notes = 'Reversal: daily entry deleted'
               )
             )
         ),
         input_totals AS (
           SELECT COALESCE(SUM(quantity * unit_cost), 0)::float8 AS "totalInputCost",
                  COUNT(DISTINCT (reference_type, reference_id))::int AS "inputEntryCount"
           FROM input_movements
         ),
         input_items AS (
           SELECT item_id AS "itemId",
                  item_name AS "itemName",
                  category,
                  SUM(quantity)::float8 AS quantity,
                  unit,
                  SUM(quantity * unit_cost)::float8 AS "totalCost"
           FROM input_movements
           GROUP BY item_id, item_name, category, unit
         ),
         item_list AS (
           SELECT COALESCE(
             json_agg(json_build_object(
               'itemId', "itemId",
               'itemName', "itemName",
               'category', category,
               'quantity', quantity,
               'unit', unit,
               'totalCost', "totalCost"
             ) ORDER BY "itemName"),
             '[]'::json
           ) AS "inputItems"
           FROM input_items
         ),
         dispatch_totals AS (
           SELECT COALESCE(SUM(item.boxes_sold), 0)::int AS "dispatchBoxes",
                  COALESCE(SUM(item.line_amount), 0)::float8 AS "dispatchValue"
           FROM export_dispatch_items item
           JOIN export_dispatches dispatch
             ON dispatch.id = item.dispatch_id AND dispatch.farm_id = $1
           LEFT JOIN harvest_batches batch
             ON batch.id = item.harvest_batch_id AND batch.farm_id = dispatch.farm_id
           WHERE COALESCE(item.chunk_id, batch.chunk_id) = $2
             AND COALESCE(batch.harvest_date, dispatch.dispatch_date) >= $3::date
             AND COALESCE(batch.harvest_date, dispatch.dispatch_date) <= $4::date
         )
         SELECT input_totals."totalInputCost",
                input_totals."inputEntryCount",
                item_list."inputItems",
                dispatch_totals."dispatchBoxes",
                dispatch_totals."dispatchValue"
         FROM input_totals
         CROSS JOIN item_list
         CROSS JOIN dispatch_totals`,
        [id, selectedChunkId, fromDate, toDate],
      );
      return result.rows[0] ?? {
        totalInputCost: 0,
        inputEntryCount: 0,
        inputItems: [],
        dispatchBoxes: 0,
        dispatchValue: 0,
      };
    },
  },
};
