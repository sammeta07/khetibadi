export const farmCreateTypeDefs = `
  extend type Mutation {
    createFarm(
      farmName: String!
      location: String!
      totalArea: Float!
    ): Farm!
    updateFarm(
      farmId: ID!
      farmName: String!
      location: String!
      totalArea: Float!
    ): Farm!
    deleteFarm(farmId: ID!): Boolean!
  }
`;
