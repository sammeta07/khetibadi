export const reportTypeDefs = `
  type ReportRow {
    id: ID!
    entry_date: String!
    chunk_code: String!
    fertilizer_name: String
    unit: String!
    quantity: Float
    entered_by: String!
  }

  type FarmReport {
    plantations: [ChunkPlantation!]!
    dailyEntries: [ReportRow!]!
  }

  type ChunkCycle {
    id: ID!
    chunkId: ID!
    cycleNumber: Int!
    startDate: String!
    endDate: String!
    isOngoing: Boolean!
  }

  type ChunkCycleInputItem {
    itemId: ID!
    itemName: String!
    category: String!
    quantity: Float!
    unit: String!
    totalCost: Float!
  }

  type ChunkCycleInsights {
    totalInputCost: Float!
    inputEntryCount: Int!
    dispatchBoxes: Int!
    dispatchValue: Float!
    inputItems: [ChunkCycleInputItem!]!
  }

  type FarmChunkCurrentCycleInsight {
    chunkId: ID!
    chunkCode: String!
    cycleStartDate: String!
    totalInputCost: Float!
    inputEntryCount: Int!
    dispatchBoxes: Int!
    dispatchValue: Float!
  }

  type FarmCurrentCycleInsights {
    totalInputCost: Float!
    inputEntryCount: Int!
    dispatchBoxes: Int!
    dispatchValue: Float!
    chunks: [FarmChunkCurrentCycleInsight!]!
  }

  extend type Query {
    getFarmReport(
      farmId: ID!
      fromDate: String
      toDate: String
      chunkId: ID
    ): FarmReport!
    getChunkCycles(farmId: ID!, chunkId: ID!): [ChunkCycle!]!
    getChunkCycleInsights(
      farmId: ID!
      chunkId: ID!
      fromDate: String!
      toDate: String!
    ): ChunkCycleInsights!
    getFarmCurrentCycleInsights(farmId: ID!): FarmCurrentCycleInsights!
  }
`;
