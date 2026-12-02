#!/usr/bin/env node

// state-check — the one parser for the machine-read parts of a state file: `/rfc`'s
// `rfc.md` (or the RFC ticket body) and `/defect`'s `defect.md` (rules/agent/autonomy.md
// calls both "the state file"). A machine — `just status`, `just publish-summary`, an L5
// proxy outside this repository — reads the state through it, without an LLM, and a
// document that breaks the grammar is refused with the line that breaks it. The prose
// sections (Request, Goal, Scope, Model, the reasons of local decisions) stay prose.
//
//   node state-check.mjs [--json] [--strict] [--kind rfc|defect] <path | ->
//   node state-check.mjs [--json] --answers <path | ->
//
// Exit 0 parsed (warnings allowed), 1 a violation, 2 usage — bad arguments, an unreadable
// input, a kind neither the title nor `--kind` gives. `--json` prints the whole parse even
// on exit 1, violations included, so a reader renders what it can and never crashes on an
// old file. Its `schema` is `state/v1`: the proxy reads repos at different kit versions.
//
// What it reads:
//   • the kind, from the title — `# RFC —` is rfc, `# Defect —` or `# Bug —` is defect —
//     else `--kind` (a ticket body piped on stdin has no filename);
//   • the header: every `- **Key**: value` line before the first `## `; `Status` must be in
//     the kind's enum;
//   • `## Steps`: `### Phase <n> — <name> → proof: …` headings and `- [ ]` / `- [x]` items;
//     an item carries `proof:`, a `⏸` hold carries `check:` instead;
//   • `## Blocked on the human`: escalation entries, one `### E<n> — <class> · <subject>`
//     heading followed by fixed `- Key: value` lines (indented lines continue a value):
//       budget | scope | product → Question, Context (≤ 3 lines), Options (lettered `a) …`,
//                                  exactly one `(recommended)`), Reversible (yes | no), Default
//       approval                 → Decision, Evidence (optional)
//     A bullet before the first entry is a legacy free-text escalation: a warning, and a
//     violation under `--strict` — in-flight state files must survive an `update`;
//   • `answered: E<n> <class> → <choice> by <account>` lines under `## Log`, or anywhere in
//     the `--answers` input (a ticket keeps them in its 🤖 comments);
//   • the count of `## Open questions`.
// HTML comments and placeholder lines (`- <…>`) are not content, as everywhere in the kit.
//
// An id is never reused inside one input: two entries, two answers, or an open entry that
// is also answered, all name an id twice — the queue could not tell which answer is which.

import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const SCHEMA = 'state/v1'
export const CLASSES = ['budget', 'scope', 'product', 'approval']
export const STATUSES = {
  rfc: ['draft', 'ready', 'implementing', 'done'],
  defect: ['diagnosing', 'diagnosed', 'fixing', 'done', 'escalated'],
}
const QUESTION_KEYS = ['Question', 'Context', 'Options', 'Reversible', 'Default']
const APPROVAL_KEYS = ['Decision', 'Evidence']
const CONTEXT_MAX = 3
const EXIT = { ok: 0, violation: 1, usage: 2 }

class Usage extends Error {}

/** A template placeholder line (`- <blocker>`, `- <question> — <who>`) is nothing but
 *  angle-bracket tokens and punctuation once the tokens are stripped — `publish-summary.mjs`'s
 *  `isPlaceholder`, with the em dash and the ellipsis the templates also use. */
const isPlaceholder = (line) => line.replace(/<[^>]*>/g, '').replace(/[-—…*:\s]/g, '') === ''

/** The text with LF line ends (a tracker's body may be CRLF) and every HTML comment
 *  blanked out, newlines kept, so line numbers hold. */
const stripComments = (text) => text.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''))

/** `{ start, lines }` of the first `## <name>` section: `start` is the 0-based index of its
 *  first body line, `lines` runs to the next `# ` or `## ` heading. Null when absent. */
