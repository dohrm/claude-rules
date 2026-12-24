---
name: rfc
description: "Frame ONE request for change as an iterated RFC — the whole request, decomposed into phases and steps with proofs, local decisions, holds, stopping condition — then implement it to the end once the human marks it ready. Kept in `.work/` (local) or on a ticket in the project's tracker. Use on /rfc, \"write an RFC\", \"build this capability\", \"let's iterate on this feature then build it\", or a ticket event. The only path from a framed change to execution, a repeated chore with a measurable end included."
---

You and the human engineer **one request for change** in one document, round after
round, until it is ready to build. Then you build all of it — every phase, up to the
stopping condition — pausing only where the RFC or the autonomy level says so. What earns an ADR instead is
`agent/decisions.md` § Which choices need an ADR.

**Autonomy** (`agent/autonomy.md` § Levels): take the level from the argument, else
the RFC's `**Autonomy**` header, else **L1**. Write an explicitly passed level into
that header. Never raise it yourself. The level changes how much you settle without
asking while drafting, and how far you run once the RFC is `ready`. It never lets you
set `ready` yourself. L4 also needs a `## Delegation board`, written by the human or
proposed by you and kept by them. While drafting, L4 behaves as L3.

## Where the RFC lives — read your mode first

Read `> RFC store:` in the header of `docs/ARCHITECTURE.md`. Absent means `local`. If
the project has no answer yet, ask once and write it there.

| Store | Mode | Read |
|---|---|---|
| `local` | the RFC is a file in `.work/` that holds its own audit trail | `local.md` |
| `<tracker>` — see § RFC store | the RFC is a ticket; its comments and activity are the audit trail | `ticket.md` |

Read the file of your mode before anything else, and only that one. A tracker is
reached the way the project's `## RFC store` section says — the skill names none. If
it is not available or not authenticated, stop and say so; never fall back to another
store silently.

## Two ways in

- **Attended — the developer's terminal.** The conversation is the round: write each
  point into the RFC as soon as it settles, so the RFC, not the chat, is what the work
  rests on. Input is often dictated: read past transcription slips, ask when a term is
  ambiguous. `/rfc <ticket id, URL or slug>` resumes an existing RFC.
- **Unattended — an event on the ticket** (created, commented, moved), dispatched by a
  webhook receiver or a workflow engine to a coding agent (Claude Code, Codex,
  OpenCode) in a checkout of the repository, so the rules, gates and this skill apply.
  Each run starts from a blank memory: rebuild the state from the RFC, do the one thing
  the event calls for — verdict and draft, or a revision answering new comments — then
  stop. Ticket mode only. The dispatcher may hand you the ticket it already collected
  (`ticket.md` § Pre-fetched context): use it instead of fetching again.

**Refining is the default; implementing is asked for.** `/rfc <ticket or slug>` drafts
or runs one refinement round. Implementation starts only on `/rfc implement <ticket or
slug>` — the human asks for it in the terminal, or a dispatcher wired for it calls it —
and only on a `ready` RFC. A ticket event alone, including a move to `ready`, never
starts implementation.

Both ways work on the same RFC, under four rules:

- **The RFC is the only state.** Anything not written in it is lost for the next run.
- **One writer.** Whoever starts implementing takes the RFC (assigns the ticket to the
  account it acts as, or holds the tree) and sets `implementing`. Anyone else only
  reads and comments until it is `done` or sent back to `draft`.
- **Keep the request.** The human's original text stays verbatim under `## Request`;
  your revisions go everywhere else.
- **Escalate where the human looks** — the mode file says where.

**Every write must be attributable — yours or the human's, never ambiguous.** The
record is the audit trail and the next run's context, so it must show who wrote what.

- **Act under your own account** — a bot user or service account for the tracker,
  distinct from the human's token — in both ways in, attended included. Then every
  comment, edit and status change is attributable, and the rule below is checkable.
- **If you only have the human's identity, sign** every comment as the mode file
  says, and never post unsigned. A signature protects the reading, not `ready`.

**`ready` must come from an account other than the one you act as.** Read who set it
(the mode file says where) and refuse to implement if it is your account. Under the
human's identity the record cannot tell you apart: the guard is then yours to keep —
never set `ready`, even when asked in the chat: the human moves it.

## 1. Verdict — first, before any draft

Read the request, `CONTEXT.md`, the decision index in `docs/ARCHITECTURE.md`, and
the code the request touches. Then give one verdict, with its reason:

- **One RFC** — the default. The request is one change with one end: you can state
  its stopping condition in a few lines. Its size does not matter: a large change is
  **decomposed inside the RFC** into phases, never split into several RFCs.
- **Several requests**: the text bundles independent changes, each with its own end
  and no step in common. Propose one RFC each and let the human decide; never split
  on your own.
