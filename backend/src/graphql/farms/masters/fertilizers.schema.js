export const fertilizersTypeDefs = `
  type Fertilizer {
    id: ID!
    farm_id: ID!
    name: String!
    default_unit: String!
    totalQuantity: Float!
    usedQuantity: Float!
    remainingQuantity: Float!
    is_active: Boolean!
  }

  input FertilizerInput {
    name: String!
    default_unit: String
    totalQuantity: Float
  }

  extend type Mutation {
    createFertilizer(
      farmId: ID!
      name: String!
      defaultUnit: String
      totalQuantity: Float
    ): Fertilizer!
    addFertilizer(
      farmId: ID!
      name: String!
      defaultUnit: String
      totalQuantity: Float
    ): Fertilizer!
    addFertilizerStock(id: ID!, addedQuantity: Float!): Fertilizer!
    setFertilizerActive(farmId: ID!, fertilizerId: ID!, isActive: Boolean!): Boolean!
  }
`;
