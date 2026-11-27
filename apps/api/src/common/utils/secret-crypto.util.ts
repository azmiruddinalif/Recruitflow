import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const ENCODING_PREFIX = 'encv1';

function deriveKey(): Buffer {
  const secret = process.env.AI_ENCRYPTION_KEY || '';
  return createHash('sha256').update(secret).digest();
}

/**
 * Encrypts a provider API key for storage. Stored form: encv1:<ivHex>:<authTagHex>:<cipherHex>
 */
export function encryptProviderSecret(plainText: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [ENCODING_PREFIX, iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':');
}

/**
 * Decrypts a provider API key previously stored with encryptProviderSecret.
 * Falls back to returning the raw value for legacy plaintext records so existing
 * deployments do not lose access while they are re-saved through the settings UI.
 */
export function decryptProviderSecret(storedValue: string): string {
  const parts = storedValue.split(':');
  if (parts.length !== 4 || parts[0] !== ENCODING_PREFIX) {
    return storedValue;
  }

  const [, ivHex, authTagHex, cipherHex] = parts;
  const key = deriveKey();
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Masks an encrypted or plaintext secret for safe display in API responses and UI forms.
 * Never returns the raw secret value.
 */
export function maskSecretValue(storedValue: string | null | undefined): string | null {
  if (!storedValue) {
    return null;
  }
  try {
    const plain = decryptProviderSecret(storedValue);
    if (plain.length > 8) {
      return `••••••••••••${plain.slice(-4)}`;
    }
  } catch {
    // Ignore decryption error when masking
  }
  return '••••••••••••';
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|apikey|api_key|privatekey|accesskey|webhook|credential|auth_tag/i;

/**
 * Recursively strips or redacts sensitive keys from notification and audit log metadata
 * so internal secrets are never exposed through notifications or activity feeds.
 */
export function sanitizeSensitiveMetadata<T>(input: T): T {
  if (input === null || input === undefined || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeSensitiveMetadata(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      clean[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = sanitizeSensitiveMetadata(value);
    } else {
      clean[key] = value;
    }
  }
  return clean as T;
}
