import { requireFarmMember, requireFarmSupervisorOrOwner } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';

const categories = new Set([
  'FERTILIZER_PESTICIDE',
  'PLANTATION',
  'FIELD_SUPPLY',
  'PACKAGING',
]);
const units = new Set(['kg', 'litre', 'bag', 'pcs', 'roll', 'box']);
const paymentStatuses = new Set(['PAID', 'PENDING']);
const moneyOrQuantity = (value, label, { allowZero = false } = {}) => {
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    (allowZero ? number < 0 : number <= 0) ||
    number > 9999999999.99 ||
    Math.abs(number * 100 - Math.round(number * 100)) > 1e-8
  ) {
    throw fail(`${label} must be ${allowZero ? 'non-negative' : 'greater than zero'} with at most two decimal places.`);
  }
  return number;
};

function validateItem(input) {
  const name = requiredText(input.name, 'Item name', 120);
  if (!categories.has(input.category)) throw fail('Choose a valid Godown item category.');
  if (!units.has(input.unit)) throw fail('Choose a valid Godown item unit.');
  return {
    name,
    category: input.category,
    unit: input.unit,
    lowStockThreshold: moneyOrQuantity(input.lowStockThreshold ?? 0, 'Low-stock threshold', { allowZero: true }),
  };
}

async function loadPurchase(client, farmId, purchaseId) {
  const result = await client.query(
    `SELECT id, farm_id AS "farmId", TO_CHAR(purchase_date, 'YYYY-MM-DD') AS "purchaseDate",
            supplier_name AS "supplierName", invoice_no AS "invoiceNo",
            payment_status AS "paymentStatus", total_amount::float8 AS "totalAmount",
            notes, created_by AS "createdBy", created_at AS "createdAt"
     FROM godown_purchases WHERE id = $1 AND farm_id = $2`,
    [purchaseId, farmId],
  );
  const purchase = result.rows[0];
  if (!purchase) return null;
  const lines = await client.query(
    `SELECT pi.id, pi.item_id AS "itemId", gi.name AS "itemName", gi.unit,
            pi.quantity::float8 AS quantity, pi.unit_price::float8 AS "unitPrice",
            pi.total_price::float8 AS "totalPrice"
     FROM godown_purchase_items pi
     JOIN godown_items gi ON gi.id = pi.item_id
     WHERE pi.purchase_id = $1 ORDER BY pi.id`,
    [purchaseId],
  );
  return { ...purchase, items: lines.rows };
}

