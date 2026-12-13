<p align="center">
  <img src="public/icon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">ProofMark</h1>

<p align="center">
  Proof of existence for ZIP archives, anchored to the Bitcoin blockchain with OpenTimestamps and computed entirely in your browser.
</p>

<p align="center">
  <a href="https://github.com/jpaladins/proofmark/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/jpaladins/proofmark/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/jpaladins/proofmark/actions/workflows/deploy.yml"><img alt="Deploy" src="https://github.com/jpaladins/proofmark/actions/workflows/deploy.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-047857"></a>
  <img alt="Zero-Knowledge" src="https://img.shields.io/badge/zero--knowledge-the%20file%20never%20leaves%20the%20browser-142033">
</p>

<p align="center"><strong><a href="https://jpaladins.github.io/proofmark/">jpaladins.github.io/proofmark</a></strong></p>

Italian version of the site: [jpaladins.github.io/proofmark/it/](https://jpaladins.github.io/proofmark/it/)

---

## What it does

You drag in your project's `.zip` archive and ProofMark:

1. computes the **SHA-256** fingerprint in the browser, in a Web Worker and in chunks, even for archives of many GB;
2. sends it to the **OpenTimestamps** calendars, which write it into a block of the **Bitcoin** blockchain;
3. immediately hands you a **registration receipt** (PDF + JSON) with the `.ots` proof attached. The receipt does not yet attest to a date;
4. once confirmed, usually within a few hours, you generate the **attestation of existence** on the **Verify** page. The attestation reports the date of the Bitcoin block, read from the blockchain and never from the uploaded file.

The **Verify** page also checks the archive against a receipt or an attestation. The comparison with the proof happens offline; the network is only needed to read the confirmation from the blockchain.

> The archive is never uploaded. Only a non-reversible derivative of the fingerprint leaves the browser, sent to the OpenTimestamps calendars.

## Document timestamp

With **Add a DigiCert timestamp to the document** checked (the default, on both Certify and Verify), the receipt or attestation PDF is sealed with an RFC 3161 document timestamp from DigiCert's public timestamp authority (PAdES, `/DocTimeStamp`). The seal covers the whole PDF, including the archive's fingerprint printed in it, so any later change to the document is detectable. Adobe Acrobat Reader shows the authority, date/time and serial number in its Signatures panel, and the Verify page checks the seal.

The browser sends only a SHA-256 hash of the PDF being issued, through ProofMark's relay at `tsa.jpaladins.com` (a Cloudflare Worker in `relay/` that stores nothing), because DigiCert's timestamp authority is HTTP-only and cannot be called from the page. If the relay or DigiCert cannot be reached, the document is issued without the seal and the page says so. The Bitcoin block date remains the date of existence.

## Languages

The site comes in English (the default) and Italian.

| Page | English | Italian |
|---|---|---|
| Certify | `/proofmark/` | `/proofmark/it/` |
| Verify | `/proofmark/verify` | `/proofmark/it/verifica` |
| Privacy | `/proofmark/privacy` | `/proofmark/it/privacy` |

- Old `/proofmark/verifica` links, such as the QR codes in Italian PDFs issued earlier, redirect to `/proofmark/it/verifica` and keep their `#sha256=` fragment.
- The language switch sits in the footer, under the *Privacy & security · Source code* links: a single link with the other language's flag and name (**Italiano** on English pages, **English** on Italian pages) that opens the same page in that language. A QR `#sha256=` fragment is carried over; other anchors are not.
- English pages show a notice to browsers whose first language is Italian. Picking a language with the switch or the notice, or closing the notice, saves the choice in `localStorage` under `pm:lang`.
- Receipts and attestations come out in the language of the site that issued the receipt.

## Certificate format

Receipts and attestations are a PDF plus a JSON file. The JSON identifies itself with `schema: "proofmark/v1"` and `kind: "ricevuta" | "attestato"`; these identifiers are the same in both languages.

- The optional `lang` field (`"en"` or `"it"`) records the language of the document. When it is missing, as in every certificate issued before the English version, the language is Italian.
- Downloads are named `<name>_receipt.pdf` / `.json` and `<name>_attestation.pdf` / `.json` in English, `<name>_ricevuta` and `<name>_attestato` in Italian. The proof is always `<name>.ots`.

## Architecture

The site is static. The only server-side code is the timestamp relay in `relay/`, which forwards timestamp requests to DigiCert.

```
Browser
├─ React UI (Vite, TS, Tailwind)
├─ hash.worker.ts   chunked SHA-256 (hash-wasm)
├─ core/ots/        OpenTimestamps client ──────▶ OpenTimestamps calendars (CORS)
├─ core/pdf/        receipt and attestation (pdf-lib), PAdES seal
├─ core/tsa/        RFC 3161 client ──(optional)──▶ tsa.jpaladins.com (relay/) ──▶ DigiCert TSA
└─ flow/verify.ts   verification ─────(online)──▶ blockstream.info (Bitcoin blocks)
```

- `src/core/`: pure, tested logic. Contains `hash/`, `ots/` (native OpenTimestamps codec and client), `pdf/`, `tsa/` and `trust/` (RFC 3161 client and the pinned DigiCert root) and `cert/` (receipt/attestation model).
- `src/flow/`: certification and verification sequences. `src/ui/`: user interface.
- The CSP is inserted as a `<meta>` tag at build time (`src/csp.ts`), because GitHub Pages does not allow custom headers.

## Local development

Requirements: Node.js 22.18+ (24 LTS recommended) and npm.

```bash
npm ci
npm run dev
```

The app runs at http://localhost:5173/proofmark/.

| Command | What it does |
|---|---|
| `npm test -- --run` | All tests (Vitest) |
| `npm run typecheck` | TypeScript type check |
| `npm run lint` | Lint (oxlint) |
| `npm run build` | Production build into `dist/` |
| `npm run check:build` | Checks the localized pages emitted in `dist/` |
| `npm run preview` | Serves `dist/` at http://localhost:4173/proofmark/ |
| `PM_SAMPLES=1 npx vitest run scripts` | Generates a sample receipt and attestation in `out/` |

## Independent verification (without ProofMark)

```bash
# 1. fingerprint of the archive
certutil -hashfile archive.zip SHA256      # Windows
shasum -a 256 archive.zip                  # macOS / Linux

# 2. Bitcoin proof: the .ots file has the same name as the archive (client: https://opentimestamps.org)
ots upgrade archive.ots                    # once, after confirmation
ots verify archive.ots -f archive.zip
```

## Limitations

- The date is that of the Bitcoin block, with a precision of about two hours. Confirmation usually arrives within a few hours of the request.
- The attestation proves that the archive existed no later than that date. It does not prove who its author is: author and title are declared data.
- It is not a qualified electronic time stamp under Regulation (EU) 910/2014 (eIDAS). It is a piece of evidence that can be freely assessed.
- Keep the `.zip` **exactly as it is**: recompressing the same files produces a different fingerprint.

## Statistics

The site counts visits and a few anonymous actions (receipt issued, attestation generated, verification result) with [GoatCounter](https://www.goatcounter.com), without cookies. It sends no file names, fingerprints or typed data; the script is a copy served by the site itself. See the Privacy page for details.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Support

ProofMark is free and stays free. If it is useful to you, you can support its development through [GitHub Sponsors](https://github.com/sponsors/jpaladins) or [Ko-fi](https://ko-fi.com/jpaladins). The site links to Ko-fi with a plain link in the footer: nothing is loaded from Ko-fi.

## License

Copyright © 2026 [JPaladins](https://github.com/jpaladins).

ProofMark is free software, distributed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

- You may use, study, modify and redistribute it.
- Anyone who distributes a copy, even a modified one, **or makes it available as an online site or service** must make the source code available under the same license.
- Under section 7(b) of the license, every copy or modified version must keep the attribution **"Developed by JPaladins"**, linked to https://github.com/jpaladins, visible on every page (see [NOTICE](NOTICE)).

The IBM Plex fonts are distributed separately under the [SIL OFL 1.1](src/assets/fonts/OFL.txt) license.
