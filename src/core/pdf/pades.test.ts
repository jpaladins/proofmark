// @vitest-environment node
import { beforeAll, expect, test } from 'vitest'
import { PDFDocument, PDFHexString } from 'pdf-lib'
import { bytesToHex, type Bytes } from '@/core/hash/sha256'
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

/** An ordinary (non-timestamp) CMS signature dictionary, as a PAdES/CAdES signing tool would add. */
const SIG_DICT = (range: string, contentsHex: string) =>
  `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange ${range} /Contents <${contentsHex}> >>`

/** Appends an incremental update holding one more signature object whose /ByteRange covers the result. */
function appendSignature(pdf: Uint8Array, cms: string): Uint8Array {
  const contentsHex = cms.toUpperCase().padEnd(4096, '0')
  const range = (a: number, b: number, c: number) => `[0 ${a} ${b} ${c}]`.padEnd(40, ' ')
  const head = `\n9000 0 obj\n`
  const build = (r: string) => latin1(pdf) + head + SIG_DICT(r, contentsHex) + '\nendobj\n'
  const draft = build(range(0, 0, 0))
  const a = draft.indexOf(`<${contentsHex}>`)
  const b = a + contentsHex.length + 2
  const final = build(range(a, b, draft.length - b))
  return Uint8Array.from(final, (ch) => ch.charCodeAt(0))
}

test('ignores an ordinary signature on an unsealed PDF', async () => {
  const doc = await newDoc()
  const ctx = doc.context
  ctx.register(
    ctx.obj({
      Type: 'Sig',
      Filter: 'Adobe.PPKLite',
      SubFilter: 'adbe.pkcs7.detached',
      ByteRange: [0, 10, 20, 30],
      Contents: PDFHexString.of(bytesToHex(issued)),
    }),
  )
  const pdf = await doc.save({ useObjectStreams: false })
  expect(latin1(pdf)).toContain('/SubFilter /adbe.pkcs7.detached')
  expect(await verifyPdfSeal(pdf, { trustPem: tsa.trustPem })).toEqual({ kind: 'none' })
  const appended = appendSignature(await (await newDoc()).save({ useObjectStreams: false }), bytesToHex(issued))
  expect(await verifyPdfSeal(appended, { trustPem: tsa.trustPem })).toEqual({ kind: 'none' })
})

test('reports a sealed PDF signed afterwards as modified', async () => {
  // Another signer's CMS that ProofMark cannot read: what matters is that the seal no longer covers the file.
  const signed = appendSignature(sealed, '3082DEADBEEF')
  expect(await verifyPdfSeal(signed, { trustPem: tsa.trustPem })).toEqual({ kind: 'modified' })
})

test('reports a PDF with two document timestamps as modified', async () => {
  // Sealing an already sealed document: the new timestamp covers the whole file, the old one does not.
  const twice = await sealPdf(await PDFDocument.load(sealed), (hex) => tsa.timestamp(hex), { trustPem: tsa.trustPem })
  expect(latin1(twice).match(/\/Type \/DocTimeStamp/g)).toHaveLength(2)
  expect(await verifyPdfSeal(twice, { trustPem: tsa.trustPem })).toEqual({ kind: 'modified' })
}, 20_000)
