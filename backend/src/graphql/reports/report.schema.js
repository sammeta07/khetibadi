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

  type FarmCycleChunkSummary {
    chunkId: ID!
    chunkCode: String!
    totalInputCost: Float!
    dispatchBoxes: Int!
    dispatchValue: Float!
  }

  type FarmCycleInputCategory {
    category: String!
    totalCost: Float!
  }

  type FarmCycleSummary {
    totalInputCost: Float!
    inputEntryCount: Int!
    dispatchBoxes: Int!
    dispatchValue: Float!
    farmStartYear: Int!
    inputCategories: [FarmCycleInputCategory!]!
    chunks: [FarmCycleChunkSummary!]!
  }

  extend type Query {
    farmStartYear(farmId: ID!): Int!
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
    getFarmCycleSummary(farmId: ID!, fromDate: String, toDate: String): FarmCycleSummary!
    getFarmCurrentCycleInsights(farmId: ID!): FarmCurrentCycleInsights!
  }
`;
