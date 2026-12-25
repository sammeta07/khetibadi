import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema } from 'graphql';
import { pool } from '../../config/db.js';
import { typeDefs } from '../index.js';
import { reportResolvers } from './report.resolvers.js';

const farmId = 24;
const chunkId = 31;
const supervisorContext = {
  user: { id: 8 },
  farmRoles: new Map([[farmId, new Set(['SUPERVISOR'])]]),
  ownedFarmIds: new Set(),
  supervisorFarmIds: new Set([farmId]),
  farmChunkAccess: new Map([[farmId, { enabled: true, chunkIds: new Set([chunkId]) }]]),
};

test('reports schema exposes farm cycle summary with an optional date range', () => {
  const schema = buildSchema(typeDefs);
  const query = schema.getQueryType().getFields().getFarmCycleSummary;
  const farmStartYear = schema.getQueryType().getFields().farmStartYear;
  assert.ok(query);
  assert.ok(farmStartYear);
  assert.deepEqual(query.args.map((argument) => argument.name), ['farmId', 'fromDate', 'toDate']);
  assert.ok(query.type.ofType.getFields().inputCategories);
});

test('farmStartYear returns the authorized farm creation year', async () => {
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_text, values) => {
    queryValues = values;
    return { rows: [{ year: 2022 }] };
  };

  try {
    assert.equal(
      await reportResolvers.Query.farmStartYear(null, { farmId }, supervisorContext),
      2022,
    );
    assert.deepEqual(queryValues, [farmId]);
  } finally {
    pool.query = originalQuery;
  }
});

test('getFarmCycleSummary applies selected dates and supervisor chunk scope', async () => {
  const originalQuery = pool.query;
  const summary = {
    totalInputCost: 1250,
    inputEntryCount: 2,
    dispatchBoxes: 14,
    dispatchValue: 3500,
    farmStartYear: 2022,
    inputCategories: [
      { category: 'FERTILIZER', totalCost: 750 },
      { category: 'LABOR', totalCost: 500 },
    ],
    chunks: [{
      chunkId: chunkId,
      chunkCode: 'C1',
      totalInputCost: 1250,
      dispatchBoxes: 14,
      dispatchValue: 3500,
    }],
  };
  let queryText = '';
  let queryValues = [];
  pool.query = async (text, values) => {
    queryText = text;
    queryValues = values;
    return { rows: [summary] };
  };

  try {
    const result = await reportResolvers.Query.getFarmCycleSummary(
      null,
      { farmId, fromDate: '2026-01-01', toDate: '2026-12-31' },
      supervisorContext,
    );
    assert.deepEqual(result, summary);
    assert.deepEqual(queryValues, [farmId, '2026-01-01', '2026-12-31', [chunkId], true]);
    assert.match(queryText, /plot\.id = ANY\(\$4::int\[\]\)/);
    assert.match(queryText, /JOIN accessible_chunks chunk ON chunk\.chunk_id = movement\.chunk_id/);
    assert.match(queryText, /SUM\(attendance\.wage_earned\)/);
    assert.match(queryText, /attendance\.date >= \$2::date/);
    assert.match(queryText, /attendance\.date <= \$3::date/);
    assert.match(queryText, /JOIN godown_items item/);
    assert.match(queryText, /'LABOR' AS category/);
    assert.doesNotMatch(queryText, /FROM worker_payments/);
    assert.match(queryText, /movement\.movement_date >= \$2::date/);
    assert.match(queryText, /movement\.movement_date <= \$3::date/);
    assert.match(queryText, /COALESCE\(batch\.harvest_date, dispatch\.dispatch_date\) >= \$2::date/);
    assert.match(queryText, /COALESCE\(batch\.harvest_date, dispatch\.dispatch_date\) <= \$3::date/);
    assert.match(queryText, /json_agg\(json_build_object\(/);
  } finally {
    pool.query = originalQuery;
  }
});

test('getFarmCycleSummary rejects invalid date ranges before querying', async () => {
  const originalQuery = pool.query;
  let queryCalled = false;
  pool.query = async () => {
    queryCalled = true;
    return { rows: [] };
  };

  try {
    await assert.rejects(
      reportResolvers.Query.getFarmCycleSummary(
        null,
        { farmId, fromDate: '2026-12-31', toDate: '2026-01-01' },
        supervisorContext,
      ),
      /Enter a valid date range/,
    );
    assert.equal(queryCalled, false);
  } finally {
    pool.query = originalQuery;
  }
});