function section(lines, name) {
  const re = new RegExp(`^##\\s+${name}\\s*$`, 'i')
  const at = lines.findIndex((l) => re.test(l))
  if (at === -1) return null
  let end = at + 1
  while (end < lines.length && !/^##?\s/.test(lines[end])) end++
  return { start: at + 1, lines: lines.slice(at + 1, end) }
}

const camel = (key) => key.trim().toLowerCase().replace(/\s+(\w)/g, (_, c) => c.toUpperCase())

const ANSWER = /^\s*(?:[-*]\s+)?`?answered:\s*(.*?)`?\s*$/
const ANSWER_BODY = /^E([1-9]\d*)\s+(\S+)\s+→\s+(.+?)\s+by\s+(\S+)$/

/** Every `answered:` line of `lines` (numbered from `offset`), into `out.answers`; a line
 *  that starts like one and does not parse is a violation. */
function readAnswers(lines, offset, out) {
  lines.forEach((line, i) => {
    const m = line.match(ANSWER)
    if (!m) return
    const n = offset + i + 1
    const a = m[1].match(ANSWER_BODY)
    if (!a) return out.violation(n, 'an answer is `answered: E<n> <class> → <choice> by <account>`')
    if (!CLASSES.includes(a[2])) return out.violation(n, `unknown class \`${a[2]}\` — one of ${CLASSES.join(', ')}`)
    out.answers.push({ id: `E${a[1]}`, class: a[2], choice: a[3], by: a[4], line: n })
  })
}

/** A fresh result, with the two ways to record a finding. */
function result(fields) {
  const r = { schema: SCHEMA, ...fields, warnings: [], violations: [] }
  Object.defineProperties(r, {
    warn: { value: (line, message) => r.warnings.push({ line, message }) },
    violation: { value: (line, message) => r.violations.push({ line, message }) },
  })
  return r
}

/** Refuses every id that names two things in one input. */
function checkIds(r) {
  const seen = new Map()
  const named = [
    ...r.escalations.filter((e) => !e.legacy).map((e) => ({ id: e.id, line: e.line, what: 'an open escalation' })),
    ...r.answers.map((a) => ({ id: a.id, line: a.line, what: 'an answer' })),
  ].sort((a, b) => a.line - b.line)
  for (const { id, line, what } of named) {
    if (seen.has(id)) r.violation(line, `${id} is ${what}, and line ${seen.get(id)} already names it — an id is never reused`)
    else seen.set(id, line)
  }
}

/** The `answered:` lines of any text — a ticket's 🤖 comments, a log. */
export function parseAnswers(text) {
  const r = result({ answers: [] })
  readAnswers(stripComments(text).split('\n'), 0, r)
  const seen = new Map()
  for (const a of r.answers) {
    if (seen.has(a.id)) r.violation(a.line, `${a.id} is an answer, and line ${seen.get(a.id)} already names it — an id is never reused`)
    else seen.set(a.id, a.line)
  }
  return r
}

function readHeader(lines, r) {
  const header = {}
  for (let i = 0; i < lines.length && !/^##\s/.test(lines[i]); i++) {
    const m = lines[i].match(/^[ \t]*[-*][ \t]+\*\*([^*]+)\*\*:[ \t]*(.*?)\s*$/)
    if (m) header[camel(m[1])] = { value: m[2], line: i + 1 }
  }
  const status = header.status
  if (!status) r.violation(1, `no \`- **Status**:\` header line — one of ${STATUSES[r.kind].join(', ')}`)
  else if (!STATUSES[r.kind].includes(status.value)) {
    r.violation(status.line, `Status \`${status.value}\` — a ${r.kind} is one of ${STATUSES[r.kind].join(', ')}`)
  }
  const autonomy = header.autonomy?.value.match(/^(L[1-4])\b/)?.[1] ?? null
  if (header.autonomy && !autonomy) r.warn(header.autonomy.line, `Autonomy \`${header.autonomy.value}\` is not L1–L4 — read as L1`)
  r.header = Object.fromEntries(Object.entries(header).map(([k, v]) => [k, v.value]))
  r.status = status?.value ?? null
  r.autonomy = autonomy
}

const PHASE = /^###\s+Phase\s+([1-9]\d*)\s*[—-]\s*(.+?)(?:\s*→\s*proof:\s*(.+?))?\s*$/
const ITEM = /^\s*[-*]\s+\[([ xX])\]\s+(.*?)\s*$/
const unquote = (s) => s.trim().replace(/^`([^`]*)`$/, '$1')

function readSteps(lines, r) {
  const steps = { phases: [], items: [], done: 0, total: 0 }
  r.steps = steps
  const s = section(lines, 'Steps')
  if (!s) return
  let phase = null
  s.lines.forEach((line, i) => {
    const n = s.start + i + 1
    const p = line.match(PHASE)
    if (p) {
      phase = Number(p[1])
      steps.phases.push({ n: phase, name: p[2], proof: p[3] ? unquote(p[3]) : null, line: n })
      return
    }
    const m = line.match(ITEM)
    if (!m) return
    const text = m[2]
    const hold = text.startsWith('⏸')
    const item = { phase, text, done: m[1] !== ' ', hold, line: n }
    const key = hold ? 'check' : 'proof'
    const value = text.match(new RegExp(`${key}:\\s*(.+)$`))?.[1]
    if (!value) r.violation(n, hold ? 'a hold carries `check: <command or who confirms>`' : 'a step carries `→ proof: <command or test>`')
    item[key] = value ? unquote(value) : null
    steps.items.push(item)
  })
  steps.total = steps.items.length
  steps.done = steps.items.filter((it) => it.done).length
}

const ENTRY = /^###\s+E([1-9]\d*)\s+[—-]\s+(\S+)\s+·\s+(.+?)\s*$/
const KEY_LINE = /^[-*]\s+([A-Z][A-Za-z]*):\s*(.*?)\s*$/

/** `[{ key, text }]` of an `Options` value: `a) … (recommended); b) …`, inline or one per
 *  line. */
function options(value) {
  const parts = value.split(/(?:^|[\s;])([a-z])\)\s+/)
  const out = []
  for (let i = 1; i < parts.length; i += 2) out.push({ key: parts[i], text: parts[i + 1].trim().replace(/;$/, '').trim() })
  return out
}

function closeEntry(entry, r) {
  if (!entry) return
  const { raw, line } = entry
  const keys = entry.class === 'approval' ? APPROVAL_KEYS : QUESTION_KEYS
  for (const k of Object.keys(raw)) {
    if (!keys.includes(k)) r.violation(raw[k].line, `\`${k}\` is not a key of ${entry.class === 'approval' ? 'an approval' : `a ${entry.class} escalation`} — ${keys.join(', ')}`)
  }
  const value = (k) => raw[k]?.lines.join('\n')
  if (entry.class === 'approval') {
    if (!raw.Decision) r.violation(line, `${entry.id}: an approval names its \`- Decision:\``)
    entry.decision = value('Decision') ?? null
    entry.evidence = value('Evidence') ?? null
  } else {
    const missing = QUESTION_KEYS.filter((k) => !raw[k])
    if (missing.length) r.violation(line, `${entry.id}: missing ${missing.map((k) => `\`- ${k}:\``).join(', ')}`)
    entry.question = value('Question') ?? null
    entry.context = raw.Context?.lines ?? []
    if (entry.context.length > CONTEXT_MAX) r.violation(raw.Context.line, `${entry.id}: Context is ${CONTEXT_MAX} lines at most, got ${entry.context.length}`)
    entry.options = []
    if (raw.Options) {
      const opts = options(value('Options'))
      const letters = opts.map((o) => o.key).join('')
      if (!opts.length || letters !== 'abcdefghijklmnopqrstuvwxyz'.slice(0, opts.length)) {
        r.violation(raw.Options.line, `${entry.id}: Options are lettered from \`a)\`, in order`)
      }
      const recommended = opts.filter((o) => /\(recommended\)\s*$/.test(o.text))
      if (recommended.length !== 1) r.violation(raw.Options.line, `${entry.id}: exactly one option is \`(recommended)\`, got ${recommended.length}`)
      entry.options = opts.map((o) => ({
        key: o.key, text: o.text.replace(/\s*\(recommended\)\s*$/, ''), recommended: recommended.includes(o),
      }))
    }
    entry.reversible = value('Reversible') ?? null
    if (raw.Reversible && !['yes', 'no'].includes(entry.reversible)) {
      r.violation(raw.Reversible.line, `${entry.id}: Reversible is \`yes\` or \`no\`, got \`${entry.reversible}\``)
    }
    entry.default = value('Default') ?? null
  }
  delete entry.raw
}

