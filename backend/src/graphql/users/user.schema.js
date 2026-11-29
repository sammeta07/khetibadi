export const userTypeDefs = `
  type User {
    id: ID!
    name: String!
    mobile: String!
    email: String
  }

  type Farm {
    id: ID!
    owner_id: ID!
    farm_name: String!
    location: String
    total_area: Float
  }

  type FarmSummary {
    id: ID!
    farm_name: String!
    location: String
    total_area: Float
  }

  type LoginUser {
    id: ID!
    name: String!
    mobile: String!
    email: String
    ownedFarms: [FarmSummary!]!
    managedFarms: [FarmSummary!]!
    workerFarms: [FarmSummary!]!
    farmMemberships: [FarmMembership!]!
  }
`;