export const godownResolvers = {
  Query: {
    godownItems: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT id, farm_id AS "farmId", name, category, unit,
                low_stock_threshold::float8 AS "lowStockThreshold",
                is_active AS "isActive", created_at AS "createdAt"
         FROM godown_items WHERE farm_id = $1 ORDER BY is_active DESC, name`,
        [id],
      );
      return result.rows;
    },

    godownStockSummary: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT gi.id AS "itemId", gi.name, gi.category, gi.unit,
                gi.low_stock_threshold::float8 AS "lowStockThreshold",
                COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0)::float8 AS "purchasedQty",
                COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'OUT'), 0)::float8 AS "usedQty",
                GREATEST(
                  COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0)
                  - COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'OUT'), 0)
                  + COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'ADJUSTMENT'), 0),
                  0
                )::float8 AS "availableQty",
                COALESCE(
                  SUM(m.quantity * m.unit_cost) FILTER (WHERE m.movement_type = 'IN')
                    / NULLIF(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0),
                  0
                )::float8 AS "avgUnitCost",
                (
                  GREATEST(
                    COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0)
                    - COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'OUT'), 0)
                    + COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'ADJUSTMENT'), 0),
                    0
                  ) * COALESCE(
                    SUM(m.quantity * m.unit_cost) FILTER (WHERE m.movement_type = 'IN')
                      / NULLIF(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0),
                    0
                  )
                )::float8 AS "stockValue",
                (
                  gi.low_stock_threshold > 0 AND
                  GREATEST(
                    COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0)
                    - COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'OUT'), 0)
                    + COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'ADJUSTMENT'), 0),
                    0
                  ) <= gi.low_stock_threshold
                ) AS "isLowStock"
         FROM godown_items gi
         LEFT JOIN godown_stock_movements m ON m.item_id = gi.id AND m.farm_id = gi.farm_id
         WHERE gi.farm_id = $1 AND gi.is_active = TRUE
         GROUP BY gi.id
         ORDER BY gi.name`,
        [id],
      );
      return result.rows;
    },

    godownChunkInputCosts: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT movement.chunk_id AS "chunkId",
                SUM(movement.quantity * movement.unit_cost)::float8 AS "totalCost"
         FROM godown_stock_movements movement
         WHERE movement.farm_id = $1
           AND movement.chunk_id IS NOT NULL
           AND movement.movement_type = 'OUT'
           AND movement.reference_type IN ('DAILY_ENTRY', 'PLANTATION')
           AND NOT EXISTS (
             SELECT 1
             FROM godown_stock_movements reversal
             WHERE reversal.farm_id = movement.farm_id
               AND reversal.item_id = movement.item_id
               AND reversal.movement_type = 'ADJUSTMENT'
               AND reversal.reference_type = 'DAILY_ENTRY'
               AND reversal.reference_id = movement.reference_id
               AND reversal.chunk_id IS NOT DISTINCT FROM movement.chunk_id
               AND reversal.quantity = movement.quantity
               AND reversal.notes = 'Reversal: daily entry deleted'
           )
         GROUP BY movement.chunk_id
         ORDER BY movement.chunk_id`,
        [id],
      );
      return result.rows;
    },

    godownPurchases: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT id FROM godown_purchases WHERE farm_id = $1
         ORDER BY purchase_date DESC, id DESC`,
        [id],
      );
      const purchases = await Promise.all(result.rows.map((row) => loadPurchase(pool, id, row.id)));
      return purchases.filter(Boolean);
    },

    godownMovements: async (_, { farmId, itemId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const selectedItemId = itemId == null ? null : positiveId(itemId, 'Item ID');
      const result = await pool.query(
        `SELECT m.id, m.farm_id AS "farmId", m.item_id AS "itemId",
                gi.name AS "itemName", gi.unit, m.movement_type AS "movementType",
                m.quantity::float8 AS quantity, m.unit_cost::float8 AS "unitCost",
                m.reference_type AS "referenceType", m.reference_id AS "referenceId",
                m.chunk_id AS "chunkId", TO_CHAR(m.movement_date, 'YYYY-MM-DD') AS "movementDate",
                m.notes, m.created_at AS "createdAt"
         FROM godown_stock_movements m
         JOIN godown_items gi ON gi.id = m.item_id
         WHERE m.farm_id = $1 AND ($2::int IS NULL OR m.item_id = $2)
         ORDER BY m.movement_date DESC, m.id DESC`,
        [id, selectedItemId],
      );
      return result.rows;
    },
  },

  Mutation: {
    createGodownItem: async (_, { farmId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const item = validateItem(input);
      const result = await pool.query(
        `INSERT INTO godown_items (farm_id, name, category, unit, low_stock_threshold)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, farm_id AS "farmId", name, category, unit,
                   low_stock_threshold::float8 AS "lowStockThreshold",
                   is_active AS "isActive", created_at AS "createdAt"`,
        [id, item.name, item.category, item.unit, item.lowStockThreshold],
      );
      return result.rows[0];
    },

    updateGodownItem: async (_, { farmId, itemId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedItemId = positiveId(itemId, 'Item ID');
      const item = validateItem(input);
      const result = await pool.query(
        `UPDATE godown_items
         SET name = $3, category = $4, unit = $5, low_stock_threshold = $6, is_active = $7
         WHERE farm_id = $1 AND id = $2
         RETURNING id, farm_id AS "farmId", name, category, unit,
                   low_stock_threshold::float8 AS "lowStockThreshold",
                   is_active AS "isActive", created_at AS "createdAt"`,
        [id, selectedItemId, item.name, item.category, item.unit, item.lowStockThreshold, input.isActive],
      );
      if (!result.rows[0]) throw fail('Godown item was not found for this farm.', 'NOT_FOUND');
      return result.rows[0];
    },

    createGodownPurchase: async (_, { input }, context) => {
      const farmId = positiveId(input.farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, farmId);
      if (!isValidDate(input.purchaseDate)) throw fail('Enter a valid purchase date.');
      const supplierName = requiredText(input.supplierName, 'Supplier name', 160);
      const invoiceNo = input.invoiceNo == null || input.invoiceNo.trim() === ''
        ? null
        : requiredText(input.invoiceNo, 'Invoice number', 100);
      const notes = input.notes == null || input.notes.trim() === ''
        ? null
        : requiredText(input.notes, 'Notes', 1000);
      if (!paymentStatuses.has(input.paymentStatus)) throw fail('Choose Paid or Pending payment status.');
      if (!Array.isArray(input.items) || input.items.length === 0) {
        throw fail('Add at least one item to the purchase.');
      }
      const lines = input.items.map((line) => ({
        itemId: positiveId(line.itemId, 'Item ID'),
        quantity: moneyOrQuantity(line.quantity, 'Purchase quantity'),
        unitPrice: moneyOrQuantity(line.unitPrice, 'Unit price', { allowZero: true }),
      }));
      if (new Set(lines.map((line) => line.itemId)).size !== lines.length) {
        throw fail('Each item can appear only once in a purchase bill.');
      }

      const purchaseId = await withTransaction(async (client) => {
        const itemIds = lines.map((line) => line.itemId);
        const itemResult = await client.query(
          `SELECT id FROM godown_items
           WHERE farm_id = $1 AND is_active = TRUE AND id = ANY($2::int[])
           ORDER BY id FOR UPDATE`,
          [farmId, itemIds],
        );
        if (itemResult.rowCount !== itemIds.length) {
          throw fail('One or more selected items are inactive or do not belong to this farm.');
        }
        const totalAmount = lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0);
        if (!Number.isFinite(totalAmount) || totalAmount > 999999999999.99) {
          throw fail('Purchase total is outside the allowed range.');
        }
        const inserted = await client.query(
          `INSERT INTO godown_purchases
             (farm_id, purchase_date, supplier_name, invoice_no, payment_status, total_amount, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [farmId, input.purchaseDate, supplierName, invoiceNo, input.paymentStatus, totalAmount, notes, user.id],
        );
        const id = inserted.rows[0].id;
        for (const line of lines) {
          const totalPrice = Math.round(line.quantity * line.unitPrice * 100) / 100;
          await client.query(
            `INSERT INTO godown_purchase_items (purchase_id, item_id, quantity, unit_price, total_price)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, line.itemId, line.quantity, line.unitPrice, totalPrice],
          );
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type, reference_id, movement_date, notes)
             VALUES ($1, $2, 'IN', $3, $4, 'PURCHASE', $5, $6, $7)`,
            [farmId, line.itemId, line.quantity, line.unitPrice, id, input.purchaseDate, invoiceNo],
          );
        }
        return id;
      });
      return loadPurchase(pool, farmId, purchaseId);
    },

    markPurchasePaid: async (_, { farmId, purchaseId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedPurchaseId = positiveId(purchaseId, 'Purchase ID');
      const result = await pool.query(
        `UPDATE godown_purchases SET payment_status = 'PAID'
         WHERE farm_id = $1 AND id = $2 RETURNING id`,
        [id, selectedPurchaseId],
      );
      if (!result.rows[0]) throw fail('Purchase was not found for this farm.', 'NOT_FOUND');
      return loadPurchase(pool, id, selectedPurchaseId);
    },
  },
};
