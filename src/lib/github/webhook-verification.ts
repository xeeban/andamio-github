/**
 * Webhook Signature Verification
 *
 * Verifies GitHub webhook payloads using HMAC SHA-256 signatures.
 * Every incoming webhook must be verified before processing.
 */

import { env } from "~/env";

/**
 * Verify the HMAC SHA-256 signature of a GitHub webhook payload.
 *
 * @param payload - The raw request body as a string
 * @param signature - The X-Hub-Signature-256 header value (sha256=...)
 * @returns true if the signature is valid
 */
export async function verifyWebhookSignature(
  payload: string,
  signature: string,
): Promise<boolean> {
  const secret = env.GITHUB_WEBHOOK_SECRET;

  if (!secret) {
    throw new Error(
      "GITHUB_WEBHOOK_SECRET not configured. Cannot verify webhook signatures.",
    );
  }

  if (!signature.startsWith("sha256=")) {
    return false;
  }

  const sigHex = signature.slice("sha256=".length);

  // Use Web Crypto API (works in Node.js and Edge runtime)
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const computedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Constant-time comparison
  if (computedHex.length !== sigHex.length) {
    return false;
  }

  let mismatch = 0;
  for (let i = 0; i < computedHex.length; i++) {
    mismatch |= computedHex.charCodeAt(i) ^ sigHex.charCodeAt(i);
  }

  return mismatch === 0;
}
