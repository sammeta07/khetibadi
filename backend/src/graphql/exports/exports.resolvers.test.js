import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema } from 'graphql';
import { pool } from '../../config/db.js';
import { typeDefs } from '../index.js';
import { exportsResolvers } from './exports.resolvers.js';

const farmId = 24;
const chunkId = 31;
const buyerId = 'c0a80123-4567-489a-8abc-123456789012';
const ownerContext = {
  user: { id: 8 },
  ownedFarmIds: new Set([farmId]),
  supervisorFarmIds: new Set(),
};

function installClient(handler) {
  const originalConnect = pool.connect;
  const calls = [];
  const client = {
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      return handler(sql, values);
    },
    release: () => undefined,
  };
  pool.connect = async () => client;
  return {
    calls,
    restore: () => {
      pool.connect = originalConnect;
    },
  };
}

test('exports schema is included in the executable GraphQL schema', () => {
  assert.doesNotThrow(() => buildSchema(typeDefs));
});

test('dispatchBuyers is farm-authorized and returns the saved directory in recency order', async () => {
  const originalQuery = pool.query;
  const rows = [{
    id: buyerId,
    farm_id: farmId,
    company_name: 'Fresh Exports',
    location: 'Mumbai',
    contact_person: 'Ravi Sharma',
    contact_mobile: '9000000002',
    created_at: '2026-12-06T12:00:00Z',
    updated_at: '2026-12-07T12:00:00Z',
  }];
  let queryValues;
  pool.query = async (sql, values) => {
    queryValues = values;
    assert.match(sql, /FROM dispatch_buyers/);
    assert.match(sql, /ORDER BY updated_at DESC/);
    return { rows };
  };

  try {
    const buyers = await exportsResolvers.Query.dispatchBuyers(
      null,
      { farmId: String(farmId) },
      ownerContext,
    );
    assert.deepEqual(buyers, rows);
    assert.deepEqual(queryValues, [farmId]);
    await assert.rejects(
      exportsResolvers.Query.dispatchBuyers(
        null,
        { farmId: String(farmId) },
        { ...ownerContext, ownedFarmIds: new Set(), supervisorFarmIds: new Set() },
      ),
      /permission/i,
    );
  } finally {
    pool.query = originalQuery;
  }
});

test('createDispatchBuyer upserts buyer details for an authorized farm', async () => {
  const originalQuery = pool.query;
  const buyer = {
    id: buyerId,
    farm_id: farmId,
    company_name: 'Fresh Exports',
    contact_person: 'Ravi Sharma',
    location: 'Mumbai',
    contact_mobile: '9000000002',
    created_at: '2026-12-06T12:00:00Z',
    updated_at: '2026-12-07T12:00:00Z',
  };
  let queryValues;
  let queryText;
  pool.query = async (sql, values) => {
    queryText = sql;
    queryValues = values;
    return { rows: [buyer] };
  };

  try {
    const saved = await exportsResolvers.Mutation.createDispatchBuyer(
      null,
      {
        input: {
          farmId: String(farmId),
          companyName: ' Fresh Exports ',
          contactPerson: ' Ravi Sharma ',
          location: 'Mumbai',
          contactMobile: '9000000002',
        },
      },
      ownerContext,
    );
    assert.deepEqual(saved, buyer);
    assert.match(queryText, /ON CONFLICT/);
    assert.deepEqual(queryValues, [farmId, 'Fresh Exports', 'Ravi Sharma', 'Mumbai', '9000000002']);
  } finally {
    pool.query = originalQuery;
  }
});

test('createHarvestBatch initializes remaining boxes and weight to the packed totals', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('FROM plots')) {
      return { rows: [{ id: chunkId }] };
    }
    if (sql.includes('FROM chunk_plantations')) {
      return { rows: [{ id: 41 }] };
    }
    if (sql.includes('INSERT INTO harvest_batches')) {
      return { rows: [{ id: 51 }] };
    }
    if (sql.includes('FROM harvest_batches hb')) {
      return {
        rows: [{
          id: 51,
          farm_id: farmId,
          chunk_id: chunkId,
          plantation_id: 41,
          crop_name: 'Jaam',
          grade_name: 'Type 1',
          harvest_date: '2026-12-07',
          total_boxes: 15,
          remaining_boxes: 15,
          total_weight_kg: 150.25,
          remaining_weight_kg: 150.25,
          chunk_code: 'C1',
          plantation_name: 'Jaam',
        }],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    const batch = await exportsResolvers.Mutation.createHarvestBatch(
      null,
      {
        input: {
          farmId: String(farmId),
          chunkId: String(chunkId),
          plantationId: '41',
          cropName: 'Jaam',
          gradeName: 'Type 1',
          harvestDate: '2026-12-07',
          totalBoxes: 15,
          totalWeightKg: 150.25,
          notes: null,
        },
      },
      ownerContext,
    );

    assert.equal(batch.remaining_boxes, 15);
    assert.equal(batch.remaining_weight_kg, 150.25);
    const insert = mock.calls.find((call) => call.sql.includes('INSERT INTO harvest_batches'));
    assert.deepEqual(insert.values, [
      farmId, chunkId, 41, 'Jaam', 'Type 1', '2026-12-07', 15, 150.25, null, 8,
    ]);
  } finally {
    mock.restore();
  }
});

