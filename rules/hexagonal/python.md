---
paths:
  - "**/*.py"
title: "Hexagonal Architecture — Python"
---

The cut and its why: `hexagonal/principle.md`. This file is the Python package layout.

```
src/<pkg>/
  domain/      → domain types, Protocol ports, domain exceptions
  adapters/    → FastAPI routers, SQLAlchemy, httpx, …
  main.py      → composition root (lifespan, container, app.include_router)
```

The core is declared by the import-linter contracts in `pyproject.toml`: their
`source_modules` is the domain, their `forbidden_modules` what it never imports —
the adapters package and the framework, driver and SDK roots. The check is
transitive: a domain that reaches `sqlalchemy` through a helper module fails.
Check: `just python-arch`

**Pydantic is allowed in the domain.** Like a `serde` derive, a `BaseModel` carries
validation and no transport: the adapter picks JSON, the ORM row or the queue
message. A domain model can then be the API type, passed through with no duplicated
DTO (`api/principle.md`). Frozen dataclasses stay fine for types nobody parses.

Ports are `typing.Protocol` (structural, no ABC tax), with typed domain errors on
their signatures — not `Exception`, not `None` meaning "infra failed".

## Adapters — implement the ports

```python
class SqlUserRepository:
    def __init__(self, session: AsyncSession) -> None: ...
    async def by_id(self, id: UUID) -> User:
        row = await self._session.get(UserRow, id)
        return User(id=row.id, email=row.email)
```

The ORM row type never appears in `domain/`. Translate at the adapter;
chain the cause (`python/error-handling.md`).

## Composition root

`lifespan` (or `main.py`) constructs the container and mounts routers.
`Depends` reads ports off that container. No module-level
`engine = create_async_engine(...)`, and **a handler never opens a connection
itself** — it receives a port that already has one.
