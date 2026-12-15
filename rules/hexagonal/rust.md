---
paths:
  - "**/*.rs"
title: "Hexagonal Architecture — Rust"
---

The cut and its why: `hexagonal/principle.md`. This file is the Rust crate surface.

The core is the workspace members named in the root `Cargo.toml`,
`[workspace.metadata.hexagonal] core = ["domain"]`. No core crate reaches an
infrastructure crate or a non-core member, through any normal or build dependency,
optional or renamed; the forbidden crates are listed in `hexagonal-check.mjs`.
A test may still drive an adapter: dev-dependencies are not checked.
Check: `just rust-arch`

What the core may use, and why:

- `serde` derives carry no format: the adapter picks JSON or BSON.
- `thiserror` for errors a caller can match; `async-trait` for async ports.
- `uuid`, `chrono` as value objects; `http` types (`StatusCode`, `Uri`) as values, never a client.

A wire-only derive (`utoipa::ToSchema`) goes on the adapter's DTO, not behind a core
feature: the check walks every feature, and utoipa pulls `serde_json`. An opaque JSON
document as a real domain concept is an ADR, not a convenience escape.

Port signatures use typed errors, never `anyhow` or `Box<dyn Error>`: a caller cannot
match an opaque error, so such a port has no error contract.