test('createExportDispatch atomically saves items and deducts available stock', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('FROM dispatch_buyers')) {
      return {
        rows: [{
          id: buyerId,
          company_name: 'Fresh Exports',
          location: 'Mumbai',
          contact_person: 'Ravi Sharma',
          contact_mobile: null,
        }],
      };
    }
    if (sql.includes('FROM harvest_batches') && sql.includes('FOR UPDATE')) {
      return {
        rows: [{
          id: 51,
          chunk_id: chunkId,
          crop_name: 'Jaam',
          grade_name: 'Type 1',
          remaining_boxes: 15,
          remaining_weight_kg: 150,
        }],
      };
    }
    if (sql.includes('INSERT INTO export_dispatches')) {
      return { rows: [{ id: 61 }] };
    }
    if (sql.includes('INSERT INTO export_dispatch_items')) {
      return { rows: [{ id: 71 }] };
    }
    if (sql.includes('UPDATE harvest_batches')) {
      return { rows: [{ id: 51 }] };
    }
    if (sql.includes('FROM export_dispatches')) {
      return {
        rows: [{
          id: 61,
          farm_id: farmId,
          dispatch_date: '2026-12-07',
          company_name: 'Fresh Exports',
          location: 'Mumbai',
          contact_person: 'Ravi',
          contact_mobile: null,
          total_boxes: 3,
          total_weight_kg: 20,
          total_amount: 210,
          amount_received: 50,
          payment_status: 'PARTIAL',
          notes: null,
          created_by: 8,
          created_at: '2026-12-07T10:00:00Z',
        }],
      };
    }
    if (sql.includes('FROM export_dispatch_items')) {
      return {
        rows: [{
          id: 71,
          dispatch_id: 61,
          harvest_batch_id: 51,
          chunk_id: chunkId,
          crop_name: 'Jaam',
          grade_name: 'Type 1',
          boxes_sold: 3,
          weight_kg: 20,
          rate_per_kg: 10.5,
          line_amount: 210,
          chunk_code: 'C1',
        }],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    const dispatch = await exportsResolvers.Mutation.createExportDispatch(
      null,
      {
        input: {
          farmId: String(farmId),
          buyerId,
          dispatchDate: '2026-12-07',
          amountReceived: 50,
          paymentStatus: 'PARTIAL',
          notes: null,
          items: [{
            harvestBatchId: '51',
            boxesSold: 3,
            weightKg: 20,
            ratePerKg: 10.5,
          }],
        },
      },
      ownerContext,
    );

    assert.equal(dispatch.total_amount, 210);
    assert.equal(dispatch.items[0].line_amount, 210);
    const header = mock.calls.find((call) => call.sql.includes('INSERT INTO export_dispatches'));
    assert.deepEqual(header.values, [
      farmId, buyerId, '2026-12-07', 'Fresh Exports', 'Mumbai', 'Ravi Sharma', null,
      3, 20, 210, 50, 'PARTIAL', null, 8,
    ]);
    const deduction = mock.calls.find((call) => call.sql.includes('UPDATE harvest_batches'));
    assert.deepEqual(deduction.values, [3, 20, 51, farmId]);
    assert.equal(mock.calls.at(-1).sql, 'COMMIT');
  } finally {
    mock.restore();
  }
});

test('createExportDispatch rolls back when the requested stock exceeds the batch balance', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('FROM dispatch_buyers')) {
      return {
        rows: [{
          id: buyerId,
          company_name: 'Fresh Exports',
          location: 'Mumbai',
          contact_person: 'Ravi Sharma',
          contact_mobile: null,
        }],
      };
    }
    if (sql.includes('FROM harvest_batches') && sql.includes('FOR UPDATE')) {
      return {
        rows: [{
          id: 51,
          chunk_id: chunkId,
          crop_name: 'Jaam',
          grade_name: 'Type 1',
          remaining_boxes: 2,
          remaining_weight_kg: 20,
        }],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    await assert.rejects(
      exportsResolvers.Mutation.createExportDispatch(
        null,
        {
          input: {
            farmId: String(farmId),
            buyerId,
            dispatchDate: '2026-12-07',
            amountReceived: 0,
            paymentStatus: 'PENDING',
            items: [{
              harvestBatchId: '51',
              boxesSold: 3,
              weightKg: 10,
              ratePerKg: 10,
            }],
          },
        },
        ownerContext,
      ),
      /Insufficient stock/,
    );

    assert.equal(mock.calls.some((call) => call.sql.includes('INSERT INTO export_dispatches')), false);
    assert.equal(mock.calls.at(-1).sql, 'ROLLBACK');
  } finally {
    mock.restore();
  }
});

test('updateDispatchPayment authorizes by the dispatch farm and validates status against amount', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('FROM export_dispatches') && sql.includes('FOR UPDATE')) {
      return { rows: [{ id: 61, farm_id: farmId, total_amount: 210 }] };
    }
    if (sql.includes('UPDATE export_dispatches')) {
      return { rows: [] };
    }
    if (sql.includes('FROM export_dispatches')) {
      return {
        rows: [{
          id: 61,
          farm_id: farmId,
          dispatch_date: '2026-12-07',
          company_name: 'Fresh Exports',
          location: 'Mumbai',
          contact_person: 'Ravi',
          total_boxes: 3,
          total_weight_kg: 20,
          total_amount: 210,
          amount_received: 210,
          payment_status: 'PAID',
          items: [],
        }],
      };
    }
    if (sql.includes('FROM export_dispatch_items')) {
      return { rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    const dispatch = await exportsResolvers.Mutation.updateDispatchPayment(
      null,
      { dispatchId: '61', amountReceived: 210, paymentStatus: 'PAID' },
      ownerContext,
    );
    assert.equal(dispatch.payment_status, 'PAID');
    const update = mock.calls.find((call) => call.sql.includes('UPDATE export_dispatches'));
    assert.deepEqual(update.values, [61, 210, 'PAID']);
  } finally {
    mock.restore();
  }
});
