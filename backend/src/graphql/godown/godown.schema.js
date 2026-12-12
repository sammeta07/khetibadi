export const godownTypeDefs = `
  type GodownItem {
    id: ID!
    farmId: ID!
    name: String!
    category: String!
    variety: String
    unit: String!
    isReturnable: Boolean!
    availableQuantity: Float!
    issuedQuantity: Float!
    isActive: Boolean!
    createdAt: String!
  }

  type GodownStockSummary {
    itemId: ID!
    name: String!
    category: String!
    variety: String
    unit: String!
    isReturnable: Boolean!
    issuedQuantity: Float!
    purchasedQty: Float!
    usedQty: Float!
    availableQty: Float!
    avgUnitCost: Float!
    stockValue: Float!
  }

  type GodownChunkInputCost {
    chunkId: ID!
    totalCost: Float!
  }

  type GodownPurchaseItem {
    id: ID!
    itemId: ID!
    itemName: String!
    category: String!
    variety: String
    unit: String!
    quantity: Float!
    unitPrice: Float!
    totalPrice: Float!
  }

  type GodownPurchase {
    id: ID!
    farmId: ID!
    purchaseDate: String!
    supplierName: String!
    invoiceNo: String
    paymentStatus: String!
    totalAmount: Float!
    notes: String
    createdBy: ID
    createdAt: String!
    items: [GodownPurchaseItem!]!
  }

  type GodownMovement {
    id: ID!
    farmId: ID!
    itemId: ID!
    itemName: String!
    variety: String
    unit: String!
    movementType: String!
    quantity: Float!
    unitCost: Float!
    referenceType: String!
    referenceId: ID
    chunkId: ID
    movementDate: String!
    notes: String
    createdAt: String!
  }

  type GodownCategoryOption {
    value: String!
    label: String!
  }

  type StockInCatalogOption {
    catalogItemId: ID!
    name: String!
    unit: String!
    itemType: String!
    isSelected: Boolean!
    isLocked: Boolean!
  }

  type StockInSelectedItem {
    itemId: ID!
    catalogItemId: ID
    name: String!
    unit: String!
    isReturnable: Boolean!
    issuedQuantity: Float!
    availableQty: Float!
    purchasedQty: Float!
    avgUnitCost: Float!
    stockValue: Float!
    canRemove: Boolean!
    isLocked: Boolean!
  }

  type StockInCategory {
    category: String!
    label: String!
    catalogOptions: [StockInCatalogOption!]!
    selectedItems: [StockInSelectedItem!]!
  }

  input AddCustomStockItemInput {
    category: String!
    name: String!
    unit: String!
    itemType: String! = "CONSUMABLE"
  }

  input CreateGodownItemInput {
    name: String!
    category: String!
    variety: String
    unit: String!
    isReturnable: Boolean = false
  }

  input UpdateGodownItemInput {
    name: String!
    category: String!
    variety: String
    unit: String!
    isReturnable: Boolean!
    isActive: Boolean!
  }

  input GodownPurchaseLineInput {
    itemId: ID!
    quantity: Float!
    unitPrice: Float!
  }

  input CreateGodownPurchaseInput {
    farmId: ID!
    purchaseDate: String!
    supplierName: String!
    invoiceNo: String
    paymentStatus: String!
    notes: String
    items: [GodownPurchaseLineInput!]!
  }

  extend type Query {
    godownItems(farmId: ID!): [GodownItem!]!
    godownStockSummary(farmId: ID!): [GodownStockSummary!]!
    godownChunkInputCosts(farmId: ID!): [GodownChunkInputCost!]!
    godownPurchases(farmId: ID!): [GodownPurchase!]!
    godownMovements(farmId: ID!, itemId: ID): [GodownMovement!]!
    godownCategories(farmId: ID!): [GodownCategoryOption!]!
    stockInOverview(farmId: ID!): [StockInCategory!]!
  }

  extend type Mutation {
    createGodownItem(farmId: ID!, input: CreateGodownItemInput!): GodownItem!
    updateGodownItem(farmId: ID!, itemId: ID!, input: UpdateGodownItemInput!): GodownItem!
    deleteGodownItem(farmId: ID!, itemId: ID!): Boolean!
    toggleCatalogItem(farmId: ID!, catalogItemId: ID!, checked: Boolean!): Boolean!
    addCustomStockItem(farmId: ID!, input: AddCustomStockItemInput!): GodownItem!
    returnGodownItem(
      farmId: ID!
      itemId: ID!
      quantity: Float!
      damagedQuantity: Float = 0
    ): GodownItem!
    createGodownPurchase(input: CreateGodownPurchaseInput!): GodownPurchase!
    markPurchasePaid(farmId: ID!, purchaseId: ID!): GodownPurchase!
  }
`;
