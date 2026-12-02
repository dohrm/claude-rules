#!/usr/bin/env node

// publish-summary — the per-run counterpart to `worktree-status.mjs`: that one is
// read-only across every worktree at a glance, this one is one worktree, once, at the
// moment an `/rfc` run stops.
//
// Mechanical, not LLM-authored: everything below is either parsed out of the state
// file the run was already maintaining (`.work/<slug>/rfc.md`) — its Steps and its
// escalations through `state-check.mjs --json`, the kit's one parser of that file — or
// computed from git — branch, commits ahead of
// `base`, a one-line diffstat, `scope-report.mjs`'s per-package table. `status` is the
// one thing only the run knows, because it is why the run stopped, not something
// derivable from the file.
//
// Report, not a gate: always exits 0 once there is something to summarize. Fails
// (exit 2) only on usage problems — bad args, no `.work/<slug>/`, no state file to
// read — the same two-layer validation `code-review`'s `reviewer` gets: the justfile's
// `case` guard fails fast for a human typo, this script's own check is what actually
// runs when a test calls it directly, past the justfile.
//
// Usage: just publish-summary slug=<slug> status=<COMPLETED|BLOCKED|BUDGET_EXHAUSTED>
//        (directly: node .dev/kit/common/publish-summary.mjs <slug> <status> [base]; default base origin/main)

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const STATUSES = ['COMPLETED', 'BLOCKED', 'BUDGET_EXHAUSTED']

function bail(msg) {
  console.error(`publish-summary: ${msg}`)
  process.exit(2)
}

const [, , slug, status, base = 'origin/main'] = process.argv
if (!slug) bail(`missing slug — usage: publish-summary <slug> <${STATUSES.join('|')}> [base]`)
if (!STATUSES.includes(status)) bail(`unknown status: ${status ?? '(missing)'} — one of ${STATUSES.join('|')}`)

/** Runs git, returning its stdout, or null when it exits non-zero (no repo, no base,
 *  no history) — a missing git fact is a `—` in the report, never a crash. */
function git(...argv) {
  try {
    return execFileSync('git', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\s+$/, '')
  } catch {
    return null
  }
}

/** The body of one `## Heading` section (case-insensitive), HTML comments stripped —
 *  read for `## Log`'s turn count, which the state grammar does not type. */
