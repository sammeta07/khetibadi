export const exportsTypeDefs = `
  type HarvestBatch {
    id: ID!
    farm_id: ID!
    chunk_id: ID!
    plantation_id: ID
    crop_name: String!
    grade_name: String!
    harvest_date: String!
    total_boxes: Int!
    remaining_boxes: Int!
    total_weight_kg: Float!
    remaining_weight_kg: Float!
    quantity: Float!
    remaining_quantity: Float!
    unit: String!
    notes: String
    created_by: ID
    created_at: String!
    chunk_code: String!
    plantation_name: String
  }

  type ChunkStockSummary {
    chunkId: ID!
    chunkName: String!
    remainingBoxes: Int!
    remainingWeightKg: Float!
  }

  type GroupedStockItem {
    cropName: String!
    gradeName: String!
    totalRemainingBoxes: Int!
    totalRemainingWeightKg: Float!
    chunkBreakdown: [ChunkStockSummary!]!
  }

  type ExportDispatchItem {
    id: ID!
    dispatch_id: ID!
    harvest_batch_id: ID
    chunk_id: ID
    crop_name: String!
    grade_name: String!
    quantity: Float!
    unit: String!
    rate_per_unit: Float!
    boxes_sold: Int
    weight_kg: Float
    rate_per_kg: Float
    line_amount: Float!
    chunk_code: String
  }

  type ExportDispatch {
    id: ID!
    farm_id: ID!
    buyer_id: ID
    dispatch_date: String!
    company_name: String!
    location: String!
    contact_person: String!
    contact_mobile: String
    total_boxes: Int!
    total_weight_kg: Float!
    total_amount: Float!
    amount_received: Float!
    payment_status: String!
    notes: String
    created_by: ID
    created_at: String!
    items: [ExportDispatchItem!]!
  }

  type DispatchBuyer {
    id: ID!
    farm_id: ID!
    company_name: String!
    location: String!
    contact_person: String!
    contact_mobile: String
    created_at: String!
    updated_at: String!
  }

  input CreateHarvestBatchInput {
    farmId: ID!
    chunkId: ID!
    plantationId: ID
    cropName: String!
    gradeName: String!
    harvestDate: String!
    totalBoxes: Int!
    totalWeightKg: Float!
    notes: String
  }

  input CreateExportDispatchItemInput {
    harvestBatchId: ID
    cropName: String!
    gradeName: String!
    quantity: Float!
    unit: String!
    ratePerUnit: Float!
  }

  input CreateExportDispatchInput {
    farmId: ID!
    buyerId: ID!
    dispatchDate: String!
    amountReceived: Float = 0
    paymentStatus: String = "PENDING"
    packagingItemId: ID
    packagingQuantity: Float
    notes: String
    items: [CreateExportDispatchItemInput!]!
  }

  input CreateDispatchBuyerInput {
    farmId: ID!
    companyName: String!
    contactPerson: String!
    location: String!
    contactMobile: String
  }

  input UpdateDispatchBuyerInput {
    companyName: String!
    contactPerson: String!
    location: String!
    contactMobile: String
  }

  extend type Query {
    harvestBatches(farmId: ID!, onlyAvailable: Boolean): [HarvestBatch!]!
    groupedAvailableStock(farmId: ID!): [GroupedStockItem!]!
    exportDispatches(
      farmId: ID!
      chunkId: ID
      fromDate: String
      toDate: String
    ): [ExportDispatch!]!
    dispatchBuyers(farmId: ID!): [DispatchBuyer!]!
  }

  extend type Mutation {
    createHarvestBatch(input: CreateHarvestBatchInput!): HarvestBatch!
    createDispatchBuyer(input: CreateDispatchBuyerInput!): DispatchBuyer!
    updateDispatchBuyer(id: ID!, input: UpdateDispatchBuyerInput!): DispatchBuyer!
    deleteDispatchBuyer(id: ID!): Boolean!
    createExportDispatch(input: CreateExportDispatchInput!): ExportDispatch!
    updateDispatchPayment(
      dispatchId: ID!
      amountReceived: Float!
      paymentStatus: String!
    ): ExportDispatch!
  }
`;
