---
paths:
  - "**/*.rs"
title: "Rust Logging (tracing)"
---

| Level | Usage |
|-------|-------|
| `error` | Handling boundary — not at every `?` |
| `warn` | Degraded but recoverable |
| `info` | Program flow |
| `debug` | Decision paths |
| `trace` | Heavy diagnostic, scripts only |

One log where propagation stops. Log before `let _ = …`. Never log a secret — the key name only.

```rust
info!(user_id = %id, "creating user");
```

A span names its `fields` explicitly. Instrument entry points, not hot inner functions. I/O crates declare `tracing`.
