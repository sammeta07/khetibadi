export const farmListTypeDefs = `
  type FarmActionUsageCount {
    code: String!
    recordedEntryCount: Int!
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
    getFarmMasterData(farmId: ID!): FarmMasterData!
  }
`;
