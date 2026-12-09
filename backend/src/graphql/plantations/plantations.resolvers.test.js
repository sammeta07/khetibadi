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
        plant_category: 'TREE',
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
          plantCategory: 'TREE',
          plantCount: 2,
          expectedYieldType: 'FRUIT',
          expectedYieldQty: 5,
          expectedYieldUnit: 'Box',
          plantedDate: null,
        },
      },
      {
        user: { id: 9 },
        ownedFarmIds: new Set(),
        supervisorFarmIds: new Set([farmId]),
      },
    );

    assert.equal(plantation.expected_yield_unit, 'box');
    const insert = calls.find(({ sql }) => sql.startsWith('INSERT INTO chunk_plantations'));
    assert.equal(insert.values[7], 'box');
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  }
});
