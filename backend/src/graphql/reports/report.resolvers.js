import { pool } from '../../config/db.js';
import { requireFarmMember } from '../../authorization/guards.js';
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
          `SELECT id, chunk_id, farm_id, plant_name, plant_category, plant_count,
                  expected_yield_type, expected_yield_qty::float8 AS expected_yield_qty,
                  expected_yield_unit, TO_CHAR(planted_date, 'YYYY-MM-DD') AS planted_date,
                  created_by
           FROM chunk_plantations
           WHERE farm_id = $1 AND ($2::int IS NULL OR chunk_id = $2)
           ORDER BY chunk_id, id`,
          [id, selectedChunkId],
        ),
        pool.query(
          `SELECT d.id, TO_CHAR(d.entry_date, 'YYYY-MM-DD') AS entry_date,
                  p.chunk_code, f.name AS fertilizer_name, d.quantity, d.unit,
                  d.notes, u.name AS entered_by
           FROM daily_fertilizer_entries d
           JOIN plots p ON p.id = d.chunk_id
           LEFT JOIN fertilizers f ON f.id = d.fertilizer_id
           JOIN users u ON u.id = d.entered_by
           WHERE d.farm_id = $1 AND d.entry_date BETWEEN $2 AND $3
             AND ($4::int IS NULL OR d.chunk_id = $4)
           ORDER BY d.entry_date DESC, p.chunk_code, f.name NULLS FIRST, d.id`,
          [id, fromDate, toDate, selectedChunkId],
        ),
      ]);
      return {
        plantations: plantations.rows,
        dailyEntries: dailyEntries.rows.map((row) => ({
          ...row,
          quantity: Number(row.quantity),
        })),
      };
    },
  },
};
