import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
const PREFIX = 'v1';
function deriveKey(secret) {
    return createHash('sha256').update(secret, 'utf8').digest();
}
export function encryptSecret(plain, secret) {
    if (secret.length < 16) {
        throw new Error('USER_KEYS_SECRET must be at least 16 characters long');
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [PREFIX, iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}
export function decryptSecret(payload, secret) {
    if (secret.length < 16) {
        throw new Error('USER_KEYS_SECRET must be at least 16 characters long');
    }
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== PREFIX) {
        throw new Error('Malformed encrypted payload');
    }
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
export function keyHint(key) {
    const trimmed = key.trim();
    if (trimmed.length <= 8)
        return `****${trimmed.slice(-2)}`;
    return `****${trimmed.slice(-4)}`;
}
//# sourceMappingURL=secret-box.js.map