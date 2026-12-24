---
paths:
  - "**/*.rs"
title: "Hexagonal Architecture — Rust"
---

The cut and its why: `hexagonal/principle.md`. This file is the Rust crate surface.

The core packages are declared in `paula.toml`, under `[module.hexagonal]`.
Check: `just paula`

What the core may use, and why:

- `serde` derives carry no format: the adapter picks JSON or BSON.
- `thiserror` for errors a caller can match; `async-trait` for async ports.
- `uuid`, `chrono` as value objects; `http` types (`StatusCode`, `Uri`) as values, never a client.

A derive a wire crate plugs on the data model (`utoipa::ToSchema`) stays on the core
type, behind an optional core feature the adapter owning OpenAPI turns on, declared
`wire-features = ["openapi"]` next to `core`: the API passes the domain type through, with no duplicated DTO
(`api/principle.md`). An opaque JSON document as a real domain concept is an ADR, not
a convenience escape.

Port signatures use typed errors, never `anyhow` or `Box<dyn Error>`: a caller cannot
match an opaque error, so such a port has no error contract.
