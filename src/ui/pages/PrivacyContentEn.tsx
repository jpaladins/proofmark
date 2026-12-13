import { Cpu, Lock, ShieldCheck } from 'lucide-react'
import { REPO_URL } from '@/core/app'
import { CheckItems, Code, Help, Intro, linkClass, OutgoingTable, Section, Summary, type Outgoing } from './privacyParts'

const SUMMARY = [
  {
    icon: Cpu,
    title: 'Everything happens on your device',
    text: "The archive's fingerprint, the receipt, the attestation and the verification are all computed by your browser.",
  },
  {
    icon: Lock,
    title: 'The file never leaves your device',
    text: 'Neither the archive nor its content is uploaded, not even in part. ProofMark has no server that could receive it: its only online part, the timestamp relay, accepts nothing but a short timestamp request.',
  },
  {
    icon: ShieldCheck,
    title: 'No cookies, no tracking',
    text: 'No account, no cookies and no profiling: only anonymous visit statistics, described below.',
  },
]

const OUTGOING: Outgoing[] = [
  {
    who: 'OpenTimestamps calendars',
    hosts: 'a.pool.opentimestamps.org, b.pool.opentimestamps.org, a.pool.eternitywall.com',
    when: 'When you certify an archive',
    what: 'A 32-byte value computed as the SHA-256 of the fingerprint combined with 16 random bytes generated on the spot. It is not the fingerprint itself, it cannot be traced back to the file and, without your receipt, it cannot be linked to your archive.',
  },
  {
    who: 'OpenTimestamps calendars',
    hosts: 'alice/bob.btc.calendar.opentimestamps.org, finney.calendar.eternitywall.com',
    when: 'When you press “Check Bitcoin confirmation”',
    what: 'The same derived values contained in your .ots proof, to ask whether they have already been written into a block.',
  },
  {
    who: 'Blockstream Esplora',
    hosts: 'blockstream.info',
    when: 'When you press “Check Bitcoin confirmation”',
    what: 'The number of the Bitcoin block named in the proof, to read its public header and confirm its date. None of your data.',
  },
  {
    who: 'ProofMark timestamp relay → DigiCert',
    hosts: 'tsa.jpaladins.com → timestamp.digicert.com',
    when: 'When a receipt or an attestation is issued with “Add a DigiCert timestamp to the document” checked (it is by default)',
    what: "A timestamp request carrying a SHA-256 hash of the PDF being issued, computed on the document before the timestamp is embedded — not the archive, not its name. The relay is ProofMark's own and stores nothing: it passes the request to DigiCert's timestamp authority, which receives the same hash, and returns its answer.",
  },
  {
    who: 'GoatCounter (anonymous statistics)',
    hosts: 'jpaladins.goatcounter.com',
    when: 'On each page you open, and when a receipt is issued, an attestation is generated or a verification ends',
    what: 'For pages: the address of the page (never the part after #) and any query string in the address (the part after ?, which ProofMark does not use), the referring site, the page title and the screen width. For actions: a fixed name such as “receipt issued” (receipt-en-digicert) and the screen width, with no file name, fingerprint or data you typed. No cookies. From the IP address and the browser identification GoatCounter derives the country, browser and operating system; the IP address and the full browser identification are not stored, they are only used in memory for a few hours so that a visit is counted once.',
  },
  {
    who: 'GitHub Pages',
    hosts: 'jpaladins.github.io',
    when: 'When you open the site',
    what: "The usual request for the site's pages and files, as for any website. It never receives your archives or the documents you generate.",
  },
]

const NOT_DONE = [
  'It does not upload your files, and it reads their content only as far as needed to compute the fingerprint.',
  'It has no accounts, passwords, databases or storage of any kind: it cannot keep your data because it never receives it.',
  'It uses no cookies, tracking pixels or advertising services, and it builds no profile of you: the visit statistics are anonymous counts.',
  'It loads no fonts, scripts or images from external services, apart from the statistics requests described above: everything it needs is published with the site.',
]

