import { GraphQLError } from 'graphql';

export const fail = (message, code = 'BAD_USER_INPUT') =>
  new GraphQLError(message, { extensions: { code } });
