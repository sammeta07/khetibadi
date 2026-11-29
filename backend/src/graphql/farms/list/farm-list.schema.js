export const farmListTypeDefs = `
  type FarmMasterData {
    farm: Farm!
    chunks: [Chunk!]!
    fertilizers: [Fertilizer!]!
    members: [FarmMember!]!
  }

  extend type Query {
    getFarmMasterData(farmId: ID!): FarmMasterData!
  }
`;
