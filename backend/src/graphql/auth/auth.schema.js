export const authTypeDefs = `
  type AuthPayload {
    token: String!
    user: LoginUser!
  }

  type Query {
    me: LoginUser!
  }

  type Mutation {
    registerAccount(
      name: String!
      email: String!
      mobile: String!
      password: String!
    ): AuthPayload!
    login(emailOrMobile: String!, password: String!): AuthPayload!
    updateProfile(name: String!, mobile: String!): LoginUser!
    changePassword(currentPassword: String!, newPassword: String!): Boolean!
  }
`;
