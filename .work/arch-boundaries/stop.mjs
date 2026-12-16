#!/usr/bin/env node
// Stopping condition of RFC #133 (architecture boundary checks). Green only when
// the full `npm test` file list passes with every gate jalon forced on, every
// witness below is reported `ok` (a missing one fails), and every rewritten rule
// is shorter than on origin/main.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const WITNESSES = [
  'arch: a Check line naming an unknown recipe fails',
  'arch: every Check line names a recipe the kit defines',
  'arch: rust-arch fails without a declared core',
  'arch: rust-arch fails on a forbidden crate behind an optional renamed dependency',
  'arch: rust-arch fails when core depends on an adapter member',
  'arch: rust-arch passes a clean core with a dev-dependency on an adapter',
  'arch: rust-arch passes a clean core when an adapter enables a feature that pulls a forbidden crate',
  'arch: rust-arch passes a declared wire feature that pulls serde_json',
  'arch: ts-web-arch fails on a cross-feature import',
  'arch: ts-web-arch fails when ui imports a feature',
  'arch: ts-web-arch fails on the generated client imported outside a feature api',
  'arch: ts-web-arch fails without the module map',
  'arch: go-arch fails when core imports infra',
  'arch: go-arch fails when core imports a forbidden driver',
  'arch: go-arch fails without the hexagonal-core rule',
  'arch: python-arch fails when domain imports an adapter',
  'arch: python-arch fails when domain imports sqlalchemy',
  'arch: python-arch passes pydantic in domain',
  'arch: python-arch fails without a contract',
]
const SHRUNK = [
  'rules/hexagonal/principle.md',
  'rules/hexagonal/rust.md',
  'rules/hexagonal/go.md',
  'rules/hexagonal/python.md',
  'rules/portal-flat/principle.md',
]

const script = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test
const files = script.split(/\s+/).filter((t) => /^test\/.+\.test\.mjs$/.test(t))
const env = {
  ...process.env,
  NODE_DISABLE_COMPILE_CACHE: '1',
  RUST_GATES: '1', GO_GATES: '1', PYTHON_GATES: '1', TS_GATES: '1', SECRET_GATES: '1',
}
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
  env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
})
const status = new Map()
for (const line of (run.stdout ?? '').split('\n')) {
  const m = line.match(/^\s*(not ok|ok) \d+ - (.+?)(\s+#\s*(SKIP|TODO).*)?$/)
  const title = m?.[2].replace(/\\#/g, '#')
  if (title?.startsWith('arch:')) status.set(title, m[4] ? m[4].toLowerCase() : m[1])
}
const bad = WITNESSES.filter((w) => status.get(w) !== 'ok')
for (const w of bad) console.error(`✗ ${w} — ${status.get(w) ?? 'missing'}`)
if (run.status !== 0) console.error(`✗ npm test file list exited ${run.status}`)

const lines = (s) => s.split('\n').length - (s.endsWith('\n') ? 1 : 0)
let grown = 0
for (const f of SHRUNK) {
  const before = lines(spawnSync('git', ['show', `origin/main:${f}`], { encoding: 'utf8' }).stdout ?? '')
  const after = lines(readFileSync(f, 'utf8'))
  const ok = after < before
  if (!ok) grown++
  console.log(`${ok ? '✓' : '✗'} ${f}: ${before} → ${after}`)
}
const ok = run.status === 0 && bad.length === 0 && grown === 0
console.log(ok ? `✓ ${WITNESSES.length} witnesses ok, suite green, ${SHRUNK.length} rules shorter` : `stop condition not met (${bad.length} witness(es) not ok, ${grown} rule(s) not shorter)`)
process.exit(ok ? 0 : 1)
