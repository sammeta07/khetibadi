export const plotsTypeDefs = `
  type Chunk {
    id: ID!
    farm_id: ID!
    chunk_code: String!
    area_size: Float
    notes: String
    created_by: ID
    is_active: Boolean!
    isDisabled: Boolean!
  }

  extend type Mutation {
    setupFarmMasters(
      farmId: ID!
      chunkCodes: [String!]!
      fertilizers: [FertilizerInput!]!
    ): Boolean!
    addChunk(
      farmId: ID!
      chunkCode: String!
      areaSize: Float
      notes: String
    ): Chunk!
    toggleChunkStatus(chunkId: ID!, isDisabled: Boolean!): Chunk!
    setChunkActive(farmId: ID!, chunkId: ID!, isActive: Boolean!): Boolean!
  }
`;
