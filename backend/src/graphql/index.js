import { authTypeDefs } from './auth/auth.schema.js';
import { authResolvers } from './auth/auth.resolvers.js';
import { farmCreateTypeDefs } from './farms/creation/farm-create.schema.js';
import { farmCreateResolvers } from './farms/creation/farm-create.resolvers.js';
import { rolesTypeDefs } from './authorization/roles.schema.js';
import { roleResolvers } from './authorization/roles.resolvers.js';
import { farmListTypeDefs } from './farms/list/farm-list.schema.js';
import { farmListResolvers } from './farms/list/farm-list.resolvers.js';
import { fertilizersTypeDefs } from './farms/masters/fertilizers.schema.js';
import { fertilizerResolvers } from './farms/masters/fertilizers.resolvers.js';
import { plotsTypeDefs } from './farms/masters/plots.schema.js';
import { plotsResolvers } from './farms/masters/plots.resolvers.js';
import { invitationTypeDefs } from './farms/invitations/invitations.schema.js';
import { invitationResolvers } from './farms/invitations/invitations.resolvers.js';
import { plantationTypeDefs } from './plantations/plantations.schema.js';
import { plantationResolvers } from './plantations/plantations.resolvers.js';
import { dailyEntryTypeDefs } from './entries/daily-entry.schema.js';
import { dailyEntryResolvers } from './entries/daily-entry.resolvers.js';
import { chunkActionTypeDefs } from './entries/chunk-action.schema.js';
import { chunkActionResolvers } from './entries/chunk-action.resolvers.js';
import { reportTypeDefs } from './reports/report.schema.js';
import { reportResolvers } from './reports/report.resolvers.js';
import { userTypeDefs } from './users/user.schema.js';
import { exportsTypeDefs } from './exports/exports.schema.js';
import { exportsResolvers } from './exports/exports.resolvers.js';
import { workersTypeDefs } from './workers/workers.schema.js';
import { workersResolvers } from './workers/workers.resolvers.js';
import { godownTypeDefs } from './godown/godown.schema.js';
import { godownResolvers } from './godown/godown.resolvers.js';

const modules = [
  roleResolvers,
  authResolvers,
  farmCreateResolvers,
  farmListResolvers,
  plotsResolvers,
  fertilizerResolvers,
  invitationResolvers,
  plantationResolvers,
  dailyEntryResolvers,
  chunkActionResolvers,
  reportResolvers,
  exportsResolvers,
  workersResolvers,
  godownResolvers,
];

export const typeDefs = [
  userTypeDefs,
  authTypeDefs,
  farmCreateTypeDefs,
  rolesTypeDefs,
  farmListTypeDefs,
  fertilizersTypeDefs,
  plotsTypeDefs,
  invitationTypeDefs,
  plantationTypeDefs,
  dailyEntryTypeDefs,
  chunkActionTypeDefs,
  reportTypeDefs,
  exportsTypeDefs,
  workersTypeDefs,
  godownTypeDefs,
].join('\n');

export const resolvers = modules.reduce((merged, module) => {
  for (const [typeName, typeResolvers] of Object.entries(module)) {
    merged[typeName] = { ...merged[typeName], ...typeResolvers };
  }
  return merged;
}, {});
