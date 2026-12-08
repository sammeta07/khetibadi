import test from 'node:test';
import assert from 'node:assert/strict';
import { farmCreateResolvers } from './farm-create.resolvers.js';

const ownerContext = {
  user: { id: 12 },
  ownedFarmIds: new Set([34]),
};

const validFarm = {
  farmName: 'North Farm',
  location: 'North District',
  totalArea: 1.5,
};

test('createFarm rejects empty required fields and non-positive areas', async () => {
  for (const invalidInput of [
    { farmName: '   ' },
    { location: '   ' },
    { totalArea: 0 },
    { totalArea: -1 },
    { totalArea: null },
  ]) {
    await assert.rejects(
      farmCreateResolvers.Mutation.createFarm(
        null,
        { ...validFarm, ...invalidInput },
        ownerContext,
      ),
    );
  }
});

test('updateFarm rejects empty required fields and non-positive areas', async () => {
  for (const invalidInput of [
    { farmName: '   ' },
    { location: '   ' },
    { totalArea: 0 },
    { totalArea: -1 },
    { totalArea: null },
  ]) {
    await assert.rejects(
      farmCreateResolvers.Mutation.updateFarm(
        null,
        { farmId: '34', ...validFarm, ...invalidInput },
        ownerContext,
      ),
    );
  }
});
