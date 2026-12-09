export const invitationTypeDefs = `
  enum InvitationRole {
    SUPERVISOR
    WORKER
  }

  enum InvitationStatus {
    PENDING
    ACCEPTED
    REJECTED
    CANCELLED
  }

  type FarmMember {
    user_id: ID!
    name: String!
    email: String
    role: FarmRole!
    is_active: Boolean!
    joined_at: String!
  }

  type InvitationChunk {
    id: ID!
    chunk_code: String!
    area_size: Float
  }

  type FarmInvitation {
    id: ID!
    farm_id: ID!
    farm_name: String!
    location: String
    owner_name: String!
    owner_email: String
    owner_mobile: String
    invited_by_name: String!
    invitee_email: String
    invitee_mobile: String
    invitee_name: String
    assigned_chunks: [InvitationChunk!]!
    role: InvitationRole!
    status: InvitationStatus!
    created_at: String!
    responded_at: String
    token: String
  }

  extend type Query {
    myFarmInvitations: [FarmInvitation!]!
    myReceivedInvitations: [FarmInvitation!]!
    myPendingInvitations: [FarmInvitation!]!
    mySentInvitations: [FarmInvitation!]!
    farmInvitations(farmId: ID!): [FarmInvitation!]!
  }

  extend type Mutation {
    inviteFarmMember(
      farmId: ID!
      email: String
      mobile: String
      name: String
      chunkIds: [ID!]
      role: InvitationRole!
    ): FarmInvitation!
    respondToFarmInvitation(
      invitationId: ID!
      token: String
      accept: Boolean!
    ): FarmInvitation!
    revokeFarmInvitation(invitationId: ID!): Boolean!
    removeFarmMember(farmId: ID!, userId: ID!): Boolean!
  }
`;
