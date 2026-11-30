import { requireFarmLeader } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';

function validatedQuantity(value) {
  const quantity = Number(value);
  if (
    !Number.isFinite(quantity) ||
    quantity < 0 ||
    quantity > 99999999.99 ||
    Math.abs(quantity * 100 - Math.round(quantity * 100)) > 1e-8
  ) {
    throw fail('Fertilizer quantity must be non-negative with at most two decimal places.');
  }
  return quantity;
}

export const dailyEntryResolvers = {
  Mutation: {
    saveDailyFertilizerEntries: async (
      _,
      { farmId, entryDate, chunkIds, items },
      context,
    ) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmLeader(context, id);
      if (!isValidDate(entryDate)) {
        throw fail('Enter a valid entry date.');
      }
      if (chunkIds.length === 0) {
        throw fail('Select at least one chunk.');
      }
      const selectedChunkIds = [...new Set(chunkIds.map((chunkId) => positiveId(chunkId, 'Chunk ID')))];
      const selectedItems = items.map((item) => {
        const fertilizerId = positiveId(item.fertilizerId, 'Fertilizer ID');
        return {
          fertilizerId,
          quantity: validatedQuantity(item.quantity),
          unit: item.unit == null || item.unit.trim() === ''
            ? 'kg'
            : requiredText(normalizeLower(item.unit), 'Unit', 20),
        };
      });
      if (new Set(selectedItems.map((item) => item.fertilizerId)).size !== selectedItems.length) {
        throw fail('Each fertilizer can only be entered once per submission.');
      }
      await withTransaction(async (client) => {
        const chunks = await client.query(
          'SELECT id FROM plots WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])',
          [id, selectedChunkIds],
        );
        if (chunks.rowCount !== selectedChunkIds.length) {
          throw fail('One or more selected chunks do not belong to this farm.');
        }

        if (selectedItems.length === 0) {
          await client.query(
            `INSERT INTO daily_fertilizer_entries
               (farm_id, chunk_id, fertilizer_id, entered_by, entry_date, quantity, unit)
             SELECT $1, selected.chunk_id, NULL, $2, $3, 0, 'kg'
             FROM unnest($4::int[]) AS selected(chunk_id)`,
            [id, user.id, entryDate, selectedChunkIds],
          );
          return;
        }

        const fertilizerIds = selectedItems.map((item) => item.fertilizerId);
        const fertilizers = await client.query(
          'SELECT id FROM fertilizers WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])',
          [id, fertilizerIds],
        );
        if (fertilizers.rowCount !== fertilizerIds.length) {
          throw fail('One or more selected fertilizers do not belong to this farm.');
        }
        await client.query(
          `INSERT INTO daily_fertilizer_entries
             (farm_id, chunk_id, fertilizer_id, entered_by, entry_date, quantity, unit)
           SELECT $1, chunk.chunk_id, fertilizer.fertilizer_id, $2, $3,
                  fertilizer.quantity, fertilizer.unit
           FROM unnest($4::int[]) AS chunk(chunk_id)
           CROSS JOIN unnest($5::int[], $6::numeric[], $7::text[])
             AS fertilizer(fertilizer_id, quantity, unit)`,
          [
            id,
            user.id,
            entryDate,
            selectedChunkIds,
            fertilizerIds,
            selectedItems.map((item) => item.quantity),
            selectedItems.map((item) => item.unit),
          ],
        );
      });
      return true;
    },

    updateDailyFertilizerEntry: async (
      _,
      { farmId, entryId, chunkId, fertilizerId, entryDate, quantity, unit },
      context,
    ) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmLeader(context, id);
      const entry = positiveId(entryId, 'Entry ID');
      const chunk = positiveId(chunkId, 'Chunk ID');
      const fertilizer = fertilizerId == null ? null : positiveId(fertilizerId, 'Fertilizer ID');
      const amount = validatedQuantity(quantity);
      if (!isValidDate(entryDate)) {
        throw fail('Enter a valid entry date.');
      }
      if (fertilizer === null && amount !== 0) {
        throw fail('A no-fertilizer entry must have a quantity of zero.');
      }
      const normalizedUnit = fertilizer === null
        ? 'kg'
        : unit == null || unit.trim() === ''
          ? 'kg'
          : requiredText(normalizeLower(unit), 'Unit', 20);
      await withTransaction(async (client) => {
        const selectedChunk = await client.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [chunk, id],
        );
        if (!selectedChunk.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        if (fertilizer !== null) {
          const selectedFertilizer = await client.query(
            'SELECT id FROM fertilizers WHERE id = $1 AND farm_id = $2',
            [fertilizer, id],
          );
          if (!selectedFertilizer.rows[0]) {
            throw fail('Fertilizer was not found for this farm.', 'NOT_FOUND');
          }
        }
        const updated = await client.query(
          `UPDATE daily_fertilizer_entries
           SET chunk_id = $3, fertilizer_id = $4, entry_date = $5,
               quantity = $6, unit = $7
           WHERE id = $1 AND farm_id = $2`,
          [entry, id, chunk, fertilizer, entryDate, amount, normalizedUnit],
        );
        if (updated.rowCount === 0) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
      });
      return true;
    },

    deleteDailyFertilizerEntry: async (_, { farmId, entryId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmLeader(context, id);
      const entry = positiveId(entryId, 'Entry ID');
      const result = await pool.query(
        'DELETE FROM daily_fertilizer_entries WHERE id = $1 AND farm_id = $2',
        [entry, id],
      );
      if (result.rowCount === 0) {
        throw fail('Entry was not found for this farm.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
