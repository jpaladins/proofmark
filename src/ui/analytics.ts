// Anonymous visit statistics with GoatCounter (no cookies). The script is served by the site
// (public/goatcounter.js) with no_onload, so pages are counted here, on every in-app page change.
// Only page paths and the fixed event names below are ever sent: never file names, hashes, the
// #sha256= fragment or anything the user typed.
import type { Lang } from '@/i18n'

export type AnalyticsEvent =
  | `receipt-${Lang}-${'digicert' | 'plain'}`
  | `attestation-${Lang}-${'digicert' | 'plain'}`
  | 'verify-ok'
  | 'verify-problems'
  | 'digicert-failed'

type CountVars = { path: string; event?: true; referrer?: string; title?: string }
type GoatCounter = { count?: (vars: CountVars) => void }

const RETRY_MS = 250
/** After this long without the script (blocked or offline), queued counts are dropped. */
const GIVE_UP_MS = 10_000

let queue: CountVars[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let waited = 0
let pageviews = 0

const counter = () => (window as unknown as { goatcounter?: GoatCounter }).goatcounter?.count

function send(vars: CountVars) {
  try {
    counter()?.(vars)
  } catch {
    // Statistics must never break the page.
  }
}

function flush() {
  timer = undefined
  if (counter()) {
    const pending = queue
    queue = []
    waited = 0
    pending.forEach(send)
    return
  }
  waited += RETRY_MS
  if (waited >= GIVE_UP_MS) {
    queue = []
    waited = 0
    return
  }
  timer = setTimeout(flush, RETRY_MS)
}

function enqueue(vars: CountVars) {
  if (counter() && queue.length === 0) return send(vars)
  queue.push(vars)
  if (!timer) timer = setTimeout(flush, RETRY_MS)
}

/** Counts a page shown in the app; `path` is the page's own path, without any fragment. */
export function trackPageview(path: string): void {
  const vars: CountVars = { path: path.split('#')[0] }
  // The browser's referrer only describes how the visit started, not in-app navigation.
  if (pageviews++ > 0) vars.referrer = ''
  enqueue(vars)
}

export function trackEvent(name: AnalyticsEvent): void {
  // Empty strings stop count.js from attaching the page title and the browser's referrer.
  enqueue({ path: name, event: true, title: '', referrer: '' })
}

/** Test helper: forgets queued counts and the pageview history. */
export function resetAnalytics(): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  queue = []
  waited = 0
  pageviews = 0
}
