// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import worker, { ALLOWED_ORIGINS } from './index'

const TSQ = 'application/timestamp-query'
const TSR = 'application/timestamp-reply'
const ORIGIN = 'https://jpaladins.github.io'
const URL_ = 'https://tsa.jpaladins.com/'
const post = (body: BodyInit, type = TSQ, origin: string | null = ORIGIN) =>
  new Request(URL_, {
    method: 'POST',
    headers: { 'Content-Type': type, ...(origin ? { Origin: origin } : {}) },
    body,
  })
const der = (n = 59) => new Uint8Array([0x30, ...new Array(n - 1).fill(1)])

afterEach(() => vi.unstubAllGlobals())

describe('tsa relay', () => {
  test('allows exactly the site and the local dev/preview origins', () => {
    expect(ALLOWED_ORIGINS).toEqual(['https://jpaladins.github.io', 'http://localhost:5173', 'http://localhost:4173'])
  })

  test('answers the preflight for the Vite dev origin', async () => {
    const res = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } }))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
  })

  test('grants CORS on the reply to the Vite preview origin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0x30, 9]), { headers: { 'Content-Type': TSR } })))
    const res = await worker.fetch(post(der(), TSQ, 'http://localhost:4173'))
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4173')
  })

  test('rejects other methods with 405', async () => {
    const res = await worker.fetch(new Request(URL_))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST, OPTIONS')
  })

  test('answers the CORS preflight for allowed origins', async () => {
    const res = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: ORIGIN } }))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  test('answers the preflight from other origins without granting CORS', async () => {
    const res = await worker.fetch(new Request(URL_, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  test('rejects a wrong content type with 415', async () => {
    expect((await worker.fetch(post(der(), 'text/plain'))).status).toBe(415)
  })

  test('rejects bodies over 1 KB with 413', async () => {
    expect((await worker.fetch(post(der(1025)))).status).toBe(413)
  })

  test('stops reading an unbounded streamed body after 1 KB and answers 413', async () => {
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += 256
        c.enqueue(new Uint8Array(256).fill(0x30))
      },
    })
    const request = new Request(URL_, {
      method: 'POST',
      headers: { 'Content-Type': TSQ },
      body: endless,
      duplex: 'half',
    } as RequestInit)
    expect((await worker.fetch(request)).status).toBe(413)
    expect(pulled).toBeLessThan(8 * 1024)
  })

  test('rejects bodies that are not a DER SEQUENCE with 400', async () => {
    expect((await worker.fetch(post(new Uint8Array([0x31, 1, 2])))).status).toBe(400)
  })

  test('forwards a valid request to DigiCert and relays the reply', async () => {
    const upstream = vi.fn(async () => new Response(new Uint8Array([0x30, 9]), { headers: { 'Content-Type': TSR } }))
    vi.stubGlobal('fetch', upstream)
    const body = der()
    const res = await worker.fetch(post(body))
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://timestamp.digicert.com')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('Content-Type')).toBe(TSQ)
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(body)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe(TSR)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0x30, 9]))
  })

  test('does not grant CORS to other origins on the reply', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0x30, 9]), { headers: { 'Content-Type': TSR } })))
    const res = await worker.fetch(post(der(), TSQ, 'https://evil.example'))
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  test('returns 502 when DigiCert fails or answers another type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 503 })))
    expect((await worker.fetch(post(der()))).status).toBe(502)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html/>', { headers: { 'Content-Type': 'text/html' } })))
    expect((await worker.fetch(post(der()))).status).toBe(502)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect((await worker.fetch(post(der()))).status).toBe(502)
  })
})