function section(text, heading) {
  const re = new RegExp(`^##\\s+${heading}\\s*$`, 'mi')
  const start = text.search(re)
  if (start === -1) return null
  const rest = text.slice(start).replace(/^##[^\n]*\n/, '')
  return rest.split(/^##\s/m)[0].replace(/<!--[\s\S]*?-->/g, '').trim()
}

/** A template placeholder line (`- <turn>: <win or dead end>`, `- <blocker>`, …) is
 *  nothing but angle-bracket tokens and punctuation once the tokens are stripped. */
function isPlaceholder(line) {
  return line.replace(/<[^>]*>/g, '').replace(/[-*:\s]/g, '') === ''
}

function nonPlaceholderLines(body) {
  if (!body) return []
  return body.split('\n').map((l) => l.trim()).filter((l) => l && !isPlaceholder(l))
}

/** `.work/<slug>/rfc.md` — the state file `/rfc` writes and `worktree-status.mjs`
 *  reports. */
const dir = join('.work', slug)
const file = join(dir, 'rfc.md')
if (!existsSync(dir)) bail(`no .work/${slug}/ directory`)
if (!existsSync(file)) bail(`no rfc.md under .work/${slug}/`)

const text = readFileSync(file, 'utf8')

const objective = (text.match(/^#\s+(?:RFC\s*[—-]\s*)?(.+)$/m)?.[1] ?? '—').trim()

/** The parse of the state file by `state-check.mjs --json`, run as its own process (it
 *  ships beside this one). Exit 1 still prints the whole parse: a file that breaks the
 *  grammar is still summarized — `just state-check` is where it is refused. A file whose
 *  title names no kind (`# RFC` alone, from before the grammar) is read as an RFC.
 *  `{ why }` when the parser cannot run: the summary says so and is still written. */
function parseState() {
  const script = fileURLToPath(new URL('./state-check.mjs', import.meta.url))
  const once = (...kind) => spawnSync(process.execPath, [script, '--json', ...kind, file], { encoding: 'utf8' })
  let r = once()
  if (r.status === 2) r = once('--kind', 'rfc')
  if (r.status === 0 || r.status === 1) {
    try {
      return JSON.parse(r.stdout)
    } catch { /* falls through to the reason below */ }
  }
  const why = String(r.stderr ?? '').trim().split('\n')[0].replace(/^state-check: /, '')
  return { why: why || r.error?.message || `state-check exited ${r.status}` }
}

/** One line per escalation: `E2 scope · phase 2 — <question> [default: a]`, an approval
 *  with its Decision, a legacy free-text escalation as it was written. */
function escalationLine(e) {
  if (e.legacy) return e.text
  const flat = (s) => s.replace(/\s*\n\s*/g, ' ')
  const what = e.class === 'approval' ? e.decision : e.question
  return `${e.id} ${e.class} · ${e.subject}${what ? ` — ${flat(what)}` : ''}`
    + (e.default ? ` [default: ${flat(e.default)}]` : '')
}

const state = parseState()
const items = state.steps?.items ?? []
const doneCount = items.filter((i) => i.done).length
const escalations = state.escalations ?? []
const unavailable = state.why ? [`— not available: ${state.why} —`] : null

const logLines = nonPlaceholderLines(section(text, 'Log'))

const ahead = git('rev-list', '--count', `${base}..HEAD`)
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
const diffOut = git('diff', `${base}...HEAD`, '--stat')
const diffLine = diffOut ? diffOut.split('\n').pop().trim() : null

/** `scope-report.mjs`'s section for the same slug and base, run as its own process (the
 *  script ships beside this one). A report, like this file: when it cannot run, the
 *  section says why and the summary is still written. */
function scopeReport() {
  const script = fileURLToPath(new URL('./scope-report.mjs', import.meta.url))
  try {
    return execFileSync(process.execPath, [script, '--slug', slug, base],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    // One line: a crashed child's stack trace belongs in its own stderr, not in the summary.
    const why = String(err.stderr ?? '').trim().split('\n')[0].replace(/^scope-report: /, '') || err.message
    return `## Scope report\n\n— not available: ${why} —\n`
  }
}

const body = [
  '<!-- Generated by `just publish-summary` — regenerated whole each run, never hand-edit. -->',
  `# Run summary — ${slug}`,
  '',
  `- **Status**: ${status}`,
  `- **Objective**: ${objective}`,
  `- **Branch**: ${branch ?? '—'} · **Ahead of ${base}**: ${ahead !== null ? `+${ahead}` : '—'}`,
  `- **Diff**: ${diffLine ?? '—'}`,
  `- **Turns logged**: ${logLines.length}`,
  `- **Generated**: ${new Date().toISOString()}`,
  '',
  `## Remaining work (${doneCount}/${items.length} done)`,
  '',
  ...(unavailable ?? (items.length ? items.map((i) => `- [${i.done ? 'x' : ' '}] ${i.text}`) : ['— none —'])),
  '',
  '## Blocked on the human',
  '',
  ...(unavailable ?? (escalations.length ? escalations.map((e) => `- ${escalationLine(e)}`) : ['— none —'])),
  '',
  scopeReport(),
].join('\n')

// Atomic write: `SUMMARY.tmp`, not `SUMMARY.md.tmp` — a temp name containing the final
// filename as a substring already tripped bash-guard's forge-detection once
// (review-report.md.part, see gate.just); named to avoid that from the start.
const tmp = join(dir, 'SUMMARY.tmp')
const final = join(dir, 'SUMMARY.md')
writeFileSync(tmp, body)
renameSync(tmp, final)
