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

async function selectedActionCodes(client, actionCodes, { allowEmpty = false } = {}) {
  const activeActions = await client.query(
    `SELECT code
     FROM chunk_actions_master
     WHERE is_active = TRUE
     ORDER BY sort_order, id`,
  );
  const activeCodes = activeActions.rows.map((action) => action.code);
  if (actionCodes == null) {
    if (activeCodes.length === 0) {
      throw fail('No active chunk actions are available.');
    }
    return activeCodes;
  }

  const selectedCodes = [...new Set(actionCodes.map((code) =>
    requiredText(normalizeLower(code).toUpperCase(), 'Chunk action code', 40),
  ))];
  if (selectedCodes.length === 0 && !allowEmpty) {
    throw fail('Select at least one action for each chunk.');
  }
  const unknownCode = selectedCodes.find((code) => !activeCodes.includes(code));
  if (unknownCode) {
    throw fail(`Chunk action ${unknownCode} is not active.`);
  }
  return selectedCodes;
}

async function assignChunkActions(client, chunkIds, actionCodes) {
  if (chunkIds.length === 0) {
    return;
  }
  await client.query(
    `INSERT INTO chunk_actions (chunk_id, action_id)
     SELECT target.chunk_id, action.id
     FROM unnest($1::int[]) AS target(chunk_id)
     JOIN chunk_actions_master action
       ON action.code = ANY($2::text[]) AND action.is_active = TRUE
     ON CONFLICT (chunk_id, action_id) DO NOTHING`,
    [chunkIds, actionCodes],
  );
}

async function loadEffectiveFarmActions(client, farmId) {
  const result = await client.query(
    `SELECT DISTINCT action.id, action.code, action.label,
            action.sort_order AS "sortOrder", action.is_active AS "isActive"
     FROM chunk_actions assigned
     JOIN chunk_actions_master action ON action.id = assigned.action_id
     JOIN plots plot ON plot.id = assigned.chunk_id
     WHERE plot.farm_id = $1 AND action.is_active = TRUE
     ORDER BY action.sort_order, action.id`,
    [farmId],
  );
  return result.rows;
}

async function lockChunkStatus(client, chunkId) {
  const result = await client.query(
    `SELECT plot.farm_id, NOT EXISTS (
       SELECT 1
       FROM chunk_action_entries entry
       WHERE entry.chunk_id = plot.id
     ) AND NOT EXISTS (
       SELECT 1
       FROM chunk_plantations plantation
       WHERE plantation.chunk_id = plot.id
     ) AS "canDisable"
     FROM plots plot
     WHERE plot.id = $1
     FOR UPDATE`,
    [chunkId],
  );
  if (!result.rows[0]) {
    throw fail('Chunk was not found.', 'NOT_FOUND');
  }
  return result.rows[0];
}

function rejectRecordedActionsWhenDisabling(canDisable, isDisabled) {
  if (isDisabled && !canDisable) {
    throw fail('Cannot disable chunk because actions have already been recorded on it.');
  }
}

