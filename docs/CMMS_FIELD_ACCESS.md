# CMMS field access for technicians

A technician gets one revocable link. On a phone it shows the open work orders assigned to them
and takes back a visit report (time on site, work done, the plan's checks, equipment state and
measurements, parts, refrigerant, photos, the site representative's signature) or a photo of a
nameplate. Nothing a technician sends files itself.

## What it is, and what it is not

| | Client page (`/c/…`) | Technician page (`/t/…`) |
| --- | --- | --- |
| Direction | read, plus a typed request where the owner allowed it | read and write |
| Scripts | none | one fixed script and one worker, same origin only |
| Content policy | `default-src 'none'`, forms post to self | `script-src 'self'`, `connect-src 'self'`, no form post |
| Links | `gmao_client_links` | `gmao_technician_links` |
| Scope | one client's allow-listed view | open work orders whose technician is the link's technician |

Both are served by the same loopback listener (`src/main/gmao/clientPortalServer.js`), which runs
only while a link of either kind is usable and is reachable from outside only through the tunnel
or reverse proxy the owner sets up. The two kinds of secret are not interchangeable.

## Rules that hold

- **Opening access is the owner's decision**: a named technician, a named approver, an explicit
  confirmation, 1 to 366 days. The secret is 256 bits, shown once; only its SHA-256 is stored.
  Revoking is immediate, and unknown, expired and revoked links answer alike.
- **Scope is checked on every request**, against the records: reassigning or closing a work order
  closes it to the link at once. A job carries no price, contract or other technician's work.
- **The place of an entry comes from the link and the records**, never from what the phone says:
  technician, work order and site are set by the device.
- **Every entry is untrusted input**: JSON only, 12 MB at most, each field bounded and typed
  (`src/shared/fieldReport.js`), at most six photos, JPEG or PNG checked on their first bytes,
  2.5 MB each, 40 entries an hour and 30 posts a minute per link.
- **An entry becomes an original and one proposal**: the report is kept as a text file, its photos
  as blobs, and one `maintenance_document` proposal waits in the review like any import. Filing it
  is the owner's act; only then do the visit, parts, refrigerant and signatures join the dossier
  under the casework revision model, and the photos become documents of the work order. A nameplate
  photo is queued for reading and proposes an equipment on the work order's site.
- **Nothing sent by a technician reaches a client or touches money**: no status change, no message,
  no quote, no invoice. Receipt is written to the audit trail.

## Without signal

The page keeps itself on the phone (a service worker caches the shell and the script, nothing
else), the list of work orders in the browser's storage, and each entry in the browser's database
until the device has answered for it. A half-typed report is saved as a draft as it is typed.

Reconciliation:

1. Each entry gets a random key on the phone when it is saved.
2. The device keeps one entry per link and key: an entry sent twice is answered `duplicate` and
   counted once (the answer to the first copy may have been lost on the way).
3. A refusal with a reason (`not_assigned`, `invalid`, `photo`, `too_large`) is final: the entry
   stays on the phone marked refused, with the reason, and is not sent again.
4. No answer, a busy device (`429`) or a fault of the device (`5xx`) leaves the entry waiting; the
   phone tries again when the signal returns, when the page is shown, and every 30 seconds, in the
   order typed.
5. An ended link stops everything: entries not yet sent stay on the phone and the page says so.

There is no merge: an entry is a statement by a technician at a time, never an edit of a record.
Two reports for the same work order are two proposals, and the owner files what is right.

## Limits to know

- The link is the only credential. Whoever holds it can send reports in that technician's name
  until it expires or is revoked.
- Work orders already delivered to a phone remain readable on that phone after revocation, until
  the page next reaches the device.
- A waiting report's photos are attached when it is filed; the review shows the report, not the
  pictures.

## Tests

`test/field-report.test.mjs` (bounds, proposal, page and script), the `technician-page.js` fixture
in `test/maintenance-register.test.mjs` (scope, duplicates, refusals, limits, revocation, no
client-facing effect) and `test/technician-page.browser.test.mjs` (a real browser: no signal,
reload, resend, lost answer, refusal, ended link).
