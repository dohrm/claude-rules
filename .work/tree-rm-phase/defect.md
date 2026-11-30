# Bug — tree-rm refuses an L4 phase tree once its RFC was squash-merged

- **Status**: diagnosed
- **Autonomy**: L3
- **Repository**: https://github.com/dohrm/claude-rules
- **Base branch**: main
- **Branch**: fix/tree-rm-phase
- **Ticket**: none

## Symptom

After #124 (`rfc/typed-state`, squash-merged into main as 9b5da26), `just tree-rm typed-state-p1` prints
`phase/typed-state/1 is not merged into origin/main — nothing removed. Merge it, or discard it by hand.`
Same for `typed-state-p2`. `just tree-rm typed-state` (the integration tree) succeeded and deleted
`rfc/typed-state` locally and on origin, so the phase trees are now orphaned.

## Expected behavior

A tree whose work has landed is removed with its branch, a squash merge included; the phase trees
L4 creates are such trees — source: `rules/agent/autonomy.md` § One tree, one writer ("`just tree-rm
<slug>` # tree AND branch, at the merge, in one act"; "`tree-rm` removes nothing unless the tree is
clean and the branch is merged — a squash merge included"; "a forest of detached branches is
something you have to build on purpose") and § L4 ("Each phase gets its own tree (`just tree
<slug>-p<n> phase/<slug>/<n>`)"); `kit/common/landed.mjs` header (#57).

## Reproduction

- Command: `node --test --test-name-pattern 'L4 phase|integration tree|cannot go' test/work-lifecycle.test.mjs`
- Fails on: `9b5da26` with `landed phase/x/1 main: actual 1, expected 0`; `tree-rm x-p1: phase/x/1 is not merged into main — nothing removed`; `tree-rm x` removes `rfc/x` while `x-p2` still needs it (exit 0, expected non-zero)

## Hypotheses

1. `landed.mjs` proves a squash by matching the branch's cumulative patch-id against a commit on base; an L4 squash carries the whole `rfc/<slug>` (every phase plus `.work/` removal), so a phase's patch-id matches nothing — if true: patch-id(mb..phase) ≠ patch-id(squash) = patch-id(mb..rfc), and the phase is an ancestor of `rfc/<slug>`; if false: the phase's patch-id equals the squash → confirmed: phase `68d0bec…`, squash and rfc both `e17f363…`, phase ancestor of `rfc/x` (scratch repo, `[DEBUG-h1q7]`, never in the tree)
2. `landed.mjs` fails to resolve a slashed branch name — if true: exit 2 (unresolvable); if false: exit 1 → refuted: exit 1, and `rfc/x` (slashed) resolves and lands
3. `tree-rm` reads the wrong branch from the worktree — if true: the message names another branch; if false: it names `phase/x/1` → refuted: the message names `phase/x/1`
4. Compounding, not a hypothesis of its own: `tree-rm` on the integration tree deletes `rfc/<slug>`, the only ref that ties a phase to the squash, while phase trees still hold it — confirmed by the third test (exit 0, phase tree left)

## Root cause

`kit/common/landed.mjs` `judge()` knows two proofs, ancestor and patch-id squash, and neither holds for an L4 phase: its work reaches base only through `rfc/<slug>`, merged `--no-ff`, then squashed whole. And `gate.just` `tree-rm` deletes `rfc/<slug>` without its phase trees, so once the integration tree is gone no ref proves the phases landed. The L4 path (`autonomy.md` § L4, `just tree <slug>-p<n> phase/<slug>/<n>`) was added after #57 taught `landed` the squash, and nothing taught it this third shape.

## Log

- phase 1: reproduced on 9b5da26, three tests fail for the reported reason
- phase 3: H1 confirmed, H2/H3 refuted; diagnosed
- created: tree `tree-rm-phase`, branch `fix/tree-rm-phase` from main 9b5da26
