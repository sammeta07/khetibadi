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
  const schema = buildSchema(typeDefs);
  assert.ok(schema.getMutationType().getFields().deleteDispatchBuyer);
});

test('exportDispatches scopes items and allocated totals to the selected chunk cycle', async () => {
  const originalQuery = pool.query;
  const fromDate = '2026-12-01';
  const toDate = '2026-12-31';
  const dispatch = {
    id: 12,
    farm_id: farmId,
    buyer_id: null,
    dispatch_date: '2026-12-20',
    company_name: 'Fresh Exports',
    location: 'Mumbai',
    contact_person: 'Ravi Sharma',
    contact_mobile: null,
    total_boxes: 10,
    total_weight_kg: 100,
    total_amount: 300,
    amount_received: 150,
    payment_status: 'PARTIAL',
    notes: null,
    created_by: 8,
    created_at: '2026-12-20T12:00:00Z',
  };
  const item = {
    id: 4,
    dispatch_id: dispatch.id,
    harvest_batch_id: null,
    chunk_id: chunkId,
    crop_name: 'Jaam',
    grade_name: 'Grade A',
    quantity: 3,
    unit: 'box',
    rate_per_unit: 100,
    boxes_sold: 3,
    weight_kg: 30,
    rate_per_kg: null,
    line_amount: 100,
    chunk_code: 'C1',
  };
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (calls.length === 1) {
      return { rows: [{ id: chunkId }] };
    }
    if (calls.length === 2) {
      return { rows: [dispatch] };
    }
    return { rows: [item] };
  };
  try {
    const result = await exportsResolvers.Query.exportDispatches(
      null,
      { farmId: String(farmId), chunkId: String(chunkId), fromDate, toDate },
      ownerContext,
    );
    assert.match(calls[1].sql, /COALESCE\(batch\.harvest_date, dispatch\.dispatch_date\)/);
    assert.deepEqual(calls[1].values, [farmId, chunkId, fromDate, toDate]);
    assert.deepEqual(calls[2].values, [[dispatch.id], chunkId, fromDate, toDate]);
    assert.deepEqual(result[0], {
      ...dispatch,
      company_name: 'Fresh Exports',
      contact_person: 'Ravi Sharma',
      items: [item],
      total_boxes: 3,
      total_weight_kg: 30,
      total_amount: 100,
      amount_received: 50,
      payment_status: 'PARTIAL',
    });
  } finally {
    pool.query = originalQuery;
  }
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

test('groupedAvailableStock aggregates crop-grade stock and chunk breakdowns', async () => {
  const originalQuery = pool.query;
  pool.query = async (sql, values) => {
    assert.match(sql, /remaining_boxes > 0/);
    assert.deepEqual(values, [farmId]);
    return {
      rows: [
        {
          crop_name: 'JAAM',
          grade_name: 'grade a',
          chunk_id: 31,
          chunk_code: 'C1',
          remaining_boxes: 4,
          remaining_weight_kg: 40,
        },
        {
          crop_name: 'jaam',
          grade_name: 'GRADE A',
          chunk_id: 32,
          chunk_code: 'C2',
          remaining_boxes: 6,
          remaining_weight_kg: 65,
        },
      ],
    };
  };
  try {
    const groups = await exportsResolvers.Query.groupedAvailableStock(
      null,
      { farmId: String(farmId) },
      ownerContext,
    );
    assert.deepEqual(groups, [{
      cropName: 'Jaam',
      gradeName: 'Grade A',
      totalRemainingBoxes: 10,
      totalRemainingWeightKg: 105,
      chunkBreakdown: [
        { chunkId: 31, chunkName: 'C1', remainingBoxes: 4, remainingWeightKg: 40 },
        { chunkId: 32, chunkName: 'C2', remainingBoxes: 6, remainingWeightKg: 65 },
      ],
    }]);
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
    assert.deepEqual(queryValues, [farmId, 'fresh exports', 'ravi sharma', 'mumbai', '9000000002']);
  } finally {
    pool.query = originalQuery;
  }
});

test('updateDispatchBuyer normalizes details, enforces farm access, and returns title case', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('SELECT id, farm_id') && sql.includes('FROM dispatch_buyers')) {
      return { rows: [{ id: buyerId, farm_id: farmId }] };
    }
    if (sql.includes('UPDATE dispatch_buyers')) {
      return {
        rows: [{
          id: buyerId,
          farm_id: farmId,
          company_name: 'fresh exports west',
          contact_person: 'ravi sharma',
          location: 'new delhi',
          contact_mobile: '9000000002',
          created_at: '2026-12-06T12:00:00Z',
          updated_at: '2026-12-07T12:00:00Z',
        }],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    const updated = await exportsResolvers.Mutation.updateDispatchBuyer(
      null,
      {
        id: buyerId,
        input: {
          companyName: ' Fresh Exports West ',
          contactPerson: ' Ravi Sharma ',
          location: ' New Delhi ',
          contactMobile: ' 9000000002 ',
        },
      },
      ownerContext,
    );
    assert.equal(updated.company_name, 'Fresh Exports West');
    assert.equal(updated.contact_person, 'Ravi Sharma');
    assert.equal(updated.location, 'New Delhi');
    const update = mock.calls.find((call) => call.sql.includes('UPDATE dispatch_buyers'));
    assert.match(update.sql, /updated_at = NOW\(\)/);
    assert.deepEqual(update.values, [
      buyerId, 'fresh exports west', 'ravi sharma', 'new delhi', '9000000002', farmId,
    ]);

    await assert.rejects(
      exportsResolvers.Mutation.updateDispatchBuyer(
        null,
        { id: buyerId, input: { companyName: 'A', contactPerson: 'B', location: 'C' } },
        { ...ownerContext, ownedFarmIds: new Set(), supervisorFarmIds: new Set() },
      ),
      /permission/i,
    );
  } finally {
    mock.restore();
  }
});

