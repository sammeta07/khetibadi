import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeEmail, normalizeMobile } from './validation.js';

test('normalizes Indian mobile numbers with and without country code', () => {
  assert.equal(normalizeMobile('9770479974'), '+919770479974');
  assert.equal(normalizeMobile('+919770479974'), '+919770479974');
  assert.equal(normalizeMobile('977 047 9974'), '+919770479974');
});

test('trims and lowercases email addresses before storing them', () => {
  assert.equal(normalizeEmail('  Vipin.Kumar@Example.com  '), 'vipin.kumar@example.com');
});
