# RFC — Upload retries

- **Status**: implementing
- **Autonomy**: L4
- **Repository**: https://example.test/acme/app
- **Base branch**: main
- **Branch**: rfc/upload-retries
- **Stopping condition**: `npm test`

## Request

> Retry failed uploads.

## Steps

<!-- One phase per PR. -->

### Phase 1 — client → proof: `npm test -- client`

- [x] Retry loop — touches `src/upload.ts` → proof: `npm test -- upload`
- [ ] ⏸ hold until the CDN purge is done — check: `curl -sf https://cdn.example.test/health`

### Phase 2 — server → proof: `npm test`

- [ ] Idempotency key — touches `api/upload.ts` → proof: `npm test -- api`

## Open questions

- Should the retry count be configurable? — the product owner
- <question> — <who or what can answer it>

## Blocked on the human

### E3 — scope · phase 2, step 1 — idempotency key
- Question: Key uploads by content hash, or by client-generated id?
- Context: the RFC names no key; two clients may upload the same file.
  The server keeps no upload table today.
- Options: a) content hash (recommended); b) client-generated id
- Reversible: no
- Default: a

### E4 — approval · merge
- Decision: merge `rfc/upload-retries` into main
- Evidence: https://example.test/acme/app/pull/12

## Log

- ODD: stopping condition fails first — exit 1
- answered: E1 budget → b by alice
- `answered: E2 product → a by bob`
