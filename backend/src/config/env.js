import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const backendRoot = dirname(fileURLToPath(new URL('../../package.json', import.meta.url)));
dotenv.config({ path: resolve(backendRoot, '.env') });

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} must be set.`);
  }
  return value;
};

const parseUrl = (value, name, allowedProtocols) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  if (!allowedProtocols.includes(url.protocol)) {
    throw new Error(`${name} must use ${allowedProtocols.join(' or ')}.`);
  }
  return url;
};

const portValue = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const databaseUrl = parseUrl(
  required('DATABASE_URL'),
  'DATABASE_URL',
  ['postgres:', 'postgresql:'],
);
const appBaseUrl = parseUrl(
  process.env.APP_BASE_URL?.trim() || 'http://localhost:4200',
  'APP_BASE_URL',
  ['http:', 'https:'],
).toString().replace(/\/+$/, '');
const appDownloadUrl = parseUrl(
  process.env.APP_DOWNLOAD_URL?.trim() ||
    'https://github.com/sammeta07/khetibadi/releases/latest/download/KhetiBadi-v1.0.apk',
  'APP_DOWNLOAD_URL',
  ['http:', 'https:'],
).toString();
const databaseCaCert = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim() || null;
const caCertPathValue = process.env.DATABASE_CA_CERT_PATH?.trim();
const databaseCaCertPath = caCertPathValue
  ? resolve(backendRoot, caCertPathValue)
  : null;
const smtpPort = Number(process.env.SMTP_PORT ?? 587);
if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
  throw new Error('SMTP_PORT must be an integer between 1 and 65535.');
}
const corsOrigins = (process.env.CORS_ORIGINS ??
  'http://localhost,http://localhost:4200,http://localhost:4300,http://127.0.0.1:4200,http://127.0.0.1:4300,https://localhost,capacitor://localhost')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (corsOrigins.length === 0) {
  throw new Error('CORS_ORIGINS must contain at least one trusted origin.');
}

const jwtSecret = process.env.JWT_SECRET?.trim() || null;

export const env = Object.freeze({
  port: portValue,
  databaseUrl,
  databaseCaCert,
  databaseCaCertPath,
  appBaseUrl,
  appDownloadUrl,
  smtpHost: process.env.SMTP_HOST?.trim() || null,
  smtpPort,
  smtpUser: process.env.SMTP_USER?.trim() || null,
  smtpPass: process.env.SMTP_PASS || null,
  corsOrigins,
  jwtSecret,
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || null,
  nodeEnv: process.env.NODE_ENV ?? 'development',
});

export function requireJwtConfig() {
  if (!env.jwtSecret || Buffer.byteLength(env.jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 bytes before the API can start.');
  }
}