test('updateDispatchBuyer reports farm-scoped unique conflicts clearly', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('SELECT id, farm_id') && sql.includes('FROM dispatch_buyers')) {
      return { rows: [{ id: buyerId, farm_id: farmId }] };
    }
    if (sql.includes('UPDATE dispatch_buyers')) {
      const error = new Error('unique constraint violation');
      error.code = '23505';
      throw error;
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    await assert.rejects(
      exportsResolvers.Mutation.updateDispatchBuyer(
        null,
        {
          id: buyerId,
          input: { companyName: 'Fresh Exports', contactPerson: 'Ravi', location: 'Mumbai' },
        },
        ownerContext,
      ),
      /already exists for this farm/,
    );
  } finally {
    mock.restore();
  }
});

test('deleteDispatchBuyer is farm-authorized and removes the saved buyer', async () => {
  const mock = installClient(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.includes('SELECT id, farm_id') && sql.includes('FROM dispatch_buyers')) {
      return { rows: [{ id: buyerId, farm_id: farmId }] };
    }
    if (sql.includes('DELETE FROM dispatch_buyers')) {
      return { rows: [{ id: buyerId }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    const deleted = await exportsResolvers.Mutation.deleteDispatchBuyer(
      null,
      { id: buyerId },
      ownerContext,
    );
    assert.equal(deleted, true);
    assert.ok(mock.calls.some((call) => call.sql.includes('DELETE FROM dispatch_buyers')));
    await assert.rejects(
      exportsResolvers.Mutation.deleteDispatchBuyer(
        null,
        { id: buyerId },
        { ...ownerContext, ownedFarmIds: new Set(), supervisorFarmIds: new Set() },
      ),
      /permission/i,
    );
  } finally {
    mock.restore();
  }
});

test('createExportDispatch rejects a future dispatch date', async () => {
  await assert.rejects(
    exportsResolvers.Mutation.createExportDispatch(
      null,
      {
        input: {
          farmId: String(farmId),
          buyerId,
          dispatchDate: '2099-12-31',
          amountReceived: 0,
          paymentStatus: 'PENDING',
          items: [{
            cropName: 'Jaam',
            gradeName: 'Type 1',
            quantity: 10,
            unit: 'kg',
            ratePerUnit: 10,
          }],
        },
      },
      ownerContext,
    ),
    /future/,
  );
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
          quantity: 150.25,
          remaining_quantity: 150.25,
          unit: 'kg',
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
    assert.equal(batch.quantity, 150.25);
    assert.equal(batch.unit, 'kg');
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
          remaining_quantity: 150,
          unit: 'kg',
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
          quantity: 20,
          unit: 'kg',
          rate_per_unit: 10.5,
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
            cropName: 'Jaam',
            gradeName: 'Type 1',
            quantity: 20,
            unit: 'kg',
            ratePerUnit: 10.5,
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
      0, 20, 210, 50, 'PARTIAL', null, 8,
    ]);
    const deduction = mock.calls.find((call) => call.sql.includes('UPDATE harvest_batches'));
    assert.deepEqual(deduction.values, [20, 'kg', 51, farmId]);
    assert.equal(mock.calls.at(-1).sql, 'COMMIT');
  } finally {
    mock.restore();
  }
});

