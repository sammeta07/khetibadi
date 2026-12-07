import {
  requireAuth,
  requireFarmSupervisor,
  requireFarmSupervisorOrOwner,
} from '../../../authorization/guards.js';
import { pool } from '../../../config/db.js';
import { withTransaction } from '../../shared/transaction.js';
import { fail } from '../../shared/errors.js';
import { positiveId, requiredText } from '../../shared/validation.js';
import { normalizeLower, normalizeText } from '../../../utils/sanitize.js';
import { insertFarmFertilizers } from './fertilizers.resolvers.js';

export const plotsResolvers = {
  Mutation: {
    setupFarmMasters: async (_, { farmId, chunkCodes, fertilizers }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisor(context, id);
      const normalizedChunks = [
        ...new Set(chunkCodes.map((code) => requiredText(normalizeLower(code), 'Chunk code', 50))),
      ];

      await withTransaction(async (client) => {
        if (normalizedChunks.length > 0) {
          await client.query(
            `INSERT INTO plots (farm_id, chunk_code, created_by)
             SELECT $1, input.chunk_code, $3
             FROM unnest($2::text[]) AS input(chunk_code)
             ON CONFLICT (farm_id, chunk_code) DO NOTHING`,
            [id, normalizedChunks, user.id],
          );
        }
        await insertFarmFertilizers(client, id, fertilizers);
      });
      return true;
    },

    addChunk: async (_, { farmId, chunkCode, areaSize, notes }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisor(context, id);
      const code = requiredText(normalizeLower(chunkCode), 'Chunk code', 50);
      if (
        areaSize != null &&
        (!Number.isFinite(areaSize) || areaSize < 0 || areaSize > 9999999999.99)
      ) {
        throw fail('Chunk area must be a non-negative number within the supported range.');
      }
      const normalizedNotes = notes == null || notes.trim() === ''
        ? null
        : requiredText(normalizeText(notes), 'Notes', 1000);
      const result = await pool.query(
        `INSERT INTO plots (farm_id, chunk_code, area_size, notes, created_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (farm_id, chunk_code)
         DO UPDATE SET is_active = TRUE, area_size = EXCLUDED.area_size,
                       notes = EXCLUDED.notes
         RETURNING id, farm_id, chunk_code, area_size::float8 AS area_size,
                   notes, created_by, is_active, is_disabled AS "isDisabled"`,
        [id, code, areaSize ?? null, normalizedNotes, user.id],
      );
      return result.rows[0];
    },

    toggleChunkStatus: async (_, { chunkId, isDisabled }, context) => {
      const id = positiveId(chunkId, 'Chunk ID');
      requireAuth(context);
      const chunk = await pool.query(
        'SELECT farm_id FROM plots WHERE id = $1',
        [id],
      );
      if (!chunk.rows[0]) {
        throw fail('Chunk was not found.', 'NOT_FOUND');
      }

      requireFarmSupervisorOrOwner(context, chunk.rows[0].farm_id);
      const updated = await pool.query(
        `UPDATE plots
         SET is_disabled = $2
         WHERE id = $1
         RETURNING id, farm_id, chunk_code, area_size::float8 AS area_size,
                   notes, created_by, is_active, is_disabled AS "isDisabled"`,
        [id, isDisabled],
      );
      if (!updated.rows[0]) {
        throw fail('Chunk was not found.', 'NOT_FOUND');
      }
      return updated.rows[0];
    },

    setChunkActive: async (_, { farmId, chunkId, isActive }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const chunk = positiveId(chunkId, 'Chunk ID');
      requireFarmSupervisor(context, id);
      const result = await pool.query(
        'UPDATE plots SET is_active = $3 WHERE farm_id = $1 AND id = $2',
        [id, chunk, isActive],
      );
      if (result.rowCount === 0) {
        throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
