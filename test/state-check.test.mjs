// state-check.mjs — the parser of the state files `/rfc` and `/defect` write. Unit tests
// on its exports, black-box tests on its CLI (exit codes, stdin, --json), one fixture per
// state `## Model` of RFC #121 refuses, and the template ↔ parser contract: the skills'
// own templates, filled in, must parse.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { REPO } from './helpers.mjs'
import { CLASSES, parseAnswers, parseState } from '../kit/common/state-check.mjs'

const SCRIPT = join(REPO, 'kit', 'common', 'state-check.mjs')
const FIXTURES = join(REPO, 'test', 'fixtures', 'state')
const fixture = (name) => readFileSync(join(FIXTURES, name), 'utf8')
const run = (args, input) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', input })
const json = (res) => JSON.parse(res.stdout)

// ------------------------------------------------------------------ valid documents
test('state-check: a valid RFC parses — header, phases, steps, escalations, answers', () => {
  const r = parseState(fixture('rfc-valid.md'))
  assert.deepEqual(r.violations, [])
  assert.deepEqual(r.warnings, [])
  assert.equal(r.schema, 'state/v1')
  assert.equal(r.kind, 'rfc')
  assert.equal(r.title, 'Upload retries')
  assert.equal(r.status, 'implementing')
  assert.equal(r.autonomy, 'L4')
  assert.equal(r.header.baseBranch, 'main')
  assert.equal(r.header.stoppingCondition, '`npm test`')
  assert.deepEqual(r.steps.phases.map((p) => [p.n, p.name, p.proof]), [[1, 'client', 'npm test -- client'], [2, 'server', 'npm test']])
  assert.equal(r.steps.total, 3)
  assert.equal(r.steps.done, 1)
  const [retry, hold, key] = r.steps.items
  assert.deepEqual([retry.phase, retry.done, retry.proof], [1, true, 'npm test -- upload'])
  assert.deepEqual([hold.hold, hold.check, hold.proof], [true, 'curl -sf https://cdn.example.test/health', undefined])
  assert.equal(key.phase, 2)
  assert.equal(r.openQuestions, 1, 'a placeholder question is not one')

  const [scope, approval] = r.escalations
  assert.deepEqual(
    { ...scope, line: 0 },
    {
      id: 'E3', class: 'scope', subject: 'phase 2, step 1 — idempotency key',
      project: 'https://example.test/acme/app', title: 'Upload retries', ticket: null, line: 0,
      question: 'Key uploads by content hash, or by client-generated id?',
      context: ['the RFC names no key; two clients may upload the same file.', 'The server keeps no upload table today.'],
      options: [{ key: 'a', text: 'content hash', recommended: true }, { key: 'b', text: 'client-generated id', recommended: false }],
      reversible: 'no', default: 'a',
    })
  assert.equal(approval.class, 'approval')
  assert.equal(approval.decision, 'merge `rfc/upload-retries` into main')
  assert.equal(approval.evidence, 'https://example.test/acme/app/pull/12')
  assert.deepEqual(r.answers.map((a) => [a.id, a.class, a.choice, a.by]), [['E1', 'budget', 'b', 'alice'], ['E2', 'product', 'a', 'bob']])
})

test('state-check: a valid defect parses — its own status enum, options one per line', () => {
  const r = parseState(fixture('defect-valid.md'))
  assert.deepEqual(r.violations, [])
  assert.equal(r.kind, 'defect', '`# Bug —` is the defect template\'s title')
  assert.equal(r.status, 'escalated')
  assert.equal(r.header.ticket, 'https://example.test/acme/app/issues/7')
  assert.equal(r.escalations[0].ticket, r.header.ticket)
  assert.deepEqual(r.escalations[0].options.map((o) => [o.key, o.recommended]), [['a', true], ['b', false], ['c', false]])
  assert.deepEqual(r.steps, { phases: [], items: [], done: 0, total: 0 }, 'a defect has no steps')
})

test('state-check: a legacy free-text escalation is read with a warning, refused under --strict', () => {
  const r = parseState(fixture('legacy.md'))
  assert.deepEqual(r.violations, [])
  assert.deepEqual(r.escalations.map(({ legacy, text }) => ({ legacy, text })),
    [{ legacy: true, text: 'need a decision on X, from the PO; phase 2 waits' }], 'a placeholder line is not one')
  assert.match(r.warnings[0].message, /free-text escalation/)
  assert.equal(run([join(FIXTURES, 'legacy.md')]).status, 0)
  const strict = run(['--strict', join(FIXTURES, 'legacy.md')])
  assert.equal(strict.status, 1)
  assert.match(strict.stdout, /legacy\.md:13: a free-text escalation .*--strict/)
})