test('createExportDispatch allocates matching-unit stock across batches in FIFO order', async () => {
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
      assert.match(sql, /ORDER BY harvest_date ASC, created_at ASC, id ASC/);
      return {
        rows: [
          {
            id: 51,
            chunk_id: 31,
            crop_name: 'Jaam',
            grade_name: 'Grade A',
            remaining_quantity: 50,
            unit: 'Boxes',
          },
          {
            id: 52,
            chunk_id: 32,
            crop_name: 'Jaam',
            grade_name: 'Grade A',
            remaining_quantity: 100,
            unit: 'Boxes',
          },
        ],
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
          buyer_id: buyerId,
          dispatch_date: new Date().toISOString().slice(0, 10),
          company_name: 'Fresh Exports',
          location: 'Mumbai',
          contact_person: 'Ravi Sharma',
          contact_mobile: null,
          total_boxes: 12,
          total_weight_kg: 0,
          total_amount: 120,
          amount_received: 0,
          payment_status: 'PENDING',
          notes: null,
          created_by: 8,
          created_at: '2026-12-07T10:00:00Z',
        }],
      };
    }
    if (sql.includes('FROM export_dispatch_items')) {
      return { rows: [] };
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
          dispatchDate: new Date().toISOString().slice(0, 10),
          amountReceived: 0,
          paymentStatus: 'PENDING',
          items: [{
            cropName: 'jaam',
            gradeName: 'grade a',
            quantity: 12,
            unit: 'Boxes',
            ratePerUnit: 10,
          }],
        },
      },
      ownerContext,
    );
    assert.equal(dispatch.total_boxes, 0);
    const itemInserts = mock.calls.filter((call) => call.sql.includes('INSERT INTO export_dispatch_items'));
    assert.equal(itemInserts.length, 2);
    assert.deepEqual(itemInserts.map((call) => call.values), [
      [61, 51, 31, 'Jaam', 'Grade A', 5, 'Boxes', 10, null, null, null, 50],
      [61, 52, 32, 'Jaam', 'Grade A', 7, 'Boxes', 10, null, null, null, 70],
    ]);
    const deductions = mock.calls.filter((call) => call.sql.includes('UPDATE harvest_batches'));
    assert.deepEqual(deductions.map((call) => call.values), [
      [5, 'Boxes', 51, farmId],
      [7, 'Boxes', 52, farmId],
    ]);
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
          remaining_quantity: 20,
          unit: 'kg',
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
              cropName: 'Jaam',
              gradeName: 'Type 1',
              quantity: 30,
              unit: 'kg',
              ratePerUnit: 10,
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

    const updateCount = mock.calls.filter((call) => call.sql.includes('UPDATE export_dispatches')).length;
    await assert.rejects(
      exportsResolvers.Mutation.updateDispatchPayment(
        null,
        { dispatchId: '61', amountReceived: 211, paymentStatus: 'PAID' },
        ownerContext,
      ),
      /cannot exceed the dispatch total/,
    );
    assert.equal(
      mock.calls.filter((call) => call.sql.includes('UPDATE export_dispatches')).length,
      updateCount,
    );
    assert.equal(mock.calls.at(-1).sql, 'ROLLBACK');
  } finally {
    mock.restore();
  }
});
