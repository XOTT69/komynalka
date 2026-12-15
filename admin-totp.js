import {timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeAdminTotpSecret(value) {
  const secret = String(value || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z2-7]{32}$/.test(secret)) return null;
  const key = new Uint8Array(20);
  let bits = 0, accumulator = 0, index = 0;
  for (const character of secret) {
    accumulator = (accumulator << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    key[index++] = (accumulator >>> bits) & 255;
  }
  return key;
}

export async function adminTotpCounter(secret, otp, now = Date.now()) {
  if (typeof otp !== 'string' || !/^\d{6}$/.test(otp)) return null;
  const key = await crypto.subtle.importKey('raw', secret, {name: 'HMAC', hash: 'SHA-1'}, false, ['sign']);
  const current = Math.floor(now / 30000);
  for (const counter of [current, current - 1, current + 1]) {
    if (counter < 0) continue;
    const bytes = new DataView(new ArrayBuffer(8));
    bytes.setBigUint64(0, BigInt(counter));
    const mac = new DataView(await crypto.subtle.sign('HMAC', key, bytes));
    const offset = mac.getUint8(mac.byteLength - 1) & 15;
    const otpValue = (mac.getUint32(offset) & 0x7fffffff) % 1000000;
    if (timingSafeEqual(Buffer.from(String(otpValue).padStart(6, '0')), Buffer.from(otp))) return counter;
  }
  return null;
}