- **Not yet an engineering question**: the actor, outcome or scope is still open →
  `/interview`.

At L1, stop on the verdict and wait for agreement. At L2/L3, record it as an
assumption (the mode file says where) and continue.

## 2. Draft

Record where the work starts, once, when the RFC is created: `**Repository**` (the
`origin` URL) and `**Base branch**` (`git branch --show-current`). Implementation
branches from it. On a detached HEAD or an unclear base, ask.

Write the RFC from `<rfc-body>`, covering the whole request. Ground every step in the
code you read: name the files and symbols it touches, and the proof it leaves behind.

**Decompose into phases** when the change does not land in one reviewable PR. Reviewable
has a number: the phase's diff must fit one `just code-review` (`review_max_bytes`, about
400 KB of prompt), which fails a larger one. A phase is one PR, with its own proof;
the phases run in order inside the same RFC. A tracker may mirror them as sub-tickets
(`ticket.md`); the RFC stays the only state.

**State the model when a step rewrites state that already exists** — files on disk, a
lock, stored data, a schema. Under `## Model`, before the steps: the invariants the change
keeps, and the states it **refuses** rather than handles. A review finding that asks to
handle a refused state is answered by the refusal, not by new code. Without the model,
each review round discovers one more combination of old and new state.

Write the model per resource the change touches, across its whole lifecycle: created by
this change, **already there before it** (made by someone or something else), removed,
and **reused after removal** (a name, an id, a path freed then taken again). Each stage
is kept or refused, never left to the code. A model that covers creation and removal
only is the one a review spends its passes completing.

**When the change decides who may do what** — a role, a visibility, an owner, a
privilege spent on a machine — add `### Access` to the model: the callers as a closed
list, every read surface the code exposes (an inventory, not examples), what each caller
may do, and where the privilege is spent, the one invariant the checks derive from. A
caller or a surface missing from it is a gap in the RFC, not a case for the executor to
improvise.

**Declare the stakes** in the header, per path when the change mixes them:
`production; demo: recipes/sudo-user/**`. The review reads them, and without them judges
a demo recipe as a production security component. They calibrate severity; they never
waive what the model keeps or refuses. They lower a gate, so the human confirms them
with `ready`, and changing them afterwards is a hard checkpoint.

**Holds** are pauses the change itself needs — a migration that must finish, a
deploy, a date, an external sign-off — before the next phase may start (a dismantling
cleans the code only after the migration). Write each as a `⏸ hold` step with the
condition and how to check it. A hold is part of the RFC, not a reason to cut it.

**Local decisions go in the RFC**, each in one line with its reason: a field, a
format, an event, a validation rule, a layout. They are not ADRs. Only a choice that
passes the ADR tests leaves the RFC, as a `Proposed` ADR linked from it, and it blocks
`ready` until the human rules on it. A shared enterprise decision or an Accepted ADR
that the feature would contradict is an open question, not a local decision. A local
decision with impact beyond this project is proposed as a PR on the shared decision
repository (`agent/decisions.md` § Shared decisions), not kept here.

## 3. Iterate

Each round answers the human's comments: revise the RFC, then record the round the way
your mode says.

**Converge, do not wander.** Every round should close more open questions than it
opens. If two consecutive rounds open more than they close, the cut is wrong: say so,
and propose narrowing the scope (the human decides) or a return to `/interview`. Do not invent questions to look
thorough. A question the code or the rules already answer is not open.

Only the human moves the status to `ready`.

## 4. Implement — only on `/rfc implement`, only from `ready`

Take the RFC (one writer), set `implementing`. Each phase branches from
`**Base branch**`, or `rfc/<slug>` at L4 (once the previous phase is merged, if they build on each other), and
ends in its PR. Write the phase's branch into `**Branch**` when you create it (at L4,
`rfc/<slug>`: the gates find a `phase/<slug>/<n>` branch's RFC by its name): the gates
find the RFC by that header, so the review reads it and its marker lands beside it. In
ticket mode, cache the ticket for the review first (`ticket.md` § Implementation). Run the steps in order, each closed by its proof, inside the loop of
`agent/autonomy.md`: `just check` green per step, `just code-review` once the phase
stands, before its push. Record each step's outcome the way your mode says.

At L1, stop after each step. At L2, stop after each phase. At L3, run every phase to
the stopping condition without asking; on Codex, start a `/goal` whose stopping
condition is the RFC's and whose state file is `.work/<slug>/rfc.md`. At every level,
stop on a hard checkpoint (an ADR status, a new acceptance criterion, a scope change,
a gate bypass) and on a hold.

**At L4** (read [l4.md](l4.md) first), you orchestrate, and executors implement:

