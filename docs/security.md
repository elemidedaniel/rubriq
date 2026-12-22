# Security review (Phase 6)

Scope: the API (`api/`), the judge client (`core/rubriq/client.py`), rule evaluation, and the web app's handling of keys, storage and files. Method: read every place that takes input from outside or sends data outside, then try to break each one. Each finding below has a test in `tests/test_security.py` so it cannot return.

## What Rubriq protects, and from whom

| Asset | Threat | Defence |
|---|---|---|
| Your provider key | Logged, echoed in an error, stored by the server, left in the browser | Sent only in the `X-Judge-Key` header, never stored or logged by the API, never in an error body (tested). Browser keeps it in session storage unless "Remember" is on (D32). A server-held key is opt-in (`RUBRIQ_USE_SERVER_KEY`) and never returned. |
| The server's network position | A caller makes the server fetch internal addresses (SSRF) | Custom provider addresses are off by default; when on, private, link-local and metadata addresses are refused (S2). Redirects are not followed. |
| Server capacity | One caller uses all the CPU or tokens | Body size cap, per-client rate limit, concurrent-run cap, per-request call cap, pattern timeout. |
| Scores and answers | Cached by a shared proxy or leaked through a link | `Cache-Control: no-store` and `Referrer-Policy: no-referrer` on every reply (S1). |
| The grade itself | A hostile answer talks the judge into a higher score | Fenced untrusted text, fixed system prompt, evidence verified by code; 25 payloads measured live (see judge.md). |

## Findings

**S1. API replies had no safe headers (fixed).** Replies could be cached and sniffed, and a result page link could leak the API address in `Referer`. Every reply, including errors, streams and crashes, now carries `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` and `Referrer-Policy: no-referrer`. Tested on success, 404, 411, 413, 422, 429, 400, 500, a stream and a comparison.

**S2. A custom provider address could point at the server's own network (fixed).** With `RUBRIQ_ALLOW_CUSTOM_URLS=1`, an `https://` address was accepted whatever it pointed at, including `169.254.169.254` (cloud metadata) and private ranges. Now refused: private, link-local, shared-space, unspecified and multicast addresses (IPv4 and IPv6); names ending `.internal`, `.local`, `.lan`; and any name that resolves to such an address (one bad answer among several is enough). Loopback stays allowed on purpose, so a local Ollama works. A name that cannot be found is refused with a plain message.

## Checked and found sound

- **Catastrophic patterns.** Pattern rules from a rubric run with a timeout, so `(a+)+$` on a long line cannot hang the server (tested).
- **Redirects.** The provider client does not follow redirects, so a provider cannot bounce a request to an internal address (tested).
- **Keys in replies.** A secret sent in the header is absent from every reply and header, including on auth and validation errors (tested).
- **Body limits.** Missing length is 411, oversize is 413 before the body is read, a malformed length is refused.
- **Errors.** One shape, stable codes, no request text, no stack traces (tests from Phase 3).
- **Reports.** The downloadable report is one self-contained file with the answer escaped, no script and no outside address (browser test).
- **Imports.** Rubric and backup files are validated first and change nothing if anything is wrong; files over 2 MB are refused.
- **Dependencies.** `npm audit --omit=dev` reports 0 known vulnerabilities. Run `pip-audit -r requirements.txt` before each release (it was not available in the build environment).

## Known limits (not fixed, and why)

1. **DNS rebinding.** The host check resolves a name, then the client connects; a hostile DNS server could answer differently the second time. Fully closing this needs pinning the resolved address into the connection. Until then: leave custom addresses off on any public site (the default). They are meant for your own machine.
2. **Rate limiting is per process and in memory.** Two server processes each allow the full rate; a restart forgets everyone. Fine for one process; use a shared store (or the proxy's limiter) when scaling out (Phase 7 note).
3. **"Remember on this device" keeps the key in local storage**, readable by any script on that site. That is why it is off by default and labelled. The site sets no third-party scripts.
4. **No sign-in.** Rubriq has no accounts. A public deployment spends the visitor's own key, not yours, unless you enable the server key; do not enable it on a public site.
5. **Content-Security-Policy** belongs to whatever serves the web app. Phase 7 ships a recommended policy with the deployment files.
