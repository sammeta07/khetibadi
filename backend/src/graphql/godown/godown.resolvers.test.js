import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema } from 'graphql';
import { pool } from '../../config/db.js';
import { godownResolvers } from './godown.resolvers.js';
import { typeDefs } from '../index.js';

test('Godown schema compiles into the executable GraphQL schema', () => {
  const schema = buildSchema(typeDefs);
  assert.ok(schema.getQueryType().getFields().godownStockSummary);
  assert.ok(schema.getQueryType().getFields().godownStockValue);
  assert.equal(schema.getQueryType().getFields().godownInputCostTotal, undefined);
  assert.ok(schema.getQueryType().getFields().godownMovements);
  assert.ok(schema.getQueryType().getFields().godownChunkInputCosts);
  assert.equal(schema.getQueryType().getFields().godownChunkInputCostDetails, undefined);
  assert.equal(schema.getType('GodownChunkInputCostDetail'), undefined);
  assert.ok(schema.getMutationType().getFields().createGodownPurchase);
  assert.ok(schema.getMutationType().getFields().createGodownSupplier);
  assert.ok(schema.getMutationType().getFields().updateGodownSupplier);
  assert.ok(schema.getMutationType().getFields().deleteGodownSupplier);
  assert.ok(schema.getQueryType().getFields().godownSuppliers);
  assert.ok(schema.getType('GodownPurchase').getFields().supplierId);
  assert.equal(
    schema.getType('CreateGodownPurchaseInput').getFields().supplierId.type.toString(),
    'ID!',
  );
  assert.ok(schema.getMutationType().getFields().deleteGodownItem);
  assert.equal(schema.getType('GodownItem').getFields().lowStockThreshold, undefined);
  assert.equal(schema.getType('GodownStockSummary').getFields().isLowStock, undefined);
  assert.equal(schema.getType('CreateGodownItemInput').getFields().lowStockThreshold, undefined);
});

test('farm dashboard stock value returns an aggregate without listing stock movements', async () => {
  const farmId = 24;
  const calls = [];
  const originalQuery = pool.query;
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return { rows: [{ value: calls.length === 1 ? 250 : 125 }] };
  };
  const context = {
    user: { id: 9 },
    farmRoles: new Map([[farmId, new Set(['OWNER'])]]),
  };
  try {
    const stockValue = await godownResolvers.Query.godownStockValue(
      null,
      { farmId: String(farmId) },
      context,
    );
    assert.equal(stockValue, 250);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].values, [farmId]);
    assert.doesNotMatch(calls[0].sql, /SELECT movement\.id/);
  } finally {
    pool.query = originalQuery;
  }
});

test('Godown category queries exclude Reports and Insights', async () => {
  const farmId = 24;
  const calls = [];
  const originalQuery = pool.query;
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('WITH visible_categories')) {
      return {
        rows: [{ category: 'PLANTATION', label: 'Plantation' }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  };
  const context = {
    user: { id: 9 },
    farmRoles: new Map([[farmId, new Set(['OWNER'])]]),
  };
  try {
    await godownResolvers.Query.stockInOverview(null, { farmId: String(farmId) }, context);
    await godownResolvers.Query.godownCategories(null, { farmId: String(farmId) }, context);

    assert.equal(calls.length, 4);
    assert.ok(
      [calls[0], calls[1], calls[3]].every(({ sql }) =>
        sql.includes("NOT IN ('REPORTS', 'INSIGHTS')"),
      ),
    );
    assert.deepEqual(calls.map(({ values }) => values), [[farmId], [farmId], [farmId], [farmId]]);
  } finally {
    pool.query = originalQuery;
  }
});

test('Godown item mutations reject Reports and Insights categories', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (...args) => {
    calls.push(args);
    return { rows: [], rowCount: 0 };
  };
  try {
    for (const category of ['REPORTS', 'INSIGHTS']) {
      await assert.rejects(
        godownResolvers.Mutation.createGodownItem(
          null,
          {
            farmId: '24',
            input: { name: 'Test item', category, unit: 'kg' },
          },
          { user: { id: 9 }, ownedFarmIds: new Set([24]) },
        ),
        /Choose a valid Godown item category/,
      );
      await assert.rejects(
        godownResolvers.Mutation.addCustomStockItem(
          null,
          {
            farmId: '24',
            input: { name: 'Test item', category, unit: 'kg' },
          },
          { user: { id: 9 }, ownedFarmIds: new Set([24]) },
        ),
        /Choose an active farm category/,
      );
    }
    assert.equal(calls.length, 0);
  } finally {
    pool.query = originalQuery;
  }
});

