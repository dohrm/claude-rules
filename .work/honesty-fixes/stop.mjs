#!/usr/bin/env node
// Stopping condition of RFC #129 (honesty fixes). Green only when the full
// `npm test` file list passes with every gate jalon forced on AND every witness
// below is reported `ok`. A missing witness fails — a runner that skips a file
// it cannot find would otherwise pass.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const WITNESSES = [
  'honesty: rust-lint fails on #[allow] without reason',
  'honesty: rust-lint passes #[allow] with reason',
  'honesty: rust-check fails on a crate listed in bans.deny',
  'honesty: go-lint fails on //nolint without explanation',
  'honesty: go-lint fails on //nolint without a linter name',
  'honesty: python-lint fails on a bare noqa',
  'honesty: python-lint fails on a bare type ignore',
  'honesty: ts-check fails on eslint-disable without description',
  'honesty: ts-web-check fails on eslint-disable without description',
  'honesty: ts-node-check fails on eslint-disable without description',
  'honesty: ts-tauri-check fails on eslint-disable without description',
  'honesty: edit-guard asks before editing a lint or format config',
  'honesty: secret-scan fails on a staged secret',
  'honesty: secret-scan fails on a tracked .env',
  'honesty: secret-scan passes .env.example and a clean diff',
  'honesty: secret-scan fails when gitleaks is missing',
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
const tap = run.stdout ?? ''
const status = new Map()
for (const line of tap.split('\n')) {
  const m = line.match(/^\s*(not ok|ok) \d+ - (.+?)(\s+#\s*(SKIP|TODO).*)?$/)
  // The TAP reporter escapes `#` in titles as `\#` (`#[allow]` would read as a directive).
  const title = m?.[2].replace(/\\#/g, '#')
  if (title?.startsWith('honesty:')) status.set(title, m[4] ? m[4].toLowerCase() : m[1])
}

const bad = WITNESSES.filter((w) => status.get(w) !== 'ok')
for (const w of bad) console.error(`✗ ${w} — ${status.get(w) ?? 'missing'}`)
if (run.status !== 0) console.error(`✗ npm test file list exited ${run.status}`)
const ok = run.status === 0 && bad.length === 0
console.log(ok ? `✓ ${WITNESSES.length} witnesses ok, suite green` : `stop condition not met (${bad.length} witness(es) not ok)`)
process.exit(ok ? 0 : 1)