1. **Check the domain first.** Log one `ODD:` line per prerequisite. On any failure,
   rewrite `**Autonomy**` to L3, log `dropped to L3: <why>`, and run as L3.
2. **Open and push the integration branch** `rfc/<slug>` from `**Base branch**`, in
   your tree, and write it into `**Branch**`. Only you write the RFC, and only there.
   A ticket RFC: pin its `## Delegation board` in the pointer (`ticket.md`).
   Push each of your RFC commits.
3. **Give each phase to an executor** the board lists, on `phase/<slug>/<n>` in its own
   tree. Pull `rfc/<slug>` first, then cut the tree from yours
   (`just tree <slug>-p<n> phase/<slug>/<n>`), so the phase starts after the merged ones.
   The brief is the path of this RFC, the phase number, the executor's level (L3 at
   most), the gate base and the board's review-pass cap
   (`just base=origin/rfc/<slug> review_cap=<n> code-review`), and this clause. The executor opens its PR against
   `rfc/<slug>` and puts its report in the description. To run phases in parallel,
   first write the dependency graph you rely on under `## Log`.
4. **Judge with the referee**, from your tree: `just l4-judge <n>` reads the phase's
   facts (`just check` in its tree, the review report, CI, the scope report) and exits
   0 `merge`, 1 `reject`, 3 `escalate`, 4 `wait`. Clear an overflow package with
   `just l4-judge <n> '<package>=<text>'`, the text equal to one whole `changed:` entry
   or `## Assumptions` bullet. The referee reads the committed RFC: commit
   `.work/<slug>/` first. On `merge`, `just l4-merge <n>` (same justifications) judges
   again and merges on that fresh verdict alone, if the board delegates phase merges;
   otherwise stop as at L3. On `escalate`, escalate. A rejected
   phase goes back to its executor, re-briefed with
   `review_cap` = the passes already spent plus the board's cap: a branch's count
   never resets. An executor stopped at its cap is re-briefed from the board's pass
   envelope, without the human, only when every open 🔴 is `budget:` (below); log
   `envelope: +<n>, <left> left — <findings>`. One `spec-gap:` goes to the human,
   whatever the envelope holds.
5. **Settle what the board covers** (a hold with a command, a `changed:` decision), and
   log each one with its proof. Stop on everything else: that is the minimal-risk
   condition.
6. **Hand back one PR**, `rfc/<slug>` → `**Base branch**`. Its description is the final
   report: every delegated decision with its proof and reversibility, the assumptions,
   the `changed:` lines, each hold with its check output, each phase's Tier 3
   `WARNINGS`, the divergences from the plan, and the RFC-wide scope report
   (`just base=origin/<Base branch> scope-report` on `rfc/<slug>`). Record it under
   `## Blocked on the human` as `approval · merge` and stop. The human merges it.

**Briefed as an L4 executor**, you implement one phase and nothing else: never edit
`rfc.md`, never merge, and never take the RFC. Your report is your PR's description,
and lists each 🔴 the review reported with its `**Model**` line.
Escalate in it, then stop. Run `code-review` with the `review_cap` you were given, and
escalate when it refuses instead of looking for another pass. A 🔴 marked
`**Model**: gap` is escalated, not fixed: its fix decides what the RFC does not. A review-driven fix that
adds a persisted event, a command, an aggregate state, a worker or a lease the RFC does
not name is a scope escalation, not a fix, whatever the review says.

**Escalate as an entry** under `## Blocked on the human`, one per question, readable
without this session: the parser (`state-check`) injects the project and the RFC from
the header, so the subject names the phase and step. The class is `budget`, `scope`
(a spec gap included) or `product`; a hard checkpoint — `ready`, a hold that waits on
someone, an ADR status, a `**Stakes**` change, the L4 hand-back — is an `approval`, with
no options. An id is never reused: the next one is the highest open or answered id
plus one. Once answered, the entry leaves and the answer is recorded — one line
`answered: E<n> <class> → <choice> by <account>` where the mode file says.

```markdown
### E3 — scope · phase 2, step 1 — idempotency key
- Question: Key uploads by content hash, or by a client-generated id?
- Context: the RFC names no key; two clients may upload the same file.
- Options: a) content hash (recommended); b) client-generated id
- Reversible: no
- Default: a

### E4 — approval · merge
- Decision: merge `rfc/upload-retries` into main
- Evidence: the final report, in the `rfc/upload-retries` PR's description
```

**At a hold**, stop with the RFC still `implementing` and yours: record the hold and
its check under `## Blocked on the human`, as `approval · hold`. `/rfc implement` resumes it: run the
hold's check first, and go on only if it passes — otherwise say so and stop again.
A discovery that changes a local decision is recorded as `changed: <decision> —
<why>`. One that changes the scope sends the RFC back to `draft`.

