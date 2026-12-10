import { requireFarmMember, requireFarmSupervisorOrOwner } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { withTransaction } from '../shared/transaction.js';
import { fail } from '../shared/errors.js';
import { isValidDate, positiveId, requiredText } from '../shared/validation.js';

const legacyCategories = new Set([
  'FERTILIZER_PESTICIDE',
  'FIELD_SUPPLY',
  'PACKAGING',
]);
const units = new Set([
  'truck', 'trolley', 'roll', 'bundle', 'pcs', 'kg', 'meter', 'plant', 'packet',
  'bag', 'tray', 'bottle', 'litre', 'ml', 'gram', 'pair', 'crate', 'box', 'Other',
]);
const paymentStatuses = new Set(['PAID', 'PENDING']);
const categoryLabels = {
  FERTILIZER_PESTICIDE: 'Fertilizers & Pesticides',
  FIELD_SUPPLY: 'Field Supplies',
  PACKAGING: 'Packaging',
  OTHER: 'Other',
};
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

async function validateItem(client, input, { allowInactiveAction = false } = {}) {
  const name = requiredText(input.name, 'Item name', 120);
  const variety = input.variety == null || input.variety.trim() === ''
    ? null
    : requiredText(input.variety, 'Variety', 100);
  if (variety !== null && input.category !== 'PLANTATION') {
    throw fail('Variety is only supported for Plantation items.');
  }
  const action = await client.query(
    `SELECT is_active AS "isActive"
     FROM chunk_actions_master
     WHERE code = $1`,
    [input.category],
  );
  const isValidAction = action.rowCount > 0 &&
    (allowInactiveAction || action.rows[0].isActive);
  if (input.category !== 'OTHER' && !legacyCategories.has(input.category) && !isValidAction) {
    throw fail('Choose a valid Godown item category.');
  }
  if (!units.has(input.unit)) throw fail('Choose a valid Godown item unit.');
  return {
    name,
    category: input.category,
    variety,
    unit: input.unit,
    isReturnable: input.isReturnable === true,
  };
}

