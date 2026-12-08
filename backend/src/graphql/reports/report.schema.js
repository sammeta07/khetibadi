export const reportTypeDefs = `
  type ReportRow {
    id: ID!
    entry_date: String!
    chunk_code: String!
    fertilizer_name: String
    unit: String!
    quantity: Float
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
