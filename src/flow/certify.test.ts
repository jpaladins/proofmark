// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import type { PDFDocument } from 'pdf-lib'
import { CONFIRMED_OTS, PENDING_HASH, PENDING_OTS } from '@/test/certFixtures'
import { messages } from '@/i18n'
import { OtsError } from '@/core/ots/format'
import { noteText, REMINDER_DELAY_MS, runCertification, type CertifyDeps, type StepId, type StepState } from './certify'

const SEALED = new Uint8Array([7, 7, 7])
const zip = () => new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'opera.zip')

function fakeDeps(over: Partial<CertifyDeps> = {}): CertifyDeps {
  const doc = { save: vi.fn(async () => new Uint8Array([9, 9, 9])) } as unknown as PDFDocument
  return {
    hashFile: vi.fn(async (_f, onProgress) => {
      onProgress({ bytesDone: 4, total: 4, mbPerSec: 100, etaSec: 0 })
      return PENDING_HASH
    }),
    stampHash: vi.fn(async () => PENDING_OTS),
    renderAttestato: vi.fn(async () => doc),
    sealPdf: vi.fn(async () => SEALED),
    ...over,
  }
}

function recorder() {
  const log: [StepId, StepState['status']][] = []
  const last: Partial<Record<StepId, StepState>> = {}
  const seen: [StepId, StepState][] = []
  return {
    log,
    last,
    seen,
    onStep: (id: StepId, s: StepState) => {
      seen.push([id, s])
      log.push([id, s.status])
      last[id] = s
    },
  }
}

