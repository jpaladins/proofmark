import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import App from '@/App'
import { CSP } from '@/csp'
import { ROUTES } from '@/pages'
import { PrivacyPage } from './pages/PrivacyPage'

beforeEach(() => window.history.replaceState(null, '', '/proofmark/it/'))
afterEach(() => window.history.replaceState(null, '', '/proofmark/it/'))

/** External hosts the CSP lets the site talk to, reduced to their registrable domain. */
function cspDomains(): string[] {
  const connect = CSP.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src '))!
  return connect
    .split(' ')
    .slice(1)
    .filter((s) => s.startsWith('https://'))
    .map((s) => new URL(s.replace('*.', 'x.')).hostname.split('.').slice(-2).join('.'))
}

describe('Privacy e sicurezza', () => {
  test('is linked from the footer and has its own address', async () => {
    const user = userEvent.setup()
    render(<App />)
    const footer = screen.getByRole('contentinfo')
    await user.click(within(footer).getByRole('link', { name: 'Privacy e sicurezza' }))
    expect(window.location.pathname).toBe('/proofmark/it/privacy')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Privacy e sicurezza')
  })

  test('opens directly from its URL', () => {
    window.history.replaceState(null, '', '/proofmark/it/privacy')
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Privacy e sicurezza')
  })

  test('is published as its own static page', () => {
    expect(ROUTES.en.privacy).toBe('/privacy')
    expect(ROUTES.it.privacy).toBe('/it/privacy')
  })

  test('states plainly that the archive never leaves the device', () => {
    render(<PrivacyPage />)
    expect(screen.getAllByText(/non lascia mai il tuo dispositivo/).length).toBeGreaterThan(0)
  })
})

describe.each(['/proofmark/it/privacy', '/proofmark/privacy'])('privacy page at %s', (path) => {
  beforeEach(() => window.history.replaceState(null, '', path))

  test('discloses every external service the site is allowed to contact', () => {
    const { container } = render(<PrivacyPage />)
    const text = container.textContent ?? ''
    const domains = cspDomains()
    expect(domains.sort()).toEqual(['blockstream.info', 'eternitywall.com', 'goatcounter.com', 'jpaladins.com', 'opentimestamps.org'])
    for (const domain of domains) expect(text).toContain(domain)
  })

  test('names the timestamp relay and DigiCert, and never claims more than the seal gives', () => {
    const { container } = render(<PrivacyPage />)
    const text = container.textContent ?? ''
    expect(text).toContain('tsa.jpaladins.com')
    expect(text).toContain('DigiCert')
    expect(text).not.toMatch(/qualif|data certa|legally certain/i)
  })

  test('discloses every value stored in the browser', () => {
    const { container } = render(<PrivacyPage />)
    expect(container.textContent).toContain('pm-theme')
    expect(container.textContent).toContain('pm:lang')
  })

  test('explains that the support link opens Ko-fi and loads nothing from it', () => {
    const { container } = render(<PrivacyPage />)
    expect(container.textContent).toContain('Ko-fi')
  })
})

describe('what the timestamp relay receives', () => {
  test.each([
    [
      '/proofmark/privacy',
      'a SHA-256 hash of the PDF being issued, computed on the document before the timestamp is embedded — not the archive, not its name',
    ],
    [
      '/proofmark/it/privacy',
      "un hash SHA-256 del PDF in emissione, calcolato sul documento prima che vi sia incorporata la marca temporale — non l'archivio, non il suo nome",
    ],
  ])('is stated at %s', (path, wording) => {
    window.history.replaceState(null, '', path)
    const { container } = render(<PrivacyPage />)
    expect(container.textContent).toContain(wording)
  })
})

describe('personal data statement', () => {
  test.each([
    ['/proofmark/privacy', /processes no personal data/, 'the timestamp relay sees only the IP address and time of a timestamp request'],
    [
      '/proofmark/it/privacy',
      /non tratta dati personali/,
      "il relay per la marca temporale vede solo l'indirizzo IP e l'orario di una richiesta di marca",
    ],
  ])('at %s, is qualified for the timestamp relay', (path, blanket, relay) => {
    window.history.replaceState(null, '', path)
    const { container } = render(<PrivacyPage />)
    expect(container.textContent).not.toMatch(blanket)
    expect(container.textContent).toContain(relay)
  })
})

describe.each([
  [
    '/proofmark/privacy',
    {
      sent: 'the address of the page (never the part after #)',
      sentMore: 'the referring site, the page title and the screen width',
      notStored: 'the IP address and the full browser identification are not stored',
      derived: 'the country, browser and operating system',
      query: 'any query string in the address',
      events: 'receipt issued',
      images: 'apart from the statistics requests described above',
    },
  ],
  [
    '/proofmark/it/privacy',
    {
      sent: "l'indirizzo della pagina (mai la parte dopo #)",
      sentMore: 'il sito di provenienza, il titolo della pagina e la larghezza dello schermo',
      notStored: "l'indirizzo IP e l'identificazione completa del browser non vengono salvati",
      derived: 'il paese, il browser e il sistema operativo',
      query: "l'eventuale parte dopo ? nell'indirizzo",
      events: 'ricevuta emessa',
      images: 'a parte le richieste delle statistiche descritte sopra',
    },
  ],
])('anonymous statistics at %s', (path, copy) => {
  beforeEach(() => window.history.replaceState(null, '', path))

  test('names GoatCounter and says what it receives and keeps', () => {
    const { container } = render(<PrivacyPage />)
    const text = container.textContent ?? ''
    expect(text).toContain('GoatCounter')
    expect(text).toContain('jpaladins.goatcounter.com')
    expect(text).toContain(copy.sent)
    expect(text).toContain(copy.sentMore)
    expect(text).toContain(copy.notStored)
    expect(text).toContain(copy.events)
    expect(text).toContain(copy.derived)
    expect(text).toContain(copy.query)
    expect(text).toContain(copy.images)
    expect(text).not.toMatch(/usage statistics, tracking|statistiche di utilizzo, pixel/i)
  })
})
