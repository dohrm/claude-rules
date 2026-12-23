# kit — executable quality gates (copy + wire; unlike rules, not auto-loaded)

Rules (`../rules/`) are prose the agent *reads* → they **auto-load** from
`.claude/rules/` (nothing to wire). The **kit** is different: it is config the
*tools execute* (lefthook, rustfmt, deny, mutants, CI). A `lefthook.yml` must
physically sit at the repo root and be wired into the toolchain, so the kit is
consumed by **copy + one-time wiring**, not auto-load.

The doctrine (why these gates, the tiers) lives in `../rules/*/quality-gates.md`.
This directory is its executable counterpart — reference implementations you
copy and adapt.

## Requirements

Each toolchain module's README carries its own **Requirements** section: the
binaries to install (rustup, go, uv, node, just, lefthook, cargo-deny,
golangci-lint, govulncheck, the .NET SDK, Godot's own download…) with the
install command for macOS / Linux / Windows. Check there before wiring
anything — `common/README.md` first (just, lefthook, Node: needed whatever
profile you install), then the tech(s) in play: `rust/README.md`,
`go/README.md`, `python/README.md`, `ts/README.md` (`ts-web` / `ts-node` /
`ts-tauri` point back to it), `godot/README.md`.

**Cross-platform (Windows/mac/linux):** every default command is a cross-platform
binary — `just`, `lefthook`, `cargo`/`clippy`/`deny`/`machete`, `npm`, `go`, `uv`. A
repo handed to a Windows client runs `just check` unchanged. The **one** exception
is `rust/rust-fmt.sh` (bash), needed ONLY by repos with a generated member crate
— see its header for the portable fallback. (`common/adr-check.mjs`, the hook guards
and the `no-commit-on-trunk` message are Node rather than bash for exactly this
reason; they need Node >= 18 and no dependencies.)

## The tiers (the justfile is the task layer; hooks + `just check` call it)

| Tier | Recipe | Runs on | What | Latency |
|------|--------|---------|------|---------|
| 1 | `just <tech>-lint` | pre-commit | fmt-check, lint `-D warnings` | seconds |
| 2 | `just <tech>-check` | pre-push, `just check` | + tests, deny/machete, build; `<tech>-audit` only when the lock changed against `base` | tens of s |
| 3 | `just code-review` | per coherent block (one RFC), before push | independent review; CRITICAL blocks via pre-push review-guard | minutes |
| 4 | `just mutate-diff` | PR gate after calibration; optional locally | mutation / Go coverage ratchet — NEVER a hook | minutes |

Local T3/T4 runs measure **what a previous pass has not already cleared**, not the whole branch:
`code-review` and (once wired) `mutate-diff` record the commit they last passed on in
`.work/<slug>/.latest_review` / `.latest_mutate` and diff from there. On a branch built
by successive loops that is the difference between a cost that grows with the branch
and one that grows with the block. The marker advances only after the gate passed — a
`CRITICAL` leaves it put, so the fixes come back with the block they fix — and every
way it can go stale (rebase, amend, branch switch, a commit that no longer exists)
falls back to the full `<base>...HEAD`. It is per developer and gitignored; CI always
measures the whole PR. `just incremental=0 code-review` is the whole-branch pass, worth
one run before the PR.

`adr-check` sits in Tier 2 but guards a different thing: not whether the code is
correct, but whether a **decision** was taken by a human. A green gate is
permission for code, never for a decision. It also warns (advisory; `--strict` to
enforce) when a record blows the one-screen budget or invents a section — the two
ways a decision log becomes something nobody reads — and on a **dangling reference**:
`ADR-NNNN`, or a link to `adr/NNNN-*.md`, in a tracked file when no such record exists,
which is what deleting a record leaves behind. The scan still runs once the last
record is gone, and covers the records too (a successor citing a deleted record).
Not scanned: `.work/`, `CHANGELOG.md`, installed agent assets at the root (`.claude/`,
`.agents/`, `.cursor/`, `.dev/`), any directory holding its own `docs/adr/` (a package
with its own corpus is never checked against the root one), and the directories or
files listed in `adr.referenceExclude` (whole path components:
`test/fix` does not exclude `test/fixtures/`). A reference qualified by one of
`adr.externalPrefixes` (default `["shared", "enterprise"]`, as in `shared ADR-NNNN`)
names another repository's record and is ignored; the prefix qualifies an ID, not a
file link — a link counts as external only when it is a URL. The scan needs git: outside a
repository it is skipped and says so; a git that cannot run is an error (exit 2), never
a clean result. Every run with records prints the corpus totals — records, words,
≈ tokens. Doctrine:
`../rules/agent/decisions.md`.

A deleted record is not lost — git is the archive — and `just adr-retired` reads it
back (`adr-check.mjs --retired [NNNN]`; read-only, never a gate, so it needs no place
in `check`). Without an id it lists the records deleted from `docs/adr/`: number,
title, last status line, deleting commit and date. With one (`just adr-retired 0004`)
it prints that record's last version. A number still on disk points at its file; a
number never deleted exits 1. Nothing retired, or no repository: it says so, exit 0.

`docs-check` guards the other documents against the same rot. It **fails** when an
index and its units disagree — a link to a unit that does not exist, a unit no index
carries — because those are facts, not judgments. Experience contracts also require
valid metadata, a declared validation source when stable, and resolvable local
references (including supplied visual specs); it **warns** on the budgets (index
over a screen, unit over its ceiling, a single-file PRD/PLAN past the split
threshold, a `(continued)` heading). `docs/adr/` is left to `adr-check`. Doctrine:
`../rules/product/documents.md`.

Every budget of both gates is a **default**, overridable per repo in
`.docs-budgets.json` at the root — `{ "prd": { "indexCeiling": 1500 } }`, `null` for
no ceiling, `adr.unitCeiling` for the decision records, `adr.referenceExclude` and
`adr.externalPrefixes` for the dangling-reference scan. Put it there rather than in
the script: the installer never writes that file, so `claude-rules update` cannot
reset it. The gates print the override on every run, so a moved budget stays visible.

The commands **and their paths** live once, in the justfile recipes (via the
`*_dir` variables). lefthook triggers just call `just <tech>-lint`/`-check`
(glob-scoped, layout-agnostic); `just check` runs the full set. One source of
truth — no path duplicated across the kit.

**CI is the third caller of the same recipes**, never a second definition of them:
`cicd/ci.snippet.yaml` runs `just base="$(just ci-base)" <tech>-check`, so a gate the pipeline enforces is
always one an agent can close its own loop on locally. The audits it leaves out run
daily from `cicd/audit.snippet.yaml`, which keeps one issue open per red
`<tech>-audit` (`cicd/advisory-issue.mjs`, GitHub or Gitea). Doctrine:
`../rules/cicd/pipeline.md`; `/ci-setup` wires it and audits the drift.

Mutation testing re-runs the suite per mutant; putting it in a hook destroys the
fast loop. It is a **T4 PR gate**, with optional local runs to avoid a round trip.
`git diff <base>...HEAD` gives local and CI runs the same merge-base set; CI is the
enforcement point once calibrated, not a witness of an obligatory local run. It is scoped to changed code and ratcheted from a baseline (a
healthy repo often sits ~70%, so it starts non-blocking). Per language:
`rust/mutation-ci.yaml` (cargo-mutants), `ts/mutation-ci.yaml` (Stryker —
`--incremental` locally, it has no `--since`), `python/mutation-ci.yaml` (mutmut —
path-scoped, so local scopes by path + its cache and CI by the PR's changed files),
and `go/coverage-ci.yaml` — a coverage ratchet, because Go has no production-grade
mutation tool. A survivor has
three possible answers (delete the code / assert it / exclude it), which is why the
doctrine matters more than the tool: `../rules/testing/ratchet.md` (install it with
the `testing` profile).

`dup-check` (jscpd, npx-only) is the other opt-in Tier 2 recipe: copy-paste is the
one AI-slop indicator from `../rules/agent/guardrails.md` a machine can measure.
Baseline it before you enable it — same ratchet as any other metric.

## Layout convention (recommended)

For a polyglot repo, the cleanest structure is **one workspace per technology at
a predictable top-level directory** — e.g. a Rust workspace under `api/`, the
frontend under `apps/web/`, the Go module under `workflows/orchestration/`.
Predictable roots make the per-tech gate paths obvious and keep each toolchain
self-contained. The gate commands then live in ONE place — the repo's `justfile`
(`just rust-check`, `just ts-check`, …) — and both `just check` and the git
hooks call them, so no path is hardcoded in the shared kit. A single-language
repo just keeps its workspace at the root.

## Consuming in a repo

The gates are a **just library**, not a template: the repo's root justfile
`import`s them, so `claude-rules update` can still fix a recipe months later.
`common/README.md` is the shipped version of this — including the procedure for
migrating a justfile that predates the library.

Run **`claude-rules init`** to write the justfile + lefthook, or do it by hand:

1. `add` the profiles you need (installs into `.dev/kit/`).
2. Write a root justfile that imports the library — `set allow-duplicate-recipes`
   + `set allow-duplicate-variables` (so this file can override it), one `import`
   line per `.just` under `.dev/kit/`, the `*_dir` variables for your layout, and
   a `check` recipe listing your techs. Never edit a `.just` under `.dev/kit/`:
   override it here instead. Needs just >= 1.27.
3. Merge each `<tech>/lefthook.snippet.yml` (thin triggers) into `lefthook.yml`;
   move the configs into place (deny.toml+rustfmt.toml→`<rust_dir>`, mutants.toml→`.cargo/`,
   golangci.base.yml→`<go_dir>/.golangci.yml` (v2), mutation-ci.yaml→`.gitea/workflows/`);
   merge `python/pyproject.snippet.toml` into `<python_dir>/pyproject.toml` (map: `python/README.md`);
   copy `ts/eslint.base.js` (or the web/node/tauri overlay) → `eslint.config.js`
   and the matching `tsconfig.*.json` → `tsconfig.json`;
   Godot: reference `godot/analyzers/` from the game `.csproj` and merge
   `analyzers/.editorconfig` (map: `godot/README.md`); then `lefthook install`.
4. **Decision records** (only if the repo keeps ADRs): add `adr-check` to the
   `check` recipe — the script ships with the library and is called from it, so
   there is nothing to move into `scripts/`. The gate makes
   accepting an ADR a human act — it fails when a new ADR is not `Proposed`, or
   when a status line moved without a commit. Doctrine: `../rules/agent/decisions.md`.
   It is a no-op in a repo with no `docs/adr/`.
5. **Code review** (only if an agent CLI is available): set `reviewer` in your
   justfile to that CLI (override `review_prompt` for a repo-specific prompt) and
   gitignore `.work/`. `just code-review` runs a read-only reviewer once per coherent
   block; `just review-guard` reads the verdict it left behind and blocks a push on a
   `CRITICAL` — merge `common/lefthook.snippet.yml` for that pre-push trigger (it also
   carries the `no-commit-on-trunk` git floor; a solo repo deletes that one command).
   The reviewer cannot write, build or reach the network, and the diff in its prompt is the review scope: append your repo's
   generated and vendored paths to `review_exclude` (lockfiles, the installed rules
   tree and `*.gen.*` are already there) — the `--stat` inventory still names every
   changed file, so nothing goes missing silently. `review_max_bytes` fails the gate on
   a diff too big to review rather than letting the reviewer see a random subset of it.
   Successive runs review only what the last passing one did not clear (the marker
   above); `work_slug` parks that marker next to another `/rfc` state file
   instead of under the branch name. Doctrine: `../rules/agent/autonomy.md`.
6. **Parallel sessions** (only if you run more than one at a time): `just status`.
   The reason it exists is
   the reason it is needed: `.work/` is per-worktree, so `review-guard` answers about
   the tree it runs in — two sessions in one checkout share one verdict. One tree, one
   writer; `just status` is the one command that shows every tree at once (branch,
   dirty, phase worklist, verdict, `## Blocked on the human`). It reports and never
   gates, so it belongs in neither `check` nor a hook.
   Doctrine: `../rules/agent/autonomy.md` ("One tree, one writer").
7. **Run summaries** (optional): nothing to move — the script
   ships with the library like the rest of `common/`. `just publish-summary
   slug=<slug> status=<COMPLETED|BLOCKED|BUDGET_EXHAUSTED>` snapshots an `/rfc`
   run when it stops, and is best-effort — a host without this kit wired just
   skips it, the run still stops and escalates from `rfc.md` alone. Writes
   `.work/<slug>/SUMMARY.md` next to the `rfc.md` it read. Reports and never gates, so — like `status` — it belongs in neither
   `check` nor a hook.
8. **Harness hooks** (optional, per tool): merge `common/hooks/settings.snippet.json`
   into `.claude/settings.json` — or the cursor snippet beside it.
   This is the **harness layer**, and the split matters: `lefthook` is the git floor (portable,
   every agent), the hooks catch what git never gets to see — the `--no-verify`, the
   `lefthook uninstall`, the `rm` on the review report. Both guards fail open and
   neither makes drift impossible; they make it expensive and loud. Read
   `common/hooks/README.md` for what it does *not* guarantee before relying on it.
9. **Generated code** (only if present): a Rust generated *member* crate — swap
   the fmt command in `rust-check` for `rust-fmt.sh` + add `#![allow(clippy::all, clippy::restriction, reason = "generated")]`
   to that crate (clippy lints path-dep members; `--exclude` won't silence them). The header
   switches off every restriction lint, so that crate holds generator output only:
   hand-written code goes in another crate.
   TS: `globalIgnores([... 'src/api/generated', '**/*.gen.ts'])`.

## Contents

```
kit/
├── common/                     # language-agnostic
│   ├── README.md               # the library/import model + the migration procedure (shipped)
│   ├── gate.just               # the cross-language recipes, imported by the repo's justfile
│   ├── lefthook.snippet.yml    # the git floor: no-commit-on-trunk + review-guard on pre-push
│   ├── adr-check.mjs           # OPT-IN gate: an agent proposes a decision, a human accepts it
│   ├── docs-check.mjs          # OPT-IN gate: PRD/PLAN stay units + a compacted index as they grow
│   ├── review-prompt.md        # the headless reviewer's prompt (`just code-review`, any CLI)
│   ├── experience-check.mjs    # docs-check helper: experience metadata and references
│   ├── review-guard.mjs        # OPT-IN gate: a CRITICAL review blocks the push until a new one clears it
│   ├── worktree-status.mjs     # OPT-IN report, never a gate: every worktree at a glance — `just status`
│   ├── publish-summary.mjs     # OPT-IN report, never a gate: one RFC run's terminal state → SUMMARY.md
│   ├── state-check.mjs         # the one parser of rfc.md / defect.md (`--json`); OPT-IN gate `just state-check <slug>`
│   └── hooks/                  # OPT-IN harness layer: what git never gets to see — see its README
│       ├── bash-guard.mjs      #   deny --no-verify/hooksPath/force-push-to-trunk; ask on writes to the gates
│       ├── edit-guard.mjs      #   deny the report + .git/hooks/, ask the rest
│       └── *.snippet.*         #   one wiring snippet per tool: claude · cursor
├── cicd/                       # the pipeline that CALLS the above (Gitea Actions = GitHub Actions)
│   ├── ci.snippet.yaml         # Tier 1-2 gate, one job per tech → `just <tech>-check` + a single required check
│   └── release.snippet.yaml    # tag-driven: tag==manifest, gates, build once, checksum, publish
├── rust/                       # JALON — toolchain owns the chain
│   ├── README.md               # config map: file → destination → recipe
│   ├── rust.just               # rust-lint / rust-check / rust-mutate, imported by the justfile
│   ├── rustfmt.toml            # Tier 1 fmt — copy to <rust_dir>/
│   ├── rust-fmt.sh             # SPECIAL CASE (bash): only if a generated member crate must be skipped
│   ├── lefthook.snippet.yml    # Tier 1-2 Rust commands → merge into root lefthook.yml
│   ├── deny.toml               # Tier 2 supply-chain — copy to <rust_dir>/ (adapt registry / private crates)
│   ├── mutants.toml            # Tier 4 config → copy to <rust_dir>/.cargo/ (adapt exclusions)
│   └── mutation-ci.yaml        # Tier 4 CI job → copy to .gitea/workflows/ (adapt runner)
├── ts/                         # JALON — language floor
│   ├── README.md               # config map: file → destination → recipe
│   ├── ts.just                 # ts-lint / ts-check / ts-mutate — local node_modules only
│   ├── eslint.base.js          # no-explicit-any + no-non-null-assertion → COPY to eslint.config.js
│   ├── tsconfig.base.json      # strict, no DOM → COPY to tsconfig.json
│   ├── lefthook.snippet.yml    # Tier 1-2 → merge into root lefthook.yml
│   └── mutation-ci.yaml        # Tier 4 CI job (Stryker) → .gitea/ or .github/workflows/
├── ts-web/                     # JALON — React portal (HTTP)
│   ├── README.md
│   ├── ts-web.just             # ts-web-lint / ts-web-check (react-hooks + jsx-a11y + DOM)
│   ├── eslint.react.js
│   └── tsconfig.web.json
├── ts-node/                    # JALON — Fastify service
│   ├── README.md
│   ├── ts-node.just            # ts-node-lint / ts-node-check (Node globals, no DOM)
│   ├── eslint.node.js
│   └── tsconfig.node.json
├── ts-tauri/                   # JALON — React webview (same overlay as ts-web)
│   ├── README.md
│   ├── ts-tauri.just           # ts-tauri-lint / ts-tauri-check — not cargo tauri build
│   ├── eslint.react.js
│   └── tsconfig.webview.json
├── go/                         # JALON — toolchain owns the chain
│   ├── README.md                # config map: file → destination → recipe
│   ├── go.just                  # go-lint / go-check / go-cover, imported by the justfile
│   ├── lefthook.snippet.yml     # Tier 1-2 Go commands → merge into root lefthook.yml
│   ├── golangci.base.yml        # v2 config → COPY to <go_dir>/.golangci.yml
│   └── coverage-ci.yaml         # Tier 4 CI job — a coverage RATCHET, not mutation (header says why)
├── python/                     # JALON — toolchain owns the chain
│   ├── README.md                # config map: snippet → destination → recipe
│   ├── python.just              # python-lint / python-check / python-mutate, imported by the justfile
│   ├── lefthook.snippet.yml     # Tier 1-2 Python commands → merge into root lefthook.yml
│   ├── pyproject.snippet.toml   # ruff+mypy+pytest+deptry+mutmut → MERGE into pyproject.toml
│   └── mutation-ci.yaml         # Tier 4 CI job (mutmut, changed files — it has no diff mode)
├── godot/                      # JALON — toolchain owns the chain
│   ├── README.md               # config map: file → destination → recipe
│   ├── godot.just              # godot-lint / godot-check — not in default check
│   ├── check-no-new-gd.sh      # tracked .gd vs .godot-gd-allowlist (shrink only)
│   ├── lefthook.snippet.yml    # Tier 1-2 → merge into root lefthook.yml
│   └── analyzers/              # GODOT001–003, run inside `dotnet build`
└── portal-http/                # COMPLETE (frontend, pairs with the portal-http profile)
    └── openapi-ts.config.ts     # hey-api codegen config → copy to frontend root, adapt (NOT a gate)
```

The doctrine (the "why") for each Tier lives in `../rules/rust/quality-gates.md`.

Reference repos: `ctm-k8s-operator` (pure Rust, no generated code → empty
EXCLUDE) and `hwe-platform` (polyglot, generated OpenAPI client → EXCLUDE it).