describe('runCertification', () => {
  test('runs hash → Bitcoin → receipt and returns the receipt with its proof', async () => {
    const rec = recorder()
    const before = Date.now()
    const res = await runCertification({ file: zip(), declared: { author: 'Ada' }, lang: 'it', timestamp: false }, fakeDeps(), rec.onStep)
    expect(rec.log.filter(([, s]) => s === 'done').map(([id]) => id)).toEqual(['hash', 'ots', 'cert'])
    expect(rec.seen.find(([id, st]) => id === 'hash' && st.hashProgress)?.[1].hashProgress).toEqual({
      bytesDone: 4,
      total: 4,
      mbPerSec: 100,
      etaSec: 0,
    })
    expect(res.certificate.kind).toBe('ricevuta')
    expect(res.certificate.declared?.author).toBe('Ada')
    expect(res.pdf).toEqual(new Uint8Array([9, 9, 9]))
    expect(res.ots).toEqual(PENDING_OTS)
    expect(JSON.parse(res.json).id).toBe(res.certificate.id)
    const requested = new Date(res.certificate.requestedAt).getTime()
    expect(requested).toBeGreaterThanOrEqual(before - 1000)
    expect(res.reminderAfter.getTime()).toBe(requested + REMINDER_DELAY_MS)
  })

  test('stops with a retry message and no receipt when no calendar answers', async () => {
    const rec = recorder()
    const deps = fakeDeps({ stampHash: vi.fn(async () => Promise.reject(new OtsError('network', 'x'))) })
    await expect(runCertification({ file: zip(), lang: 'it', timestamp: false }, deps, rec.onStep)).rejects.toMatchObject({
      step: 'ots',
      resume: { sha256: PENDING_HASH },
    })
    expect(rec.last.ots).toMatchObject({ status: 'error', note: { kind: 'error', code: 'ots' } })
    expect(rec.last.cert).toBeUndefined()
    expect(deps.renderAttestato).not.toHaveBeenCalled()
  })

  test('reports step notes as language-independent data, worded at render in either language', async () => {
    const rec = recorder()
    const res = await runCertification({ file: zip(), lang: 'en', timestamp: false }, fakeDeps(), rec.onStep)
    expect(rec.last.ots).toMatchObject({ status: 'done', note: { kind: 'calendars', count: 1 } })
    expect(rec.seen.find(([id, st]) => id === 'hash' && st.note)?.[1].note).toEqual({ kind: 'percent', value: 100 })
    expect(noteText({ kind: 'calendars', count: 1 }, messages('en'))).toBe('1 calendar')
    expect(noteText({ kind: 'calendars', count: 3 }, messages('it'))).toBe('3 calendari')
    expect(noteText({ kind: 'percent', value: 42 }, messages('it'))).toBe('42%')
    expect(res.certificate.lang).toBe('en')

    const failing = recorder()
    const deps = fakeDeps({ stampHash: vi.fn(async () => Promise.reject(new OtsError('network', 'x'))) })
    await expect(runCertification({ file: zip(), lang: 'en', timestamp: false }, deps, failing.onStep)).rejects.toMatchObject({
      step: 'ots',
      code: 'ots',
    })
    expect(failing.last.ots?.note).toEqual({ kind: 'error', code: 'ots' })
    expect(noteText(failing.last.ots!.note!, messages('en'))).toBe('Could not reach the Bitcoin calendars. Check your connection and try again.')
    expect(noteText(failing.last.ots!.note!, messages('it'))).toBe(
      'Impossibile raggiungere i calendari Bitcoin. Controlla la connessione e riprova.',
    )
  })

  test('rejects a proof that does not commit to the archive hash', async () => {
    const rec = recorder()
    const deps = fakeDeps({ stampHash: vi.fn(async () => CONFIRMED_OTS) })
    await expect(runCertification({ file: zip(), lang: 'it', timestamp: false }, deps, rec.onStep)).rejects.toMatchObject({ step: 'ots' })
    expect(rec.last.ots?.status).toBe('error')
    expect(deps.renderAttestato).not.toHaveBeenCalled()
  })

  test('reports a PDF failure as a retryable error on the last step', async () => {
    const rec = recorder()
    const deps = fakeDeps({ renderAttestato: vi.fn(async () => Promise.reject(new Error('font'))) })
    await expect(runCertification({ file: zip(), lang: 'it', timestamp: false }, deps, rec.onStep)).rejects.toMatchObject({ step: 'cert' })
    expect(rec.last.cert).toMatchObject({ status: 'error', note: { kind: 'error', code: 'pdf' } })
  })

  test('aborting during hashing rejects with AbortError and calls nothing else', async () => {
    const controller = new AbortController()
    const deps = fakeDeps({
      hashFile: vi.fn(async () => {
        controller.abort()
        throw new DOMException('Aborted', 'AbortError')
      }),
    })
    await expect(runCertification({ file: zip(), lang: 'it', timestamp: false }, deps, () => {}, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(deps.stampHash).not.toHaveBeenCalled()
  })

  test('resuming with a known hash skips hashing', async () => {
    const deps = fakeDeps()
    await runCertification({ file: zip(), lang: 'it', timestamp: false }, deps, () => {}, undefined, { sha256: PENDING_HASH })
    expect(deps.hashFile).not.toHaveBeenCalled()
  })

  test('seals the receipt when asked', async () => {
    const rec = recorder()
    const deps = fakeDeps()
    const controller = new AbortController()
    const res = await runCertification({ file: zip(), lang: 'en', timestamp: true }, deps, rec.onStep, controller.signal)
    expect(res.pdf).toEqual(SEALED)
    expect(res.sealed).toBe(true)
    expect(rec.log.filter(([, s]) => s === 'done').map(([id]) => id)).toEqual(['hash', 'ots', 'cert', 'tsa'])
    expect(deps.renderAttestato).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deps.renderAttestato).mock.calls[0][2]).toEqual({ sealed: true })
    expect(vi.mocked(deps.sealPdf).mock.calls[0][1]).toBe(controller.signal)
  })

  test('does not call DigiCert when unchecked', async () => {
    const rec = recorder()
    const deps = fakeDeps()
    const res = await runCertification({ file: zip(), lang: 'en', timestamp: false }, deps, rec.onStep)
    expect(deps.sealPdf).not.toHaveBeenCalled()
    expect(rec.last.tsa).toBeUndefined()
    expect(res.sealed).toBe(false)
    expect(res.pdf).toEqual(new Uint8Array([9, 9, 9]))
    expect(vi.mocked(deps.renderAttestato).mock.calls[0][2]).toEqual({ sealed: false })
  })

  test('falls back to an unsealed receipt when the relay fails', async () => {
    const rec = recorder()
    const deps = fakeDeps({ sealPdf: vi.fn(async () => Promise.reject(new Error('relay down'))) })
    const res = await runCertification({ file: zip(), lang: 'en', timestamp: true }, deps, rec.onStep)
    expect(res.sealed).toBe(false)
    expect(res.pdf).toEqual(new Uint8Array([9, 9, 9]))
    expect(deps.renderAttestato).toHaveBeenCalledTimes(2)
    expect(vi.mocked(deps.renderAttestato).mock.calls[0][2]).toEqual({ sealed: true })
    expect(vi.mocked(deps.renderAttestato).mock.calls[1][2]).toEqual({ sealed: false })
    expect(rec.last.tsa).toMatchObject({ status: 'warn', note: { kind: 'error', code: 'timestamp' } })
    expect(rec.last.cert?.status).toBe('done')
    expect(noteText(rec.last.tsa!.note!, messages('en'))).toBe(
      'The DigiCert timestamp could not be added; the document was issued without it.',
    )
    expect(noteText(rec.last.tsa!.note!, messages('it'))).toBe(
      'Non è stato possibile aggiungere la marca temporale DigiCert; il documento è stato emesso senza.',
    )
  })

  test('aborts during the timestamp step', async () => {
    const controller = new AbortController()
    const deps = fakeDeps({
      sealPdf: vi.fn(async () => {
        controller.abort()
        throw new DOMException('Aborted', 'AbortError')
      }),
    })
    await expect(
      runCertification({ file: zip(), lang: 'en', timestamp: true }, deps, () => {}, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(deps.renderAttestato).toHaveBeenCalledTimes(1)
  })
})
