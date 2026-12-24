---
paths:
  - "docs/adr/**/*.md"
  - "**/docs/adr/**/*.md"
title: "Writing a Decision Record"
---

The boundary this serves — an agent proposes, a human decides — is in
`agent/decisions.md`, and it is always in context. This is the shape of the record
itself, and it loads when you open one.

`paula adr new` creates a numbered `Proposed` record; `paula adr schema` prints the
statuses, sections and word ceiling this repository uses. The check covers those, the
status transitions and dangling references.
Check: `just paula`

It does not see whether `Implemented` earned its lines, whether an amendment stayed
under five, or whether overflow went to the right home.

## Statuses

| Status | Meaning | Who may set it |
|--------|---------|----------------|
| `Proposed` | Written and argued, not yet decided. | **Agent or human** |
| `Accepted` | Decided. Binding on the code, cited as settled. | **Human only** |
| `Rejected` | Considered and refused. Deleted on the conditions below. | **Human only** |
| `Superseded by ADR-XXXX` | Replaced by a later, `Accepted` decision. Deleted on the conditions below. | **Human only** |
| `Deprecated` | No longer applies, with nothing replacing it. Deleted on the conditions below. | **Human only** |

A status may carry a qualifier after the first word — `Accepted — provisional,
review scheduled` — as long as the first word is one of the five.

**Only a decision in force stays on disk; git is the archive.** The last three
statuses are a record's way out, not a place to live: a kept `Superseded` record
breeds status-line bookkeeping and gets cited as if it still bound.

- **Move, then delete, in one diff.** Content still worth keeping goes to its home
  first (§ Size). A refusal that still prevents a recurring proposal becomes one
  line under `Alternatives considered` of the record in force — else in its
  topic's home (`agent/decisions.md` § Which choices need an ADR), else git.
- **No reference dangles.** A comment or document that cited the deleted record
  now states the invariant it protects, or points to the content's new home —
  never a bare number to a missing file.
- **An agent deletes only a mechanical fate**: a status line, set by a human, that
  reads `Rejected`, `Deprecated`, or `Superseded by ADR-XXXX` with ADR-XXXX
  `Accepted` on disk. Never a `Proposed` record (a human withdraws it to
  `Rejected` first), never an `Accepted` one. Any other deletion is a proposal
  (`/adr-review`); the human's merge is the act.
- **A retired record is read back from git**: `just adr-retired` lists them,
  `just adr-retired NNNN` prints one.

## One record, one decision

An ADR records **one** arbitration: what was chosen, against what, at what cost.
The bullets of its `Decision` are the parts of that arbitration, not records waiting
to be split out. `Consequences` is where costs are named, never where an unrelated
choice is smuggled in. Whether a choice deserves a record at all is
`agent/decisions.md` § Which choices need an ADR.

**No lock clauses.** A record never ends with *"agents must not change X without a
new ADR"*. It binds what it arbitrated, and nothing finer. A lock on a detail turns
every later change into a superseding record.

Records that decide three things at once cannot be accepted separately, cannot be
superseded separately, and are read by nobody — which defeats the point of writing
them.

## Size — an ADR is one screen

The reader is a human who has to decide. A record they postpone is a decision that
does not happen, so length is not a neutral property of the document.

| Section | Budget |
|---|---|
| Context | ~120 words — the forces, as facts. Not a history of the discussion. |
| Decision | ~150 words — *"we will …"*, precise enough to act on. Bullets, not paragraphs. |
| Consequences | ~100 words — what gets harder, the costs knowingly accepted. |
| Alternatives considered | 2–4 bullets, **one line each**: the option, then the trade-off that killed it. |
| Implemented *(optional, post-hoc)* | ~150 words — see below. |

**~400 words for the whole record.** Past the ceiling, one of three
things is true, and the fix is never to compress the prose:

- it decides more than one thing → split it;
- it describes *what the thing looks like* rather than *why it was chosen* → the
  description belongs in another document (below), and the ADR links to it;
- it is arguing with an objection nobody raised → cut it.

**Where the overflow goes instead:**

| Content | Home |
|---|---|
| Field lists, schemas, types, table shapes | `docs/DATA-MODEL.md` |
| Screen behavior, states, wording, display rules | `docs/EXPERIENCE.md` |
| Component boundaries, stack overview, the decision index | `docs/ARCHITECTURE.md` |
| Sequencing, steps, local choices, what ships when | `.work/<slug>/rfc.md` (ephemeral, while the feature is open) |
| The argument for the decision, and its cost | **the ADR** |

## Implemented — closing the loop

Once the decision is built, the record may gain an `Implemented` section, written
**after** the code so the repository and its rationale agree. It is not a changelog
and not a summary of the implementation. Only three things earn a line:

- **a claim the code now proves** — the central justification, no longer an argument
  but a test that fails without it (name the test);
- **where reality diverged** — cheaper, more expensive, or different from what the
  decision predicted. Say which, in one sentence;
- **what exists but is not load-bearing yet** — a column nothing reads, a hook
  nothing calls. A reader must not assume it carries weight.

Writing it is not accepting anything: it is prose, it never touches the status line,
and an agent may write it on its own. If implementing revealed the decision was
**wrong**, that is not an amendment — it is a new ADR that supersedes this one.

## Amendments

Amending an accepted record's prose is allowed (a reason that turned out false, a
consequence learnt in practice). An amendment is a **dated note of five lines or
fewer**, appended under the section it corrects. Anything longer is a new decision
wearing an amendment's clothes: write the new ADR. When the human accepts it, the
old record is deleted in that commit, not re-statused (§ Statuses). Two edits are not
amendments and go in place: rewriting a reference to a deleted record, and folding a
deleted record's refusal into `Alternatives considered` (`/adr-review`).

## Accepting one

The human reads it, changes the status line, and commits that change:

```
- **Status**: Proposed          →      - **Status**: Accepted
```

The commit is what makes the acceptance real — and it is the one signal an agent
does not produce on its own, which is why the gate keys on it.

## Shared repository

- Read the shared records that bear on the change — through the forge CLI (`gh`,
  `tea`) or a local checkout, read-only. An accepted shared record binds like an
  Accepted project ADR; a project change that contradicts it is an escalation.
- When the project shows something with impact on the organization — a practice
  worth generalizing, a shared decision that hurts here, a policy gap, a repeated
  project ADR that is really enterprise policy — **propose a PR on the shared
  repository**: a `Proposed` record, with this project's evidence. Prepare it, then
  ask before opening it: a PR is outward-facing. Never merge it, never set a status.
- Write it for the shared repository's audience: no detail the project would not
  share with every other project of the organization.
