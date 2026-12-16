---
paths:
  - "**/*.go"
title: "Go Hexagonal Packaging"
---

The cut and its why: `hexagonal/principle.md`. This file is the Go package layout.

```
internal/core/     → ports and domain types
internal/infra/    → every implementation of those ports
internal/config/   → shared config DTOs, neutral, imported by both
pkg/               → importable libraries
cmd/               → assembly, CLI entry points
```

The core is declared by the `hexagonal-core` depguard rule in `.golangci.yml`: its
`files` glob is the core, its `deny` list what the core never imports — the module's
`internal/infra` and the infrastructure roots (drivers, HTTP frameworks, cloud SDKs).
depguard reads each file's direct imports only, so the glob covers every core
package; a core that reaches a driver through a `pkg/` library is not seen. Test files
are out: a core test may drive an adapter.
Check: `just go-arch`

## `pkg/` — Importable Libraries

- Reusable libraries with **no dependency** on internal application wiring (`config/`, `infra/`, sessions, events…)
- If a package depends on internal wiring, it belongs in `internal/`, not `pkg/`

## Package Hygiene

- No orphan packages: a package with 1-2 files and a single consumer should be merged into its consumer
- Use sub-packages for large families, but avoid fragmentation — no sub-package for fewer than 3 files
- User-facing clients (TUI, WS client) live in `clients/` — internal interface implementations live in `internal/infra/`
