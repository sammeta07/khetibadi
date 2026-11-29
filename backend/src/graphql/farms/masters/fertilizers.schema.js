export const fertilizersTypeDefs = `
  type Fertilizer {
    id: ID!
    farm_id: ID!
    name: String!
    default_unit: String!
    is_active: Boolean!
  }

  input FertilizerInput {
    name: String!
    default_unit: String
  }

  extend type Mutation {
    addFertilizer(farmId: ID!, name: String!, defaultUnit: String): Fertilizer!
    setFertilizerActive(farmId: ID!, fertilizerId: ID!, isActive: Boolean!): Boolean!
  }
`;