async function loadGodownItem(client, farmId, itemId) {
  const result = await client.query(
    `SELECT item.id, item.farm_id AS "farmId", item.name, item.category, item.variety,
            item.unit, item.is_returnable AS "isReturnable",
            item.issued_quantity::float8 AS "issuedQuantity",
            GREATEST(COALESCE((
              SELECT COALESCE(SUM(movement.quantity) FILTER (
                       WHERE movement.movement_type = 'IN'
                     ), 0)
                   - COALESCE(SUM(movement.quantity) FILTER (
                       WHERE movement.movement_type = 'OUT'
                     ), 0)
                   + COALESCE(SUM(movement.quantity) FILTER (
                       WHERE movement.movement_type = 'ADJUSTMENT'
                     ), 0)
              FROM godown_stock_movements movement
              WHERE movement.farm_id = item.farm_id AND movement.item_id = item.id
            ), 0), 0)::float8 AS "availableQuantity",
            item.is_active AS "isActive", item.created_at AS "createdAt"
     FROM godown_items item
     WHERE item.farm_id = $1 AND item.id = $2`,
    [farmId, itemId],
  );
  return result.rows[0] ?? null;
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
    `SELECT pi.id, pi.item_id AS "itemId", gi.name AS "itemName", gi.category, gi.variety, gi.unit,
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
    godownCategories: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `WITH category_values AS (
           SELECT action.code AS value, action.label
           FROM chunk_actions assigned
           JOIN plots plot ON plot.id = assigned.chunk_id
           JOIN chunk_actions_master action ON action.id = assigned.action_id
           WHERE plot.farm_id = $1 AND action.is_active = TRUE

           UNION ALL

           SELECT item.category AS value, NULL::text AS label
           FROM godown_items item
           WHERE item.farm_id = $1

           UNION ALL

           SELECT 'OTHER' AS value, NULL::text AS label
         )
         SELECT value, MAX(label) AS label
         FROM category_values
         GROUP BY value
         ORDER BY value`,
        [id],
      );
      return result.rows.map((category) => ({
        value: category.value,
        label: category.label ?? categoryLabels[category.value] ??
          category.value.charAt(0) + category.value.slice(1).toLowerCase().replaceAll('_', ' '),
      }));
    },

    godownItems: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT item.id, item.farm_id AS "farmId", item.name, item.category, item.variety,
                item.unit, item.is_returnable AS "isReturnable",
                item.issued_quantity::float8 AS "issuedQuantity",
                GREATEST(COALESCE((
                  SELECT COALESCE(SUM(movement.quantity) FILTER (
                           WHERE movement.movement_type = 'IN'
                         ), 0)
                       - COALESCE(SUM(movement.quantity) FILTER (
                           WHERE movement.movement_type = 'OUT'
                         ), 0)
                       + COALESCE(SUM(movement.quantity) FILTER (
                           WHERE movement.movement_type = 'ADJUSTMENT'
                         ), 0)
                  FROM godown_stock_movements movement
                  WHERE movement.farm_id = item.farm_id AND movement.item_id = item.id
                ), 0), 0)::float8 AS "availableQuantity",
                item.is_active AS "isActive", item.created_at AS "createdAt"
         FROM godown_items item
         WHERE item.farm_id = $1
         ORDER BY item.is_active DESC, item.name, item.variety`,
        [id],
      );
      return result.rows;
    },

    godownStockSummary: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        `SELECT gi.id AS "itemId", gi.name, gi.category, gi.variety, gi.unit,
                gi.is_returnable AS "isReturnable",
                gi.issued_quantity::float8 AS "issuedQuantity",
                COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'IN'), 0)::float8 AS "purchasedQty",
                COALESCE(SUM(m.quantity) FILTER (
                  WHERE m.movement_type = 'OUT' AND NOT gi.is_returnable
                ), 0)::float8 AS "usedQty",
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
                )::float8 AS "stockValue"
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
         JOIN godown_items item
           ON item.id = movement.item_id AND item.farm_id = movement.farm_id
         WHERE movement.farm_id = $1
           AND movement.chunk_id IS NOT NULL
           AND movement.movement_type = 'OUT'
           AND NOT item.is_returnable
           AND movement.reference_type IN ('DAILY_ENTRY', 'PLANTATION', 'CHUNK_ACTION')
           AND (
             movement.reference_type <> 'DAILY_ENTRY'
             OR NOT EXISTS (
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
                gi.name AS "itemName", gi.variety, gi.unit, m.movement_type AS "movementType",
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
      const item = await validateItem(pool, input);
      try {
        const result = await pool.query(
          `INSERT INTO godown_items
             (farm_id, name, category, variety, unit, is_returnable)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [id, item.name, item.category, item.variety, item.unit, item.isReturnable],
        );
        return loadGodownItem(pool, id, result.rows[0].id);
      } catch (error) {
        if (error?.code === '23505') {
          throw fail('An item with this name and variety already exists in this category.', 'DUPLICATE_ITEM');
        }
        throw error;
      }
    },

    updateGodownItem: async (_, { farmId, itemId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedItemId = positiveId(itemId, 'Item ID');
      const item = await validateItem(pool, input, { allowInactiveAction: true });
      try {
        await withTransaction(async (client) => {
          const currentResult = await client.query(
            `SELECT is_returnable AS "isReturnable", issued_quantity::float8 AS "issuedQuantity"
             FROM godown_items
             WHERE farm_id = $1 AND id = $2
             FOR UPDATE`,
            [id, selectedItemId],
          );
          const current = currentResult.rows[0];
          if (!current) throw fail('Godown item was not found for this farm.', 'NOT_FOUND');
          if (current.isReturnable !== item.isReturnable) {
            const movements = await client.query(
              'SELECT 1 FROM godown_stock_movements WHERE farm_id = $1 AND item_id = $2 LIMIT 1',
              [id, selectedItemId],
            );
            if (Number(current.issuedQuantity) > 0 || movements.rowCount > 0) {
              throw fail('Item type cannot change after stock movements have been recorded.');
            }
          }
          await client.query(
            `UPDATE godown_items
             SET name = $3, category = $4, variety = $5, unit = $6,
                 is_returnable = $7, is_active = $8
             WHERE farm_id = $1 AND id = $2`,
            [
              id, selectedItemId, item.name, item.category, item.variety, item.unit,
              item.isReturnable, input.isActive,
            ],
          );
        });
        return loadGodownItem(pool, id, selectedItemId);
      } catch (error) {
        if (error?.code === '23505') {
          throw fail('An item with this name and variety already exists in this category.', 'DUPLICATE_ITEM');
        }
        throw error;
      }
    },

    deleteGodownItem: async (_, { farmId, itemId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedItemId = positiveId(itemId, 'Item ID');

      await withTransaction(async (client) => {
        const selectedItem = await client.query(
          `SELECT issued_quantity::float8 AS "issuedQuantity"
           FROM godown_items
           WHERE farm_id = $1 AND id = $2
           FOR UPDATE`,
          [id, selectedItemId],
        );
        if (!selectedItem.rows[0]) {
          throw fail('Godown item was not found for this farm.', 'NOT_FOUND');
        }

        const references = await client.query(
          `SELECT
             EXISTS (
               SELECT 1 FROM godown_purchase_items WHERE item_id = $2
             ) OR EXISTS (
               SELECT 1 FROM godown_stock_movements WHERE farm_id = $1 AND item_id = $2
             ) OR EXISTS (
               SELECT 1 FROM godown_item_returns WHERE farm_id = $1 AND item_id = $2
             ) OR EXISTS (
               SELECT 1 FROM chunk_plantations WHERE farm_id = $1 AND material_item_id = $2
             ) AS "hasHistory"`,
          [id, selectedItemId],
        );
        if (Number(selectedItem.rows[0].issuedQuantity) > 0 || references.rows[0].hasHistory) {
          throw fail('This item has stock or transaction history and cannot be deleted. Deactivate it instead.');
        }

        await client.query(
          'DELETE FROM godown_items WHERE farm_id = $1 AND id = $2',
          [id, selectedItemId],
        );
      });
      return true;
    },

    returnGodownItem: async (_, {
      farmId,
      itemId,
      quantity,
      damagedQuantity = 0,
    }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const user = requireFarmSupervisorOrOwner(context, id);
      const selectedItemId = positiveId(itemId, 'Item ID');
      const returnedQuantity = moneyOrQuantity(quantity, 'Return quantity');
      const damaged = moneyOrQuantity(damagedQuantity, 'Damaged quantity', { allowZero: true });
      if (damaged > returnedQuantity) {
        throw fail('Damaged quantity cannot exceed the returned quantity.');
      }

      await withTransaction(async (client) => {
        const selectedItem = await client.query(
          `SELECT is_returnable AS "isReturnable",
                  issued_quantity::float8 AS "issuedQuantity", unit
           FROM godown_items
           WHERE farm_id = $1 AND id = $2
           FOR UPDATE`,
          [id, selectedItemId],
        );
        const item = selectedItem.rows[0];
        if (!item) throw fail('Godown item was not found for this farm.', 'NOT_FOUND');
        if (!item.isReturnable) throw fail('Only returnable items can be returned.');
        if (returnedQuantity > Number(item.issuedQuantity) + 1e-8) {
          throw fail(
            `Only ${item.issuedQuantity} ${item.unit} of this item is currently issued.`,
            'INSUFFICIENT_ISSUED_QUANTITY',
          );
        }

        const audit = await client.query(
          `INSERT INTO godown_item_returns
             (farm_id, item_id, quantity, damaged_quantity, returned_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [id, selectedItemId, returnedQuantity, damaged, user.id],
        );
        await client.query(
          `UPDATE godown_items
           SET issued_quantity = issued_quantity - $3
           WHERE farm_id = $1 AND id = $2 AND issued_quantity >= $3`,
          [id, selectedItemId, returnedQuantity],
        );

        const restoredQuantity = returnedQuantity - damaged;
        if (restoredQuantity > 0) {
          const costResult = await client.query(
            `SELECT COALESCE(
               SUM(quantity * unit_cost) FILTER (WHERE movement_type = 'IN')
                 / NULLIF(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0),
               0
             ) AS "averageUnitCost"
             FROM godown_stock_movements
             WHERE farm_id = $1 AND item_id = $2`,
            [id, selectedItemId],
          );
          await client.query(
            `INSERT INTO godown_stock_movements
               (farm_id, item_id, movement_type, quantity, unit_cost, reference_type,
                reference_id, movement_date, notes)
             VALUES ($1, $2, 'ADJUSTMENT', $3, $4, 'RETURN', $5, CURRENT_DATE, $6)`,
            [
              id,
              selectedItemId,
              restoredQuantity,
              Number(costResult.rows[0].averageUnitCost),
              audit.rows[0].id,
              damaged > 0 ? `Return; ${damaged} ${item.unit} written off as damaged` : 'Return',
            ],
          );
        }
      });

      return loadGodownItem(pool, id, selectedItemId);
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