function readBlocked(lines, r, strict) {
  r.escalations = []
  const s = section(lines, 'Blocked on the human')
  if (!s) return
  let entry = null
  let key = null
  s.lines.forEach((line, i) => {
    const n = s.start + i + 1
    const trimmed = line.trim()
    if (!trimmed || isPlaceholder(trimmed)) return
    if (/^###\s/.test(line)) {
      closeEntry(entry, r)
      entry = null
      key = null
      const m = line.match(ENTRY)
      if (!m) return r.violation(n, 'an escalation heading is `### E<n> — <class> · <subject>`')
      if (!CLASSES.includes(m[2])) return r.violation(n, `unknown class \`${m[2]}\` — one of ${CLASSES.join(', ')}`)
      entry = {
        id: `E${m[1]}`, class: m[2], subject: m[3],
        project: r.header.repository ?? null, title: r.title, ticket: r.header.ticket ?? null,
        line: n, raw: {},
      }
      r.escalations.push(entry)
      return
    }
    if (!entry) {
      r.escalations.push({ legacy: true, text: trimmed.replace(/^[-*]\s+/, ''), line: n })
      return strict
        ? r.violation(n, 'a free-text escalation — write it as `### E<n> — <class> · <subject>` (refused under --strict)')
        : r.warn(n, 'a free-text escalation — write it as `### E<n> — <class> · <subject>`')
    }
    const k = line.match(KEY_LINE)
    if (k) {
      key = k[1]
      if (entry.raw[key]) return r.violation(n, `${entry.id}: \`${key}\` is given twice`)
      entry.raw[key] = { line: n, lines: k[2] ? [k[2]] : [] }
      return
    }
    if (key && /^\s/.test(line)) return entry.raw[key].lines.push(trimmed)
    r.violation(n, `${entry.id}: expected a \`- Key: value\` line, or an indented line continuing one`)
  })
  closeEntry(entry, r)
}

