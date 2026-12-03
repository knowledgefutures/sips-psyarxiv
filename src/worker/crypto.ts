/** Hashes and random tokens, from Web Crypto. */

/** URL-safe base64 without padding (RFC 4648 §5). */
export function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** `byteLength` random bytes as base64url: 32 bytes make 43 characters. */
export function randomToken(byteLength = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)))
}

/** SHA-256 of bytes, or of a string's UTF-8. */
export async function sha256(data: string | BufferSource): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
}

/** SHA-256 as lowercase hex. */
export async function sha256Hex(data: string | BufferSource): Promise<string> {
  return [...(await sha256(data))].map((b) => b.toString(16).padStart(2, '0')).join('')
}
