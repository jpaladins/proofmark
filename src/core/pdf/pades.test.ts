// @vitest-environment node
import { beforeAll, expect, test } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { Bytes } from '@/core/hash/sha256'
import { parseTimeStampToken } from '@/core/tsa/rfc3161'
import { makeTestTsa } from '@/test/testTsa'
import { sealPdf, verifyPdfSeal } from './pades'

let tsa: Awaited<ReturnType<typeof makeTestTsa>>
let sealed: Uint8Array
let issued: Bytes

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const byteRange = (pdf: Uint8Array) => latin1(pdf).match(/\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\]/)!.slice(1).map(Number)

async function newDoc() {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200]).drawText('ProofMark')
  return doc
}

beforeAll(async () => {
  tsa = await makeTestTsa()
  sealed = await sealPdf(
    await newDoc(),
    async (hex) => {
      const r = await tsa.timestamp(hex)
      issued = r.token
      return r
    },
    { trustPem: tsa.trustPem },
  )
}, 30_000)

test('seals a PDF that Acrobat recognises', async () => {
  const text = latin1(sealed)
  expect(text).toContain('/Type /DocTimeStamp')
  expect(text).toContain('/SubFilter /ETSI.RFC3161')
  const [start, a, b, c] = byteRange(sealed)
  expect(start).toBe(0)
  expect(b + c).toBe(sealed.length)
  expect(b - a).toBe(16_384 * 2 + 2)
  const status = await verifyPdfSeal(sealed, { trustPem: tsa.trustPem })
  expect(status).toEqual({
    kind: 'valid',
    genTime: parseTimeStampToken(issued).genTime,
    serialHex: parseTimeStampToken(issued).serialHex,
  })
})

test('reports an unsealed PDF as none', async () => {
  expect(await verifyPdfSeal(await (await newDoc()).save())).toEqual({ kind: 'none' })
})

test('reports one changed byte outside /Contents as modified', async () => {
  const tampered = new Uint8Array(sealed)
  tampered[20] ^= 0x01
  expect(await verifyPdfSeal(tampered, { trustPem: tsa.trustPem })).toEqual({ kind: 'modified' })
})

test('reports bytes appended after sealing as modified', async () => {
  const appended = new Uint8Array([...sealed, ...new TextEncoder().encode('\n% extra\n')])
  expect(await verifyPdfSeal(appended, { trustPem: tsa.trustPem })).toEqual({ kind: 'modified' })
})

test('reports a token from another root as invalid', async () => {
  expect(await verifyPdfSeal(sealed)).toEqual({ kind: 'invalid' })
})

test('refuses to embed a token that does not cover the document', async () => {
  const wrong = async () => tsa.timestamp('ef'.repeat(32))
  await expect(sealPdf(await newDoc(), wrong, { trustPem: tsa.trustPem })).rejects.toThrow(/does not cover/)
}, 20_000)
