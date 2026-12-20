import * as crypto from 'crypto';

export const DEV_DEFAULT_JWT_SECRET =
  'super_secret_dev_jwt_key_32_characters_minimum_length_required!';
export const DEV_DEFAULT_AES_KEY =
  'super_secret_dev_aes_key_32_chars_minimum_length_required!';
export const DEV_DEFAULT_POSTGRES_PASSWORD = 'yogaos_secret';
export const DEV_DEFAULT_REDIS_PASSWORD = 'yogaos_secret';

const KNOWN_DEV_SECRETS = new Set([
  DEV_DEFAULT_JWT_SECRET,
  DEV_DEFAULT_AES_KEY,
]);

function isStrictBase64OfAtLeastBytes(raw: string, minBytes: number, exactBytes?: number): boolean {
  const trimmed = raw.trim();
  if (!trimmed || KNOWN_DEV_SECRETS.has(trimmed)) {
    return false;
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (exactBytes !== undefined && decoded.length !== exactBytes) {
    return false;
  }
  if (decoded.length < minBytes) {
    return false;
  }
  // Reject arbitrary ASCII strings that happen to match base64 length heuristics
  return decoded.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '');
}

/**
 * Derives a 32-byte AES-256-GCM key for v2+ key versions.
 * Supports either strict 32-byte random Base64 OR "hkdf:<base64-material>==".
 */
export function deriveVersionedEncryptionKey(rawKey: string, version: number): Buffer {
  if (version === 1) {
    return crypto.createHash('sha256').update(rawKey).digest();
  }

  const trimmed = rawKey.trim();
  if (KNOWN_DEV_SECRETS.has(trimmed)) {
    throw new Error(
      `Encryption key v${version} cannot use a development default placeholder secret.`
    );
  }

  if (trimmed.startsWith('hkdf:')) {
    const materialB64 = trimmed.slice('hkdf:'.length).trim();
    if (!isStrictBase64OfAtLeastBytes(materialB64, 32)) {
      throw new Error(
        `Encryption key v${version} using hkdf: must supply at least 32 random bytes encoded as Base64.`
      );
    }
    const masterBytes = Buffer.from(materialB64, 'base64');
    const derived = crypto.hkdfSync(
      'sha256',
      masterBytes,
      Buffer.from(`yogaos-aes-gcm-salt-v${version}`, 'utf8'),
      Buffer.from(`yogaos-aes-gcm-v${version}`, 'utf8'),
      32
    );
    return Buffer.from(derived);
  }

  if (!isStrictBase64OfAtLeastBytes(trimmed, 32, 32)) {
    throw new Error(
      `Encryption key v${version} must be a 32-byte random Base64 key (e.g. openssl rand -base64 32) or hkdf:<base64-key>.`
    );
  }

  return Buffer.from(trimmed, 'base64');
}

export function parseEncryptionKeysEnv(
  env: Record<string, string | undefined> = process.env
): {
  rawKeysByVersion: Map<number, string>;
  activeVersion: number;
} {
  const isProduction = env.NODE_ENV === 'production';
  const rawKeysByVersion = new Map<number, string>();

  if (env.ENCRYPTION_KEYS_JSON && env.ENCRYPTION_KEYS_JSON.trim().length > 0) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(env.ENCRYPTION_KEYS_JSON);
    } catch {
      throw new Error('CRITICAL SECURITY CONFIGURATION: ENCRYPTION_KEYS_JSON is not valid JSON.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('CRITICAL SECURITY CONFIGURATION: ENCRYPTION_KEYS_JSON must be an object.');
    }

    for (const [k, v] of Object.entries(parsed)) {
      const version = Number(k);
      if (!Number.isInteger(version) || version < 1 || typeof v !== 'string' || v.trim().length === 0) {
        throw new Error(`CRITICAL SECURITY CONFIGURATION: Invalid entry "${k}" in ENCRYPTION_KEYS_JSON.`);
      }
      rawKeysByVersion.set(version, v.trim());
    }
  }

  // Always preserve v1 legacy fallback outside production (or if explicitly configured for migration)
  const legacyRaw =
    rawKeysByVersion.get(1) ||
    env.ENCRYPTION_KEY ||
    env.JWT_SECRET ||
    (!isProduction ? DEV_DEFAULT_JWT_SECRET : undefined);

  if (legacyRaw && (!isProduction || rawKeysByVersion.has(1))) {
    rawKeysByVersion.set(1, legacyRaw);
  }

  const parsedCurrentVersion = env.CURRENT_ENCRYPTION_KEY_VERSION
    ? Number(env.CURRENT_ENCRYPTION_KEY_VERSION)
    : undefined;

  if (
    parsedCurrentVersion !== undefined &&
    (!Number.isInteger(parsedCurrentVersion) || parsedCurrentVersion < 1)
  ) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: CURRENT_ENCRYPTION_KEY_VERSION must be a positive integer.'
    );
  }

  // If v2+ key is set via ENCRYPTION_KEY when CURRENT_ENCRYPTION_KEY_VERSION >= 2
  if (
    parsedCurrentVersion !== undefined &&
    parsedCurrentVersion >= 2 &&
    !rawKeysByVersion.has(parsedCurrentVersion) &&
    env.ENCRYPTION_KEY
  ) {
    rawKeysByVersion.set(parsedCurrentVersion, env.ENCRYPTION_KEY.trim());
  }

  const highestConfigured =
    Array.from(rawKeysByVersion.keys()).sort((a, b) => b - a)[0] ?? 1;
  const activeVersion = parsedCurrentVersion ?? (highestConfigured >= 2 ? highestConfigured : 1);

  return { rawKeysByVersion, activeVersion };
}

