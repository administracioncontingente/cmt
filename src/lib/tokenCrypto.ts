import crypto from 'crypto';
import { getJwtSecret } from '@/lib/jwtConfig';

const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

/**
 * Derives a 32-byte symmetric encryption key for stored third-party OAuth tokens.
 */
function getTokenEncryptionKey(): Buffer {
  const dedicatedKey = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (dedicatedKey) {
    return crypto.createHash('sha256').update(dedicatedKey, 'utf8').digest();
  }
  const secretBytes = getJwtSecret();
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from(secretBytes), Buffer.from(':agsch-oauth-token-v1', 'utf8')]))
    .digest();
}

/**
 * Encrypts a sensitive token string with AES-256-GCM using a random 96-bit IV.
 * Idempotent if the value already has the `enc:v1:` envelope prefix.
 */
export function encryptSecret(plaintext: string | null | undefined): string | null {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    return plaintext ?? null;
  }
  if (plaintext.startsWith(ENCRYPTED_PREFIX)) {
    return plaintext;
  }

  const key = getTokenEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts a stored `enc:v1:` token, or passes through legacy plaintext values seamlessly.
 */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (typeof stored !== 'string' || stored.length === 0) {
    return stored ?? null;
  }
  if (!stored.startsWith(ENCRYPTED_PREFIX)) {
    // Legacy plaintext token: return as-is so active connections continue working until refreshed
    return stored;
  }

  const rest = stored.slice(ENCRYPTED_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw new Error('Formato inválido de token cifrado');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const encrypted = Buffer.from(cipherB64, 'base64url');

  const key = getTokenEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