function countOpen(lines) {
  const s = section(lines, 'Open questions')
  if (!s) return 0
  return s.lines.filter((l) => /^[-*]\s/.test(l) && !isPlaceholder(l.trim())).length
}

/** The parse of one state document. `kind` is used when the title does not give one. */
export function parseState(text, { kind = null, strict = false } = {}) {
  const lines = stripComments(text).split('\n')
  const titleAt = lines.findIndex((l) => /^#\s/.test(l))
  const t = titleAt === -1 ? null : lines[titleAt].match(/^#\s+(RFC|Defect|Bug)\s*[—-]\s*(.+?)\s*$/i)
  const titled = t ? (t[1].toLowerCase() === 'rfc' ? 'rfc' : 'defect') : null
  if (titled && kind && titled !== kind) throw new Usage(`the title says ${titled}, --kind says ${kind}`)
  const k = titled ?? kind
  if (!k) throw new Usage('no `# RFC —` / `# Defect —` title — pass --kind rfc|defect')
  const r = result({ kind: k, title: t ? t[2] : null })
  readHeader(lines, r)
  readSteps(lines, r)
  readBlocked(lines, r, strict)
  r.answers = []
  const log = section(lines, 'Log')
  if (log) readAnswers(log.lines, log.start, r)
  r.openQuestions = countOpen(lines)
  checkIds(r)
  r.violations.sort((a, b) => a.line - b.line)
  return r
}

// ── CLI ───────────────────────────────────────────────────────────────────────

const USAGE = 'usage: state-check.mjs [--json] [--strict] [--kind rfc|defect] <path|->  |  state-check.mjs [--json] --answers <path|->'

function args(argv) {
  const o = { json: false, strict: false, kind: null, answers: false, input: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') o.json = true
    else if (a === '--strict') o.strict = true
    else if (a === '--answers') o.answers = true
    else if (a === '--kind') {
      o.kind = argv[++i]
      if (!(o.kind in STATUSES)) throw new Usage(`--kind is rfc or defect, got \`${o.kind ?? ''}\``)
    } else if (a === '-' || !a.startsWith('-')) {
      if (o.input !== null) throw new Usage(`one input only, got \`${o.input}\` and \`${a}\``)
      o.input = a
    } else throw new Usage(`unknown argument \`${a}\``)
  }
  if (o.input === null) throw new Usage('no input — a path, or - for stdin')
  if (o.answers && (o.kind || o.strict)) throw new Usage('--answers reads answer lines only: no --kind, no --strict')
  return o
}

function main(argv) {
  const o = args(argv)
  let text
  try {
    text = readFileSync(o.input === '-' ? 0 : o.input, 'utf8')
  } catch (err) {
    throw new Usage(`cannot read ${o.input === '-' ? 'stdin' : o.input} (${err.code ?? err.message})`)
  }
  const r = o.answers ? parseAnswers(text) : parseState(text, { kind: o.kind, strict: o.strict })
  const name = o.input === '-' ? '<stdin>' : o.input
  if (o.json) console.log(JSON.stringify(r, null, 2))
  else {
    for (const w of r.warnings) console.log(`state-check: ${name}:${w.line}: warning — ${w.message}`)
    for (const v of r.violations) console.log(`state-check: ${name}:${v.line}: ${v.message}`)
    if (!r.violations.length) {
      console.log(o.answers ? `state-check: ok — ${r.answers.length} answer(s)`
        : `state-check: ok — ${r.kind} ${r.status}, ${r.steps.done}/${r.steps.total} steps, `
          + `${r.escalations.length} escalation(s) open, ${r.answers.length} answered`)
    }
  }
  return r.violations.length ? EXIT.violation : EXIT.ok
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (err) {
    if (!(err instanceof Usage)) throw err
    console.error(`state-check: ${err.message} — ${USAGE}`)
    process.exitCode = EXIT.usage
  }
}