function hasDefaultPostgresSecret(env: Record<string, string | undefined>): boolean {
  if (env.POSTGRES_PASSWORD === DEV_DEFAULT_POSTGRES_PASSWORD) {
    return true;
  }
  const dbUrl = env.DATABASE_URL?.trim();
  if (!dbUrl) {
    return false;
  }
  try {
    const parsed = new URL(dbUrl);
    if (decodeURIComponent(parsed.password || '') === DEV_DEFAULT_POSTGRES_PASSWORD) {
      return true;
    }
  } catch {
    if (dbUrl.includes(`:${DEV_DEFAULT_POSTGRES_PASSWORD}@`)) {
      return true;
    }
  }
  return false;
}

function hasInsecureRedisSecret(env: Record<string, string | undefined>): boolean {
  const redisPassword = env.REDIS_PASSWORD?.trim() ?? '';
  const redisUrl = env.REDIS_URL?.trim() ?? '';

  if (redisPassword === DEV_DEFAULT_REDIS_PASSWORD) {
    return true;
  }

  if (redisUrl) {
    try {
      const parsed = new URL(redisUrl);
      const urlPass = decodeURIComponent(parsed.password || '');
      if (!urlPass || urlPass === DEV_DEFAULT_REDIS_PASSWORD) {
        return true;
      }
      return false;
    } catch {
      return !redisUrl.includes('@') || redisUrl.includes(`:${DEV_DEFAULT_REDIS_PASSWORD}@`);
    }
  }

  return redisPassword.length === 0;
}

/**
 * Validates that NO development defaults or weak encryption keys are active in production.
 * Must run before NestJS / HTTP bootstrap when NODE_ENV === 'production'.
 */
export function assertProductionSecretsSafe(
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV !== 'production') {
    return;
  }

  const jwtSecret = env.JWT_SECRET?.trim() ?? '';
  if (!jwtSecret || jwtSecret.length < 32 || KNOWN_DEV_SECRETS.has(jwtSecret)) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: Production deployment requires a secure ENCRYPTION_KEY or JWT_SECRET (minimum 32 characters, not .env.example default).'
    );
  }

  // Browsers may only call the API from the real app domains.
  const origins = (env.CORS_ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  if (!origins.length) {
    throw new Error('CRITICAL SECURITY CONFIGURATION: Production deployment requires CORS_ALLOWED_ORIGINS (comma-separated https app URLs).');
  }
  const badOrigin = origins.find((o) => !/^https:\/\/[^/\s]+$/.test(o) || /localhost|127\.0\.0\.1|\[::1\]/i.test(o));
  if (badOrigin) {
    throw new Error(`CRITICAL SECURITY CONFIGURATION: CORS origin "${badOrigin}" must be an https URL without a path, and not localhost.`);
  }
  if (env.ALLOW_LOCAL_AUTH_DEBUG === 'true') {
    throw new Error('CRITICAL SECURITY CONFIGURATION: ALLOW_LOCAL_AUTH_DEBUG must not be enabled in production.');
  }

  if (hasDefaultPostgresSecret(env)) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: Production deployment cannot use the default .env.example POSTGRES_PASSWORD / DATABASE_URL credential.'
    );
  }

  if (hasInsecureRedisSecret(env)) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: Production deployment requires a non-empty, non-default REDIS_PASSWORD or authenticated REDIS_URL.'
    );
  }

  const singleEncKey = env.ENCRYPTION_KEY?.trim();
  if (singleEncKey && KNOWN_DEV_SECRETS.has(singleEncKey)) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: Production deployment cannot use the default .env.example ENCRYPTION_KEY.'
    );
  }

  const { rawKeysByVersion, activeVersion } = parseEncryptionKeysEnv(env);
  if (activeVersion < 2) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION: Production deployment requires CURRENT_ENCRYPTION_KEY_VERSION >= 2 with 32-byte Base64 or HKDF keys.'
    );
  }

  const activeRawKey = rawKeysByVersion.get(activeVersion);
  if (!activeRawKey) {
    throw new Error(
      `CRITICAL SECURITY CONFIGURATION: Active encryption key version v${activeVersion} is missing from ENCRYPTION_KEYS_JSON / ENCRYPTION_KEY.`
    );
  }

  for (const [version, raw] of rawKeysByVersion.entries()) {
    if (version >= 2) {
      deriveVersionedEncryptionKey(raw, version);
    } else if (KNOWN_DEV_SECRETS.has(raw)) {
      throw new Error(
        'CRITICAL SECURITY CONFIGURATION: Legacy v1 key in ENCRYPTION_KEYS_JSON cannot use .env.example placeholder strings in production.'
      );
    }
  }
}
