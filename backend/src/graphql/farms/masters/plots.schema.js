export const plotsTypeDefs = `
  type ChunkAction {
    id: ID!
    code: String!
    label: String!
    sortOrder: Int!
    isActive: Boolean!
  }

  type Chunk {
    id: ID!
    farm_id: ID!
    chunk_code: String!
    area_size: Float
    notes: String
    created_by: ID
    actions: [ChunkAction!]!
  }

  extend type Query {
    getChunkActions: [ChunkAction!]!
  }

  extend type Mutation {
    setupFarmMasters(
      farmId: ID!
      chunkCodes: [String!]!
      fertilizers: [FertilizerInput!]!
      actionCodes: [String!]
    ): Boolean!
    addChunk(
      farmId: ID!
      chunkCode: String!
      areaSize: Float
      notes: String
      actionCodes: [String!]
    ): Chunk!
    syncFarmChunkActions(farmId: ID!, actionCodes: [String!]!): [ChunkAction!]!
  }
`;
