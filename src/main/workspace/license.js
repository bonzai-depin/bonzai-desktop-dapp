import { verify, sign } from 'node:crypto';
// Receipts of the retired paid checkout, kept for scripts/workspace/checkout.mjs. Nothing in the app checks one.
export const PRODUCT = 'bonzai-company-workspace-v1';
export const PRICE = Object.freeze({ currency: 'USDC', units: '1000000', decimals: 6, label: '1 USDC' });
export function signLicense(payload, privateKey) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { body, signature: sign(null, Buffer.from(body), privateKey).toString('base64url') };
}
export function verifyLicense(receipt, publicKey, workspaceId, allowTest = false) {
  try {
    if (!publicKey || !receipt?.body || receipt.body.length > 12000 || !verify(null, Buffer.from(receipt.body), publicKey, Buffer.from(receipt.signature, 'base64url'))) return null;
    const p = JSON.parse(Buffer.from(receipt.body, 'base64url').toString());
    if (p.product !== PRODUCT || p.workspaceId !== workspaceId || p.perpetual !== true || !p.purchaseId || !Number.isFinite(p.issuedAt) || p.issuedAt > Date.now() + 60000 || (!allowTest && p.test)) return null;
    return p;
  } catch { return null; }
}