/** The Privacy page in English. */
export function PrivacyContentEn() {
  return (
    <>
      <Intro updated="Last updated: 11 December 2026" title="Privacy & security">
        ProofMark is designed so that you do not have to trust us. The work happens entirely in your browser, the code is
        public and the proofs can be verified without ProofMark. Here is, in plain words, what happens to your data.
      </Intro>

      <Summary label="In short" items={SUMMARY} />

      <Section id="local" title="What happens on your device">
        <p>
          When you drag in a .zip archive, the browser reads it from disk in chunks and computes its SHA-256 fingerprint in
          a separate process (a Web Worker), so the page stays responsive even with files of many gigabytes. The
          fingerprint is a sequence of 64 characters that uniquely identifies that exact file: it changes completely if even
          a single byte changes, and the content cannot be reconstructed from it.
        </p>
        <p>
          The PDF receipt and attestation, the JSON certificate and the calendar reminder are also generated in the
          browser. The files you download are created in memory and saved straight to your disk: they pass through no
          server. The author and title of the work, if you enter them, end up only inside these documents too.
        </p>
        <p>
          Verification is local as well: the archive never leaves your device. ProofMark computes its fingerprint again and
          compares it with the one in the receipt or attestation and with the attached Bitcoin proof. This part does not
          even need a connection.
        </p>
      </Section>

      <Section id="network" title="What leaves your browser, and to whom">
        <p>
          ProofMark is a static site. Its only server-side part is a small relay that passes timestamp requests to
          DigiCert, because DigiCert's timestamp authority cannot be reached directly from a browser. The only network
          connections are those listed below, and the browser itself blocks any other destination (see “Security”).
        </p>
        <OutgoingTable
          caption="External services contacted by the site"
          headers={['Service', 'When', 'What it receives']}
          rows={OUTGOING}
        />
        <p>
          Like any online service, these parties see the IP address the request comes from and the time. They do not
          receive your archive, its name, its size, the declared data or the documents you generate. The relay runs on
          Cloudflare Workers, so Cloudflare sees the address and time of a timestamp request too; DigiCert sees only the
          relay. Their terms of use are independent of ProofMark; for GitHub, see the{' '}
          <a className={linkClass} href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">
            GitHub privacy statement
          </a>
          .
        </p>
        <p>
          The <strong className="text-ink">Buy Me a Coffee</strong> link in the footer is an ordinary link to Ko-fi, an
          external donation service: the site loads nothing from Ko-fi and sends it nothing. Ko-fi sees your visit only if
          you open the link, under its own privacy policy.
        </p>
      </Section>

      <Section id="not-done" title="What ProofMark does not do">
        <CheckItems items={NOT_DONE} />
        <p>
          The only information saved in your browser, in local storage, is your choice between the light and dark theme,
          under the <Code>pm-theme</Code> key, and only if you change it, and your choice of language, under the{' '}
          <Code>pm:lang</Code> key, and only if you pick a language or close the notice offering the Italian version. Both
          stay on your device and you can delete them by clearing the site's data.
        </p>
      </Section>

      <Section id="security" title="Security">
        <p>
          <strong className="text-ink">The browser blocks every other destination.</strong> The site declares a Content
          Security Policy that allows connections only to the domains listed above (opentimestamps.org, eternitywall.com,
          blockstream.info, tsa.jpaladins.com and jpaladins.goatcounter.com) and lets only the code published with the site run. Even a bug in the code could not send
          your file elsewhere: the browser itself would prevent it.
        </p>
        <p>
          <strong className="text-ink">Encrypted connection.</strong> The site is served only over HTTPS, with HSTS
          enabled, and all connections from your browser to external services are encrypted. DigiCert's timestamp
          authority only speaks plain HTTP, so the relay reaches it unencrypted: that hop carries only the hash, and the
          timestamp DigiCert returns is signed and checked before it is embedded in the PDF.
        </p>
        <p>
          <strong className="text-ink">Proofs that do not depend on us.</strong> The date of an attestation comes from the
          Bitcoin blockchain, a public ledger that no one, not even ProofMark, can change after the fact. Verification reads
          the date from the blockchain, never from the uploaded document: an attestation with an altered date is reported as
          invalid. The cryptographic proof of the date is the attached <Code>.ots</Code> file, with the same name as the
          archive, which anyone can check with the official OpenTimestamps tools. With the DigiCert box checked, the PDF
          also carries a DigiCert document timestamp (PAdES, RFC 3161) covering the whole document: any later change to
          the PDF invalidates it, and the Verify page and PDF readers that support digital signatures show it.
        </p>
        <p>
          <strong className="text-ink">Open source.</strong> All the code is public under the AGPL-3.0 licence and is the
          same code published on the site, through an automated process visible on GitHub.
        </p>
      </Section>

      <Section id="check-it" title="Check it yourself">
        <p>You do not have to take our word for it. You can check everything with your browser:</p>
        <ol className="list-decimal space-y-2 pl-6 marker:text-muted">
          <li>
            Open the developer tools (<Code>F12</Code>) and the <em>Network</em> tab, then certify an archive: you will see
            only the requests to the OpenTimestamps calendars, each of 32 bytes, and, with the DigiCert box checked, one
            request to tsa.jpaladins.com with the hash of the PDF, besides the small statistics requests to jpaladins.goatcounter.com.
          </li>
          <li>
            After opening the site, disconnect from the network and use the Verify page: the comparison between archive and
            proof still works.
          </li>
          <li>
            Read the code on{' '}
            <a className={linkClass} href={REPO_URL}>
              GitHub
            </a>
            : the parts that talk to the network are in <Code>src/core/ots/</Code> and <Code>src/core/tsa/</Code>,
            the relay in <Code>relay/</Code>, the security policy in <Code>src/csp.ts</Code>.
          </li>
        </ol>
      </Section>

      <Section id="limits" title="What else to know">
        <ul className="list-disc space-y-2 pl-6 marker:text-muted">
          <li>
            Receipts and attestations contain the fingerprint, name and size of the file and any declared data. When you
            share them, whoever receives them sees this information.
          </li>
          <li>
            Anyone who already has the very same file can recognise that your attestation refers to it: that is exactly
            what makes the proof useful in a dispute.
          </li>
          <li>
            To get the Bitcoin confirmation, the OpenTimestamps calendars must be reachable. Once your .ots proof is
            complete, it no longer depends on them or on ProofMark.
          </li>
          <li>
            The DigiCert timestamp needs the relay and DigiCert to be reachable. If they are not, the document is issued
            without it and the page tells you so.
          </li>
          <li>Keep the original archive, the receipt or attestation and the .ots proof: ProofMark keeps no copies.</li>
        </ul>
      </Section>

      <Help>
        Questions or security reports?{' '}
        <a className={linkClass} href={`${REPO_URL}/issues`}>
          Open an issue on GitHub
        </a>
        . ProofMark has no data controller for your files, because it never receives them; the timestamp relay sees only
        the IP address and time of a timestamp request, as described above, and keeps nothing.
      </Help>
    </>
  )
}
