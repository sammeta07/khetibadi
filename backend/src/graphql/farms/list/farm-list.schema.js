export const farmListTypeDefs = `
  type FarmActionUsageCount {
    code: String!
    recordedEntryCount: Int!
  }

  type FarmDashboardSummary {
    id: ID!
    name: String!
    location: String
    role: String!
    acres: Float
    chunksCount: Int!
    supervisorsCount: Int!
    workersCount: Int!
    godownStockValue: Float!
  }

  type FarmMasterData {
    farm: Farm!
    chunks: [Chunk!]!
    effectiveActions: [ChunkAction!]!
    actionUsageCounts: [FarmActionUsageCount!]!
    fertilizers: [Fertilizer!]!
    members: [FarmMember!]!
  }

  extend type Query {
    getOwnedFarms: [FarmDashboardSummary!]!
    getSupervisedFarms: [FarmDashboardSummary!]!
    getFarmMasterData(farmId: ID!): FarmMasterData!
  }
`;
