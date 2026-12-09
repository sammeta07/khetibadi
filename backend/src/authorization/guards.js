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

export function requireFarmSupervisorOrOwner(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.ownedFarmIds.has(id) && !context.supervisorFarmIds.has(id)) {
    throw forbidden();
  }
  return user;
}

export function requireFarmSupervisor(context, farmId) {
  const user = requireAuth(context);
  const id = farmIdNumber(farmId);
  if (!context.supervisorFarmIds.has(id)) {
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

export function getFarmChunkAccess(context, farmId) {
  const id = farmIdNumber(farmId);
  if (context.ownedFarmIds?.has(id)) {
    return null;
  }
  const scope = context.farmChunkAccess?.get(id);
  return scope?.enabled ? new Set([...scope.chunkIds].map(Number)) : null;
}

export function requireFarmChunkAccess(context, farmId, chunkIds) {
  const accessibleChunks = getFarmChunkAccess(context, farmId);
  if (accessibleChunks && chunkIds.some((chunkId) => !accessibleChunks.has(Number(chunkId)))) {
    throw new GraphQLError('You do not have permission to access one or more assigned chunks.', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
}

export const requireFarmAccess = requireFarmMember;
