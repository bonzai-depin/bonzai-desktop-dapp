// Node's crypto in a browser: the polyfill the renderer already ships, with every member it has, plus
// what it lacks and main-process code uses: row identifiers and the constant-time comparison.
import polyfill from 'crypto-browserify';
export const randomUUID = () => globalThis.crypto.randomUUID();
export const webcrypto = globalThis.crypto;
/** As Node's: compares two byte arrays of equal length without stopping at the first difference. */
export function timingSafeEqual(a, b) {
  const x = new Uint8Array(a.buffer || a, a.byteOffset || 0, a.byteLength), y = new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength);
  if (x.length !== y.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
export const { prng, pseudoRandomBytes, rng, randomBytes, Hash, createHash, Hmac, createHmac, getHashes, pbkdf2, pbkdf2Sync, Cipher, createCipher, Cipheriv, createCipheriv, Decipher, createDecipher, Decipheriv, createDecipheriv, getCiphers, listCiphers, DiffieHellmanGroup, createDiffieHellmanGroup, getDiffieHellman, createDiffieHellman, DiffieHellman, createSign, Sign, createVerify, Verify, createECDH, publicEncrypt, privateEncrypt, publicDecrypt, privateDecrypt, randomFill, randomFillSync, createCredentials, constants } = polyfill;
export default { ...polyfill, randomUUID, webcrypto, timingSafeEqual };
