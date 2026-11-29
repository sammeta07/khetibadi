export const reportTypeDefs = `
  type ReportRow {
    id: ID!
    entry_date: String!
    chunk_code: String!
    fertilizer_name: String
    quantity: Float!
    unit: String!
    notes: String
    entered_by: String!
  }

  type FarmReport {
    plantations: [ChunkPlantation!]!
    dailyEntries: [ReportRow!]!
  }

  extend type Query {
    getFarmReport(
      farmId: ID!
      fromDate: String!
      toDate: String!
      chunkId: ID
    ): FarmReport!
  }
`;
