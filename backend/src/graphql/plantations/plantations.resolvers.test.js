import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema, parse, validate } from 'graphql';
import { pool } from '../../config/db.js';
import { typeDefs } from '../index.js';
import { plantationResolvers } from './plantations.resolvers.js';

test('ChunkPlantation exposes material fields in both naming conventions', () => {
  const schema = buildSchema(typeDefs);
  const errors = validate(schema, parse(`
    {
      getChunkPlantations(farmId: "1") {
        material_item_id
        material_quantity
        material_cost
        materialItemId
        materialQuantity
        materialCost
      }
    }
  `));

  assert.deepEqual(errors, []);
  assert.equal(plantationResolvers.ChunkPlantation.material_item_id({}), null);
  assert.equal(plantationResolvers.ChunkPlantation.material_quantity({}), null);
  assert.equal(plantationResolvers.ChunkPlantation.material_cost({}), null);
  assert.equal(
    plantationResolvers.ChunkPlantation.materialItemId({ material_item_id: 4 }),
    4,
  );
  assert.equal(
    plantationResolvers.ChunkPlantation.materialQuantity({
      material_item_id: 4,
      material_quantity: 2.5,
    }),
    2.5,
  );
});

test('addChunkPlantation accepts box as an expected yield unit', async () => {
  const farmId = 24;
  const chunkId = 31;
  const plantationId = 48;
  const calls = [];
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return {
      rows: [{
        id: plantationId,
        chunk_id: chunkId,
        farm_id: farmId,
        plant_name: 'mango',
        output_name: 'Mango',
        plant_category: null,
        plant_count: 2,
        expected_yield_type: 'FRUIT',
        expected_yield_qty: 5,
        expected_yield_unit: 'box',
        planted_date: null,
        created_by: 9,
        chunk_code: 'C1',
      }],
    };
  };
  pool.connect = async () => ({
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT id FROM plots')) return { rows: [{ id: chunkId }] };
      if (sql.startsWith('SELECT id, name, unit FROM godown_items')) {
        return { rows: [{ id: 58, name: 'Mango', unit: 'pieces' }] };
      }
      if (sql.startsWith('SELECT COALESCE(SUM(quantity)')) {
        return { rows: [{ available: 10, average_cost: 2 }] };
      }
      if (sql.startsWith('INSERT INTO chunk_plantations')) return { rows: [{ id: plantationId }] };
      return { rows: [] };
    },
    release() {},
  });

  try {
    const plantation = await plantationResolvers.Mutation.addChunkPlantation(
      null,
      {
        farmId: String(farmId),
        input: {
          chunkId: String(chunkId),
          plantName: 'Mango',
          outputName: 'Mango',
          plantCategory: null,
          plantCount: 7,
          expectedYieldType: 'FRUIT',
          expectedYieldQty: 5,
          expectedYieldUnit: 'Box',
          plantedDate: null,
          materialItemId: '58',
          materialQuantity: 2,
        },
      },
      {
        user: { id: 9 },
        ownedFarmIds: new Set(),
        supervisorFarmIds: new Set([farmId]),
      },
    );

    assert.equal(plantation.expected_yield_unit, 'box');
    assert.equal(plantation.output_name, 'Mango');
    const insert = calls.find(({ sql }) => sql.startsWith('INSERT INTO chunk_plantations'));
    assert.equal(insert.values[8], 'box');
    assert.equal(insert.values[5], 2);
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  }
});