test('deleteGodownItem deletes catalog items without stock or history', async () => {
  const calls = [];
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT issued_quantity')) {
        return { rows: [{ issuedQuantity: 0 }] };
      }
      if (sql.includes('EXISTS (')) {
        return { rows: [{ hasHistory: false }] };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });
  try {
    const deleted = await godownResolvers.Mutation.deleteGodownItem(
      null,
      { farmId: '24', itemId: '7' },
      {
        user: { id: 9 },
        ownedFarmIds: new Set([24]),
        supervisorFarmIds: new Set(),
      },
    );
    assert.equal(deleted, true);
    assert.ok(calls.includes('BEGIN'));
    assert.ok(calls.some((sql) => sql.includes('DELETE FROM godown_items')));
    assert.ok(calls.includes('COMMIT'));
  } finally {
    pool.connect = originalConnect;
  }
});

test('deleteGodownItem preserves items with transaction history', async () => {
  const calls = [];
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT issued_quantity')) {
        return { rows: [{ issuedQuantity: 0 }] };
      }
      if (sql.includes('EXISTS (')) {
        return { rows: [{ hasHistory: true }] };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });
  try {
    await assert.rejects(
      godownResolvers.Mutation.deleteGodownItem(
        null,
        { farmId: '24', itemId: '7' },
        {
          user: { id: 9 },
          ownedFarmIds: new Set([24]),
          supervisorFarmIds: new Set(),
        },
      ),
      /cannot be deleted/,
    );
    assert.ok(calls.includes('ROLLBACK'));
    assert.equal(calls.some((sql) => sql.includes('DELETE FROM godown_items')), false);
  } finally {
    pool.connect = originalConnect;
  }
});

test('godownStockSummary returns a farm-scoped non-null array', async () => {
  const farmId = 24;
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_sql, values) => {
    queryValues = values;
    return { rows: [] };
  };
  try {
    const result = await godownResolvers.Query.godownStockSummary(
      null,
      { farmId: String(farmId) },
      {
        user: { id: 9 },
        farmRoles: new Map([[farmId, new Set(['OWNER'])]]),
      },
    );
    assert.deepEqual(result, []);
    assert.deepEqual(queryValues, [farmId]);
  } finally {
    pool.query = originalQuery;
  }
});

test('godownSuppliers returns only suppliers belonging to the selected farm', async () => {
  const farmId = 24;
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_sql, values) => {
    queryValues = values;
    return { rows: [{ id: 'supplier-id', farmId, supplierName: 'Seed Supplier' }] };
  };
  try {
    const result = await godownResolvers.Query.godownSuppliers(
      null,
      { farmId: String(farmId) },
      {
        user: { id: 9 },
        farmRoles: new Map([[farmId, new Set(['OWNER'])]]),
      },
    );
    assert.equal(result[0].supplierName, 'Seed Supplier');
    assert.deepEqual(queryValues, [farmId]);
  } finally {
    pool.query = originalQuery;
  }
});

test('createGodownSupplier validates and stores the basic contact details', async () => {
  const farmId = 24;
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_sql, values) => {
    queryValues = values;
    return { rows: [{ id: 'supplier-id', farmId, supplierName: 'Seed Supplier' }] };
  };
  try {
    const result = await godownResolvers.Mutation.createGodownSupplier(
      null,
      {
        farmId: String(farmId),
        input: {
          supplierName: ' Seed Supplier ',
          contactPerson: ' Amit ',
          contactMobile: '',
          location: ' Durg ',
        },
      },
      { user: { id: 9 }, ownedFarmIds: new Set([farmId]) },
    );
    assert.equal(result.supplierName, 'Seed Supplier');
    assert.deepEqual(queryValues, [farmId, 'Seed Supplier', 'Amit', null, 'Durg']);
  } finally {
    pool.query = originalQuery;
  }
});

test('updateGodownSupplier updates a farm-owned supplier', async () => {
  const farmId = 24;
  const supplierId = 'f7d8a041-4a14-4a74-93b1-6819d7af1082';
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_sql, values) => {
    queryValues = values;
    return { rows: [{ id: supplierId, farmId, supplierName: 'Updated supplier' }] };
  };
  try {
    const result = await godownResolvers.Mutation.updateGodownSupplier(
      null,
      {
        farmId: String(farmId),
        supplierId,
        input: {
          supplierName: ' Updated supplier ',
          contactPerson: ' Ana ',
          contactMobile: null,
          location: ' Farm Road ',
        },
      },
      { user: { id: 9 }, ownedFarmIds: new Set([farmId]) },
    );
    assert.equal(result.supplierName, 'Updated supplier');
    assert.deepEqual(queryValues, [
      farmId, supplierId, 'Updated supplier', 'Ana', null, 'Farm Road',
    ]);
  } finally {
    pool.query = originalQuery;
  }
});

