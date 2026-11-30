# claude-rules

A shared library of coding-agent assets — rules, skills, agents, a quality-gate
kit — installed into consuming repos shadcn-style: copy, own, pin.

## Language

### Installer

**Profile**:
A named bundle of rules/kit/skill entries in `registry.json` that `add`/`remove`
installs or removes together (e.g. `rust`, `hexagonal`, `product`).
_Avoid_: package, plugin

**Level**:
`rules`, `gates` or `ratchet` — prose only, prose plus the kit, or kit with
mutation aggregation enabled by init. Wiring determines actual enforcement. Recorded per profile in the lock.
_Avoid_: tier, mode

**Root**:
The `--root <dir>` anchor point for a profile in a monorepo — the directory its
rules/kit get copied into and path-scoped to.
_Avoid_: path, location

**Module**:
A named install location in the lock (e.g. `deploy`, `apps/api`) mapping to the
profiles anchored there via `--root` — how a monorepo's lock remembers where
each profile lives.
_Avoid_: root (root is the flag/directory; a module is the lock's record of it)

**Lock** (`.claude-rules.lock`):
The record of what's installed — sources, profiles, agents, modules, levels, every
file written with its hash, and the overrides — that `update` replays at new refs.
_Avoid_: manifest, config

**Source**:
One git repository the installer reads assets from, pinned in the lock as
`{ name, url, ref }`. The first is always `core`, this library (ADR-0008).
_Avoid_: repo (the consuming repo is the repo), remote, upstream

**Overlay**:
A source after `core`: its files replace earlier ones by path, its registry adds
profiles and aliases, its `exclude` removes earlier paths. `.dev/overrides/` is the
repo's own overlay, last and unpinned.
_Avoid_: plugin, fork, extension

**Override**:
One path a later layer replaced, recorded as `{ path, by, over, baseHash }` and
printed on `add`/`update`; `update` warns when the replaced version moved. A file
for rules, agents and kit; a whole directory for a skill.
_Avoid_: patch, customisation (an override replaces, it never merges)

**Corruption**:
A path the installer would write or delete that is neither absent nor recorded and
unchanged — an edit, an unrecorded copy, a foreign file in a skill. Listed and
refused, never reconciled; `--force` or the user fixes it (ADR-0010).
_Avoid_: conflict, drift (drift is what `doctor` reports on a tree no command is changing)

**Forge**:
The git hosting platform running CI — GitHub or Gitea. The pipeline doctrine is
forge-agnostic on purpose.
_Avoid_: platform, CI provider

### Rules, skills, agents

**Rule**:
A prose convention under `rules/`, auto-loaded into `.claude/rules/`, optionally
path-scoped via its `paths:` frontmatter.
_Avoid_: guideline, doc

**Skill**:
A `SKILL.md`-defined procedure, invoked as `/<name>`, auto-triggered by its
`description` frontmatter.
_Avoid_: command, workflow, prompt

**Agent**:
A thin Claude Code subagent definition under `agents/`, inheriting the
consuming repo's `CLAUDE.md` rather than restating conventions.
_Avoid_: subagent (used loosely elsewhere; the shipped artifact is an agent)

### Kit & gates

**Kit**:
The executable quality-gate layer — justfile recipes, lefthook, CI snippets —
copied per repo at `--level gates`.
_Avoid_: tooling

**Gate**:
A check that exits green/red on the whole tree (`just check`). The sole
authority on code correctness — never on a decision (`agent/decisions.md`).
_Avoid_: check (the recipe name), validation

**Tier**:
One of four depths: Tier 1 (lint/format), Tier 2 (typecheck/tests/contracts),
Tier 3 (independent code review before push), Tier 4 (mutation, or the weaker Go
coverage ratchet, on the PR). T3/T4 stay out of `check`; the deterministic T3
review guard runs on pre-push. Mutation can also be run locally, optionally.
_Avoid_: level, stage

**Witness** (crate/package):
The reference fixture per language that proves a gate script actually catches
what it claims to — exercised locally, re-run by CI as the same proof.
_Avoid_: fixture, sample

**Jalon**:
A language-specific test file (e.g. `test/rust-gates.test.mjs`) that skips when
its toolchain is absent; CI makes the skip non-passing by installing the
toolchain and setting its `_GATES=1` flag.
_Avoid_: milestone (false-friend translation), checkpoint

### Product chain

**Capability**:
One unit of the PRD — an actor, the job it does for them, its status, and
where its User Stories live (`docs/prd/NN-<slug>.md`).
_Avoid_: feature, epic, milestone (considered and rejected — see below)

**ADR**:
A decision record under `docs/adr/`. `Proposed` by an agent; `Accepted` /
`Rejected` / `Superseded` / `Deprecated` only by a human, in a commit
(`agent/decisions.md`).
_Avoid_: design doc

**RFC**:
One request for change framed by `/rfc` — in `.work/<slug>/rfc.md` or a ticket in the project's
tracker, per the project's RFC store: its local decisions,
execution steps and stopping condition, iterated until the human marks it `ready`,
then implemented to the end. A large change is decomposed into phases (one PR each)
and holds inside the one RFC, never split into several.
Ephemeral; deleted once its PR merges. Not a decision record — a
choice that earns an ADR leaves the RFC as a `Proposed` ADR.
_Avoid_: spec, plan, sprint (the retired `/plan` → `/tasks` units it replaced)

**Delegation board**:
The `## Delegation board` section of an RFC run at L4: the hard checkpoints the
human delegates, the executors allowed (coding agent · model), and the caps
(`agent/autonomy.md` § L4, ADR-0009). Without it, L4 runs as L3.
_Avoid_: permissions, policy

**ODD**:
The operational design domain of an L4 run: the board plus the prerequisites the
orchestrator proves at launch. Outside it, the run parks and escalates (the
minimal-risk condition) instead of improvising.
_Avoid_: scope (scope is what the RFC changes)

**Orchestrator / Executor**:
At L4, the orchestrator owns the RFC and its integration branch `rfc/<slug>` and
merges phases on proof. An executor implements one phase on `phase/<slug>/<n>`, in its
own tree, at L3 at most, and merges nothing.
_Avoid_: manager / worker

**Escalation**:
One question an agent cannot settle, written as an entry under `## Blocked on the
human` of a state file (`### E<n> — <class> · <subject>`): class `budget`, `scope` or
`product`, a three-line context, lettered options with one recommended, reversibility,
the default. Self-contained — readable without the session that raised it — and
parsed by `state-check`. Its id is never reused; once answered, it leaves and an
`answered:` line records the choice and who made it.
_Avoid_: blocker, open question (an open question belongs to an RFC's draft, not a stop)

**Approval**:
The escalation of a hard checkpoint — `ready`, a hold waiting on someone, an ADR
status, a `**Stakes**` change, the L4 hand-back's merge — class `approval`: no
options, one `Decision` and its `Evidence`.
_Avoid_: sign-off, review (a review is a code-review pass)

**L5 proxy**:
The tool outside this repository that collects escalations across projects, answers
the ones it is delegated and asks the human the rest (`docs/DIRECTION.md` § Autonomy
ceiling). This repository owns only the interface it reads: the state files, through
`state-check --json`.
_Avoid_: L5 agent, manager (L5 is a level this repository does not implement)

**Experience contract**:
One screen or workflow for one actor profile under `docs/experience/`, indexed by
`docs/EXPERIENCE.md`. Carries flow, invariants, recovery, freedom and evidence.
`exploring` / `stable` describes whether the developer retained the behavior;
`toolkit` / `specified` independently describes visual constraints. A stable
contract is amendable on explicit developer feedback, without an ADR ceremony.

## Flagged ambiguities

- **"milestone"** was considered for the PRD's unit of scope and rejected in
  favor of **capability**. In this repo's language, a milestone properly names
  a goal to reach within a given timeframe or release — a different, narrower
  concept this repo doesn't model yet. A capability is a general product
  feature; don't use "milestone" as a synonym for it.
