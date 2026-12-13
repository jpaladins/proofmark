// @vitest-environment node
import { expect, test } from 'vitest'
import { CSP } from './csp'

const directive = (name: string) => CSP.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? ''

test('scripts only come from the site itself (plus WebAssembly for hashing)', () => {
  expect(directive('script-src')).toBe("script-src 'self' 'wasm-unsafe-eval'")
})

test('the network is limited to the OpenTimestamps calendars, the Bitcoin block explorer, the timestamp relay and the statistics', () => {
  expect(directive('connect-src')).toBe(
    "connect-src 'self' https://*.opentimestamps.org https://*.eternitywall.com https://blockstream.info https://tsa.jpaladins.com https://jpaladins.goatcounter.com",
  )
})

test('DigiCert is only reached through the relay, and no other origins are allowed', () => {
  expect(CSP).not.toMatch(/digicert|api\/tsa/i)
  expect(CSP.match(/tsa\.jpaladins\.com/g)).toHaveLength(1)
  expect(directive('default-src')).toBe("default-src 'self'")
  expect(directive('form-action')).toBe("form-action 'none'")
})

test('anonymous statistics go only to the GoatCounter site, through the self-hosted script', () => {
  expect(directive('connect-src')).toContain('https://jpaladins.goatcounter.com')
  expect(directive('img-src')).toBe("img-src 'self' data: blob: https://jpaladins.goatcounter.com")
  expect(CSP).not.toContain('gc.zgo.at')
})

test('only uses directives that work in a <meta> tag', () => {
  for (const unsupported of ['frame-ancestors', 'report-uri', 'sandbox']) expect(CSP).not.toContain(unsupported)
})
