import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLower, normalizeText } from './sanitize.js';

test('normalizeLower trims, collapses whitespace, and lowercases strings', () => {
  assert.equal(normalizeLower('  Hari    Prasad  '), 'hari prasad');
});

test('normalizeText trims and collapses whitespace without changing case', () => {
  assert.equal(normalizeText('  Bagging,    Cleaning  '), 'Bagging, Cleaning');
});

test('normalizers leave non-string values unchanged', () => {
  assert.equal(normalizeLower(null), null);
  assert.equal(normalizeText(42), 42);
});
