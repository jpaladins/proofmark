// PAdES document timestamp (ISO 32000-2 /DocTimeStamp, SubFilter ETSI.RFC3161): the whole PDF
// except the /Contents hole is hashed and sealed with an RFC 3161 token, which Adobe Acrobat shows
// as a document timestamp.
import * as asn1js from 'asn1js'
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib'
import { bytesToHex, hexToBytes, type Bytes } from '@/core/hash/sha256'
import { parseTimeStampToken } from '@/core/tsa/rfc3161'
import { verifyTimestampToken } from '@/core/verify/verifyToken'

const CONTENTS_BYTES = 16_384
const CONTENTS_HEX = CONTENTS_BYTES * 2
const BYTE_RANGE_SLOT = '**********'
const BYTE_RANGE_PLACEHOLDER = `[ 0 /${BYTE_RANGE_SLOT} /${BYTE_RANGE_SLOT} /${BYTE_RANGE_SLOT} ]`

/** Outcome of checking a PDF's last document timestamp; the UI maps kinds to localized text. */
export type SealStatus =
  | { kind: 'none' }
  | { kind: 'valid'; genTime: Date; serialHex: string }
  | { kind: 'modified' }
  | { kind: 'invalid' }

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

async function sha256Hex(...parts: Uint8Array[]): Promise<string> {
  const total = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) {
    total.set(p, off)
    off += p.length
  }
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', total)))
}

/** Adds a document timestamp signature to the PDF and returns the sealed bytes. */
export async function sealPdf(
  doc: PDFDocument,
  timestamp: (sha256Hex: string) => Promise<{ token: Uint8Array }>,
  opts: { trustPem?: string } = {},
): Promise<Bytes> {
  const ctx = doc.context
  const byteRange = PDFArray.withContext(ctx)
  byteRange.push(PDFNumber.of(0))
  for (let i = 0; i < 3; i++) byteRange.push(PDFName.of(BYTE_RANGE_SLOT))
  const sigRef = ctx.register(
    ctx.obj({
      Type: 'DocTimeStamp',
      Filter: 'Adobe.PPKLite',
      SubFilter: 'ETSI.RFC3161',
      ByteRange: byteRange,
      Contents: PDFHexString.of('0'.repeat(CONTENTS_HEX)),
    }),
  )
  const page = doc.getPage(0)
  const widgetRef = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      Rect: [0, 0, 0, 0],
      V: sigRef,
      T: PDFString.of('ProofMark'),
      F: 132,
      P: page.ref,
    }),
  )
  page.node.addAnnot(widgetRef)
  doc.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [widgetRef], SigFlags: 3 }))

  const pdf = new Uint8Array(await doc.save({ useObjectStreams: false }))
  const text = latin1(pdf)
  const rangeAt = text.indexOf(BYTE_RANGE_PLACEHOLDER)
  const a = text.indexOf(`<${'0'.repeat(CONTENTS_HEX)}>`)
  if (rangeAt < 0 || a < 0) throw new Error('Signature placeholder not found in the PDF.')
  const b = a + CONTENTS_HEX + 2
  const range = `[0 ${a} ${b} ${pdf.length - b}]`
  if (range.length > BYTE_RANGE_PLACEHOLDER.length) throw new Error('ByteRange is too long for its placeholder.')
  pdf.set(ascii(range.padEnd(BYTE_RANGE_PLACEHOLDER.length, ' ')), rangeAt)

  const covered = await sha256Hex(pdf.subarray(0, a), pdf.subarray(b))
  const { token } = await timestamp(covered)
  const checks = await verifyTimestampToken(new Uint8Array(token), covered, opts)
  if (!checks.every((c) => c.ok)) throw new Error('The timestamp token does not cover the document or is not trusted.')
  const tokenHex = bytesToHex(token).toUpperCase()
  if (tokenHex.length > CONTENTS_HEX) throw new Error('The timestamp token is too large for the seal.')
  pdf.set(ascii(tokenHex.padEnd(CONTENTS_HEX, '0')), a + 1)
  return pdf
}

const BYTE_RANGE = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g
const OBJ_START = /\d+\s+\d+\s+obj\b/g
const DOC_TIMESTAMP = /\/SubFilter\s*\/ETSI\.RFC3161\b|\/Type\s*\/DocTimeStamp\b/

/**
 * The /ByteRange of every document timestamp in the file. Other signatures (an ordinary PAdES or
 * CAdES signature added later by the user) also carry a /ByteRange, so each one is kept only if the
 * object holding it is an RFC 3161 document timestamp.
 */
function docTimeStampRanges(text: string): number[][] {
  const starts = [...text.matchAll(OBJ_START)].map((m) => m.index)
  const ranges: number[][] = []
  for (const m of text.matchAll(BYTE_RANGE)) {
    const from = starts.findLast((s) => s < m.index) ?? 0
    const end = text.indexOf('endobj', m.index)
    if (DOC_TIMESTAMP.test(text.slice(from, end < 0 ? text.length : end))) ranges.push(m.slice(1).map(Number))
  }
  return ranges
}

/**
 * Checks the document timestamp in a PDF: coverage, imprint, signature and chain. ProofMark writes
 * exactly one, covering the whole file; a second one, or anything written after it (such as a later
 * signature), means the document is no longer the one that was sealed.
 */
export async function verifyPdfSeal(pdf: Uint8Array, opts: { trustPem?: string } = {}): Promise<SealStatus> {
  const ranges = docTimeStampRanges(latin1(pdf))
  if (ranges.length === 0) return { kind: 'none' }
  if (ranges.length > 1) return { kind: 'modified' }
  const [start, a, b, c] = ranges[0]
  if (start !== 0 || a >= b || b + c !== pdf.length) return { kind: 'modified' }
  if (pdf[a] !== 0x3c || pdf[b - 1] !== 0x3e) return { kind: 'invalid' }

  let token: Bytes
  try {
    const raw = hexToBytes(latin1(pdf.subarray(a + 1, b - 1)))
    const parsed = asn1js.fromBER(raw)
    if (parsed.offset <= 0) throw new Error('bad DER')
    token = raw.slice(0, parsed.offset)
  } catch {
    return { kind: 'invalid' }
  }
  const covered = await sha256Hex(pdf.subarray(0, a), pdf.subarray(b))
  const checks = await verifyTimestampToken(token, covered, opts)
  // A bad signature or chain outranks a bad imprint: the token itself cannot be trusted.
  if (checks.some((x) => x.id !== 'imprint' && !x.ok)) return { kind: 'invalid' }
  if (checks.some((x) => !x.ok)) return { kind: 'modified' }
  const info = parseTimeStampToken(token)
  return { kind: 'valid', genTime: info.genTime, serialHex: info.serialHex }
}
