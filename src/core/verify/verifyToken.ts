import * as pkijs from 'pkijs'
import type { Bytes } from '@/core/hash/sha256'
import { certificateFromPem, DIGICERT_ROOT_G4 } from '@/core/trust'
import { parseTimeStampToken, signedDataOf, signerCertificate } from '@/core/tsa/rfc3161'

/** One outcome of the offline token verification; the UI maps ids to localized labels. */
export type TokenCheck = { id: 'token' | 'imprint' | 'signature' | 'chain'; ok: boolean }

/** Offline verification of an RFC 3161 token: covered hash, CMS signature, and chain to the pinned root. */
export async function verifyTimestampToken(
  token: Bytes,
  expectedSha256Hex: string,
  opts: { trustPem?: string } = {},
): Promise<TokenCheck[]> {
  try {
    const signed = signedDataOf(token)
    const info = parseTimeStampToken(token)
    return [
      { id: 'imprint', ok: info.imprintHex === expectedSha256Hex.toLowerCase() },
      await signatureCheck(signed),
      await chainCheck(signed, info.genTime, opts.trustPem ?? DIGICERT_ROOT_G4),
    ]
  } catch {
    return [{ id: 'token', ok: false }]
  }
}

const ID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4'
const DIGESTS: Record<string, string> = {
  '2.16.840.1.101.3.4.2.1': 'SHA-256',
  '2.16.840.1.101.3.4.2.2': 'SHA-384',
  '2.16.840.1.101.3.4.2.3': 'SHA-512',
}

/**
 * Verifies the CMS signature of a timestamp token. pkijs' SignedData.verify insists on the
 * original data for TSTInfo content, but here only the hash is known (the imprint check covers
 * it), so the signed-attributes path is reproduced directly: messageDigest must equal the digest
 * of the TSTInfo, and the signature must verify over the DER-encoded signed attributes.
 */
async function signatureCheck(signed: pkijs.SignedData): Promise<TokenCheck> {
  const fail: TokenCheck = { id: 'signature', ok: false }
  try {
    const signerInfo = signed.signerInfos[0]
    const cert = signerCertificate(signed)
    const hashName = DIGESTS[signerInfo.digestAlgorithm.algorithmId]
    const eContent = signed.encapContentInfo.eContent
    if (!cert || !hashName || !eContent || !signerInfo.signedAttrs) return fail
    const digestAttr = signerInfo.signedAttrs.attributes.find((a) => a.type === ID_MESSAGE_DIGEST)
    if (!digestAttr) return fail
    const declared = new Uint8Array(digestAttr.values[0].valueBlock.valueHexView)
    const actual = new Uint8Array(await crypto.subtle.digest(hashName, eContent.getValue()))
    if (declared.length !== actual.length || declared.some((b, i) => b !== actual[i])) return fail
    const ok = await pkijs
      .getCrypto(true)
      .verifyWithPublicKey(
        signerInfo.signedAttrs.encodedValue,
        signerInfo.signature,
        cert.subjectPublicKeyInfo,
        signerInfo.signatureAlgorithm,
        hashName,
      )
    return ok ? { id: 'signature', ok: true } : fail
  } catch {
    return fail
  }
}

const EKU_OID = '2.5.29.37'
const KP_TIME_STAMPING = '1.3.6.1.5.5.7.3.8'

/** RFC 3161 §2.3: the TSA certificate must carry a critical extendedKeyUsage of exactly id-kp-timeStamping. */
function isTimeStampingCert(cert: pkijs.Certificate): boolean {
  const ext = cert.extensions?.find((e) => e.extnID === EKU_OID)
  if (!ext?.critical) return false
  const eku = ext.parsedValue instanceof pkijs.ExtKeyUsage ? ext.parsedValue : undefined
  const purposes = eku?.keyPurposes ?? []
  return purposes.length === 1 && purposes[0] === KP_TIME_STAMPING
}

const derOf = (c: pkijs.Certificate) => new Uint8Array(c.toSchema().toBER(false))
const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

async function chainCheck(signed: pkijs.SignedData, at: Date, trustPem: string): Promise<TokenCheck> {
  const fail: TokenCheck = { id: 'chain', ok: false }
  try {
    const root = certificateFromPem(trustPem)
    const leaf = signerCertificate(signed)
    if (!leaf) return fail
    if (!isTimeStampingCert(leaf)) return fail
    const sameCert = (a: pkijs.Certificate, b: pkijs.Certificate) => bytesEqual(derOf(a), derOf(b))
    // DigiCert also ships a cross-certificate for G4 issued by an older root; drop it so the
    // chain terminates at the pinned self-signed anchor.
    const intermediates = (signed.certificates ?? []).filter(
      (c): c is pkijs.Certificate =>
        c instanceof pkijs.Certificate && !sameCert(c, leaf) && !(c.subject.isEqual(root.subject) && !c.issuer.isEqual(c.subject)),
    )
    const engine = new pkijs.CertificateChainValidationEngine({
      trustedCerts: [root],
      certs: [...intermediates, leaf],
      checkDate: at,
    })
    const result = await engine.verify()
    // The engine treats the last local certificate as the leaf and de-duplicates by content, so
    // check it validated exactly the signer's certificate, up to exactly the pinned root.
    const path = result.certificatePath ?? []
    const bound =
      result.result === true &&
      path.length > 0 &&
      sameCert(path[0], leaf) &&
      sameCert(path[path.length - 1], root)
    return bound ? { id: 'chain', ok: true } : fail
  } catch {
    return fail
  }
}