// ------------------------------------------------------------------ refused states
// One fixture per refusal of the RFC's `## Model`: exit 1, the violation named with its line.
const REFUSED = {
  'refused-unknown-class.md': [12, /unknown class `urgent`/],
  'refused-missing-key.md': [12, /E1: missing `- Reversible:`/],
  'refused-two-recommended.md': [15, /E1: exactly one option is `\(recommended\)`, got 2/],
  'refused-no-recommended.md': [15, /E1: exactly one option is `\(recommended\)`, got 0/],
  'refused-approval-no-decision.md': [12, /E1: an approval names its `- Decision:`/],
  'refused-duplicate-id.md': [19, /E1 is an open escalation, and line 12 already names it/],
  'refused-answered-open.md': [21, /E2 is an answer, and line 12 already names it/],
  'refused-status.md': [3, /Status `in progress` — a rfc is one of draft, ready, implementing, done/],
  'refused-step-no-proof.md': [9, /a step carries `→ proof:/],
  'refused-hold-no-check.md': [7, /a hold carries `check:/],
}

test('state-check: every refused fixture is covered, and nothing else is refused', () => {
  const files = readdirSync(FIXTURES).filter((f) => f.startsWith('refused-')).sort()
  assert.deepEqual(files, Object.keys(REFUSED).sort())
})

for (const [file, [line, message]] of Object.entries(REFUSED)) {
  test(`state-check refuses ${file.replace(/^refused-|\.md$/g, '')}`, () => {
    const res = run([join(FIXTURES, file)])
    assert.equal(res.status, 1, res.stdout + res.stderr)
    assert.match(res.stdout, new RegExp(`${file.replace('.', '\\.')}:${line}: ${message.source}`))
    const j = json(run(['--json', join(FIXTURES, file)]))
    assert.equal(j.violations.length, 1, `one violation, got ${JSON.stringify(j.violations)}`)
    assert.equal(j.violations[0].line, line)
  })
}

test('state-check: the smaller refusals of the entry grammar', () => {
  const doc = (entry) => `# RFC — x\n\n- **Status**: draft\n\n## Blocked on the human\n\n${entry}\n`
  const q = (over = {}) => Object.entries({
    Question: 'Which?', Context: 'one line.', Options: 'a) this (recommended); b) that', Reversible: 'yes', Default: 'a', ...over,
  }).filter(([, v]) => v !== null).map(([k, v]) => `- ${k}: ${v}`).join('\n')
  const cases = [
    ['### E1 scope · x', /an escalation heading is `### E<n> — <class> · <subject>`/],
    [`### E1 — scope · x\n${q({ Reversible: 'maybe' })}`, /Reversible is `yes` or `no`, got `maybe`/],
    [`### E1 — scope · x\n${q({ Options: 'b) this (recommended); a) that' })}`, /Options are lettered from `a\)`, in order/],
    [`### E1 — scope · x\n${q({ Context: 'one\n  two\n  three\n  four' })}`, /Context is 3 lines at most, got 4/],
    [`### E1 — scope · x\n${q()}\n- Decision: no`, /`Decision` is not a key of a scope escalation/],
    [`### E1 — approval · ready\n- Decision: ready\n- Question: why?`, /`Question` is not a key of an approval/],
    [`### E1 — scope · x\n${q()}\n- Question: again`, /`Question` is given twice/],
    [`### E1 — scope · x\n${q()}\nfree prose`, /expected a `- Key: value` line/],
  ]
  for (const [entry, message] of cases) {
    const r = parseState(doc(entry))
    assert.ok(r.violations.some((v) => message.test(v.message)), `${entry}\n→ ${JSON.stringify(r.violations)}`)
  }
})

// ------------------------------------------------------------------ answers
test('state-check --answers reads answer lines from any text, and refuses a malformed or reused one', () => {
  const comment = '🤖 **Escalation answered** — agent on behalf of bob\n- Answered: a comment → elsewhere\n'
    + '- answered: E2 scope → a by bob\n- `answered: E3 approval → merged by alice`\n'
  const ok = run(['--json', '--answers', '-'], comment)
  assert.equal(ok.status, 0, ok.stdout)
  assert.deepEqual(json(ok).answers.map((a) => [a.id, a.class, a.choice, a.by, a.line]),
    [['E2', 'scope', 'a', 'bob', 3], ['E3', 'approval', 'merged', 'alice', 4]], 'a round\'s `- Answered:` line is not an answer')

  assert.match(parseAnswers('- answered: E2 scope a by bob').violations[0].message, /answered: E<n> <class> → <choice> by <account>/)
  assert.match(parseAnswers('- answered: E2 urgent → a by bob').violations[0].message, /unknown class `urgent`/)
  assert.match(parseAnswers('- answered: E2 scope → a by bob\n- answered: E2 scope → b by bob').violations[0].message,
    /E2 is an answer, and line 1 already names it/)
})

