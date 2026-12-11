import { describe, expect, test } from 'vitest'
import { fixture, fixtureText } from '@/test/fixtures'
import { parseTimeStampResp, signedDataOf } from '@/core/tsa/rfc3161'
import { verifyTimestampToken, type TokenCheck } from './verifyToken'

const HASH = fixtureText('data.sha256')
const TOKEN = parseTimeStampResp(fixture('data.tsr')).token
const byId = (checks: TokenCheck[], id: string) => checks.find((c) => c.id === id)

function withFlippedSignatureByte(token: Uint8Array): Uint8Array<ArrayBuffer> {
  const sig = signedDataOf(new Uint8Array(token)).signerInfos[0].signature.valueBlock.valueHexView
  const tail = sig.slice(-16)
  const copy = new Uint8Array(token)
  outer: for (let i = copy.length - tail.length; i >= 0; i--) {
    for (let j = 0; j < tail.length; j++) if (copy[i + j] !== tail[j]) continue outer
    copy[i + tail.length - 1] ^= 0x01
    return copy
  }
  throw new Error('signature bytes not found in token')
}

describe('verifyTimestampToken', () => {
  test('a genuine DigiCert token passes imprint, signature and chain', async () => {
    const checks = await verifyTimestampToken(TOKEN, HASH)
    expect(checks.map((c) => [c.id, c.ok])).toEqual([
      ['imprint', true],
      ['signature', true],
      ['chain', true],
    ])
  })

  test('an unparseable token fails a dedicated token check', async () => {
    const checks = await verifyTimestampToken(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01]), HASH)
    expect(checks).toEqual([{ id: 'token', ok: false }])
  })

  test('a different archive hash fails the imprint check', async () => {
    const checks = await verifyTimestampToken(TOKEN, '00'.repeat(32))
    expect(byId(checks, 'imprint')).toEqual({ id: 'imprint', ok: false })
  })

  test('a tampered signature fails the signature check without throwing', async () => {
    const checks = await verifyTimestampToken(withFlippedSignatureByte(TOKEN), HASH)
    expect(byId(checks, 'signature')?.ok).toBe(false)
  })

  test('an unrelated trust anchor fails the chain check', async () => {
    const checks = await verifyTimestampToken(TOKEN, HASH, { trustPem: fixtureText('unrelated-root.pem') })
    expect(byId(checks, 'chain')?.ok).toBe(false)
  })
})

test('a signer certificate without the timeStamping EKU fails the chain check', async () => {
  const { makeTestTsa } = await import('@/test/testTsa')
  const rogue = await makeTestTsa({ eku: false })
  const { token } = await rogue.timestamp('cd'.repeat(32))
  const checks = await verifyTimestampToken(token, 'cd'.repeat(32), { trustPem: rogue.trustPem })
  expect(byId(checks, 'chain')).toEqual({ id: 'chain', ok: false })
}, 20_000)

test('a rogue signer duplicated beside DigiCert certificates cannot borrow their chain', async () => {
  const { makeTestTsa } = await import('@/test/testTsa')
  const pkijs = await import('pkijs')
  const rogue = await makeTestTsa()
  const { token } = await rogue.timestamp('ef'.repeat(32))
  const forged = signedDataOf(token)
  const [leaf] = forged.certificates as InstanceType<typeof pkijs.Certificate>[]
  const copy = pkijs.Certificate.fromBER(leaf.toSchema().toBER(false))
  const genuine = (signedDataOf(TOKEN).certificates ?? []).filter((c) => c instanceof pkijs.Certificate)
  forged.certificates = [leaf, copy, ...genuine]
  const info = new pkijs.ContentInfo({ contentType: '1.2.840.113549.1.7.2', content: forged.toSchema(true) })
  const checks = await verifyTimestampToken(new Uint8Array(info.toSchema().toBER(false)), 'ef'.repeat(32))
  expect(byId(checks, 'chain')?.ok).toBe(false)
}, 20_000)
