import { scrypt, timingSafeEqual } from 'node:crypto';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';

const SCRYPT = Object.freeze({N: 2 ** 14, r: 8, p: 5});
const WORKERS_PBKDF2_LIMIT = 100000;
const COMMON_PASSWORDS = new Set(['12345678','123456789','1234567890','password','password1','qwerty123','qwertyui','11111111','00000000','1q2w3e4r','iloveyou','пароль123','йцукенгш']);
const PASSWORD_KEY_BYTES = 32;

const encoder = new TextEncoder();

function toHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

function fromHex(value) {
  if (typeof value !== 'string' || value.length % 2 || !/^[a-f0-9]+$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g).map(part => Number.parseInt(part, 16)));
}

function randomHex(size = 16) {
  return toHex(crypto.getRandomValues(new Uint8Array(size)));
}

export function passwordPolicy(password) {
  const value = String(password || '');
  if (value.length < 8) return 'PASSWORD_TOO_SHORT';
  if (value.length > 128) return 'PASSWORD_TOO_LONG';
  if (!/[\p{L}\p{N}]/u.test(value)) return 'PASSWORD_TOO_WEAK';
  if (COMMON_PASSWORDS.has(value.toLowerCase())) return 'PASSWORD_TOO_WEAK';
  return null;
}

export function validLogin(login) {
  const value = String(login || '').trim().toLowerCase();
  return value.length >= 2 && value.length <= 80 && /^[\p{L}\p{N}._@+\-]+$/u.test(value);
}

export async function sha256Hex(value) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(value)))));
}

function deriveScrypt(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, PASSWORD_KEY_BYTES, {...SCRYPT, maxmem: 32 * 1024 * 1024},
      (error, key) => error ? reject(error) : resolve(key));
  });
}

async function deriveLegacy(password, salt, iterations) {
  if (iterations > WORKERS_PBKDF2_LIMIT) {
    // The same PBKDF2-SHA256 output, including for verifiers created outside Workers.
    return pbkdf2(sha256, encoder.encode(password), salt, {c: iterations, dkLen: PASSWORD_KEY_BYTES});
  }
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, material, PASSWORD_KEY_BYTES * 8);
  return new Uint8Array(bits);
}

// enforcePolicy=false — лише для переходу вже наявного, перевіреного пароля на новий хеш.
export async function createPasswordVerifier(password, {enforcePolicy = true} = {}) {
  const policyError = enforcePolicy ? passwordPolicy(password) : null;
  if (policyError) throw new Error(policyError);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await deriveScrypt(String(password), salt);
  return {algorithm: 'scrypt-v1', salt: toHex(salt), hash: toHex(hash)};
}

export async function verifyPassword(password, verifier) {
  if (!verifier || !['scrypt-v1', 'PBKDF2-SHA256'].includes(verifier.algorithm)) return false;
  const salt = fromHex(verifier.salt), expected = fromHex(verifier.hash);
  if (!salt?.length || expected?.length !== PASSWORD_KEY_BYTES) return false;
  if (verifier.algorithm === 'scrypt-v1') {
    return salt.length === 16 && timingSafeEqual(await deriveScrypt(String(password), salt), expected);
  }
  const iterations = Number(verifier.iterations);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  return timingSafeEqual(await deriveLegacy(String(password), salt, iterations), expected);
}

export function createOpaqueToken(bytes = 32) {
  return randomHex(bytes);
}

export function sessionToken(login) {
  const encoded = btoa(unescape(encodeURIComponent(String(login)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `s1.${encoded}.${createOpaqueToken(32)}`;
}

export function parseSessionToken(token) {
  const match = /^s1\.([A-Za-z0-9_-]{3,160})\.([a-f0-9]{64})$/.exec(String(token || ''));
  if (!match) return null;
  try {
    const base = match[1].replace(/-/g, '+').replace(/_/g, '/');
    // Preserve the canonical key casing of imported legacy accounts. New logins are
    // lowercase, but older KV keys may be mixed-case and belong to a different DO.
    const login = decodeURIComponent(escape(atob(base + '='.repeat((4 - base.length % 4) % 4)))).trim();
    return validLogin(login) ? {login, token: match[0]} : null;
  } catch { return null; }
}
