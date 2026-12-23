---
paths:
  - "**/*.rs"
  - "**/*.go"
  - "**/*.py"
  - "**/*.ts"
title: "Hexagonal Architecture"
---

## Core Principle

Dependencies flow **inward only**: `[Web / CLI] → [Adapters] → [Core]`, never the
reverse. The core is pure, so it survives a change of database, framework or
transport untouched. Where a stack's hexagonal rule has a `Check:` line, that recipe
fails a core reaching infrastructure or an adapter; the forbidden list lives there.

## SOLID, applied here

Use a letter only when it names a cut you already need.

- **S** — a module has one reason to change. Domain does not change because
  the HTTP framework did. Do not split a 30-line helper so each function
  has its own type.
- **O** — a new store or transport is a new adapter, not an edit of core.
  Skip the extra port when there is one implementation and no second one
  in sight.
- **L** — an adapter honours the port's contract. A "faster" impl that
  drops a guarantee is not a substitute. One implementation is enough;
  do not invent a second to prove Liskov.
- **I** — ports are small and capability-shaped. `UserRepository` is not
  `EverythingStore`. Do not extract an interface that only one caller uses.
- **D** — core depends on ports, never on adapters. That is this profile.
  A concrete type in an entrypoint is fine.

## Layer Responsibilities

- **Core** — business objects and value types (in CQRS: aggregates, commands,
  events), capability **ports** with no implementation, query parameters as plain
  data. Serialization *traits* with no format are acceptable; the format (`json`,
  `bson`, `xml`) is the adapter's.
- **Adapters** — implement the ports: database mapping, HTTP clients, auth.
- **Entry points (web / CLI)** — wiring, routes, middleware, configuration; they
  drive execution, adapters conform to the ports.

## Judgment the checks cannot make

- No infrastructure type in a port signature or a domain type (below).
- Query-to-database mapping lives in the adapter, never in a domain query struct.
- Port signatures use typed errors — no opaque error box in a core interface.

## Port / Adapter Pattern

```
// core — defines the contract (interface/trait)
interface UserRepository {
    findById(id: UserId): Result<User?>
}

// infrastructure — implements the contract
class MongoUserRepository implements UserRepository {
    findById(id: UserId): Result<User?> {
        // database-specific code here
    }
}
```

## No Leaky Abstractions

Infrastructure types must not appear in domain types:

```
// BAD — DB type in domain
struct User {
    id: mongo::ObjectId   // leaking infra
}

// GOOD — pure domain type
struct UserId(Uuid)
struct User {
    id: UserId
}
```
