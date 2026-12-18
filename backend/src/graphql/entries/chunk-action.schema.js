export const chunkActionTypeDefs = `
  type ChunkActionEntry {
    id: ID!
    farmId: ID!
    chunkId: ID!
    chunkCode: String!
    actionCode: String!
    actionLabel: String!
    entryDate: String!
    itemId: ID
    itemName: String
    quantity: Float
    unit: String
    waterQuantity: Float
    waterUnit: String
    durationMinutes: Float
    plantationId: ID
    cropName: String
    gradeName: String
    totalBoxes: Int
    weightKg: Float
    harvestBatchId: ID
    materialCost: Float!
    notes: String
    createdBy: ID
    createdAt: String!
  }

  input ChunkActionEntryInput {
    farmId: ID!
    chunkId: ID!
    actionCode: String!
    entryDate: String!
    itemId: ID
    quantity: Float
    waterQuantity: Float
    waterUnit: String
    durationMinutes: Float
    plantationId: ID
    unit: String
    cropName: String
    gradeName: String
    totalBoxes: Int
    weightKg: Float
    notes: String
    items: [ChunkActionMaterialInput!]
  }

  input ChunkActionMaterialInput {
    itemId: ID!
    quantity: Float!
  }

  extend type Query {
    chunkActionEntries(farmId: ID!, chunkId: ID): [ChunkActionEntry!]!
  }

  extend type Mutation {
    saveChunkActionEntry(input: ChunkActionEntryInput!): ChunkActionEntry!
    updateChunkActionEntry(entryId: ID!, input: ChunkActionEntryInput!): ChunkActionEntry!
    deleteChunkActionEntry(farmId: ID!, entryId: ID!): Boolean!
  }
`;
