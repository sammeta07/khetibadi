export const plantationTypeDefs = `
  enum PlantCategory {
    TREE
    PLANT
    CROP
    HERB
  }

  enum ExpectedYieldType {
    FRUIT
    GRAIN
    FLOWER
    VEGETABLE
    TIMBER
    OTHER
  }

  type ChunkPlantation {
    id: ID!
    chunk_id: ID!
    farm_id: ID!
    plant_name: String!
    output_name: String!
    plant_category: PlantCategory
    plant_count: Int!
    expected_yield_type: ExpectedYieldType!
    expected_yield_qty: Float!
    expected_yield_unit: String!
    planted_date: String
    material_item_id: ID
    material_quantity: Float
    material_cost: Float
    materialItemId: ID
    materialQuantity: Float
    materialCost: Float
    created_by: ID!
    chunk_code: String!
  }

  input ChunkPlantationInput {
    chunkId: ID!
    plantName: String!
    outputName: String!
    plantCategory: PlantCategory
    plantCount: Int!
    expectedYieldType: ExpectedYieldType!
    expectedYieldQty: Float!
    expectedYieldUnit: String!
    plantedDate: String
    materialItemId: ID
    materialQuantity: Float
  }

  extend type Query {
    getChunkPlantations(farmId: ID!, chunkId: ID): [ChunkPlantation!]!
  }

  extend type Mutation {
    addChunkPlantation(farmId: ID!, input: ChunkPlantationInput!): ChunkPlantation!
    updateChunkPlantation(
      farmId: ID!
      plantationId: ID!
      input: ChunkPlantationInput!
    ): ChunkPlantation!
    deleteChunkPlantation(farmId: ID!, plantationId: ID!): Boolean!
  }
`;