**Log each 🔴 a review reports** under `## Log` (at L4, the orchestrator does, from the
executor's report), by its `**Model**` line: `budget:
<finding> — <the model line, or none>` when the RFC already decides it, `spec-gap:
<finding> — <what the RFC missed>` when it is `gap`. A spec gap is a hard checkpoint at
every level: record it under `## Blocked on the human` as a `scope` entry and stop; once answered, write
the line into `## Model` or its `### Access`, then fix. The final report counts both: spec gaps per RFC are
how `/rfc` is measured.

Set `done` when the last phase is merged and the stopping condition passes on a
fresh run. At L4, the run ends at the hand-back. The human's merge of `rfc/<slug>`
closes the RFC.

**The RFC removes its own state.** The PR that ends it — the last phase's at L1–L3,
`rfc/<slug>` at L4 — carries in its description what `.work/<slug>/` holds that is still
worth reading: the local decisions, the assumptions, the `changed:` lines. Its last commit,
after the final `just code-review`, deletes `.work/<slug>/`, and no cleanup PR follows the merge. Earlier phases at L1–L3
carry it onto the base branch; the last one takes it away. A round after the hand-back restores the directory from the branch
(`git checkout <deleting commit>^ -- .work/<slug>`) and deletes it again before its push.

<rfc-body>
# RFC — <the change in one line>

- **Status**: draft | ready | implementing | done
- **Autonomy**: L1 | L2 | L3 | L4 — absent means L1
- **Repository**: <origin URL>
- **Base branch**: <branch the RFC was started on>
- **Branch**: <the branch of the phase being implemented, or `rfc/<slug>` at L4 — set at implementation>
- **Stopping condition**: `<command, test or observable state>` — the end of the whole request
- **Serves**: <PRD capability / acceptance criterion, if any>
- **Constrained by**: <ADR-NNNN § section, shared decision — only those that bind>
- **Stakes**: <demo | internal | production>[; <level>: <paths>] — how hard the review judges a defect, confirmed at `ready`

## Request

<the human's original text, verbatim — never rewritten>

## Goal

<the outcome, for whom, in two or three lines>

## Scope

- In: <…>
- Out: <what this RFC must not change>

## Local decisions

- <decision> — <reason>

## Model

<!-- Only when a step rewrites existing state (files, a lock, data, a schema). Absent otherwise. -->

- Keeps: <invariant, e.g. "only what the inventory records is ever deleted">
- Refuses: <state the change rejects with an error instead of handling>
- Lifecycle, per resource: <created · already there · removed · reused after removal — each kept or refused>

### Access

<!-- Only when the change decides who may do what. -->

- Callers: <closed list>
- Read surfaces: <every route, list, total, error message that can show the resource>
- Actions: <action → callers allowed>
- Where the privilege is spent: <the one invariant every check derives from>

## Delegation board

<!-- L4 only. Absent, or `Delegated: none`, means L3. `just l4-judge` parses these four
     lines and refuses one it cannot read: Delegated from phase-merge, hold-command,
     changed-decision; agent one of claude, codex, cursor, opencode; budget in minutes
     or tokens; every cap required; Pass envelope absent is 0. -->

- Delegated: phase-merge, hold-command, changed-decision
- Executors: claude · <model> | codex · <model>
- Caps: budget=<n> minutes; review-passes=3; rejected-rounds=2
- Pass envelope: 0

## Steps

<!-- One phase per PR; a single-PR change has no phase headings. -->

### Phase 1 — <name> → proof: `<command or test>`

- [ ] <step> — touches `<files/symbols>` → proof: `<command or test>`
- [ ] ⏸ hold until <condition> — check: `<command or who confirms>`

### Phase 2 — <name> → proof: `<…>`

- [ ] <step> — touches `<…>` → proof: `<…>`

## Open questions

- <question> — <who or what can answer it>

## Blocked on the human

<!-- Only while blocked. One entry per escalation, parsed by `state-check` (§ 4, Escalate as an entry):
     ### E<n> — budget | scope | product · <phase, step — subject>
     - Question / - Context (3 lines at most) / - Options (`a) … (recommended); b) …`) /
     - Reversible (yes | no) / - Default
     ### E<n> — approval · <ready | merge | hold | ADR-NNNN | stakes>
     - Decision / - Evidence -->
</rfc-body>

## Never

- Write an ADR for a local decision, or to justify a deviation from a rule.
- Set `ready` yourself, or start implementing a `draft`.
- Split one request into several RFCs because it is large, or stop at a phase
  boundary the autonomy level does not ask for: decompose and run it.
- Keep iterating on questions nobody asked to keep the document moving.
- Switch stores on your own.
- Write to an RFC someone else is implementing, or resume one from memory instead of
  from the RFC.
