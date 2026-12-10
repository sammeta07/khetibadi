import {
  requireFarmChunkAccess,
  requireFarmSupervisorOrOwner,
} from '../../authorization/guards.js';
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
      const user = requireFarmSupervisorOrOwner(context, id);
      if (!isValidDate(entryDate)) {
        throw fail('Enter a valid entry date.');
      }
      if (chunkIds.length === 0) {
        throw fail('Select at least one chunk.');
      }
      const selectedChunkIds = [...new Set(chunkIds.map((chunkId) => positiveId(chunkId, 'Chunk ID')))];
      requireFarmChunkAccess(context, id, selectedChunkIds);
      const selectedItems = items.map((item) => {
        const fertilizerId = item.fertilizerId == null ? null : positiveId(item.fertilizerId, 'Fertilizer ID');
        const godownItemId = item.godownItemId == null ? null : positiveId(item.godownItemId, 'Godown item ID');
        if ((fertilizerId === null) === (godownItemId === null)) {
          throw fail('Each entry item must identify either a fertilizer or a Godown item.');
        }
        return {
          fertilizerId,
          godownItemId,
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
      if (new Set(selectedItems.map((item) => `${item.fertilizerId ?? 'godown'}:${item.godownItemId ?? ''}`)).size !== selectedItems.length) {
        throw fail('Each inventory item can only be entered once per submission.');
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

        const fertilizerItems = selectedItems.filter((item) => item.fertilizerId !== null);
        const fertilizerIds = fertilizerItems.map((item) => item.fertilizerId);
        const fertilizers = fertilizerIds.length
          ? await client.query(
            `SELECT id, name, default_unit, total_quantity::float8 AS total_quantity
             FROM fertilizers
             WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])
             ORDER BY id
             FOR UPDATE`,
            [id, fertilizerIds],
          )
          : { rows: [], rowCount: 0 };
        if (fertilizers.rowCount !== fertilizerIds.length) {
          throw fail('One or more selected fertilizers do not belong to this farm.');
        }
        const usedStock = fertilizerIds.length
          ? await client.query(
            `SELECT fertilizer_id, COALESCE(SUM(quantity), 0)::float8 AS used_quantity
             FROM daily_fertilizer_entries
             WHERE farm_id = $1 AND fertilizer_id = ANY($2::int[])
             GROUP BY fertilizer_id`,
            [id, fertilizerIds],
          )
          : { rows: [] };
        const usedByFertilizer = new Map(
          usedStock.rows.map((row) => [Number(row.fertilizer_id), Number(row.used_quantity)]),
        );
        const fertilizerById = new Map(
          fertilizers.rows.map((row) => [Number(row.id), row]),
        );
        for (const item of fertilizerItems) {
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
        if (fertilizerItems.length) {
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
              fertilizerItems.map((item) => item.unit),
              fertilizerItems.map((item) => item.quantity),
            ],
          );
        }

        const godownItems = selectedItems.filter((item) => item.godownItemId !== null);
        if (godownItems.length) {
          if (godownItems.some((item) => item.quantity === null)) {
            throw fail('Enter a quantity for every Godown item used.');
          }
          const godownItemIds = godownItems.map((item) => item.godownItemId);
          const inventoryResult = await client.query(
            `SELECT id, name, unit, category, is_returnable AS "isReturnable"
             FROM godown_items
             WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])
             ORDER BY id FOR UPDATE`,
            [id, godownItemIds],
          );
          if (inventoryResult.rowCount !== godownItemIds.length) {
            throw fail('One or more selected Godown items do not belong to this farm.');
          }
          const inventoryById = new Map(inventoryResult.rows.map((item) => [Number(item.id), item]));
          const balancesResult = await client.query(
            `SELECT item_id,
                    COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0)
                    - COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'OUT'), 0)
                    + COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'ADJUSTMENT'), 0)
                           AS available_quantity,
                           COALESCE(
                             SUM(quantity * unit_cost) FILTER (WHERE movement_type = 'IN')
                             / NULLIF(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0), 0
                           ) AS average_unit_cost
             FROM godown_stock_movements
             WHERE farm_id = $1 AND item_id = ANY($2::int[])
             GROUP BY item_id`,
            [id, godownItemIds],
          );
          const balanceById = new Map(
            balancesResult.rows.map((row) => [Number(row.item_id), {
              available: Number(row.available_quantity),
              unitCost: Number(row.average_unit_cost),
            }]),
          );
          for (const item of godownItems) {
            const inventoryItem = inventoryById.get(item.godownItemId);
            if (
              !inventoryItem.isReturnable &&
              !['FERTILIZER', 'FERTILIZER_PESTICIDE', 'FIELD_SUPPLY'].includes(inventoryItem.category)
            ) {
              throw fail(`${inventoryItem.name} is not available for daily field entry.`);
            }
            if (item.unit !== null && item.unit !== inventoryItem.unit) {
              throw fail(`Use ${inventoryItem.unit} for ${inventoryItem.name} so stock is tracked consistently.`);
            }
            item.unit = inventoryItem.unit;
            const balance = balanceById.get(item.godownItemId) ?? { available: 0, unitCost: 0 };
            const remaining = balance.available;
            item.unitCost = balance.unitCost;
            const requested = item.quantity * selectedChunkIds.length;
            if (requested > remaining + 1e-8) {
              throw fail(
                `${inventoryItem.name} has ${remaining} ${inventoryItem.unit} available, but this entry needs ${requested} ${inventoryItem.unit}.`,
                'INSUFFICIENT_GODOWN_STOCK',
              );
            }
          }
          for (const chunkId of selectedChunkIds) {
            for (const item of godownItems) {
              const inserted = await client.query(
                `INSERT INTO daily_fertilizer_entries
                   (farm_id, chunk_id, fertilizer_id, entered_by, entry_date, quantity, unit)
                 VALUES ($1, $2, NULL, $3, $4, $5, $6) RETURNING id`,
                [id, chunkId, user.id, entryDate, item.quantity, item.unit],
              );
              await client.query(
                `INSERT INTO godown_stock_movements
                   (farm_id, item_id, movement_type, quantity, unit_cost, reference_type, reference_id,
                    chunk_id, movement_date, notes)
                 VALUES ($1, $2, 'OUT', $3, $4, 'DAILY_ENTRY', $5, $6, $7, $8)`,
                [
                  id, item.godownItemId, item.quantity, item.unitCost, inserted.rows[0].id,
                  chunkId, entryDate, 'Daily field entry',
                ],
              );
            }
          }
          for (const item of godownItems) {
            const inventoryItem = inventoryById.get(item.godownItemId);
            if (inventoryItem.isReturnable) {
              await client.query(
                `UPDATE godown_items
                 SET issued_quantity = issued_quantity + $3
                 WHERE farm_id = $1 AND id = $2`,
                [id, item.godownItemId, item.quantity * selectedChunkIds.length],
              );
            }
          }
        }
      });
      return true;
    },

    updateDailyFertilizerEntry: async (
      _,
      { farmId, entryId, chunkId, fertilizerId, entryDate, unit },
      context,
    ) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const entry = positiveId(entryId, 'Entry ID');
      const chunk = positiveId(chunkId, 'Chunk ID');
      const fertilizer = fertilizerId == null ? null : positiveId(fertilizerId, 'Fertilizer ID');
      if (!isValidDate(entryDate)) {
        throw fail('Enter a valid entry date.');
      }
      let normalizedUnit = fertilizer === null || unit == null || unit.trim() === ''
        ? null
        : requiredText(normalizeLower(unit), 'Unit', 20);
      await withTransaction(async (client) => {
        const currentEntry = await client.query(
          `SELECT fertilizer_id, quantity, chunk_id
           FROM daily_fertilizer_entries
           WHERE id = $1 AND farm_id = $2
           FOR UPDATE`,
          [entry, id],
        );
        if (!currentEntry.rows[0]) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
        requireFarmChunkAccess(context, id, [chunk, Number(currentEntry.rows[0].chunk_id)]);
        const selectedChunk = await client.query(
          'SELECT id FROM plots WHERE id = $1 AND farm_id = $2',
          [chunk, id],
        );
        if (!selectedChunk.rows[0]) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        const godownMovement = await client.query(
          `SELECT m.id, gi.unit
           FROM godown_stock_movements m
           JOIN godown_items gi ON gi.id = m.item_id AND gi.farm_id = m.farm_id
           WHERE m.farm_id = $1 AND m.reference_type = 'DAILY_ENTRY'
             AND m.reference_id = $2 AND m.movement_type = 'OUT'
           FOR UPDATE OF m`,
          [id, entry],
        );
        if (godownMovement.rows[0]) {
          if (fertilizer !== null) {
            throw fail('A Godown-backed entry cannot be changed to a legacy fertilizer entry.');
          }
          const godownUnit = godownMovement.rows[0].unit;
          if (normalizedUnit !== null && normalizedUnit !== godownUnit) {
            throw fail(`Use ${godownUnit} for this Godown-backed entry so stock is tracked consistently.`);
          }
          normalizedUnit = godownUnit;
        } else if (fertilizer === null) {
          normalizedUnit = 'kg';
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
        if (godownMovement.rows[0]) {
          await client.query(
            `UPDATE godown_stock_movements
             SET chunk_id = $2, movement_date = $3
             WHERE id = $4 AND farm_id = $1`,
            [id, chunk, entryDate, godownMovement.rows[0].id],
          );
        }
      });
      return true;
    },

    deleteDailyFertilizerEntry: async (_, { farmId, entryId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const entry = positiveId(entryId, 'Entry ID');
      await withTransaction(async (client) => {
        const currentEntry = await client.query(
          `SELECT chunk_id
           FROM daily_fertilizer_entries
           WHERE id = $1 AND farm_id = $2
           FOR UPDATE`,
          [entry, id],
        );
        if (!currentEntry.rows[0]) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
        requireFarmChunkAccess(context, id, [Number(currentEntry.rows[0].chunk_id)]);
        const godownMovement = await client.query(
          `SELECT movement.id, movement.item_id, movement.quantity, movement.unit_cost,
                  movement.chunk_id, movement.movement_date,
                  item.is_returnable AS "isReturnable"
           FROM godown_stock_movements movement
           JOIN godown_items item ON item.id = movement.item_id
           WHERE movement.farm_id = $1 AND movement.reference_type = 'DAILY_ENTRY'
             AND movement.reference_id = $2 AND movement.movement_type = 'OUT'
           FOR UPDATE`,
          [id, entry],
        );
        for (const movement of godownMovement.rows) {
          if (movement.isReturnable) {
            const returns = await client.query(
              'SELECT 1 FROM godown_item_returns WHERE farm_id = $1 AND item_id = $2 LIMIT 1',
              [id, movement.item_id],
            );
            if (returns.rowCount > 0) {
              throw fail('Cannot delete this returnable entry after item returns have been recorded.');
            }
            const issued = await client.query(
              `UPDATE godown_items
               SET issued_quantity = issued_quantity - $3
               WHERE farm_id = $1 AND id = $2 AND issued_quantity >= $3
               RETURNING id`,
              [id, movement.item_id, movement.quantity],
            );
            if (!issued.rows[0]) {
              throw fail('Returnable item issued balance is inconsistent; the entry was not deleted.');
            }
          }
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type,
                reference_id, chunk_id, movement_date, notes)
             VALUES ($1, $2, 'ADJUSTMENT', $3, $4, 'DAILY_ENTRY', $5, $6, CURRENT_DATE, $7)`,
            [
              id,
              movement.item_id,
              movement.quantity,
              movement.unit_cost,
              entry,
              movement.chunk_id,
              'Reversal: daily entry deleted',
            ],
          );
        }
        const result = await client.query(
          'DELETE FROM daily_fertilizer_entries WHERE id = $1 AND farm_id = $2',
          [entry, id],
        );
        if (result.rowCount === 0) {
          throw fail('Entry was not found for this farm.', 'NOT_FOUND');
        }
      });
      return true;
    },
  },
};
