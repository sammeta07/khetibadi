export const rolesTypeDefs = `
  enum FarmRole {
    OWNER
    SUPERVISOR
    WORKER
  }

  type FarmMembership {
    farm: FarmSummary!
    role: FarmRole!
  }
`;
