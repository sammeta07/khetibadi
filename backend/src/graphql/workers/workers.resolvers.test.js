import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema } from 'graphql';
import { pool } from '../../config/db.js';
import { typeDefs } from '../index.js';
import { workersResolvers } from './workers.resolvers.js';

const farmId = 24;
const workerId = 'c0a80123-4567-489a-8abc-123456789012';
const ownerContext = {
  user: { id: 8 },
  ownedFarmIds: new Set([farmId]),
  supervisorFarmIds: new Set(),
};
const supervisorContext = {
  user: { id: 9 },
  ownedFarmIds: new Set(),
  supervisorFarmIds: new Set([farmId]),
};

test('worker schema is included in the executable GraphQL schema', () => {
  assert.doesNotThrow(() => buildSchema(typeDefs));
});

test('farmWorkers allows owners and supervisors and scopes the query to their farm', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return { rows: [{ id: workerId, farmId }] };
  };

  try {
    await workersResolvers.Query.farmWorkers(
      null,
      { farmId: String(farmId) },
      ownerContext,
    );
    await workersResolvers.Query.farmWorkers(
      null,
      { farmId: String(farmId) },
      supervisorContext,
    );
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].values, [farmId]);
    assert.match(calls[0].sql, /WHERE farm_id = \$1::integer/);
    await assert.rejects(
      workersResolvers.Query.farmWorkers(
        null,
        { farmId: String(farmId) },
        { user: { id: 10 }, ownedFarmIds: new Set(), supervisorFarmIds: new Set() },
      ),
      (error) => error.extensions.code === 'FORBIDDEN',
    );
    assert.equal(calls.length, 2);
  } finally {
    pool.query = originalQuery;
  }
});

test('upsertFarmWorker defaults the payment cycle and normalizes optional mobile contact', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return {
      rows: [{
        id: workerId,
        farmId,
        name: 'Shyam Lala',
        mobile: '+919876543210',
        roleTag: null,
        paymentCycle: 'WEEKLY',
        dailyWage: 350,
        isActive: true,
        createdAt: '2026-12-07T10:00:00Z',
      }],
    };
  };

  try {
    const worker = await workersResolvers.Mutation.upsertFarmWorker(
      null,
      {
        farmId: String(farmId),
        input: {
          name: '  Shyam   Lala ',
          mobile: '98765 43210',
          roleTag: null,
          dailyWage: 350,
        },
      },
      supervisorContext,
    );
    assert.equal(worker.paymentCycle, 'WEEKLY');
    assert.deepEqual(call.values, [farmId, 'Shyam Lala', '+919876543210', null, 'WEEKLY', 350]);
    assert.match(call.sql, /\$1::integer/);
    assert.match(call.sql, /\$2::varchar\(100\)/);
    assert.match(call.sql, /\$3::varchar\(20\)/);
    assert.match(call.sql, /\$4::varchar\(20\)/);
    assert.match(call.sql, /\$5::varchar\(10\)/);
    assert.match(call.sql, /\$6::numeric\(10, 2\)/);
  } finally {
    pool.query = originalQuery;
  }
});

test('upsertFarmWorker explicitly casts every parameter when updating a worker', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [{ id: workerId, farmId, name: 'Updated Worker' }] };
  };

  try {
    await workersResolvers.Mutation.upsertFarmWorker(
      null,
      {
        farmId: String(farmId),
        input: {
          id: workerId,
          name: 'Updated Worker',
          mobile: null,
          roleTag: null,
          paymentCycle: 'MONTHLY',
          dailyWage: 400,
        },
      },
      ownerContext,
    );
    assert.deepEqual(call.values, [farmId, workerId, 'Updated Worker', null, null, 'MONTHLY', 400]);
    assert.match(call.sql, /name = \$3::varchar\(100\)/);
    assert.match(call.sql, /mobile = \$4::varchar\(20\)/);
    assert.match(call.sql, /role_tag = \$5::varchar\(20\)/);
    assert.match(call.sql, /payment_cycle = \$6::varchar\(10\)/);
    assert.match(call.sql, /daily_wage = \$7::numeric\(10, 2\)/);
    assert.match(call.sql, /farm_id = \$1::integer AND id = \$2::uuid/);
  } finally {
    pool.query = originalQuery;
  }
});

