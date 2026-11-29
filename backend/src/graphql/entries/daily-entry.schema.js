export const dailyEntryTypeDefs = `
  input EntryItemInput {
    fertilizerId: ID!
    quantity: Float!
    unit: String
  }

  extend type Mutation {
    saveDailyFertilizerEntries(
      farmId: ID!
      entryDate: String!
      chunkIds: [ID!]!
      items: [EntryItemInput!]!
      notes: String
    ): Boolean!

    updateDailyFertilizerEntry(
      farmId: ID!
      entryId: ID!
      chunkId: ID!
      fertilizerId: ID
      entryDate: String!
      quantity: Float!
      unit: String
      notes: String
    ): Boolean!

    deleteDailyFertilizerEntry(farmId: ID!, entryId: ID!): Boolean!
  }
`;
