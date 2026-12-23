# Reference

[Back to the quick start](../README.md). Paths and shell commands below are relative
to the repository root. Read the section relevant to your task.

- [Workflow and documents](#the-workflow-these-assets-encode)
- [Installation and profiles](#install)
- [Daily commands](#the-commands-you-end-up-with)
- [Installer targets](#targets)
- [Repository checks](#verifying-the-factory-itself)

## The workflow these assets encode

```mermaid
flowchart LR
  I["/interview"] --> P["/prd"]
  P --> A["/architect"]
  DM["/domain-modeling"] -.-> I
  DM -.-> A
  A --> PM["/pre-mortem"]
  PM -.-> P
  P --> DS["/design-system"] & EX["/experience"]
  DS & EX --> UP["/ui-prompt"]
  P --> RFC["/rfc"]
  A --> RFC
  RFC --> B["build<br/>rules + just check"]
  B --> G["gate<br/>hooks + CI"]
  G --> R["release<br/>tag"]
  R --> O["/observability"]
  O --> RB["/runbook"]
  RB --> PMO["/postmortem"]
  PMO -.-> A
  PMO -.-> PL
```

| Phase | Command | Produces | Who decides |
|---|---|---|---|
| **Frame** | `/interview` → `/prd` | `.work/<slug>/intent.md` (what is still open), then `docs/PRD.md` (+ `docs/prd/` once it grows) | human, question by question |
| **Decide** | `/architect` | `docs/ARCHITECTURE.md` + one ADR per arbitration that earns one | agent writes `Proposed`, **human accepts** |
| **Explore solutions** | `/solution-exploration` | independent options first, then ADR impacts; `Proposed` ADR only if a replacement is chosen for proposal | human decides whether to adopt it |
| **Review decisions** | `/adr-review` | triage table (one verdict per record), gate candidates, before/after size | human changes ADR statuses and merges deletions |
| **Attack it** | `/pre-mortem` | `docs/premortem/<target>-<horizon>.md`, deltas back into PRD/ADRs | human, on each mitigation |
| **Design the surfaces** | `/design-system`, `/experience` → `/ui-prompt` | `docs/DESIGN.md`, `docs/EXPERIENCE.md`, a generator prompt | human |
| **Engineer one change** | `/rfc` | the RFC — `.work/<slug>/rfc.md` or a ticket in the project's tracker: the whole request in phases and holds, local decisions, steps with proofs; iterated, then implemented to the end | **human marks it `ready`** |
| **Build** | (no command — rules auto-load) | code + tests, `just check` green | **the gate**, not an opinion |
| **Gate** | `/ci-setup` | the pipeline, calling the same `just` recipes | human sets branch protection |
| **Ship** | — | a tag | **human pushes the tag** |
| **Run** | `/observability` | `docs/OBSERVABILITY.md` (SLO targets and their reasoning), the alert table | human agrees the error budget policy |
| **Survive** | `/runbook`, `/postmortem` | `docs/runbook/*`, `docs/postmortem/*` | human owns each action item |

`/domain-modeling` is not a phase in this table — it runs alongside `/interview`,
`/architect`, and `/onboard`, keeping `CONTEXT.md` (the ubiquitous language) and
`docs/adr/` honest while those talk to the human. Reading `CONTEXT.md` is a habit
every skill already has (`product/vocabulary.md`); this is the one that changes it.

Nothing forces you through all of it. A library repo installs `rust testing cicd`
and never runs a product skill; a greenfield product starts at `/interview`, and so
does one new feature on a repo that already ships — `/onboard` wires an existing
repo onto the workflow, it frames nothing. An existing install of an older harness
is `/migrate` (gap table, then compose the lock and justfile) — not `/onboard`. A
current install picks up a new release with `/update`: it runs `update`, diffs the
installed `.dev/kit/CHANGELOG.md` for what is new, and stops on each hand merge or
stricter gate for a yes.

### From a ready RFC to the merge

The **supervisor** is the role the rules call "the human": it holds the hard
checkpoints, reads the escalations and merges. The harness only defines how the
supervisor is reached — the escalation entries `state-check --json` reads — and
does not care who answers them.

```mermaid
flowchart TB
  subgraph SUP["Supervision"]
    direction LR
    S(["Supervisor"])
    subgraph RFC["RFC · .work/slug/rfc.md or a ticket"]
      BOARD["Delegation board<br/>what is delegated · caps"]
      Q["Blocked on the human<br/>E-n · budget · scope · product · approval"]
    end
    O["Orchestrator · L4<br/>sole writer of rfc.md · ODD check<br/>l4-judge · l4-merge"]
  end
  subgraph COD["Coding · executor in phase/slug/n · L3 at most · merges nothing"]
    direction LR
    C["code + tests"] --> K["just check<br/>T1-2"] --> R["just code-review<br/>T3, once per phase"] --> G["review-guard<br/>pre-push, no LLM"]
    K -- red --> C
    R -- CRITICAL --> C
  end
  subgraph FORGE["Forge · Gitea / GitHub"]
    ISS["Issue = RFC<br/>ticket mode"]
    PRP["PR phase/slug/n → rfc/slug"]
    CI["CI · the same just recipes<br/>just check: witness<br/>mutate-diff: T4 gate · ci-ok"]
    PRF["PR rfc/slug → base<br/>final report"]
  end
  S -- "writes, keeps" --> BOARD
  Q -- "escalation · state-check --json" --> S
  S -- "answered: E-n → choice, by account" --> Q
  RFC -- "ready, set by an account ≠ the agent's" --> O
  RFC -. "ticket mode" .- ISS
  O -- "brief: RFC path + phase + level + review_cap" --> C
  COD -- "escalation, in the PR description" --> O
  G -- push --> PRP
  PRP --> CI
  CI -- "facts: check · review · CI · scope → l4-judge" --> O
  O -- "l4-merge, if the board delegates it" --> PRP
  O -- "escalation or approval" --> Q
  O -- hand-back --> PRF
  PRF -- "spec gaps · changed: · WARNINGS" --> S
  S -- merges --> PRF
```

The frontier is the boundary between **Supervision** and **Coding**. Only a brief
crosses it downwards; upwards cross only artifacts, judged again rather than
believed:

| Crosses | Artifact | Guard |
|---|---|---|
| ↓ | brief: the RFC's path, the phase, the level (L3 at most), `review_cap` | the RFC itself, never a summary of it |
| ↑ | phase PR, the executor's report in its description | a claim: `l4-judge` re-judges the HEAD |
| ↑ | facts: `just check`, the review report, CI, the scope report | `l4-judge` exits 0 merge · 1 reject · 3 escalate · 4 wait |
| ↑ | escalation `budget` · `scope` · `product` | a `spec-gap` always reaches the supervisor |
| ↓ | re-brief after a reject | `review_cap` = passes spent + the board's cap, never reset |

At L1–L3 there is no orchestrator and no `rfc/slug`: one agent holds the RFC and
codes, each phase is one PR into the base branch, and the frontier runs between that
agent and the supervisor. Branch protection requiring `ci-ok` is the authority;
host hooks are defence in depth (`docs/DIRECTION.md`).

### Frontend exploration and retained experiences

The toolkit is shared across a portal; journeys are scoped to **one screen or
workflow and one actor profile**. Expert and assisted paths may reach the same
service without using the same sequence. API, authorization, typing and business
boundaries still apply during exploration.

`/experience` explores a journey or, on the developer's explicit instruction,
stabilizes the behavior they retained. It writes a short contract under
`docs/experience/<journey>-<actor>.md`, indexed by `docs/EXPERIENCE.md`:

| Dimension | Values | Meaning |
|---|---|---|
| Status | `exploring` / `stable` | an interaction hypothesis / retained behavior to preserve |
| Visual policy | `toolkit` / `specified` | shared components/tokens with free composition / supplied visual requirements |

`docs/DESIGN.md` remains the home of the shared toolkit. A local UI experiment
can stay in its feature until retained and useful for reuse. No new ADR is needed
for each screen or component. An explicit developer correction updates a stable
contract and its checks together; the agent cannot silently weaken it to fit code.

Example requests: `/experience explore order editing for an occasional operator`,
then `/experience stabilize this expert editing flow; retain draft on failure,
allow retry, leave layout free`. A supplied UX specification can constrain either
status independently; link its applicable screens/states and revision.

T3 review reports **violations**, **suggestions** and **unverified properties**
separately, citing the contract and evidence. Source review never claims a browser
walkthrough. `docs-check` validates contract structure and local references, not
runtime behavior, visual conformity or human approval. Existing single-file
`EXPERIENCE.md` documents remain valid; migrate only the selected journey when
adopting this format. No change to the review report path or pre-push guard policy.

Install `product` for the contract rule and skills; `agent --level gates` supplies
`docs-check` and the reviewer. Existing installs pick up the assets with `update`;
keep `docs-check` wired into the repo's `check` recipe. Format and lifecycle:
[`rules/product/experience.md`](../rules/product/experience.md).

### Two boundaries the whole library is built around

1. **The machine settles correctness.** An agent writes the code *and* its tests,
   runs `just check`, reads the failure, fixes the cause, and only then hands back.
   A green gate is permission; the agent's belief is not (`rules/agent/autonomy.md`).
   That permission is **local to one working tree** — `.work/` and its verdict are per-tree,
   so parallel sessions get parallel worktrees (one tree, one writer) and `just status`
   aggregates them.
2. **A human settles decisions.** A green gate is permission for *code*, never for a
   *decision*. Four things an agent proposes and never takes: an **ADR's status**
   (enforced by `adr-check`), the **release tag**, the **error budget policy**, and
   any **acceptance** of scope. Discussing is not accepting.

### Documents grow as units, not as longer files

A PRD is meant to grow; the *file* is not. Past a threshold it becomes a
directory of append-only units plus a one-screen index — the shape `docs/adr/`
already has (`rules/product/documents.md`, enforced advisorily by `docs-check`). The
thresholds are defaults: a repo moves them in `.docs-budgets.json` at its root, a file
the installer never writes — so an update cannot reset a budget you argued for.

```
CONTEXT.md               # ubiquitous language, grows in place — domain-modeling

docs/
├── PRD.md              # the stable spine + the capability table   (index)
│   └── prd/            # one capability per file, with its status  (units)
├── ARCHITECTURE.md     # stack + boundaries + the decision log     (index)
│   └── adr/            # one decision per file, ~400 words         (units)
├── DESIGN.md                                 # shared toolkit
├── EXPERIENCE.md                             # journey/actor index
│   └── experience/                           # exploring/stable contracts
├── OBSERVABILITY.md    # SLIs, SLOs, gaps, alert table             (index)
├── runbook/            # one per failure mode, one screen
├── postmortem/         # one per incident, blameless
└── premortem/          # one register per (target, horizon)

.work/<slug>/            # committed, ephemeral — dies once its PR merges
├── intent.md            # what is still open while framing — /interview
└── rfc.md               # one feature: decisions, steps, stopping condition — /rfc
```

---

## Install

```bash
# in your repo, from its root — bare `add`, no args, prompts interactively
# (pick profiles, agents, root, level); anything scriptable below skips the prompt.
# Every command that fetches (add, update, remove --source) checks that the running
# CLI is the one core ships at the ref this run fetches (the locked ref, or the --ref
# you pass): run `npx github:dohrm/claude-rules#<that ref>`.
# A mismatch — another ref, a stale npx cache — is refused, and the refusal prints the
# command to re-run.
npx github:dohrm/claude-rules add

# aliases unpack; --root is the glob lever:
npx github:dohrm/claude-rules add rust-api --root apps/api --level gates
npx github:dohrm/claude-rules add python-api --root apps/api --level gates
npx github:dohrm/claude-rules add ts-web-app --root apps/web --level gates
npx github:dohrm/claude-rules add ts-tauri-app --root apps/desktop --level gates
npx github:dohrm/claude-rules add agent testing cicd --level gates   # repo-wide; not on the language tree
npx github:dohrm/claude-rules add ops --root deploy --level gates    # + k8s incident when they apply
npx github:dohrm/claude-rules add product                            # /interview, /domain-modeling, /onboard, /update, /migrate, /prd, /architect, …

npx github:dohrm/claude-rules list                     # available, installed, and aliases
npx github:dohrm/claude-rules init                     # assemble justfile + lefthook.yml + CLAUDE.md
npx github:dohrm/claude-rules doctor                   # audit the install against this repo (offline)
npx github:dohrm/claude-rules budget src/api/client.ts # what loads for that file, and what it costs
npx github:dohrm/claude-rules#v0.1.0 add rust --ref v0.1.0  # pin a ref (default: main); the CLI must be core's own
npx github:dohrm/claude-rules add rust --agent claude  # narrow the target agents (new installs: claude,codex)
npx github:dohrm/claude-rules#v0.2.0 update --ref v0.2.0  # replay the locked profiles+agents at a new ref
npx github:dohrm/claude-rules add --source team=git@git.example:team/agent-rules.git#v0.3.0  # a second source, on top of core
npx github:dohrm/claude-rules update --ref team=v0.4.0 # move one source; core replays its locked ref
npx github:dohrm/claude-rules update --strict          # fail when an overridden file changed upstream
npx github:dohrm/claude-rules update --force           # overwrite the paths update refused, listed
npx github:dohrm/claude-rules remove --source team     # drop a source, its files, the profiles only it defined
npx github:dohrm/claude-rules remove cqrs              # delete a profile's files, update the lock
npx github:dohrm/claude-rules remove all               # full uninstall
```

**Not sure which profiles?** That gating is owned by `/architect`, which maps your
shape (backend / frontend / fullstack / gamedev) to a profile set and prints the
exact command. Install `product` first, or read the table in
[`skills/architect/SKILL.md`](../skills/architect/SKILL.md).

### The profile catalogue

| Group | Profiles | What you get |
|---|---|---|
| **Language baseline** | `rust` `ts` `ts-web` `ts-node` `ts-tauri` `go` `python` `godot` | style, error handling, logging, quality-gate doctrine. Kit at `--level gates`. `ts` is the floor; `ts-web` / `ts-node` / `ts-tauri` are the runtime overlays |
| **Architecture** | `hexagonal` `cqrs` | ports/adapters with inward-only deps · the event-sourced write/read split (explicit opt-in, no prescribed library). Both carry SOLID as vocabulary, not a scorecard |
| **Frontend** | `react` `portal-flat` + **one** transport: `portal-http` *or* `tauri` | the React framework gates (any React tree) · the flat-domain module map — transport-agnostic · then **one** transport on top. Never both |
| **Backend** | `api` `backend` | the opinionated HTTP stack per language (axum+utoipa / chi+Huma / Fastify / FastAPI) · problem+json, config, health, pagination |
| **Delivery** | `testing` `cicd` | test levels & determinism, contracts, the mutation ratchet · pipeline & release, `/ci-setup` |
| **Run** | `ops` `k8s` `incident` `devstack` | **in production**: SLO, error budget, migrations, `/observability` · manifests · `/runbook` + `/postmortem` — **on your machine**: `devstack`, the contract between an agent and a running app (no foreground server, no orphan, the log file is the truth) plus the `process-compose` lifecycle at `--level gates` |
| **Agent OS** | `agent` | autonomy, decisions, subagents, `/debrief`; `kit/common` (review-guard, adr-check, hooks) at `--level gates`. Not a gift on every `add` |
| **Practice** | `product` `defect` | lifecycle skills, `/rfc` included · bug diagnosis and fix |

**Aliases** unpack on `add` / `remove`; the lock keeps the merged sources' alias map, so an offline `remove` unpacks one an overlay defined: `rust-api`, `go-api`, `python-api`, `ts-node-api`, `ts-web-app`, `ts-tauri-app`. `/architect` recommends those, plus `--root` and `--level gates`.

Every profile also pulls **`rules/common`** (artifacts in English). The agent OS is `add agent`.

### What the installer does, and does not

- Rules land in `.claude/rules/` — **auto-loaded, no `@import` needed**. Language
  rules carry a `paths:` glob so they load only when you touch matching files;
  cross-cutting ones load every session.
- Skills land in `.claude/skills/` and subagents in `.claude/agents/` — both
  auto-discovered. Subagents inherit the repo's rules, which is why they stay thin.
- Kit lands in `.dev/kit/` — agent-neutral, one copy whatever agents you install —
  and is the **one thing that needs wiring** (once): merge the lefthook snippets,
  move the configs into place. The installer **never merges your build config** and
  prints exactly what is left to do — see [`kit/README.md`](../kit/README.md).
- **The gates are a `just` library, not a snippet to merge.** `.dev/kit/*/*.just`
  holds the recipes; your root justfile `import`s them and holds only what is true
  of your repo — where each technology lives, what `check` runs, what it overrides.
  That is what makes `update` mean something: a merged snippet could never be
  updated again, so every installed repo drifted from day one. A recipe defined in
  your justfile wins over the imported one, so you adapt a gate without forking it.
  Migrating a justfile from before this: `kit/common/README.md` has the procedure
  and a deterministic equivalence proof (`just --summary` and `just --evaluate`
  flatten imports — diff both, before and after).
- `init` owns **delimited sections, never whole files**. It writes a `justfile`
  (the imports, the dirs, `check`), a `lefthook.yml` and a `CLAUDE.md` when they
  are absent; when they already exist it touches only the
  `# claude-rules:start … end` block holding the `*_dir` variables, which it
  derives from the lock's `modules`, and reports what is missing. A `CLAUDE.md`
  that exists is never rewritten — from the moment it is there, it is yours.
- The sources, their refs and the agent set are pinned in `.claude-rules.lock`, so
  `update` replays your choices. Updates are reviewable: re-run `update` and read the
  `git diff`. Every file it writes is recorded with its hash, and a path it did not
  write as it is stops it ([ownership](#ownership--what-update-refuses)).
- **`add` is additive.** It extends the lock — profiles, agents, **levels**, and
  **roots** — and re-emits everything it now holds, so a second `add` never drops
  the first one. Default `--level` is `rules` (prose). `--level gates` copies the
  kit. `--level ratchet` is never the default; `init` then writes `mutate-diff`
  live. `--root <dir>` (alias `--module`) is the glob lever: without it,
  language-glob profiles load repo-wide — that is how 21 rules land on a domain
  entity. `agent` and `product` are never anchored, even when they ride along
  with other profiles in the same `add --root` call — their rules are one
  shared repo-root docs tree (`docs/adr/`, `docs/**`), not one per module, so
  `--root` is silently dropped for them (`doctor` fails if a lock is hand-edited
  into anchoring them anyway). A bare `add` on an existing install keeps its
  agent set rather than widening to the defaults; pass `--agent` to add a target.
  Narrowing is `remove`'s job, never a side effect of `add`.
- **Installed copies are collapsed in a forge's diff.** `add`, `update` and `remove`
  keep one block in the root `.gitattributes`, between
  `# claude-rules:start (managed — do not edit inside this block)` and
  `# claude-rules:end`, marking every file the lock records `linguist-generated=true`
  except `.dev/kit/CHANGELOG.md`, whose diff is what an update's review reads:
  GitHub and Forgejo document folding those files in a pull request (Gitea shares
  Forgejo's lineage, undocumented), so an update's PR shows the lock, the changelog,
  the hand merges and your own changes, and the copies stay one click away.
  The patterns come from the lock alone — a path of four segments or more gives its
  first three as a directory (`.claude/skills/rfc/**`), a shorter one stays the file
  (`.claude/agents/code-reviewer.md`) — so a file of your own inside an installed rule
  directory folds too. Local `git diff` is unchanged. Outside the markers the file is
  yours and is never rewritten; a hand edit inside is overwritten. To expand one path,
  add `<path> -linguist-generated` **after** the block: the last matching line wins. A
  path no pattern line can express (anything outside `[A-Za-z0-9._/@+-]`) is left out,
  with a warning. Malformed markers, or a `.gitattributes` that is not a regular file,
  stop the command before anything is written. `remove all` drops the block, and the
  file if nothing else is left in it.
- `remove` is the exact inverse: it deletes the files the lock records for each
  profile, nothing it did not record, and updates the lock. It never touches your `justfile`/`lefthook` wiring — delete those
  recipes yourself. Review with `git status` before committing.

### `--root` — the globs a monorepo actually needs

A rule ships an extension-level glob (`**/*.ts`) because the library cannot know
your layout. In a monorepo that is too coarse: `**/*.ts` makes the Fastify rules
and the `backend` error contract load on a React component — roughly **30 % of the
per-file context, spent on guidance that is wrong for that file**.

`--root` (alias `--module`) anchors the profiles of that invocation to a directory:

```bash
npx github:dohrm/claude-rules add rust-api --root apps/api --level gates
npx github:dohrm/claude-rules add ts-web-app --root apps/web --level gates
npx github:dohrm/claude-rules add ts-tauri-app --root apps/desktop --level gates
npx github:dohrm/claude-rules add testing cicd agent --level gates   # no --root: repo-wide
```

That third line is the case anchoring exists for. `apps/web` and `apps/desktop` share
one architecture — the same module map, the same layer boundaries, the same business
boundary — while their **transports** are mutually exclusive: `portal-http` says
server state lives in the TanStack Query cache, `tauri` says it lives in a Zustand
store fed by IPC. Anchored, each lands only on the app it governs. Unanchored, both
land on every `.ts` in the repo — measured: 13.5 KB of transport rules on a single
file, of which one side is always wrong for it, and the agent is left to arbitrate.

It lands in the lock, so `update` replays it:

```json
"modules": {
  ".":            ["agent", "product"],
  "apps/api":     ["rust", "hexagonal", "api", "backend"],
  "apps/web":     ["ts-web", "react", "portal-flat", "portal-http"],
  "apps/desktop": ["ts-tauri", "react", "portal-flat", "tauri"]
}
```

and emission rewrites the globs — `**/*.ts` becomes `apps/api/**/*.ts` for Claude's
`paths:`, Codex rule conditions and Cursor's `globs:` alike. A profile no module claims stays repo-wide, and
a lock with **no** `modules` behaves exactly as before: the installer only rewrites
what it is asked to. Destinations do not change — a rule shared by two modules is
still **one file**, carrying both prefixes.

**Language filtering comes free with it.** A rule declares the languages it is about
in its own `paths:`; if every glob it carries targets a language the lock does not
have, it can never fire and is not emitted at all — `api/go.md` has no business in a
repo with no Go. The filter works at the *rule* level, never at the glob level: a rule
that also covers a locked language keeps its dead globs, because they cost nothing and
start working the day that language arrives.

Every target tracks individual owned files and hashes in the lock, preserving
unknown files next to its rules and refusing conflicting edits. Keep local
conventions in `.dev/overrides/` (below), not in generated rules. The kit remains
the copy-and-own surface.

### Sources, layers and overrides

The installer reads an ordered list of **sources** ([ADR-0008](adr/0008-layered-sources.md)).
The first is this library, `core`; a team adds its private rules, skills and kit as a
second source, pinned like the first. Each source is a git repository fetched
shallow at its ref (tag, branch or SHA) with your own git credentials — the
installer never asks for or stores a token. `github:owner/repo` means
`https://github.com/owner/repo.git`; any other URL goes to git as written.

```json
"sources": [
  { "name": "core", "url": "github:dohrm/claude-rules",                  "ref": "v1.4.0" },
  { "name": "team", "url": "git@git.example:team/agent-rules.git",       "ref": "v0.3.0" }
]
```

- `add --source <name>=<url>#<ref>` appends a source and re-installs; `remove
  --source <name>` drops it, its files and the profiles only it defined. Never edit
  the list by hand.
- `--ref <ref>` moves `core`, `--ref <name>=<ref>` another source (repeatable).
  Without it, every source replays its locked ref, `core` included; `defaultRef`
  only seeds a first `add`. `--local <dir>` reads `core` from disk, with no git.
- Each source records `rev`, the commit it was fetched at, and `update` prints one
  line per source: `core  next  5728086 → 319310a`, or `unchanged (319310a)`. An
  `update` you expected to move that says `unchanged` did not move.
- **The CLI must be the one `core` ships.** After the fetch, `add`, `update` and
  `remove --source` compare the running CLI's `bin/*.mjs` with the fetched core's and
  refuse on a difference, before writing anything, naming the command to re-run
  (`npx github:<repo>#<rev> <same args>`). An `npx github:dohrm/claude-rules` without
  `#<ref>` runs `main`'s CLI, which is what this stops. `--local` is exempt, and
  records no `rev`: a tree on disk is not a commit.
- **Last path wins.** The sources are overlaid by repo-relative path in order, then
  emitted for every target. The unit is a file for `rules/`, `agents/` and `kit/`,
  and a whole directory for a skill: a later `skills/<name>/` replaces the earlier
  one entirely. A path that is a file in one layer and a directory in another is
  refused.
- **Each source may carry a `registry.json`** (`core` must). Registries merge in
  order: a profile seen again appends its entries, aliases and `retired` merge with
  the later source winning on the same key, and a source may define profiles only it
  has. Its `exclude` lists paths (files, or whole skill directories) removed from the
  layers before it; their installed copies are deleted. Two entries that install
  the same source path to two destinations, or whose source paths nest, are refused.
- **`.dev/overrides/`** is the repo's own last layer. It mirrors the source layout
  (`.dev/overrides/rules/common/language.md`), has no ref and no lock entry, and the
  installer never writes it. That is where a local edit to an installed file lives
  and survives `update`.
- **Overrides are visible.** For every path a later layer replaces, the lock records
  `{ path, by, over, baseHash }`, where `baseHash` is the replaced version's sha256
  (for a skill, of its sorted `(path, sha256)` list). `add` and `update` print each
  one (`↻ rules/common/language.md  (team over core)`). When the replaced version
  changed since the last install, `update` warns
  `⚠ rules/common/language.md changed in core (overridden by team)` — or `removed
  from core` when it is gone there — and records the new base; `update --strict` fails instead, before writing anything, so CI can hold
  the change until someone reads it.

An override is a fork of one file: it no longer receives upstream fixes, and the
warning says only that the file moved, not whether the change matters. Overriding a
kit script can break the recipes that call it; the installer does not check that.

### Ownership — what `update` refuses

The installer writes only over what it owns ([ADR-0010](adr/0010-installer-refuses-unexplained-tree.md)).
The lock's `installed` list records every file it wrote, per entry and target, with
its sha256. Before writing anything, `add`, `update` and `remove` check every path
they would write or delete: it must be absent, or recorded and unchanged.

Anything else is a **corruption** — a hand edit in an installed rule, a file the lock
does not record (even byte-identical), a foreign file inside an installed or emptied
skill directory, a file where a directory goes. The command lists every such path,
exits 1 and changes nothing. Two ways out:

- **Fix the tree**: move the edit to `.dev/overrides/` (or out of the installed
  path) and re-run.
- **`--force`**: overwrite exactly the listed paths and record them again; on
  `remove`, delete the listed files it was removing. It is all or nothing; read the
  list first. One case it does not cover: `remove` keeps and rescopes a Codex rule
  a remaining profile shares, and an edited copy has nothing left to rescope — it
  stops `remove` even under `--force`. Restore it with `update --force` first.

`update` deletes what it recorded and no longer produces (an entry dropped upstream,
an excluded path), then writes; it never reconciles a state it cannot explain.

**Adoption, once.** A lock written before hashes existed cannot tell an edit from a
stale copy. Its first `update` lists every installed destination it will overwrite
whole, local edits included, then records them; without a terminal it needs
`--force`. Leftover trees of retired targets, the old `.claude/kit/` and retired
skills are purged by this adoption only; after it, `doctor` reports a leftover
retired-target tree for you to delete.

### `doctor` — is the install still true?

An install drifts: a profile is removed by hand, an `update` leaves an orphan, the
repo loses the code a rule covered. None of that is visible — the agent just keeps
loading files nobody can account for. `doctor` audits it, offline and without an
LLM: the lock, the registry, and the files on disk are all it reads, so it belongs
in `just check`.

```bash
npx github:dohrm/claude-rules doctor            # 0 unless something is broken
npx github:dohrm/claude-rules doctor --strict   # warnings fail too
```

Same split as `adr-check` and `docs-check` — it **fails on facts** and **warns on
judgments**:

| | Reported as | Because |
|---|---|---|
| An asset the lock promises is missing on disk | **fail** | the install contradicts its own lock |
| An asset on disk that no locked profile explains | **fail** | agents load it every session and nothing records why |
| An inventoried file edited or deleted since it was installed | **fail** | `update` would refuse it — move the edit to `.dev/overrides/`, or `update --force` |
| The lock names an unknown profile or agent | **fail** | `update` cannot replay it |
| A path-scoped rule whose globs match **no file** here | warn | it can never fire — dead weight, or the repo lost that code |
| Claude locked, but the repo has no `CLAUDE.md` | warn | Claude reads `CLAUDE.md`, **never** `AGENTS.md` ([why, and why not to bridge it](../guidelines/claude-md-hierarchy.md#agentsmd)) — the project map is missing |
| Leftover `.dev/rules/` or `.opencode/` | **fail** | retired OpenCode / Antigravity trees — run `update` |
| Missing/stale Codex entries or modified owned assets | **fail** | reconcile conflicts, then `update` |
| `AGENTS.override.md` shadows a generated entry | warn | inspect the effective instruction chain |
| The `.gitattributes` block is missing, stale or malformed | warn | nothing is broken, only noisier: an update's pull request shows every installed copy — run `update` |
| The lock still lists a retired agent | **fail** | `update` drops it and rewrites the lock |
| A `lefthook.yml` git was never told about | **fail** | it looks installed and every hook in it is inert (`lefthook install`) |
| A hook wired to a guard script that is not on disk | **fail** | the hook fires, finds nothing, and guards exactly as much as no hook at all |
| A host config that is not valid JSON | warn | the tool ignores it silently, so nothing wired there is in force |
| The harness guards installed but nothing wiring them | notice | it is **opt-in** — a gate nobody chose is a decision, not drift, so it never scores |

That last row is the rule for the whole gate-layer section: it separates *"not
wired"* (a choice, reported once and never counted) from *"wired to nothing"* (drift
that looks installed).

It also prints the **always-on context budget** — the rules with no `paths:` and
the skill descriptions — which is what every session pays before reading a single
line of code.

### `budget` — what does opening this file cost?

The question every context decision turns on, and one nobody could answer without
reading the tree by hand. Same inputs as `doctor`: the emitted rules and their globs.

```bash
npx github:dohrm/claude-rules budget apps/web/src/api/client.ts
npx github:dohrm/claude-rules budget      # no path: the session floor
```

```
Context for apps/web/src/api/client.ts

  always-on rules (4)              9.1 KB  (~2.3k tokens)
      agent/autonomy.md            3.0 KB
      agent/guardrails.md          3.7 KB
      agent/decisions.md           2.1 KB
      common/language.md           0.3 KB
  skills, descriptions (12)        6.4 KB  (~1.6k tokens)
  path-scoped rules (8)           29.2 KB  (~7.5k tokens)
      testing/ratchet.md           4.9 KB    **/*.ts
      portal-flat/principle.md     5.5 KB    apps/web/**/*.ts
      portal-http/react.md         5.1 KB    apps/web/**/*.ts
      testing/strategy.md          4.1 KB    **/*.ts
      testing/contract.md          3.6 KB    **/*.ts
      portal-http/state.md         2.8 KB    apps/web/**/*.ts
      ts/quality-gates.md          1.8 KB    apps/web/**/*.ts
      ts/code-style.md             1.4 KB    apps/web/**/*.ts
  total                           44.7 KB  (~11.5k tokens)
```

That snapshot is a repo **with `agent` installed**. Without it, always-on is
`common/language.md` alone — extracting the agent OS from shared is what dropped
the session floor from four files to one.

Each path-scoped row names **the glob that matched**, which is what makes a
mis-anchored module visible: a rule firing on `**/*.ts` when you expected
`apps/api/**/*.ts` says so on its own line. Above, the `testing` rules are repo-wide
by choice while the portal ones are anchored — and `tauri` is simply absent, because
a transport that is not this app's never reaches its files.

---

## The commands you end up with

Three different families — worth keeping straight.

**1. The installer** (`npx github:dohrm/claude-rules …`) — `add`, `remove`,
`update`, `list`, `init`. Run from the repo root, occasionally, by a human.

**2. Slash commands in the agent** — every skill is invocable as `/<name>`, and
auto-triggers on its `description:`. What is installed depends on your profiles:

| | |
|---|---|
| `product` | `/interview` `/domain-modeling` `/onboard` `/update` `/migrate` `/prd` `/architect` `/solution-exploration` `/adr-review` `/design-system` `/experience` `/ui-prompt` `/rfc` `/pre-mortem` `/diagram` |
| `cicd` `ops` `incident` | `/ci-setup` `/observability` `/runbook` `/postmortem` |
| `defect` (alias `investigate`) | `/defect` |

**3. Repo commands — the gates.** One task layer, three callers: the git hooks, you
or the agent, and CI. No command is defined twice — and the recipes themselves live
once, in the imported `.dev/kit/*/*.just` library, not copied into each repo.

| Command | Tier | Runs on |
|---|---|---|
| `just <tech>-lint` | 1 — fmt, lint `-D warnings` | pre-commit hook, seconds |
| `just <tech>-check` | 2 — + tests, supply chain, build | pre-push hook, tens of seconds |
| `just check` | 1+2, every tech — **the command an agent closes a loop or goal on** | before every hand-back |
| `just adr-check` | 2 — a decision was taken by a human (+ ADR size/section advisories) | opt-in, with `docs/adr/` |
| `just docs-check` | 2 — index/unit consistency, experience fields/references (+ budget advisories) | opt-in, with product docs |
| `just mutate-diff` | 4 — mutation / coverage ratchet, on the merge-base diff | PR gate after calibration; optional locally; never a hook |
| `just code-review` | 3 — judgment a gate cannot make: a read-only reviewer over the merge-base diff | per coherent block (the RFC), before push; writes `.work/review-report.md` |
| `just review-guard` | 3 — the deterministic half: a `CRITICAL` report blocks the push, whatever the sha | pre-push hook; no LLM, milliseconds |
| `just l4-judge <n>` · `just l4-merge <n>` | — the L4 referee: a phase's verdict from its check, review report, CI and scope report; the merge only on a fresh `merge` verdict `l4-merge` computes itself for that HEAD (the journal `l4.jsonl` is a record, never the authority) | L4 orchestrator, from the integration tree |
| `just adr-retired [NNNN]` | — reads, never gates: the records deleted from `docs/adr/`, or one record's last version, from git history | on demand, with `docs/adr/` |
| `just status` | — reports, never gates: every worktree at a glance (branch, dirty, RFC or loop, verdict, blockers) | opt-in, when sessions run in parallel trees |

Tier 3 is independent review before push. Tier 4 mutation gates the PR; running
it locally is optional. `git diff <base>...HEAD` gives local and CI runs the same
merge-base set. T4 ships per language (`kit/rust/mutation-ci.yaml`,
`kit/ts/mutation-ci.yaml`, `kit/python/mutation-ci.yaml`, `kit/go/coverage-ci.yaml`) and starts **non-blocking**:
measure a baseline, then ratchet. The Tier 1-2 pipeline is `kit/cicd/ci.snippet.yaml`, whose jobs call the
same `just` recipes — a command CI has and the justfile does not is drift the agent's
local loop cannot see.

---

## Four asset types (different half-life, different handling)

| Type | What | Half-life | How it's used |
|------|------|-----------|---------------|
| **rules/** | prose conventions — style, architecture, testing, delivery, run | years | **auto-loaded** from `.claude/rules/`, path-scoped via `paths:` |
| **kit/** | executable gates — lefthook, just, deny, mutants, CI workflows, doc gates | years | config the *tools* run; copied and wired per repo |
| **skills/** | procedures & methodologies (`<name>/SKILL.md`) | a methodology is durable; a codebase transformation is not | `/name`, or auto-triggered by the `description:` |
| **agents/** | subagent definitions (`code-reviewer`, `code-simplifier`) | ~one model release | auto-discovered from `.claude/agents/`; kept thin |

When a recipe enforces a rule's statement, the rule says so on its own line, right
under the statement: `` Check: `just <recipe>` ``. The prose the check covers leaves
the rule — the recipe's failure message carries the rule's name and its why, and the
lists it enforces live once, in the config it reads. The rule keeps the why and the
judgment cases. `npm test` (`test/check-lines.test.mjs`) fails on a malformed line
and on a recipe no `kit/**/*.just` defines.

The load-bearing value is **rules + kit** (deterministic, model-independent).
Agents are the thin, perishable layer — which is why `eval/` exists to detect their
rot on a model bump.

## Targets

Claude-compatible Markdown remains the authoring source. New installations select
Claude and Codex; existing locks keep their chosen agents. Explicit `--agent`
selections extend existing installations. Cursor is still supported.
[ADR-0003](adr/0003-claude-codex-sharing.md) amends the original target restriction.

| Asset | Claude | Codex | Cursor |
|---|---|---|---|
| Skills | `.claude/skills/` | `.agents/skills/` | `.agents/skills/` |
| Kit | `.dev/kit/` | Same | Same |
| Rules | `.claude/rules/` with `paths:` | `.agents/rules/`, linked from `AGENTS.md` | `.cursor/rules/` with `globs:` |
| Native agents emitted | `.claude/agents/` | None | None |

Codex gets a short root `AGENTS.md` and one in every declared module. Aliases are
expanded via the registry; `modules["."]` records profiles with no non-root binding.
Root guidance includes shared rules, document conditions and discovery instructions:
read applicable ancestor instruction files before edits/review, and repeat when
entering another directory. This is advisory progressive reading, not native
dynamic glob loading or a requirement to spawn subagents.

The installer owns only its marked instruction blocks and inventoried Codex files.
Outside text and unknown neighboring files survive updates/removal. Conflicting
assets, malformed markers and symlinked destinations fail before writes.
`budget --agent codex <file>` estimates entry files and requested rule reads;
it cannot measure the model's actual context. See [the full contract](agent-sharing.md).

### The gate layer, per tool

`rules/agent/autonomy.md` forbids in prose what `kit/common/hooks/` enforces in code:
no `--no-verify`, no unwiring the hooks, no hand-writing the review report. That
enforcement is the one part of the kit that is **not** agent-independent, so it comes
in two layers:

- **The git floor** — `lefthook` (`kit/common/lefthook.snippet.yml`): `no-commit-on-trunk`
  plus the pre-push `review-guard`. Portable across all targets and CI. This is
  where a guarantee belongs.
- **The harness layer** — one snippet per tool, opt-in: Claude Code `PreToolUse` hooks
  (deny + ask, the reference implementation) and Cursor `beforeShellExecution`
  (shell only — it has no pre-edit hook).

Both guards fail open, and `settings.json` is not fully self-protecting. The honest
claim is that this makes drift **expensive and loud**, never impossible —
impossibility is server-side branch protection and the orchestrator that owns the
merge. `kit/common/hooks/README.md` says so at length; do not sell more.

## Structure

```
claude-rules/
├── registry.json    # drives the installer: profile → source dirs → destinations
├── justfile         # self-host: imports kit/common/gate.just in place (.claude/ and .agents/ are symlinks)
├── bin/cli.mjs      # the npx installer (git-fetched sources; dumb by design, data-driven)
├── rules/           # language (rust ts go python godot-csharp) · architecture (hexagonal cqrs
│                    #   portal-flat portal-http tauri api backend react) · delivery & run (testing
│                    #   cicd ops k8s) · product · agent
├── kit/             # common (gate.just, adr-check, docs-check, review-guard, worktree-status, hooks) · rust ts go python godot portal-http · cicd
├── skills/          # canonical <name>/SKILL.md dirs — see the slash-command table above
├── agents/          # thin subagent defs (code-reviewer, code-simplifier)
├── guidelines/      # how to work with Claude Code (rules, prompting, CLAUDE.md hierarchy)
├── test/            # `npm test` — installer + asset-tree + rust/python/go/ts/godot jalons (language gates skip without the toolchain)
└── eval/            # agent regression harness (spends tokens; manual — see eval/README.md)
```

## Verifying the factory itself

This repository is **self-hosted**: it runs the skills, rules and gates it edits, with
no install. `.claude/skills`, `.agents/skills`, `.claude/agents` and
`.claude/rules/{agent,product}` are committed relative symlinks to the canonical
directories (macOS and Linux), and the root `justfile` imports `kit/common/gate.just`
in place. `test/self-host.test.mjs` fails when a link breaks.

```bash
just check              # npm test + adr-check + docs-check, through the kit being edited
npm test                # installer black-box + asset-tree + prose lint + the kit's doc gates + the eval harness
node eval/run.mjs       # rot detector for the agents AND the skills — spends tokens, run on a model bump
node eval/run.mjs --runner cursor            # …or claude
node eval/run.mjs --cmd "my-agent {prompt}"  # …or any other command (see eval/README.md)
```

`npm test` needs no install for the installer and the asset tree: `node:test` only,
and the CLI tests run the installer against the working tree with `--local`. The
language jalons (`test/rust-gates.test.mjs`, `test/python-gates.test.mjs`,
`test/go-gates.test.mjs`, `test/ts-gates.test.mjs`, `test/godot-gates.test.mjs`)
additionally need their toolchain (`just` + rust / `uv` / `go`+golangci-lint+govulncheck
/ `just`+npm / `just`+dotnet)
— they skip when it is missing so a Node-only machine stays green. CI runs
each file in its own job
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml));
`eval/` is manual (`workflow_dispatch`). The asset-tree suite is what keeps this README honest — it
fails when a rule, skill or kit directory is unreachable from `registry.json`, when
a skill's frontmatter name drifts from its directory, when `/architect`'s gating table
or **the profile catalogue above** disagrees with the registry, when a rule cites a
sibling rule that no longer exists, or when a shipped workflow uses an expression
syntax GitHub rejects.

`eval/` covers the two subagents and four skills (`/architect`, `/runbook`,
`/postmortem`, `/experience`), judged where possible by the kit's own gates — `adr-check --strict`
and `docs-check --strict` are the oracle, so the assertion stays deterministic while
the prose varies. It runs against the harness targets (`claude`, `cursor`)
and anything else through `--cmd`. The remaining skills are evaluable but not
evaluated; the ones that are pure dialogue or pure judgment deliberately never will be.

## Guidelines

- [CLAUDE.md hierarchy, rule precedence, and why `AGENTS.md` is not a Claude channel](../guidelines/claude-md-hierarchy.md)
- [Prompting Claude — practical guide](../guidelines/prompting.md)
- [Tooling — Tech Radar](../guidelines/tooling.md)

## Contributing an update

Edit the source here, run `npm test`, cut a tag; consumers pick it up with
`update --ref <tag>`. Keep the split honest: a new **convention** is a rule; a new
**check** is kit; a repeatable **procedure** is a skill; an **agent** earns its
place only when the work needs its own context or tools — otherwise a skill in the
current context is lighter.

Adding an asset is not done until `npm test` passes: a new profile must appear in
`/architect`'s gating table, every rule/skill/kit directory must be reachable from
`registry.json`, and a skill's frontmatter `name` must equal its directory name.
