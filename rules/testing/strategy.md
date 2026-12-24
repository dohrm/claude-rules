---
paths:
  - "**/*.rs"
  - "**/*.go"
  - "**/*.py"
  - "**/*.ts"
  - "**/*.tsx"
title: "Testing — Strategy"
---

A test exists to make a behavior **hard to break by accident**. If it can't fail
for a reason a user would care about, delete it.

## Where a test belongs

- **Unit** — a pure decision: domain rules, parsing, state transitions, error
  mapping. No I/O, no clock, no network. This is where the bulk of the suite lives
  because it is where the bugs that matter live.
- **Integration** — one real boundary at a time: the repository against a real
  database, the handler against a real router, the client against a real server.
  Real dependency over mock whenever it can start in seconds (container, in-memory
  engine, temp dir).
- **End-to-end** — a handful, on the money paths only. They are slow and they rot;
  they are a smoke signal, never the safety net.

Push a test **down** the levels whenever the same failure could be caught lower.
An e2e test that fails because of a wrong tax rate is a unit test wearing a costume.

## Experience contracts

For UI work, protect retained transitions/outcomes for the affected actor profile:
retry preserves the draft, cancellation changes nothing, duplicate submit is blocked.
Use the lowest test level that detects the failure, with E2E where actual browser
integration matters. Layout snapshots are appropriate for supplied visual
requirements, not for freezing an exploratory composition. Shared business/security
invariants apply to every actor's path even when the steps differ. Test execution,
source review and human usability judgment are distinct evidence.

## Rules

- **One behavior per test**, named after that behavior — `rejects_expired_token`,
  not `test_auth_2`. The name is what a reader sees when CI goes red.
- **Arrange–act–assert**, in that order, visible at a glance. No assertion inside
  a loop that hides which iteration failed.
- **Deterministic or it does not ship**: no `sleep`, no wall-clock or timezone
  dependence, no reliance on map/set iteration order, no shared mutable state
  between tests. Inject the clock and the RNG.
- **Assert the observable outcome**, not the interaction. Asserting "the
  repository was called once" locks in the implementation; asserting the stored
  record locks in the behavior. See the AI-slop list in `agent/guardrails.md` —
  tests that only assert construction, and mocks returning mocks, are review
  blockers.
- **Mock only what you cannot run**: a paid third party, a clock, a device.
  Never mock the type you own and are testing through.
- **Fixtures are builders with defaults**, not shared global data. Each test states
  the *one* field it cares about; everything else comes from the default.
- **Test the error paths.** A codebase where only the happy path is covered has no
  coverage of the code that runs on the worst day.
- **Every bug fix arrives with the test that fails without it.** That test is the
  proof the cause was found, not just the symptom.

## Coverage and mutation

- Never set a coverage percentage as a goal: it is met by tests that assert nothing. Read
  coverage as a map of untested error paths and branches.
- A surviving mutant means a missing assertion, dead code or an equivalent mutant. Prefer
  delete > assert > exclude. Before triaging one, or moving a baseline, read
  `testing/ratchet.md`.

## Flaky tests

A test that fails intermittently is worse than no test: it trains the team to
ignore red. On the second observed flake:

1. **Quarantine it** (skip/ignore with the marker your toolchain provides) — never
   paper over it with a retry, a longer sleep, or a rerun-on-failure CI flag.
   Skipping a behavioral test is a hard bypass (`agent/autonomy.md`): an agent
   never quarantines on its own — it escalates with both failing runs, and the
   human applies the skip.
2. **Open an issue** linked from the skip annotation, naming the suspected source
   of nondeterminism.
3. **Put a date on it.** If it is not fixed by then, the human deletes the test; an
   agent that finds the date passed escalates. A permanently skipped test is a lie
   in the suite.

Retries are acceptable only at the e2e level, against a genuinely remote system,
and the retry must be logged and counted — never silent.

## Per-language note

- **Rust** — unit tests in `foo/tests.rs`, integration tests in one `tests/it/` crate
  (layout: `rust/test-layout.md`). `#[should_panic]` only with `expected =`. Prefer
  `assert_eq!(expected, actual)` over hand-rolled comparisons; `insta` for snapshots.
- **Go** — table-driven subtests (`t.Run`) with a named case per row, `t.Parallel()`
  where there is no shared state, `t.TempDir()`/`t.Cleanup()` over manual teardown.
  Always run the suite with `-race`.
- **TS** — Vitest/Jest with React Testing Library: query by role and accessible
  name, never by class or test-id-of-convenience. `userEvent` over `fireEvent`;
  fake timers over sleeps; MSW at the network boundary rather than mocking `fetch`.
