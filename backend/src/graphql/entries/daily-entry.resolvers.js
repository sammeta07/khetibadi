import { requireFarmSupervisor } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';

export const dailyEntryResolvers = {
  Mutation: {
    saveDailyFertilizerEntries: async (
      _,
      { farmId, entryDate, chunkIds, items },
      context,
    ) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisor(context, id);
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
          unit: item.unit == null || item.unit.trim() === ''
            ? null
            : requiredText(normalizeLower(item.unit), 'Unit', 20),
          quantity: item.quantity == null ? null : Number(item.quantity),
        };
      });
      if (selectedItems.some(({ quantity }) =>
        quantity !== null &&
        (
          !Number.isFinite(quantity) ||
          quantity < 0.01 ||
          quantity > 99999999.99 ||
          Math.abs(quantity * 100 - Math.round(quantity * 100)) > 1e-8
        )
      )) {
        throw fail('Fertilizer quantity must be greater than zero with at most two decimal places.');
      }
      if (new Set(selectedItems.map((item) => item.fertilizerId)).size !== selectedItems.length) {
        throw fail('Each fertilizer can only be entered once per submission.');
      }
      await withTransaction(async (client) => {
        const chunks = await client.query(
          `SELECT id FROM plots
           WHERE farm_id = $1 AND is_active = TRUE AND is_disabled = FALSE
             AND id = ANY($2::int[])`,
          [id, selectedChunkIds],
        );
        if (chunks.rowCount !== selectedChunkIds.length) {
          throw fail('One or more selected chunks are unavailable or disabled for this farm.');
        }

        if (selectedItems.length === 0) {
          await client.query(
            `INSERT INTO daily_fertilizer_entries
               (farm_id, chunk_id, fertilizer_id, entered_by, entry_date, unit)
             SELECT $1, selected.chunk_id, NULL, $2, $3, 'kg'
             FROM unnest($4::int[]) AS selected(chunk_id)`,
            [id, user.id, entryDate, selectedChunkIds],
          );
          return;
        }

        const fertilizerIds = selectedItems.map((item) => item.fertilizerId);
        const fertilizers = await client.query(
          `SELECT id, name, default_unit, total_quantity::float8 AS total_quantity
           FROM fertilizers
           WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])
           ORDER BY id
           FOR UPDATE`,
          [id, fertilizerIds],
        );
        if (fertilizers.rowCount !== fertilizerIds.length) {
          throw fail('One or more selected fertilizers do not belong to this farm.');
        }
        const usedStock = await client.query(
          `SELECT fertilizer_id, COALESCE(SUM(quantity), 0)::float8 AS used_quantity
           FROM daily_fertilizer_entries
           WHERE farm_id = $1 AND fertilizer_id = ANY($2::int[])
           GROUP BY fertilizer_id`,
          [id, fertilizerIds],
        );
        const usedByFertilizer = new Map(
          usedStock.rows.map((row) => [Number(row.fertilizer_id), Number(row.used_quantity)]),
        );
        const fertilizerById = new Map(
          fertilizers.rows.map((row) => [Number(row.id), row]),
        );
        for (const item of selectedItems) {
          const fertilizer = fertilizerById.get(item.fertilizerId);
          if (item.unit !== null && item.unit !== fertilizer.default_unit) {
            throw fail(`Use ${fertilizer.default_unit} for ${fertilizer.name} so stock is tracked consistently.`);
          }
          item.unit = fertilizer.default_unit;
          if (item.quantity == null) {
            continue;
          }
          const totalQuantity = Number(fertilizer.total_quantity);
          if (totalQuantity <= 0) {
            continue;
          }
          const usedQuantity = usedByFertilizer.get(item.fertilizerId) ?? 0;
          const requestedQuantity = item.quantity * selectedChunkIds.length;
          const remainingQuantity = Math.max(0, totalQuantity - usedQuantity);
          if (requestedQuantity > remainingQuantity + 1e-8) {
            throw fail(
              `${fertilizer.name} has ${remainingQuantity} ${fertilizer.default_unit} remaining, but this entry needs ${requestedQuantity} ${fertilizer.default_unit}. Restock or reduce the quantity.`,
              'INSUFFICIENT_FERTILIZER_STOCK',
            );
          }
        }
        await client.query(
          `INSERT INTO daily_fertilizer_entries
             (farm_id, chunk_id, fertilizer_id, entered_by, entry_date, quantity, unit)
           SELECT $1, chunk.chunk_id, fertilizer.fertilizer_id, $2, $3,
                  fertilizer.quantity, fertilizer.unit
           FROM unnest($4::int[]) AS chunk(chunk_id)
           CROSS JOIN unnest($5::int[], $6::text[], $7::numeric[])
             AS fertilizer(fertilizer_id, unit, quantity)`,
          [
            id,
            user.id,
            entryDate,
            selectedChunkIds,
            fertilizerIds,
            selectedItems.map((item) => item.unit),
            selectedItems.map((item) => item.quantity),
          ],
        );
      });
      return true;
    },

    updateDailyFertilizerEntry: async (
      _,
      { farmId, entryId, chunkId, fertilizerId, entryDate, unit },
      context,
    ) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisor(context, id);
      const entry = positiveId(entryId, 'Entry ID');
      const chunk = positiveId(chunkId, 'Chunk ID');
      const fertilizer = fertilizerId == null ? null : positiveId(fertilizerId, 'Fertilizer ID');
      if (!isValidDate(entryDate)) {
        throw fail('Enter a valid entry date.');
      }
      let normalizedUnit = fertilizer === null
        ? 'kg'
        : unit == null || unit.trim() === ''
          ? null
          : requiredText(normalizeLower(unit), 'Unit', 20);
      await withTransaction(async (client) => {
        const currentEntry = await client.query(
          `SELECT fertilizer_id, quantity
           FROM daily_fertilizer_entries
           WHERE id = $1 AND farm_id = $2
           FOR UPDATE`,
          [entry, id],
        );
        if (!currentEntry.rows[0]) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
        const selectedChunk = await client.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [chunk, id],
        );
        if (!selectedChunk.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        if (fertilizer !== null) {
          const selectedFertilizer = await client.query(
            `SELECT id, name, default_unit, total_quantity::float8 AS total_quantity
             FROM fertilizers WHERE id = $1 AND farm_id = $2
             FOR UPDATE`,
            [fertilizer, id],
          );
          const fertilizerRecord = selectedFertilizer.rows[0];
          if (!fertilizerRecord) {
            throw fail('Fertilizer was not found for this farm.', 'NOT_FOUND');
          }
          if (normalizedUnit !== null && normalizedUnit !== fertilizerRecord.default_unit) {
            throw fail(`Use ${fertilizerRecord.default_unit} for ${fertilizerRecord.name} so stock is tracked consistently.`);
          }
          normalizedUnit = fertilizerRecord.default_unit;
          const currentFertilizerId = Number(currentEntry.rows[0].fertilizer_id);
          const currentQuantity = currentEntry.rows[0].quantity == null
            ? 0
            : Number(currentEntry.rows[0].quantity);
          const totalQuantity = Number(fertilizerRecord.total_quantity);
          if (
            currentFertilizerId !== fertilizer &&
            currentQuantity > 0 &&
            totalQuantity > 0
          ) {
            const used = await client.query(
              `SELECT COALESCE(SUM(quantity), 0)::float8 AS used_quantity
               FROM daily_fertilizer_entries
               WHERE farm_id = $1 AND fertilizer_id = $2`,
              [id, fertilizer],
            );
            const remainingQuantity = Math.max(
              0,
              totalQuantity - Number(used.rows[0]?.used_quantity ?? 0),
            );
            if (currentQuantity > remainingQuantity + 1e-8) {
              throw fail(
                `${fertilizerRecord.name} has ${remainingQuantity} ${fertilizerRecord.default_unit} remaining, but this entry needs ${currentQuantity} ${fertilizerRecord.default_unit}. Restock or reduce the quantity.`,
                'INSUFFICIENT_FERTILIZER_STOCK',
              );
            }
          }
        }
        const updated = await client.query(
          `UPDATE daily_fertilizer_entries
           SET chunk_id = $3, fertilizer_id = $4, entry_date = $5,
               unit = $6
           WHERE id = $1 AND farm_id = $2`,
          [entry, id, chunk, fertilizer, entryDate, normalizedUnit],
        );
        if (updated.rowCount === 0) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
      });
      return true;
    },

    deleteDailyFertilizerEntry: async (_, { farmId, entryId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisor(context, id);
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