test('addChunkPlantation rejects a conflicting output type or unit for the same output name and chunk', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT id FROM plots')) return { rows: [{ id: 31 }] };
      if (sql.includes('FROM chunk_plantations')) {
        return { rows: [{ expected_yield_type: 'FRUIT', expected_yield_unit: 'pieces' }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    await assert.rejects(
      plantationResolvers.Mutation.addChunkPlantation(
        null,
        {
          farmId: '24',
          input: {
            chunkId: '31',
            plantName: 'Banana Sapling',
            outputName: ' Thai Pink Guava ',
            plantCategory: 'TREE',
            plantCount: 2,
            expectedYieldType: 'FRUIT',
            expectedYieldQty: 5,
            expectedYieldUnit: 'kg',
            plantedDate: null,
            materialItemId: '58',
            materialQuantity: 1,
          },
        },
        {
          user: { id: 9 },
          ownedFarmIds: new Set(),
          supervisorFarmIds: new Set([24]),
        },
      ),
      /Output type and unit are locked to match earlier plantations for this output in this chunk/,
    );
    const outputLockQuery = calls.find(({ sql }) => sql.includes('FROM chunk_plantations'));
    assert.match(outputLockQuery.sql, /LOWER\(BTRIM\(output_name\)\)/);
    assert.equal(outputLockQuery.values[2], 'Thai Pink Guava');
  } finally {
    pool.connect = originalConnect;
  }
});

test('addChunkPlantation requires planting material from Godown stock', async () => {
  await assert.rejects(
    plantationResolvers.Mutation.addChunkPlantation(
      null,
      {
        farmId: '24',
        input: {
          chunkId: '31',
          plantName: 'Mango',
          outputName: 'Mango',
          plantCategory: 'TREE',
          plantCount: 2,
          expectedYieldType: 'FRUIT',
          expectedYieldQty: 5,
          expectedYieldUnit: 'kg',
          plantedDate: null,
        },
      },
      {
        user: { id: 9 },
        ownedFarmIds: new Set(),
        supervisorFarmIds: new Set([24]),
      },
    ),
    /Planting material must be selected from available Godown stock/,
  );
});

test('addChunkPlantation uses whole Godown quantities as plant counts', async () => {
  await assert.rejects(
    plantationResolvers.Mutation.addChunkPlantation(
      null,
      {
        farmId: '24',
        input: {
          chunkId: '31',
          plantName: 'Mango',
          outputName: 'Mango',
          plantCategory: null,
          plantCount: 1,
          expectedYieldType: 'FRUIT',
          expectedYieldQty: 5,
          expectedYieldUnit: 'kg',
          plantedDate: null,
          materialItemId: '58',
          materialQuantity: 1.5,
        },
      },
      {
        user: { id: 9 },
        ownedFarmIds: new Set(),
        supervisorFarmIds: new Set([24]),
      },
    ),
    /Planting quantity must be a whole number because it also sets the plant count/,
  );
});

test('addChunkPlantation requires the planted name to match the selected Godown item', async () => {
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql) {
      if (sql.startsWith('SELECT id FROM plots')) return { rows: [{ id: 31 }] };
      if (sql.startsWith('SELECT id, name, unit FROM godown_items')) {
        return { rows: [{ id: 58, name: 'Papaya', unit: 'seeds' }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    await assert.rejects(
      plantationResolvers.Mutation.addChunkPlantation(
        null,
        {
          farmId: '24',
          input: {
            chunkId: '31',
            plantName: 'Mango',
            outputName: 'Mango',
            plantCategory: 'TREE',
            plantCount: 2,
            expectedYieldType: 'FRUIT',
            expectedYieldQty: 5,
            expectedYieldUnit: 'kg',
            plantedDate: null,
            materialItemId: '58',
            materialQuantity: 1,
          },
        },
        {
          user: { id: 9 },
          ownedFarmIds: new Set(),
          supervisorFarmIds: new Set([24]),
        },
      ),
      /Plant name must match the selected item in Godown/,
    );
  } finally {
    pool.connect = originalConnect;
  }
});

test('addChunkPlantation rejects material quantity when Godown has no stock', async () => {
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql) {
      if (sql.startsWith('SELECT id FROM plots')) return { rows: [{ id: 31 }] };
      if (sql.startsWith('SELECT id, name, unit FROM godown_items')) {
        return { rows: [{ id: 58, name: 'Mango', unit: 'pieces' }] };
      }
      if (sql.startsWith('SELECT COALESCE(SUM(quantity)')) {
        return { rows: [{ available: 0, average_cost: 0 }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    await assert.rejects(
      plantationResolvers.Mutation.addChunkPlantation(
        null,
        {
          farmId: '24',
          input: {
            chunkId: '31',
            plantName: 'Mango',
            outputName: 'Mango',
            plantCategory: 'TREE',
            plantCount: 2,
            expectedYieldType: 'FRUIT',
            expectedYieldQty: 5,
            expectedYieldUnit: 'kg',
            plantedDate: null,
            materialItemId: '58',
            materialQuantity: 1,
          },
        },
        {
          user: { id: 9 },
          ownedFarmIds: new Set(),
          supervisorFarmIds: new Set([24]),
        },
      ),
      /Mango has 0 pieces available/,
    );
  } finally {
    pool.connect = originalConnect;
  }
});