test('deleteGodownSupplier is farm-scoped', async () => {
  const farmId = 24;
  const supplierId = 'f7d8a041-4a14-4a74-93b1-6819d7af1082';
  const originalQuery = pool.query;
  let queryValues;
  pool.query = async (_sql, values) => {
    queryValues = values;
    return { rows: [{ id: supplierId }] };
  };
  try {
    const deleted = await godownResolvers.Mutation.deleteGodownSupplier(
      null,
      { farmId: String(farmId), supplierId },
      { user: { id: 9 }, ownedFarmIds: new Set([farmId]) },
    );
    assert.equal(deleted, true);
    assert.deepEqual(queryValues, [farmId, supplierId]);
  } finally {
    pool.query = originalQuery;
  }
});

test('godownChunkInputCosts returns a farm-scoped non-null array and omits deleted-entry costs', async () => {
  const farmId = 24;
  const originalQuery = pool.query;
  let queryText = '';
  let queryValues;
  pool.query = async (sql, values) => {
    queryText = sql;
    queryValues = values;
    return { rows: [] };
  };
  try {
    const result = await godownResolvers.Query.godownChunkInputCosts(
      null,
      { farmId: String(farmId) },
      {
        user: { id: 9 },
        farmRoles: new Map([[farmId, new Set(['OWNER'])]]),
      },
    );
    assert.deepEqual(result, []);
    assert.deepEqual(queryValues, [farmId]);
    assert.match(queryText, /NOT EXISTS/);
    assert.match(queryText, /movement\.reference_type <> 'DAILY_ENTRY'/);
    assert.match(queryText, /Reversal: daily entry deleted/);
  } finally {
    pool.query = originalQuery;
  }
});

test('createGodownPurchase writes bill items and stock movements in one transaction', async () => {
  const farmId = 24;
  const purchaseId = 48;
  const supplierId = 'f7d8a041-4a14-4a74-93b1-6819d7af1082';
  const calls = [];
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM godown_purchases WHERE')) {
      return {
        rows: [{
          id: purchaseId,
          farmId,
          purchaseDate: '2026-12-01',
          supplierId,
          invoiceNo: 'INV-8',
          paymentStatus: 'PENDING',
          totalAmount: 50,
          createdBy: 9,
          createdAt: new Date().toISOString(),
        }],
      };
    }
    if (sql.includes('FROM godown_purchase_items')) {
      return {
        rows: [{
          id: 1,
          itemId: 7,
          itemName: 'Tomato seed',
          unit: 'kg',
          quantity: 2,
          unitPrice: 25,
          totalPrice: 50,
        }],
      };
    }
    return { rows: [] };
  };
  pool.connect = async () => ({
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('FROM godown_suppliers')) {
        return { rows: [{ supplierName: 'Saved Seed Supplier' }] };
      }
      if (sql.includes('FROM godown_items')) return { rows: [{ id: 7 }], rowCount: 1 };
      if (sql.includes('INSERT INTO godown_purchases')) return { rows: [{ id: purchaseId }] };
      return { rows: [] };
    },
    release() {},
  });

  try {
    const purchase = await godownResolvers.Mutation.createGodownPurchase(
      null,
      {
        input: {
          farmId: String(farmId),
          purchaseDate: '2026-12-01',
          supplierId,
          invoiceNo: 'INV-8',
          paymentStatus: 'PENDING',
          items: [{ itemId: '7', quantity: 2, unitPrice: 25 }],
        },
      },
      { user: { id: 9 }, ownedFarmIds: new Set([farmId]) },
    );
    assert.equal(purchase.totalAmount, 50);
    assert.ok(calls.some(({ sql }) => sql === 'BEGIN'));
    assert.ok(calls.some(({ sql }) => sql.includes('INSERT INTO godown_purchase_items')));
    const purchaseInsert = calls.find(({ sql }) => sql.includes('INSERT INTO godown_purchases'));
    assert.deepEqual(purchaseInsert.values.slice(0, 5), [
      farmId,
      '2026-12-01',
      supplierId,
      'Saved Seed Supplier',
      'INV-8',
    ]);
    assert.ok(calls.some(({ sql }) => sql.includes("'IN', $3, $4, 'PURCHASE'")));
    assert.ok(calls.some(({ sql }) => sql === 'COMMIT'));
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  }
});

test('createGodownPurchase rejects suppliers that do not belong to the farm', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM godown_suppliers')) return { rows: [] };
      return { rows: [] };
    },
    release() {},
  });
  try {
    await assert.rejects(
      godownResolvers.Mutation.createGodownPurchase(
        null,
        {
          input: {
            farmId: '24',
            purchaseDate: '2026-12-01',
            supplierId: 'f7d8a041-4a14-4a74-93b1-6819d7af1082',
            paymentStatus: 'PAID',
            items: [{ itemId: '7', quantity: 1, unitPrice: 10 }],
          },
        },
        { user: { id: 9 }, ownedFarmIds: new Set([24]) },
      ),
      /Selected supplier does not belong to this farm/,
    );
    assert.ok(calls.includes('ROLLBACK'));
  } finally {
    pool.connect = originalConnect;
  }
});
