import { useCallback, useRef, useState } from 'react'
import { hashFile } from '@/core/hash/hashFile'
import type { Lang } from '@/i18n'
import { stampHash } from '@/core/ots/ots'
import {
  CertifyError,
  runCertification,
  type CertifyDeps,
  type CertifyErrorCode,
  type CertifyResult,
  type StepId,
  type StepState,
} from './certify'

// pdf-lib, fontkit, the fonts and the seal code (asn1js, pkijs) are only needed at the last steps:
// load them on demand.
export const defaultCertifyDeps: CertifyDeps = {
  hashFile,
  stampHash: (h, signal) => stampHash(h, { signal }),
  renderAttestato: async (...args) => (await import('@/core/pdf/renderAttestato')).renderAttestato(...args),
  sealPdf: async (doc, signal) => {
    const [{ sealPdf }, { requestTimestamp }] = await Promise.all([import('@/core/pdf/pades'), import('@/core/tsa/client')])
    return sealPdf(doc, (h) => requestTimestamp(h, { signal }))
  },
}

const IDLE: Record<StepId, StepState> = {
  hash: { status: 'idle' },
  ots: { status: 'idle' },
  cert: { status: 'idle' },
  tsa: { status: 'idle' },
}

type Declared = { author?: string; title?: string }

export function useCertify(deps: CertifyDeps = defaultCertifyDeps) {
  const [steps, setSteps] = useState(IDLE)
  const [result, setResult] = useState<CertifyResult>()
  /** A code, not a text: the page words it in its current language. */
  const [error, setError] = useState<CertifyErrorCode>()
  const [running, setRunning] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const last = useRef<
    { file: File; declared?: Declared; lang: Lang; timestamp: boolean; resume: { sha256?: string } } | undefined
  >(undefined)

  const run = useCallback(
    async (file: File, declared: Declared | undefined, lang: Lang, timestamp: boolean, resume: { sha256?: string }) => {
      controller.current?.abort()
      const ctrl = new AbortController()
      controller.current = ctrl
      last.current = { file, declared, lang, timestamp, resume }
      setError(undefined)
      setResult(undefined)
      setRunning(true)
      try {
        const res = await runCertification(
          { file, declared, lang, timestamp },
          deps,
          (id, s) => !ctrl.signal.aborted && setSteps((prev) => ({ ...prev, [id]: s })),
          ctrl.signal,
          resume,
        )
        if (!ctrl.signal.aborted) setResult(res)
      } catch (err) {
        if (ctrl.signal.aborted) return
        if (err instanceof CertifyError) {
          last.current = { file, declared, lang, timestamp, resume: err.resume }
          setError(err.code)
        } else {
          setError('unexpected')
        }
      } finally {
        if (!ctrl.signal.aborted) setRunning(false)
      }
    },
    [deps],
  )

  const start = useCallback(
    (file: File, declared: Declared | undefined, lang: Lang, timestamp: boolean) => {
      setSteps(IDLE)
      void run(file, declared, lang, timestamp, {})
    },
    [run],
  )

  /** Retries in `lang` (the page's current language), or in the language of the failed run. */
  const retry = useCallback(
    (lang?: Lang) => {
      const prev = last.current
      if (prev) void run(prev.file, prev.declared, lang ?? prev.lang, prev.timestamp, prev.resume)
    },
    [run],
  )

  const reset = useCallback(() => {
    controller.current?.abort()
    last.current = undefined
    setSteps(IDLE)
    setResult(undefined)
    setError(undefined)
    setRunning(false)
  }, [])

  return { steps, result, error, running, start, retry, reset }
}
