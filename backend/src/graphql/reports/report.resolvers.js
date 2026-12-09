import { pool } from '../../config/db.js';
import {
  getFarmChunkAccess,
  requireFarmMember,
} from '../../authorization/guards.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId } from '../shared/validation.js';

export const reportResolvers = {
  Query: {
    getFarmReport: async (_, { farmId, fromDate, toDate, chunkId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
        throw fail('Enter a valid date range.');
      }
      const selectedChunkId = chunkId == null ? null : positiveId(chunkId, 'Chunk ID');
      const accessibleChunks = getFarmChunkAccess(context, id);
      if (
        selectedChunkId !== null &&
        accessibleChunks !== null &&
        !accessibleChunks.has(selectedChunkId)
      ) {
        throw fail('You do not have permission to access this chunk.', 'FORBIDDEN');
      }
      if (selectedChunkId !== null) {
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
             AND (cp.planted_date IS NULL OR cp.planted_date BETWEEN $2 AND $3)
             AND ($4::int IS NULL OR cp.chunk_id = $4)
             AND ($5::int[] IS NULL OR cp.chunk_id = ANY($5::int[]))
           ORDER BY cp.chunk_id, cp.id`,
          [id, fromDate, toDate, selectedChunkId, accessibleChunks === null ? null : [...accessibleChunks]],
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
           WHERE d.farm_id = $1 AND d.entry_date BETWEEN $2 AND $3
             AND ($4::int IS NULL OR d.chunk_id = $4)
             AND ($5::int[] IS NULL OR d.chunk_id = ANY($5::int[]))
           ORDER BY d.entry_date DESC, p.chunk_code, f.name NULLS FIRST, d.id`,
          [id, fromDate, toDate, selectedChunkId, accessibleChunks === null ? null : [...accessibleChunks]],
        ),
      ]);
      return {
        plantations: plantations.rows,
        dailyEntries: dailyEntries.rows,
      };
    },
  },
};
