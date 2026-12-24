// The kit's document and architecture recipes call paula (https://github.com/dohrm/paula).
// Its own suite proves the rules; this one proves the wiring: each recipe reaches paula,
// and none is green when paula is absent or its declaration missing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { REPO, commitBase, fixtureGit, walk, withTmpRepo } from './helpers.mjs'

const has = (cmd) => !spawnSync(cmd, ['--version'], { encoding: 'utf8' }).error
const missing = ['just', 'cargo', 'paula'].filter(cmd => !has(cmd))
const skip = missing.length ? `not installed: ${missing.join(', ')}` : false
if (process.env.PAULA_GATES === '1' && skip) throw new Error(`PAULA_GATES=1 but ${skip}`)

const write = (dir, rel, body) => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true })
  writeFileSync(join(dir, rel), body)
}
const assemble = (dir) => {
  for (const lib of ['common/gate.just', 'rust/rust.just', 'ts-web/ts-web.just'])
    write(dir, `.dev/kit/${lib}`, readFileSync(join(REPO, 'kit', lib), 'utf8'))
  write(dir, 'justfile', 'set allow-duplicate-recipes\nset allow-duplicate-variables\n'
    + ['common/gate.just', 'rust/rust.just', 'ts-web/ts-web.just'].map(l => `import '.dev/kit/${l}'\n`).join('')
    + 'rust_dir := "ws"\nts_web_dir := "web"\n')
}
const just = (dir, args, env = {}) => {
  const r = spawnSync('just', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, CARGO_NET_OFFLINE: 'true', ...env } })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}
const which = (cmd) => spawnSync('/bin/sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' }).stdout.trim()
const RECIPES = ['paula', 'adr-check', 'adr-retired', 'docs-check', 'rust-arch', 'ts-web-arch']
const record = (n, status) => `# ADR-000${n}: x\n\n- **Status**: ${status}\n- **Date**: 2026-01-01\n\n`
  + '## Context\n\nc\n\n## Decision\n\nd\n\n## Consequences\n\ne\n\n## Alternatives considered\n\nf\n'

test('no kit file runs a retired gate script', () => {
  const retired = /(adr-check|docs-check|experience-check|hexagonal-check)\.mjs|dependency-cruiser\.cjs/
  const left = walk(join(REPO, 'kit')).filter(f => /\.(just|mjs|sh|ya?ml)$/.test(f) && retired.test(readFileSync(f, 'utf8')))
  assert.deepEqual(left, [])
})

test('every recipe fails, naming the install, when paula is absent', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    mkdirSync(join(dir, 'bin'))
    symlinkSync(which('just'), join(dir, 'bin/just'))
    for (const recipe of RECIPES) {
      const r = just(dir, [recipe], { PATH: `${join(dir, 'bin')}:/usr/bin:/bin` })
      assert.notEqual(r.status, 0, `${recipe}: ${r.out}`)
      assert.match(r.out, /paula is not installed — run: just paula-install/, recipe)
    }
  })
})

test('a budget left in .docs-budgets.json stops the document recipes', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    write(dir, '.docs-budgets.json', '{ "prd": { "indexCeiling": 1500 } }')
    for (const recipe of ['paula', 'adr-check', 'docs-check']) {
      const r = just(dir, [recipe])
      assert.notEqual(r.status, 0, recipe)
      assert.match(r.out, /move its budgets to paula\.toml/, recipe)
    }
  })
})

test('adr-check passes a committed record and refuses a new Accepted one; adr-retired reads git', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    write(dir, 'docs/adr/0001-x.md', record(1, 'Accepted'))
    write(dir, 'docs/adr/0002-y.md', record(2, 'Proposed'))
    commitBase(dir)
    let r = just(dir, ['adr-check'])
    assert.equal(r.status, 0, r.out)
    write(dir, 'docs/adr/0003-z.md', record(3, 'Accepted'))
    r = just(dir, ['adr-check'])
    assert.equal(r.status, 1, r.out)
    rmSync(join(dir, 'docs/adr/0003-z.md'))
    rmSync(join(dir, 'docs/adr/0002-y.md'))
    fixtureGit(dir, ['add', '-A'])
    fixtureGit(dir, ['commit', '-qm', 'retire'])
    r = just(dir, ['adr-retired'])
    assert.equal(r.status, 0, r.out)
    assert.match(r.out, /0002/)
    assert.match(just(dir, ['adr-retired', '0002']).out, /# ADR-0002: x/)
  })
})

test('docs-check fails on a link to a missing unit', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    write(dir, 'docs/EXPERIENCE.md', '# Experience\n[Missing](experience/missing.md)\n')
    commitBase(dir)
    const r = just(dir, ['docs-check'])
    assert.equal(r.status, 1, r.out)
    assert.match(r.out, /experience\/missing\.md/)
  })
})

test('rust-arch needs a declared core, passes a clean one and refuses a database driver in it', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    cpSync(join(REPO, 'test/fixtures/rust-arch'), join(dir, 'ws'), { recursive: true })
    let r = just(dir, ['rust-arch'])
    assert.notEqual(r.status, 0, r.out)
    assert.match(r.out, /no core declared/)
    write(dir, 'paula.toml', 'version = 1\n\n[[module]]\npath = "ws"\nlang = "rust"\n\n[module.hexagonal]\ncore = ["domain"]\n')
    r = just(dir, ['rust-arch'])
    assert.equal(r.status, 0, r.out)
    const manifest = join(dir, 'ws/domain/Cargo.toml')
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('[dependencies]\n', '[dependencies]\nsqlx = { path = "../vendor/sqlx" }\n'))
    r = just(dir, ['rust-arch'])
    assert.equal(r.status, 1, r.out)
    assert.match(r.out, /sqlx/)
  })
})

test('ts-web-arch needs a declared layout', { skip }, () => {
  withTmpRepo((dir) => {
    assemble(dir)
    const r = just(dir, ['ts-web-arch'])
    assert.notEqual(r.status, 0, r.out)
    assert.match(r.out, /no layout declared/)
  })
})

test('experience eval inputs have valid contracts before an agent touches them', { skip }, () => {
  for (const name of ['experience-stabilize', 'reviewer-experience-profiles',
    'reviewer-experience-exploring', 'reviewer-experience-recovery', 'reviewer-experience-specified']) {
    withTmpRepo((dir) => {
      cpSync(join(REPO, 'eval/cases', name, 'files'), dir, { recursive: true })
      const r = spawnSync('paula', ['docs', 'check', '--strict'], { cwd: dir, encoding: 'utf8' })
      assert.equal(r.status, 0, `${name}: ${r.stdout}${r.stderr}`)
    })
  }
})