test('workerAttendance and workerLedger explicitly cast their query parameters', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return { rows: [] };
  };

  try {
    await workersResolvers.Query.workerAttendance(
      null,
      { farmId: String(farmId), date: '2026-12-07' },
      supervisorContext,
    );
    await workersResolvers.Query.workerLedger(
      null,
      { farmId: String(farmId), cycleFilter: 'WEEKLY' },
      ownerContext,
    );

    assert.deepEqual(calls[0].values, [farmId, '2026-12-07']);
    assert.match(calls[0].sql, /farm_id = \$1::integer AND date = \$2::date/);
    assert.deepEqual(calls[1].values, [farmId, 'WEEKLY']);
    assert.match(calls[1].sql, /fw\.farm_id = \$1::integer/);
    assert.match(calls[1].sql, /\$2::text = 'ALL'/);
    assert.match(calls[1].sql, /fw\.payment_cycle::text = \$2::text/);
  } finally {
    pool.query = originalQuery;
  }
});

test('workerAttendanceMonth returns farm-scoped records for a validated month', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return {
      rows: [{
        id: workerId,
        workerId,
        date: '2026-12-07',
        status: 'PRESENT',
        wageEarned: 350,
        appliedDailyRate: 350,
      }],
    };
  };

  try {
    const records = await workersResolvers.Query.workerAttendanceMonth(
      null,
      { farmId: String(farmId), month: '2026-12' },
      supervisorContext,
    );
    assert.equal(records[0].date, '2026-12-07');
    assert.equal(records[0].appliedDailyRate, 350);
    assert.deepEqual(call.values, [farmId, '2026-12']);
    assert.match(call.sql, /farm_id = \$1::integer/);
    assert.match(call.sql, /date >= \(\$2::text \|\| '-01'\)::date/);
    assert.match(call.sql, /date < \(\(\$2::text \|\| '-01'\)::date \+ INTERVAL '1 month'\)/);
    assert.match(call.sql, /applied_daily_rate::float8 AS "appliedDailyRate"/);
    await assert.rejects(
      workersResolvers.Query.workerAttendanceMonth(
        null,
        { farmId: String(farmId), month: '2026-13' },
        supervisorContext,
      ),
      /Month must be a valid YYYY-MM value\./,
    );
    assert.deepEqual(call.values, [farmId, '2026-12']);
  } finally {
    pool.query = originalQuery;
  }
});

test('workerAttendanceRange validates and scopes the selected analytics date range', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [] };
  };

  try {
    await workersResolvers.Query.workerAttendanceRange(
      null,
      { farmId: String(farmId), fromDate: '2026-12-01', toDate: '2026-12-31' },
      ownerContext,
    );
    assert.deepEqual(call.values, [farmId, '2026-12-01', '2026-12-31']);
    assert.match(call.sql, /farm_id = \$1::integer/);
    assert.match(call.sql, /date >= \$2::date AND date <= \$3::date/);
    await assert.rejects(
      workersResolvers.Query.workerAttendanceRange(
        null,
        { farmId: String(farmId), fromDate: '2026-12-31', toDate: '2026-12-01' },
        supervisorContext,
      ),
      /From date must be on or before to date/,
    );
  } finally {
    pool.query = originalQuery;
  }
});

test('workerActivityExists checks historical attendance and payments for an authorized farm', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [{ hasActivity: true }] };
  };

  try {
    const hasActivity = await workersResolvers.Query.workerActivityExists(
      null,
      { farmId: String(farmId) },
      ownerContext,
    );
    assert.equal(hasActivity, true);
    assert.deepEqual(call.values, [farmId]);
    assert.match(call.sql, /FROM worker_attendance WHERE farm_id = \$1::integer/);
    assert.match(call.sql, /FROM worker_payments WHERE farm_id = \$1::integer/);
    await assert.rejects(
      workersResolvers.Query.workerActivityExists(
        null,
        { farmId: String(farmId) },
        { user: { id: 10 }, ownedFarmIds: new Set(), supervisorFarmIds: new Set() },
      ),
      (error) => error.extensions.code === 'FORBIDDEN',
    );
  } finally {
    pool.query = originalQuery;
  }
});

test('markWorkerAttendance upserts the overridden half-day rate and wage', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return {
      rows: [{
        id: workerId,
        farmId,
        workerId,
        date: '2026-12-07',
        status: 'HALF_DAY',
        wageEarned: 250,
        appliedDailyRate: 500,
        note: null,
      }],
    };
  };

  try {
    const attendance = await workersResolvers.Mutation.markWorkerAttendance(
      null,
      {
        farmId: String(farmId),
        workerId,
        date: '2026-12-07',
        status: 'HALF_DAY',
        dailyWage: 500,
      },
      ownerContext,
    );
    assert.equal(attendance.status, 'HALF_DAY');
    assert.deepEqual(call.values, [farmId, workerId, '2026-12-07', 'HALF_DAY', 500, null]);
    assert.match(call.sql, /ON CONFLICT \(farm_id, worker_id, date\)/);
    assert.match(call.sql, /\$1::integer/);
    assert.match(call.sql, /\$2::uuid/);
    assert.match(call.sql, /\$3::date/);
    assert.match(call.sql, /\$4::varchar\(10\)/);
    assert.match(call.sql, /CASE \$4::varchar\(10\)/);
    assert.match(call.sql, /\$5::numeric\(10, 2\)/);
    assert.match(call.sql, /\$6::varchar\(500\)/);
    assert.match(call.sql, /WHEN 'HALF_DAY' THEN COALESCE\(\$5::numeric\(10, 2\), fw\.daily_wage\) \/ 2/);
    assert.match(call.sql, /applied_daily_rate = EXCLUDED\.applied_daily_rate/);
    assert.doesNotMatch(call.sql, /fw\.is_active/);
  } finally {
    pool.query = originalQuery;
  }
});

