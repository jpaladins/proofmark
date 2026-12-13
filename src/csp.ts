// Content-Security-Policy for the published site. GitHub Pages cannot send custom headers, so the
// build injects it as a <meta http-equiv> tag (vite.config.ts); only meta-compatible directives here.
// tsa.jpaladins.com is ProofMark's relay to DigiCert's timestamp authority (HTTP-only, no CORS).
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://jpaladins.goatcounter.com",
  "font-src 'self'",
  "connect-src 'self' https://*.opentimestamps.org https://*.eternitywall.com https://blockstream.info https://tsa.jpaladins.com https://jpaladins.goatcounter.com",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')
