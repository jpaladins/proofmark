import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import App from '@/App'
import { useRoute } from './router'

beforeEach(() => {
  window.history.replaceState(null, '', '/proofmark/it/')
  document.documentElement.classList.remove('dark')
  try {
    localStorage.clear()
  } catch {
    /* storage may be unavailable */
  }
})
afterEach(() => window.history.replaceState(null, '', '/proofmark/it/'))

describe('header', () => {
  test('shows the brand and the zero-knowledge badge', () => {
    render(<App />)
    expect(screen.getAllByText('ProofMark')[0]).toBeInTheDocument()
    expect(screen.getByText('Zero-Knowledge: i file vengono elaborati solo nel tuo browser')).toBeInTheDocument()
  })

  test('navigation switches between Certifica and Verifica', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/esisteva/i)
    await user.click(screen.getByRole('link', { name: 'Verifica' }))
    expect(window.location.pathname).toBe('/proofmark/it/verifica')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/verifica/i)
    await user.click(screen.getByRole('link', { name: 'Certifica' }))
    expect(window.location.pathname).toBe('/proofmark/it/')
  })

  test('the theme toggle switches the dark class on <html>', async () => {
    const user = userEvent.setup()
    render(<App />)
    const toggle = screen.getByRole('button', { name: /tema/i })
    await user.click(toggle)
    expect(document.documentElement).toHaveClass('dark')
    await user.click(toggle)
    expect(document.documentElement).not.toHaveClass('dark')
  })
})

describe('router', () => {
  function Probe() {
    const r = useRoute()
    return (
      <p>
        {r.page}|{r.hashParams.get('sha256')}
      </p>
    )
  }

  test('exposes the sha256 fragment on /verifica', () => {
    window.history.replaceState(null, '', '/proofmark/it/verifica#sha256=abc')
    render(<Probe />)
    expect(screen.getByText('verify|abc')).toBeInTheDocument()
  })

  test('falls back to / for unknown paths and follows history', () => {
    window.history.replaceState(null, '', '/proofmark/it/nope')
    render(<Probe />)
    expect(screen.getByText('certify|')).toBeInTheDocument()
    act(() => {
      window.history.pushState(null, '', '/proofmark/it/verifica')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(screen.getByText('verify|')).toBeInTheDocument()
  })
})

test('the site title is always visible, not only on wide screens', () => {
  render(<App />)
  const brand = screen.getByRole('link', { name: 'ProofMark' })
  const title = within(brand).getByText('ProofMark')
  expect(title.className).not.toMatch(/(^|\s)(hidden|sr-only)(\s|$)/)
})

test('the footer credits the developer', () => {
  render(<App />)
  const footer = screen.getByRole('contentinfo')
  expect(footer).toHaveTextContent('Developed by JPaladins')
  expect(within(footer).getByRole('link', { name: 'JPaladins' })).toHaveAttribute('href', 'https://github.com/jpaladins')
})

test('the developer credit shows the JPaladins logo for the light and the dark theme', () => {
  render(<App />)
  const link = within(screen.getByRole('contentinfo')).getByRole('link', { name: 'JPaladins' })
  const logos = link.querySelectorAll('img')
  expect(logos).toHaveLength(2)
  expect(logos[0].getAttribute('src')).toMatch(/jpaladins-logo-light/)
  expect(logos[0].className).toMatch(/dark:hidden/)
  expect(logos[1].getAttribute('src')).toMatch(/jpaladins-logo-dark/)
  expect(logos[1].className).toMatch(/(^|\s)hidden(\s|$)/)
  expect(logos[1].className).toMatch(/dark:block/)
})

test('the footer names the AGPL licence and links the source code', () => {
  render(<App />)
  const footer = screen.getByRole('contentinfo')
  expect(footer).toHaveTextContent('licenza AGPL-3.0')
  expect(footer).toHaveTextContent('Nessun cookie, solo statistiche anonime delle visite.')
  expect(footer).not.toHaveTextContent('MIT')
  expect(within(footer).getByRole('link', { name: 'Codice sorgente' })).toHaveAttribute('href', 'https://github.com/jpaladins/proofmark')
})