test('markWorkerAttendance defaults the applied rate to the worker wage when omitted', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [{ id: workerId, appliedDailyRate: 350, wageEarned: 350 }] };
  };

  try {
    await workersResolvers.Mutation.markWorkerAttendance(
      null,
      { farmId: String(farmId), workerId, date: '2026-12-07', status: 'PRESENT' },
      supervisorContext,
    );
    assert.deepEqual(call.values, [farmId, workerId, '2026-12-07', 'PRESENT', null, null]);
    assert.match(call.sql, /COALESCE\(\$5::numeric\(10, 2\), fw\.daily_wage\)/);
  } finally {
    pool.query = originalQuery;
  }
});

test('markAllWorkersPresent upserts active workers for the selected date', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [] };
  };

  try {
    const attendance = await workersResolvers.Mutation.markAllWorkersPresent(
      null,
      { farmId: String(farmId), date: '2026-12-07' },
      supervisorContext,
    );
    assert.deepEqual(attendance, []);
    assert.deepEqual(call.values, [farmId, '2026-12-07']);
    assert.match(call.sql, /fw\.is_active = TRUE/);
    assert.match(call.sql, /ON CONFLICT \(farm_id, worker_id, date\)/);
    assert.match(call.sql, /applied_daily_rate = EXCLUDED\.applied_daily_rate/);
    assert.match(call.sql, /\$1::integer/);
    assert.match(call.sql, /\$2::date/);
  } finally {
    pool.query = originalQuery;
  }
});

test('recordWorkerPayment scopes a cash or UPI ledger entry to the farm worker', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return {
      rows: [{
        id: workerId,
        farmId,
        workerId,
        date: '2026-12-07',
        amount: 500,
        paymentType: 'ADVANCE',
        paymentMode: 'UPI',
        note: 'Festival advance',
      }],
    };
  };

  try {
    const payment = await workersResolvers.Mutation.recordWorkerPayment(
      null,
      {
        farmId: String(farmId),
        workerId,
        date: '2026-12-07',
        amount: 500,
        paymentType: 'ADVANCE',
        paymentMode: 'UPI',
        note: ' Festival   advance ',
      },
      supervisorContext,
    );
    assert.equal(payment.paymentMode, 'UPI');
    assert.deepEqual(call.values, [farmId, workerId, '2026-12-07', 500, 'ADVANCE', 'UPI', 'Festival advance']);
    assert.match(call.sql, /\$1::integer/);
    assert.match(call.sql, /\$2::uuid/);
    assert.match(call.sql, /\$3::date/);
    assert.match(call.sql, /\$4::numeric\(10, 2\)/);
    assert.match(call.sql, /\$5::varchar\(10\)/);
    assert.match(call.sql, /\$6::varchar\(4\)/);
    assert.match(call.sql, /\$7::varchar\(500\)/);
    assert.match(call.sql, /WHERE fw\.farm_id = \$1::integer AND fw\.id = \$2::uuid/);
  } finally {
    pool.query = originalQuery;
  }
});

test('toggleFarmWorkerActive returns only the farm-scoped worker state', async () => {
  const originalQuery = pool.query;
  let call;
  pool.query = async (sql, values) => {
    call = { sql, values };
    return { rows: [{ id: workerId, farmId, isActive: false }] };
  };

  try {
    const worker = await workersResolvers.Mutation.toggleFarmWorkerActive(
      null,
      { farmId: String(farmId), workerId, isActive: false },
      ownerContext,
    );
    assert.equal(worker.isActive, false);
    assert.deepEqual(call.values, [farmId, workerId, false]);
    assert.match(call.sql, /SET is_active = \$3::boolean/);
    assert.match(call.sql, /WHERE farm_id = \$1::integer AND id = \$2::uuid/);
  } finally {
    pool.query = originalQuery;
  }
});
