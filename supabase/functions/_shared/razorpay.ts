// Razorpay helpers shared by the payment functions. Pure Web Crypto + fetch, no imports, so the
// same file runs in the Edge Runtime (Deno) and in the Vitest suite (Node).

const encoder = new TextEncoder()

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Compares in constant time so the check does not leak how many characters matched. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Webhooks: X-Razorpay-Signature is the hex HMAC-SHA256 of the RAW request body, keyed with the
 * webhook secret. The body must be the exact bytes received: parse JSON only after this passes.
 */
export async function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string | undefined): Promise<boolean> {
  if (!signature || !secret) return false
  return timingSafeEqual(await hmacSha256Hex(secret, rawBody), signature.trim().toLowerCase())
}

/** Checkout: razorpay_signature is HMAC-SHA256(order_id + "|" + payment_id) keyed with the API key secret. */
export async function verifyPaymentSignature(orderId: string, paymentId: string, signature: string, keySecret: string): Promise<boolean> {
  return timingSafeEqual(await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`), signature.trim().toLowerCase())
}

/** For tests and local tooling: what Razorpay would send for this body. */
export function signWebhookBody(rawBody: string, secret: string): Promise<string> {
  return hmacSha256Hex(secret, rawBody)
}

export type RazorpayOrder = { id: string; amount: number; currency: string; receipt: string; status: string }

export async function createRazorpayOrder(opts: {
  keyId: string
  keySecret: string
  amountPaise: number
  receipt: string
  notes: Record<string, string>
}): Promise<RazorpayOrder> {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${opts.keyId}:${opts.keySecret}`)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: opts.amountPaise, currency: 'INR', receipt: opts.receipt, notes: opts.notes }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const reason = (body as { error?: { description?: string } }).error?.description ?? res.statusText
    throw new Error(`Razorpay order failed: ${reason}`)
  }
  return body as RazorpayOrder
}
