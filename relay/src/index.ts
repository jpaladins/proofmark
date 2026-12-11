// Cloudflare Worker (tsa.jpaladins.com): relays an RFC 3161 TimeStampReq (≈60 bytes containing
// only a SHA-256 hash) to DigiCert's public TSA, which is HTTP-only and sends no CORS headers.
// The request body is never logged or stored.

const UPSTREAM = 'http://timestamp.digicert.com'
const TSQ = 'application/timestamp-query'
const TSR = 'application/timestamp-reply'
const MAX_BODY = 1024
const UPSTREAM_TIMEOUT_MS = 15_000

/** Browser origins allowed to call the relay: the deployed site plus the Vite dev and preview servers (no wildcard). */
export const ALLOWED_ORIGINS: readonly string[] = [
  'https://jpaladins.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
]

/** CORS headers for an allowed Origin; none otherwise, so the browser blocks the response. */
function cors(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin')
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return { Vary: 'Origin' }
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
}

const text = (request: Request, status: number, body: string) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...cors(request) },
  })

/** Reads at most `max` bytes of the body; returns null as soon as it grows past that. */
async function readCapped(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const out = new Uint8Array(max)
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out.slice(0, length)
    if (length + value.length > max) {
      await reader.cancel()
      return null
    }
    out.set(value, length)
    length += value.length
  }
}

async function relay(request: Request): Promise<Response> {
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (type !== TSQ) return text(request, 415, 'Content-Type must be application/timestamp-query')

  const declared = Number(request.headers.get('Content-Length') ?? '0')
  if (declared > MAX_BODY) return text(request, 413, 'Request too large')
  const body = await readCapped(request, MAX_BODY)
  if (!body) return text(request, 413, 'Request too large')
  if (body.length < 2 || body[0] !== 0x30) return text(request, 400, 'Body must be a DER-encoded TimeStampReq')

  let upstream: Response
  try {
    upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': TSQ },
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
  } catch {
    return text(request, 502, 'Timestamp authority unreachable')
  }
  const upstreamType = (upstream.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (!upstream.ok || upstreamType !== TSR) return text(request, 502, 'Timestamp authority error')

  return new Response(await upstream.arrayBuffer(), {
    status: 200,
    headers: { 'Content-Type': TSR, 'Cache-Control': 'no-store', ...cors(request) },
  })
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'POST') return relay(request)
    if (request.method === 'OPTIONS') {
      const headers: Record<string, string> = cors(request)
      // Preflight details only for allowed origins; others get a bare 204 and the browser refuses.
      if (headers['Access-Control-Allow-Origin']) {
        headers['Access-Control-Allow-Methods'] = 'POST'
        headers['Access-Control-Allow-Headers'] = 'Content-Type'
        headers['Access-Control-Max-Age'] = '86400'
      }
      return new Response(null, { status: 204, headers })
    }
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST, OPTIONS' } })
  },
}
