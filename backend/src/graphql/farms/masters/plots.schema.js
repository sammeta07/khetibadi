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
    is_active: Boolean!
    isDisabled: Boolean!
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
    toggleChunkStatus(chunkId: ID!, isDisabled: Boolean!): Chunk!
    setChunkActive(farmId: ID!, chunkId: ID!, isActive: Boolean!): Boolean!
  }
`;
