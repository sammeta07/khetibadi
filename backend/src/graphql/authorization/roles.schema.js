export const rolesTypeDefs = `
  enum FarmRole {
    OWNER
    LEADER
    WORKER
  }

  type FarmMembership {
    farm: FarmSummary!
    role: FarmRole!
  }
`;
