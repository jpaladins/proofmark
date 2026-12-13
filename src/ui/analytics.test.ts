import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { resetAnalytics, trackEvent, trackPageview } from './analytics'

type GC = { count: (vars: Record<string, unknown>) => void }
const w = window as unknown as { goatcounter?: Partial<GC> }

beforeEach(() => {
  vi.useFakeTimers()
  resetAnalytics()
  delete w.goatcounter
})
afterEach(() => {
  vi.useRealTimers()
  delete w.goatcounter
  window.history.replaceState(null, '', '/')
})

test('counts a pageview with the page path', () => {
  const count = vi.fn()
  w.goatcounter = { count }
  trackPageview('/proofmark/verify')
  expect(count).toHaveBeenCalledWith({ path: '/proofmark/verify' })
})

test('pageviews never include the fragment', () => {
  window.history.replaceState(null, '', '/proofmark/verify#sha256=' + 'a'.repeat(64))
  const count = vi.fn()
  w.goatcounter = { count }
  trackPageview('/proofmark/verify#sha256=' + 'a'.repeat(64))
  const sent = JSON.stringify(count.mock.calls)
  expect(sent).not.toContain('#')
  expect(sent).not.toContain('a'.repeat(64))
  expect(count).toHaveBeenCalledWith({ path: '/proofmark/verify' })
})

test('the first pageview keeps the referrer, later in-app ones send none', () => {
  const count = vi.fn()
  w.goatcounter = { count }
  trackPageview('/proofmark/')
  trackPageview('/proofmark/verify')
  expect(count.mock.calls[0][0]).toEqual({ path: '/proofmark/' })
  expect(count.mock.calls[1][0]).toEqual({ path: '/proofmark/verify', referrer: '' })
})

test('counts a named event, without the page title or the referrer', () => {
  const count = vi.fn()
  w.goatcounter = { count }
  trackEvent('receipt-en-digicert')
  expect(count).toHaveBeenCalledWith({ path: 'receipt-en-digicert', event: true, title: '', referrer: '' })
})

test('queues counts until the script is ready and never throws', () => {
  expect(() => trackPageview('/proofmark/')).not.toThrow()
  expect(() => trackEvent('verify-ok')).not.toThrow()
  const count = vi.fn()
  w.goatcounter = { count }
  vi.advanceTimersByTime(1000)
  expect(count.mock.calls.map((c) => c[0].path)).toEqual(['/proofmark/', 'verify-ok'])

  w.goatcounter = {
    count: () => {
      throw new Error('blocked')
    },
  }
  expect(() => trackEvent('verify-problems')).not.toThrow()
})

test('drops queued counts if the script never loads (e.g. an ad blocker)', () => {
  trackEvent('verify-ok')
  vi.advanceTimersByTime(60_000)
  const count = vi.fn()
  w.goatcounter = { count }
  vi.advanceTimersByTime(1000)
  expect(count).not.toHaveBeenCalled()
})