// ------------------------------------------------------------------ CLI
test('state-check CLI: stdin needs a kind when there is no title, and --kind never contradicts one', () => {
  const body = '- **Status**: diagnosed\n\n## Log\n\n- phase 1: done\n'
  const noKind = run(['-'], body)
  assert.equal(noKind.status, 2)
  assert.match(noKind.stderr, /no `# RFC —` \/ `# Defect —` title — pass --kind rfc\|defect/)
  const defect = run(['--json', '--kind', 'defect', '-'], body)
  assert.equal(defect.status, 0, defect.stdout)
  assert.equal(json(defect).kind, 'defect')
  const clash = run(['--kind', 'defect', join(FIXTURES, 'rfc-valid.md')])
  assert.equal(clash.status, 2)
  assert.match(clash.stderr, /the title says rfc, --kind says defect/)
})

test('state-check CLI: usage errors exit 2, a violation still prints the whole parse with --json', () => {
  for (const args of [[], ['--kind', 'bug', '-'], ['--wat', '-'], ['a.md', 'b.md'], ['--answers', '--kind', 'rfc', '-'], ['/nonexistent/rfc.md']]) {
    const res = run(args, '')
    assert.equal(res.status, 2, `${args.join(' ')} → ${res.status}`)
    assert.match(res.stderr, /^state-check: .* — usage: /)
  }
  const res = run(['--json', join(FIXTURES, 'refused-status.md')])
  assert.equal(res.status, 1)
  const j = json(res)
  assert.equal(j.schema, 'state/v1')
  assert.equal(j.steps.total, 1, 'a refused document is still read, so a reader never crashes on it')
  const ok = run([join(FIXTURES, 'rfc-valid.md')])
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /state-check: ok — rfc implementing, 1\/3 steps, 2 escalation\(s\) open, 2 answered/)
})

test('state-check: comments and CRLF line ends are not content, and line numbers hold', () => {
  const text = '# RFC — x\r\n\r\n- **Status**: draft\r\n\r\n## Blocked on the human\r\n\r\n<!-- a comment\r\n### E1 nope -->\r\n### E1 — urgent · x\r\n'
  const r = parseState(text)
  assert.deepEqual(r.violations.map((v) => v.line), [9])
})

// ------------------------------------------------------------------ template ↔ parser
const skill = (rel) => readFileSync(join(REPO, 'skills', ...rel.split('/')), 'utf8')
const template = (text, tag) => {
  const m = text.match(new RegExp(`<${tag}>\\n([\\s\\S]*?)</${tag}>`))
  assert.ok(m, `no <${tag}> template`)
  return m[1]
}
/** The filled-in escalations `skills/rfc/SKILL.md` shows after "Escalate as an entry". */
const example = () => {
  const text = skill('rfc/SKILL.md')
  const m = text.slice(text.indexOf('**Escalate as an entry**')).match(/```markdown\n([\s\S]*?)```/)
  assert.ok(m, 'skills/rfc/SKILL.md: no filled-in escalation example after **Escalate as an entry**')
  return m[1]
}
/** The template with its enumerated Status set to `status`, and `entries` under its
 *  `## Blocked on the human`. */
const fill = (body, status, entries) => body
  .replace(/^- \*\*Status\*\*: .*$/m, `- **Status**: ${status}`)
  .replace(/^## Blocked on the human\n/m, `## Blocked on the human\n\n${entries}\n`)

test('template ↔ parser: the rfc template, filled in, parses — local mode sections included', () => {
  const body = template(skill('rfc/SKILL.md'), 'rfc-body')
  const local = skill('rfc/local.md').match(/```markdown\n([\s\S]*?)```/)[1]
  const r = parseState(fill(body, 'draft', example()) + '\n' + local)
  assert.deepEqual(r.violations, [])
  assert.deepEqual(r.warnings, [], 'the template\'s placeholders and comments are not content')
  assert.deepEqual(r.escalations.map((e) => [e.id, e.class]), [['E3', 'scope'], ['E4', 'approval']])
  assert.equal(r.steps.total, 3, 'every template step line carries a proof or a check')
})

test('template ↔ parser: the defect template, filled in, parses', () => {
  const r = parseState(fill(template(skill('defect/SKILL.md'), 'defect-body'), 'diagnosing', example()))
  assert.deepEqual(r.violations, [])
  assert.deepEqual(r.warnings, [])
  assert.equal(r.kind, 'defect')
  assert.equal(r.escalations.length, 2)
})

test('template ↔ parser: each template\'s grammar note names every class and every key', () => {
  for (const [rel, tag] of [['rfc/SKILL.md', 'rfc-body'], ['defect/SKILL.md', 'defect-body']]) {
    const note = template(skill(rel), tag).split(/^## Blocked on the human$/m)[1]?.match(/<!--([\s\S]*?)-->/)?.[1]
    assert.ok(note, `${rel}: no grammar note under ## Blocked on the human`)
    for (const word of [...CLASSES, 'Question', 'Context', 'Options', '(recommended)', 'Reversible', 'Default', 'Decision', 'Evidence']) {
      assert.ok(note.includes(word), `${rel}: the grammar note does not name \`${word}\``)
    }
  }
})