export const plotsResolvers = {
  Chunk: {
    actions: async (chunk) => {
      if (Array.isArray(chunk.actions)) {
        return chunk.actions;
      }
      const id = positiveId(chunk.id, 'Chunk ID');
      const result = await pool.query(
        `SELECT action.id, action.code, action.label,
                action.sort_order AS "sortOrder", action.is_active AS "isActive"
         FROM chunk_actions assigned
         JOIN chunk_actions_master action ON action.id = assigned.action_id
         WHERE assigned.chunk_id = $1 AND action.is_active = TRUE
         ORDER BY action.sort_order, action.id`,
        [id],
      );
      return result.rows;
    },
  },

  Query: {
    getChunkActions: async (_, __, context) => {
      requireAuth(context);
      const result = await pool.query(
        `SELECT id, code, label, sort_order AS "sortOrder", is_active AS "isActive"
         FROM chunk_actions_master
         WHERE is_active = TRUE
         ORDER BY sort_order, id`,
      );
      return result.rows;
    },
  },

  Mutation: {
    setupFarmMasters: async (_, { farmId, chunkCodes, fertilizers, actionCodes }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisor(context, id);
      const normalizedChunks = [
        ...new Set(chunkCodes.map((code) => requiredText(normalizeLower(code), 'Chunk code', 50))),
      ];

      await withTransaction(async (client) => {
        if (normalizedChunks.length > 0) {
          const codes = await selectedActionCodes(client, actionCodes, { allowEmpty: true });
          const existingChunks = await client.query(
            `SELECT chunk_code
             FROM plots
             WHERE farm_id = $1 AND LOWER(chunk_code) = ANY($2::text[])`,
            [id, normalizedChunks],
          );
          if (existingChunks.rows.length > 0) {
            const chunkCode = existingChunks.rows[0].chunk_code;
            throw fail(`Chunk ${chunkCode.charAt(0).toUpperCase()}${chunkCode.slice(1).toLowerCase()} already added.`);
          }

          const insertedChunks = await client.query(
            `INSERT INTO plots (farm_id, chunk_code, created_by, is_disabled)
             SELECT $1, input.chunk_code, $3, TRUE
             FROM unnest($2::text[]) AS input(chunk_code)
             ON CONFLICT (farm_id, chunk_code) DO NOTHING
             RETURNING id, chunk_code`,
            [id, normalizedChunks, user.id],
          );
          const insertedCodes = new Set(
            insertedChunks.rows.map((chunk) => chunk.chunk_code.toLowerCase()),
          );
          const duplicateCode = normalizedChunks.find((code) => !insertedCodes.has(code));
          if (duplicateCode) {
            throw fail(`Chunk ${duplicateCode.charAt(0).toUpperCase()}${duplicateCode.slice(1).toLowerCase()} already added.`);
          }
          await assignChunkActions(
            client,
            insertedChunks.rows.map((chunk) => chunk.id),
            codes,
          );
        }
        await insertFarmFertilizers(client, id, fertilizers);
      });
      return true;
    },

    addChunk: async (_, { farmId, chunkCode, areaSize, notes, actionCodes }, context) => {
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
      return withTransaction(async (client) => {
        const codes = await selectedActionCodes(client, actionCodes);
        const result = await client.query(
          `INSERT INTO plots (farm_id, chunk_code, area_size, notes, created_by, is_disabled)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           ON CONFLICT (farm_id, chunk_code)
           DO UPDATE SET is_active = TRUE, area_size = EXCLUDED.area_size,
                         notes = EXCLUDED.notes
           RETURNING id, farm_id, chunk_code, area_size::float8 AS area_size,
                      notes, created_by, is_active, is_disabled AS "isDisabled",
                      TRUE AS "canDisable"`,
          [id, code, areaSize ?? null, normalizedNotes, user.id],
        );
        const chunk = result.rows[0];
        await client.query('DELETE FROM chunk_actions WHERE chunk_id = $1', [chunk.id]);
        await assignChunkActions(client, [chunk.id], codes);
        const assignedActions = await client.query(
          `SELECT action.id, action.code, action.label,
                  action.sort_order AS "sortOrder", action.is_active AS "isActive"
           FROM chunk_actions assigned
           JOIN chunk_actions_master action ON action.id = assigned.action_id
           WHERE assigned.chunk_id = $1 AND action.is_active = TRUE
           ORDER BY action.sort_order, action.id`,
          [chunk.id],
        );
        return { ...chunk, actions: assignedActions.rows };
      });
    },

    syncFarmChunkActions: async (_, { farmId, actionCodes }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      return withTransaction(async (client) => {
        const selectedCodes = await selectedActionCodes(client, actionCodes, {
          allowEmpty: true,
        });
        const farmChunks = await client.query(
          `SELECT id, is_active, is_disabled
           FROM plots
           WHERE farm_id = $1
           ORDER BY id
           FOR UPDATE`,
          [id],
        );
        const activeActions = await client.query(
          `SELECT id, code,
                  CASE
                    WHEN code = 'PLANTATION' THEN (
                      SELECT COUNT(*)::int
                      FROM chunk_plantations plantation
                      WHERE plantation.farm_id = $1
                    )
                    ELSE (
                      SELECT COUNT(*)::int
                      FROM chunk_action_entries entry
                      WHERE entry.farm_id = $1 AND entry.action_code = chunk_actions_master.code
                    )
                  END AS "recordedEntryCount"
           FROM chunk_actions_master
           WHERE is_active = TRUE`,
          [id],
        );
        const lockedCodes = activeActions.rows
          .filter((action) => Number(action.recordedEntryCount) > 0)
          .map((action) => action.code);
        const removedRecordedCodes = lockedCodes.filter((code) => !selectedCodes.includes(code));
        if (removedRecordedCodes.length > 0) {
          throw fail(
            `Cannot remove actions with recorded entries: ${removedRecordedCodes.join(', ')}.`,
          );
        }
        const unselectedCodes = activeActions.rows
          .map((action) => action.code)
          .filter((code) => !selectedCodes.includes(code));

        await client.query(
          `DELETE FROM chunk_actions assigned
           USING plots plot, chunk_actions_master action
           WHERE assigned.chunk_id = plot.id
             AND assigned.action_id = action.id
             AND plot.farm_id = $1
             AND action.code = ANY($2::text[])
             AND NOT EXISTS (
               SELECT 1
               FROM chunk_action_entries entry
               WHERE entry.chunk_id = assigned.chunk_id
                 AND entry.action_code = action.code
             )
             AND NOT (
               action.code = 'PLANTATION'
               AND EXISTS (
                 SELECT 1
                 FROM chunk_plantations plantation
                 WHERE plantation.chunk_id = assigned.chunk_id
               )
             )`,
          [id, unselectedCodes],
        );

        await assignChunkActions(
          client,
          farmChunks.rows
            .filter((chunk) => chunk.is_active && !chunk.is_disabled)
            .map((chunk) => chunk.id),
          selectedCodes,
        );
        return loadEffectiveFarmActions(client, id);
      });
    },

    toggleChunkStatus: async (_, { chunkId, isDisabled }, context) => {
      const id = positiveId(chunkId, 'Chunk ID');
      requireAuth(context);
      return withTransaction(async (client) => {
        const chunk = await lockChunkStatus(client, id);
        requireFarmSupervisorOrOwner(context, chunk.farm_id);
        rejectRecordedActionsWhenDisabling(chunk.canDisable, isDisabled);
        const updated = await client.query(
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
        return { ...updated.rows[0], canDisable: chunk.canDisable };
      });
    },

    setChunkActive: async (_, { farmId, chunkId, isActive }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const chunk = positiveId(chunkId, 'Chunk ID');
      requireFarmSupervisor(context, id);
      return withTransaction(async (client) => {
        const lockedChunk = await lockChunkStatus(client, chunk);
        if (lockedChunk.farm_id !== id) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        rejectRecordedActionsWhenDisabling(lockedChunk.canDisable, !isActive);
        const result = await client.query(
          'UPDATE plots SET is_active = $3 WHERE farm_id = $1 AND id = $2',
          [id, chunk, isActive],
        );
        if (result.rowCount === 0) {
          throw fail('Chunk was not found for this farm.', 'NOT_FOUND');
        }
        return true;
      });
    },
  },
};
