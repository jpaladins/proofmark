import { Award, Bitcoin, Download, FileJson, FileText, Loader2, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { Lang } from '@/i18n'
import { hashFile, type HashProgress as Progress } from '@/core/hash/hashFile'
import type { Check } from '@/core/verify/check'
import {
  buildAttestato,
  checkBitcoin,
  EvidenceError,
  loadEvidence,
  offlineVerified,
  verifyOffline,
  type Evidence,
} from '@/flow/verify'
import { defaultCertifyDeps } from '@/flow/useCertify'
import { certLang } from '@/core/cert/certificate'
import { trackEvent } from '../analytics'
import { CheckList } from '../components/CheckList'
import { DropZone } from '../components/DropZone'
import { Fingerprint } from '../components/Fingerprint'
import { HashProgress } from '../components/HashProgress'
import { TimestampOption } from '../components/TimestampOption'
import { Alert, Button } from '../components/primitives'
import { downloadBytes } from '../download'
import { proofFileNames } from '@/core/cert/fileNames'
import { useLang, useT } from '../LangContext'
import { useRoute } from '../router'

export type VerifyPageDeps = {
  hashFile: (file: File, onProgress: (p: Progress) => void) => Promise<string>
  loadEvidence: (file: File, lang: Lang) => Promise<Evidence>
  verifyOffline: (zipSha256: string, ev: Evidence, lang: Lang) => Promise<Check[]>
  checkBitcoin: typeof checkBitcoin
  buildAttestato: (
    ev: Evidence,
    upgraded: { ots: Uint8Array<ArrayBuffer>; block: number; blockTime: Date },
    opts: { timestamp: boolean },
  ) => ReturnType<typeof buildAttestato>
}

const defaultDeps: VerifyPageDeps = {
  hashFile,
  loadEvidence,
  verifyOffline,
  checkBitcoin: (ev, lang) => checkBitcoin(ev, lang),
  buildAttestato: async (ev, upgraded, opts) => {
    const { renderAttestato } = await import('@/core/pdf/renderAttestato')
    return buildAttestato(ev, upgraded, { renderAttestato, sealPdf: defaultCertifyDeps.sealPdf }, opts)
  },
}

function Slot({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
      {children}
    </div>
  )
}

export function VerifyPage({ deps = defaultDeps }: { deps?: VerifyPageDeps }) {
  const { hashParams } = useRoute()
  const lang = useLang()
  const all = useT()
  const t = all.verify
  const fromQr = /^[0-9a-f]{64}$/.test(hashParams.get('sha256') ?? '') ? hashParams.get('sha256')! : undefined
  const [zip, setZip] = useState<File>()
  const [evidenceFile, setEvidenceFile] = useState<File>()
  const [busy, setBusy] = useState<'verify' | 'bitcoin' | 'attestato'>()
  const [progress, setProgress] = useState<Progress>()
  const [error, setError] = useState<string>()
  const [checks, setChecks] = useState<Check[]>()
  const [evidence, setEvidence] = useState<Evidence>()
  const [bitcoin, setBitcoin] = useState<Awaited<ReturnType<VerifyPageDeps['checkBitcoin']>>>()
  const [attestato, setAttestato] = useState<
    Awaited<ReturnType<VerifyPageDeps['buildAttestato']>> & { timestampRequested: boolean }
  >()
  // Checked by default and not remembered.
  const [timestamp, setTimestamp] = useState(true)
  const [attestatoError, setAttestatoError] = useState<string>()

  // A result only describes the files it was computed from: drop it as soon as either changes.
  function clearResult() {
    setError(undefined)
    setChecks(undefined)
    setEvidence(undefined)
    setBitcoin(undefined)
    setAttestato(undefined)
    setAttestatoError(undefined)
  }
  const chooseZip = (f: File) => {
    clearResult()
    setZip(f)
  }
  const chooseEvidence = (f: File) => {
    clearResult()
    setEvidenceFile(f)
  }

  const canVerify = !!zip && (!!evidenceFile || !!fromQr) && !busy

  async function verify() {
    if (!zip) return
    setBusy('verify')
    clearResult()
    try {
      const sha256 = await deps.hashFile(zip, setProgress)
      if (!evidenceFile && fromQr) {
        trackEvent(sha256 === fromQr ? 'verify-ok' : 'verify-problems')
        setChecks([
          sha256 === fromQr
            ? { id: 'hash', status: 'ok', label: t.qrOk }
            : { id: 'hash', status: 'fail', label: t.qrFail, detail: t.qrFailDetail(sha256, fromQr) },
        ])
        return
      }
      const ev = await deps.loadEvidence(evidenceFile!, lang)
      setEvidence(ev)
      const result = await deps.verifyOffline(sha256, ev, lang)
      trackEvent(offlineVerified(result) ? 'verify-ok' : 'verify-problems')
      setChecks(result)
    } catch (err) {
      setError(err instanceof EvidenceError ? err.message : t.failed)
    } finally {
      setBusy(undefined)
      setProgress(undefined)
    }
  }

  async function runBitcoin() {
    if (!evidence) return
    setBusy('bitcoin')
    setAttestato(undefined)
    setAttestatoError(undefined)
    try {
      setBitcoin(await deps.checkBitcoin(evidence, lang))
    } finally {
      setBusy(undefined)
    }
  }

  // Browsers block or prompt on several downloads from one click, so each file gets its own button.
  async function generateAttestato() {
    if (!evidence || !bitcoin?.upgraded) return
    setBusy('attestato')
    setAttestatoError(undefined)
    try {
      const res = await deps.buildAttestato(evidence, bitcoin.upgraded, { timestamp })
      trackEvent(`attestation-${certLang(res.certificate)}-${res.sealed ? 'digicert' : 'plain'}`)
      if (timestamp && !res.sealed) trackEvent('digicert-failed')
      setAttestato({ ...res, timestampRequested: timestamp })
    } catch {
      setAttestatoError(t.attestationError)
    } finally {
      setBusy(undefined)
    }
  }

  const names = attestato ? proofFileNames(attestato.certificate) : undefined
  const downloads = attestato
    ? [
        {
          label: t.downloadPdf,
          icon: FileText,
          run: () => downloadBytes(attestato.pdf, names!.pdf, 'application/pdf'),
        },
        {
          label: t.downloadJson,
          icon: FileJson,
          run: () => downloadBytes(attestato.json, names!.json, 'application/json'),
        },
        {
          label: t.downloadOts,
          icon: Download,
          run: () => downloadBytes(attestato.ots, names!.ots, 'application/vnd.opentimestamps.v1'),
        },
      ]
    : []

  const allChecks = checks ? [...checks, ...(bitcoin ? [bitcoin.check] : [])] : undefined
  const failed = allChecks?.some((c) => c.status === 'fail')
  // The attestation is only issued for a receipt that fully verified offline.
  const canIssue = !!checks && offlineVerified(checks)

  return (
    <div className="max-w-3xl">
      <h1 className="font-serif text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">{t.title}</h1>
      <p className="mt-5 max-w-[60ch] text-lg leading-relaxed text-ink-2">{t.intro}</p>

      {fromQr && (
        <div className="mt-8 rounded-xl border border-line bg-surface p-5">
          <p className="text-sm font-medium text-ink-2">{t.qrExpected}</p>
          <p className="mt-2 break-all font-mono text-sm text-ink">{fromQr}</p>
          <p className="mt-2 text-sm text-muted">{t.qrHint}</p>
        </div>
      )}

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <Slot title={t.zipSlot}>
          <DropZone compact onFile={chooseZip} disabled={!!busy} label={t.dragZip} />
        </Slot>
        <Slot title={t.evidenceSlot}>
          <DropZone
            compact
            onFile={chooseEvidence}
            disabled={!!busy}
            label={t.dragEvidence}
            inputLabel={t.evidenceInput}
            accept=".pdf,.json,application/pdf,application/json"
            multipleMessage={t.single}
            validate={async (f) => (/\.(pdf|json)$/i.test(f.name) ? undefined : t.evidenceFormat)}
          />
        </Slot>
      </div>

      <div className="mt-6 flex items-center gap-4">
        <Button onClick={verify} disabled={!canVerify}>
          {busy === 'verify' ? <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <ShieldCheck aria-hidden className="size-4" />}
          {t.button}
        </Button>
      </div>

      {busy === 'verify' && (
        <div className="mt-6">
          <HashProgress progress={progress} />
        </div>
      )}

      {error && (
        <div className="mt-6">
          <Alert tone="danger" title={t.cannotVerify}>
            {error}
          </Alert>
        </div>
      )}

      {allChecks && (
        <section aria-label={t.result} className="mt-10 [animation:pm-reveal_.4s_ease-out_both]">
          <h2 className="font-serif text-2xl font-semibold tracking-tight">
            {failed ? t.problems : t.done}
          </h2>
          {evidence && (
            <div className="mt-4">
              <Fingerprint hash={evidence.cert.file.sha256} size="md" />
            </div>
          )}
          <div className="mt-6">
            <CheckList checks={allChecks} />
          </div>

          {evidence && (
            <div className="mt-6 flex flex-wrap gap-3">
              <Button variant="secondary" onClick={runBitcoin} disabled={!!busy}>
                {busy === 'bitcoin' ? <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <Bitcoin aria-hidden className="size-4" />}
                {t.checkBitcoin}
              </Button>
              {bitcoin?.upgraded && canIssue && !attestato && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                  <Button onClick={generateAttestato} disabled={!!busy}>
                    {busy === 'attestato' ? <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <Award aria-hidden className="size-4" />}
                    {t.generate}
                  </Button>
                  <TimestampOption checked={timestamp} onChange={setTimestamp} disabled={!!busy} />
                </div>
              )}
            </div>
          )}
          {attestato && (
            <div className="mt-6 rounded-xl border border-emerald/30 bg-emerald-soft p-5">
              <p className="text-sm font-medium text-ink">{t.ready(attestato.certificate.opentimestamps.block!)}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {downloads.map(({ label, icon: Icon, run }, i) => (
                  <Button key={label} variant={i === 0 ? undefined : 'secondary'} onClick={run}>
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {attestato?.timestampRequested && !attestato.sealed && (
            <div className="mt-4">
              <Alert tone="warning" title={all.errors.timestamp} />
            </div>
          )}
          {attestatoError && (
            <div className="mt-4">
              <Alert tone="warning" title={t.attestationTitle}>
                {attestatoError}
              </Alert>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
