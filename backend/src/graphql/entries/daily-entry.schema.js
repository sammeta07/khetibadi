export const dailyEntryTypeDefs = `
  input EntryItemInput {
    fertilizerId: ID
    godownItemId: ID
    unit: String
    quantity: Float
  }

  extend type Mutation {
    saveDailyFertilizerEntries(
      farmId: ID!
      entryDate: String!
      chunkIds: [ID!]!
      items: [EntryItemInput!]!
    ): Boolean!

    updateDailyFertilizerEntry(
      farmId: ID!
      entryId: ID!
      chunkId: ID!
      fertilizerId: ID
      entryDate: String!
      unit: String
    ): Boolean!

    deleteDailyFertilizerEntry(farmId: ID!, entryId: ID!): Boolean!
  }
`;
