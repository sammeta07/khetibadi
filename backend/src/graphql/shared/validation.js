import { fail } from './errors.js';

export const positiveId = (value, label) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw fail(`${label} is invalid.`);
  }
  return id;
};

export const requiredText = (value, label, maxLength) => {
  if (typeof value !== 'string') {
    throw fail(`${label} is required.`);
  }
  const text = value.trim();
  if (!text || text.length > maxLength) {
    throw fail(`${label} must be between 1 and ${maxLength} characters.`);
  }
  return text;
};

export const normalizeMobile = (value) => {
  if (typeof value !== 'string') {
    throw fail('Enter a valid mobile number.');
  }
  const cleaned = value.trim().replace(/[\s()-]/g, '');
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  const mobile = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  if (!/^\+[1-9]\d{7,14}$/.test(mobile)) {
    throw fail('Enter a valid 10-digit mobile number or international number, for example +919876543210.');
  }
  return mobile;
};

export const normalizeEmail = (value) => {
  if (value == null || value.trim() === '') {
    return null;
  }
  const email = value.trim().toLowerCase();
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw fail('Enter a valid email address.');
  }
  return email;
};

export const isValidDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
