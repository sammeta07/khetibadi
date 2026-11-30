import { GraphQLError } from 'graphql';

const unauthenticated = () =>
  new GraphQLError('Sign in before using this operation.', {
    extensions: { code: 'UNAUTHENTICATED' },
  });

const forbidden = () =>
  new GraphQLError('You do not have permission to access this farm.', {
    extensions: { code: 'FORBIDDEN' },
  });

const farmIdNumber = (farmId) => {
  const id = Number(farmId);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new GraphQLError('Farm ID is invalid.', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return id;
};

export function requireAuth(context) {
  if (!context.user) {
    throw unauthenticated();
  }
  return context.user;
}

export function requireFarmOwner(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.ownedFarmIds.has(id)) {
    throw forbidden();
  }
  return user;
}

export function requireFarmLeaderOrOwner(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.ownedFarmIds.has(id) && !context.leaderFarmIds.has(id)) {
    throw forbidden();
  }
  return user;
}

export function requireFarmLeader(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.leaderFarmIds.has(id)) {
    throw forbidden();
  }
  return user;
}

export function requireFarmMember(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.farmRoles.get(id)?.size) {
    throw forbidden();
  }
  return user;
}

export const requireFarmAccess = requireFarmMember;
