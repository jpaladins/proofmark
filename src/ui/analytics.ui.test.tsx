import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PDFDocument } from 'pdf-lib'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '@/App'
import type { CertifyDeps } from '@/flow/certify'
import { buildAttestato, checkBitcoin, verifyOffline } from '@/flow/verify'
import { BLOCK_358391, CONFIRMED_OTS, PENDING_HASH, PENDING_OTS, pendingCert } from '@/test/certFixtures'
import { trackEvent, trackPageview } from './analytics'
import { LangProvider } from './LangContext'
import { CertifyPage } from './pages/CertifyPage'
import { VerifyPage, type VerifyPageDeps } from './pages/VerifyPage'

vi.mock('./analytics', () => ({ trackEvent: vi.fn(), trackPageview: vi.fn(), resetAnalytics: vi.fn() }))
vi.mock('./download', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./download')>()),
  downloadBytes: vi.fn(),
}))

const PK = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])
const HEX = 'a'.repeat(64)
const events = () => vi.mocked(trackEvent).mock.calls.map((c) => c[0])
const pageviews = () => vi.mocked(trackPageview).mock.calls.map((c) => c[0])

beforeEach(() => {
  vi.mocked(trackEvent).mockClear()
  vi.mocked(trackPageview).mockClear()
  window.history.replaceState(null, '', '/proofmark/')
})
afterEach(() => window.history.replaceState(null, '', '/proofmark/'))

describe('pageviews', () => {
  test('one per page shown, without any fragment', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(pageviews()).toEqual(['/proofmark/'])
    await user.click(screen.getByRole('link', { name: 'Verify' }))
    expect(pageviews()).toEqual(['/proofmark/', '/proofmark/verify'])
  })

  test('an old Italian QR link counts once, as the Italian verify page', () => {
    window.history.replaceState(null, '', `/proofmark/verifica#sha256=${HEX}`)
    render(<App />)
    expect(pageviews()).toEqual(['/proofmark/it/verifica'])
  })
})

describe('certification events', () => {
  function fakeDeps(over: Partial<CertifyDeps> = {}): CertifyDeps {
    const doc = { save: vi.fn(async () => new Uint8Array([1])) } as unknown as PDFDocument
    return {
      hashFile: vi.fn(async () => PENDING_HASH),
      stampHash: vi.fn(async () => PENDING_OTS),
      renderAttestato: vi.fn(async () => doc),
      sealPdf: vi.fn(async () => new Uint8Array([2])),
      ...over,
    }
  }

  async function certify(deps: CertifyDeps, opts: { uncheck?: boolean } = {}) {
    const user = userEvent.setup()
    render(
      <LangProvider>
        <CertifyPage deps={deps} />
      </LangProvider>,
    )
    await user.upload(screen.getByLabelText('Select .zip archive'), new File([PK], 'opera.zip'))
    const summary = await screen.findByRole('region', { name: 'Selected archive' })
    if (opts.uncheck) await user.click(within(summary).getByRole('checkbox', { name: 'Add a DigiCert timestamp to the document' }))
    await user.click(within(summary).getByRole('button', { name: 'Certify archive' }))
    return user
  }

  test('a sealed receipt', async () => {
    await certify(fakeDeps())
    await screen.findByRole('region', { name: 'Receipt generated' })
    expect(events()).toEqual(['receipt-en-digicert'])
  })

  test('a receipt without the DigiCert timestamp', async () => {
    await certify(fakeDeps(), { uncheck: true })
    await screen.findByRole('region', { name: 'Receipt generated' })
    expect(events()).toEqual(['receipt-en-plain'])
  })

  test('a receipt whose DigiCert timestamp failed', async () => {
    await certify(fakeDeps({ sealPdf: vi.fn(async () => Promise.reject(new Error('relay down'))) }))
    await screen.findByRole('region', { name: 'Receipt generated' })
    expect(events()).toEqual(['receipt-en-plain', 'digicert-failed'])
  })

  test('a retry after a failure counts the receipt once', async () => {
    const stampHash = vi.fn().mockRejectedValueOnce(new Error('calendars down')).mockResolvedValue(PENDING_OTS)
    const user = await certify(fakeDeps({ stampHash }))
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    await screen.findByRole('region', { name: 'Receipt generated' })
    expect(events()).toEqual(['receipt-en-digicert'])
  })
})

describe('verification events', () => {
  function verifyDeps(hash = PENDING_HASH): VerifyPageDeps {
    const receipt = pendingCert(undefined, { lang: 'en' })
    receipt.file.name = 'opera.zip'
    const doc = { save: vi.fn(async () => new Uint8Array([1])) } as unknown as PDFDocument
    return {
      hashFile: vi.fn(async () => hash),
      loadEvidence: vi.fn(async () => ({ cert: receipt, ots: PENDING_OTS })),
      verifyOffline,
      checkBitcoin: (ev, lang) =>
        checkBitcoin(ev, lang, {
          upgradeOts: async () => ({ ots: CONFIRMED_OTS, changed: true }),
          verifyOtsOnline: async () => BLOCK_358391,
        }),
      buildAttestato: (ev, upgraded, opts) => buildAttestato(ev, upgraded, { renderAttestato: async () => doc }, opts),
    }
  }

  async function verify(deps: VerifyPageDeps) {
    window.history.replaceState(null, '', '/proofmark/verify')
    const user = userEvent.setup()
    render(
      <LangProvider>
        <VerifyPage deps={deps} />
      </LangProvider>,
    )
    await user.upload(screen.getByLabelText('Select .zip archive'), new File([PK], 'opera.zip'))
    await user.upload(
      screen.getByLabelText('Select receipt or attestation (PDF or JSON)'),
      new File(['{}'], 'opera_receipt.json', { type: 'application/json' }),
    )
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    await screen.findByRole('list', { name: 'Verification result' })
    return user
  }

  test('a successful verification, then an attestation whose timestamp failed', async () => {
    const user = await verify(verifyDeps())
    expect(events()).toEqual(['verify-ok'])
    await user.click(screen.getByRole('button', { name: 'Check Bitcoin confirmation (needs a connection)' }))
    await user.click(await screen.findByRole('button', { name: 'Generate attestation' }))
    await screen.findByRole('button', { name: 'Download PDF attestation' })
    // No seal function in these deps: the attestation is issued without the timestamp.
    expect(events()).toEqual(['verify-ok', 'attestation-en-plain', 'digicert-failed'])
  })

  test('a verification that finds problems', async () => {
    await verify(verifyDeps('b'.repeat(64)))
    expect(events()).toEqual(['verify-problems'])
  })
})
