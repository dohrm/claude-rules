// `secret-scan` is named a hard gate in rules/agent/autonomy.md. A name in a rule is
// not a gate — this is: a throwaway repo, the shipped gate.just, then `just` and
// gitleaks themselves. Locally, skipped when just / gitleaks are missing. The
// secret-gates CI job sets SECRET_GATES=1 so a missing tool is a red job, never a
// skip-as-pass.
//
// The secret is generated per run: a literal token in this file would be a finding
// for every repo that scans this one, this one included.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { REPO, withTmpRepo, fixtureGit as git } from './helpers.mjs'

const TIMEOUT = 60_000

const which = (cmd) => {
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}
const JUST = which('just')

const whyMissingJust = JUST ? false : 'just not installed'
const whyMissing = whyMissingJust || (which('gitleaks') ? false : 'gitleaks not installed')

if (process.env.SECRET_GATES === '1' && whyMissing) {
  throw new Error(`SECRET_GATES=1 but the secret-scan toolchain is incomplete: ${whyMissing}`)
}

// A GITLEAKS_CONFIG from this machine would swap the rules the witness relies on.
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GITLEAKS_')))

const assemble = (dir) => {
  mkdirSync(join(dir, '.dev/kit/common'), { recursive: true })
  writeFileSync(join(dir, '.dev/kit/common/gate.just'), readFileSync(join(REPO, 'kit/common/gate.just')))
  writeFileSync(
    join(dir, 'justfile'),
    'set allow-duplicate-recipes := true\nset allow-duplicate-variables := true\n'
      + "import '.dev/kit/common/gate.just'\n",
  )
  writeFileSync(join(dir, 'README.md'), '# fixture\n')
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'base']]) git(dir, args)
}

const runJust = (dir, args, env = baseEnv) => {
  const r = spawnSync(JUST, args, { cwd: dir, encoding: 'utf8', env })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

// A GitHub personal access token: a gitleaks default rule, random each run.
const token = () => `ghp_${randomBytes(27).toString('base64').replace(/[^A-Za-z0-9]/g, 'a').slice(0, 36)}`

describe('secret-scan', { concurrency: 1 }, () => {
  test('honesty: secret-scan fails on a staged secret', { skip: whyMissing, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      writeFileSync(join(dir, 'config.txt'), `github_token = "${token()}"\n`)
      git(dir, ['add', 'config.txt'])
      const staged = runJust(dir, ['secret-scan', 'staged'])
      assert.notEqual(staged.status, 0, `a staged token must fail the pre-commit mode:\n${staged.out}`)
      assert.match(staged.out, /leaks found: 1/)
      // Committed with the hooks off, the same token must still stop the push.
      git(dir, ['commit', '-q', '-m', 'leak'])
      const range = runJust(dir, ['base=HEAD~1', 'secret-scan'])
      assert.notEqual(range.status, 0, `a committed token must fail the range mode:\n${range.out}`)
      assert.match(range.out, /leaks found: 1/)
    })
  })

  test('honesty: secret-scan fails on a tracked .env', { skip: whyMissing, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      // No secret-shaped content: the file name is the finding, not what it holds today.
      mkdirSync(join(dir, 'api'))
      writeFileSync(join(dir, 'api/.env.production'), 'LOG_LEVEL=info\n')
      git(dir, ['add', 'api/.env.production'])
      const staged = runJust(dir, ['secret-scan', 'staged'])
      assert.notEqual(staged.status, 0, `a staged .env.* must fail:\n${staged.out}`)
      assert.match(staged.out, /env file\(s\) tracked by git/)
      assert.match(staged.out, /api\/\.env\.production/)
      git(dir, ['commit', '-q', '-m', 'env'])
      writeFileSync(join(dir, '.env'), 'LOG_LEVEL=info\n')
      git(dir, ['add', '.env'])
      git(dir, ['commit', '-q', '-m', 'root env'])
      const range = runJust(dir, ['base=HEAD~1', 'secret-scan'])
      assert.notEqual(range.status, 0, `a tracked root .env must fail:\n${range.out}`)
      assert.match(range.out, /^  \.env$/m)
    })
  })

  test('honesty: secret-scan passes .env.example and a clean diff', { skip: whyMissing, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      writeFileSync(join(dir, '.env.example'), 'GITHUB_TOKEN=\nLOG_LEVEL=info\n')
      writeFileSync(join(dir, 'main.txt'), 'nothing to see\n')
      git(dir, ['add', '.env.example', 'main.txt'])
      const staged = runJust(dir, ['secret-scan', 'staged'])
      assert.equal(staged.status, 0, `a clean index must pass:\n${staged.out}`)
      git(dir, ['commit', '-q', '-m', 'clean'])
      const range = runJust(dir, ['base=HEAD~1', 'secret-scan'])
      assert.equal(range.status, 0, `a clean range must pass:\n${range.out}`)
      assert.match(range.out, /no leaks found/)
    })
  })

  test('honesty: secret-scan fails when gitleaks is missing', { skip: whyMissingJust, timeout: TIMEOUT }, (t) => {
    // A PATH holding only the tools the recipe calls — no system dir, since a distro
    // package (dnf, apt) installs gitleaks in /usr/bin beside them.
    const bin = mkdtempSync(join(tmpdir(), 'claude-rules-secret-bin-'))
    // A tool that is missing, or a version-manager shim (mise, asdf) that needs its
    // manager's environment, skips locally and fails under SECRET_GATES=1 — never a red
    // test for a reason other than the gate.
    const skipOrFail = (why) => {
      if (process.env.SECRET_GATES === '1') assert.fail(why)
      t.skip(why)
    }
    try {
      for (const tool of ['just', 'git', 'sh', 'grep', 'sed']) {
        const path = which(tool)
        if (!path) return skipOrFail(`${tool} not installed — this witness needs it`)
        symlinkSync(path, join(bin, tool))
      }
      const PATH = bin
      const tools = spawnSync('sh', ['-c', 'just --version && git --version && [ "$(printf x | grep x | sed s/x/y/)" = y ]'], { env: { PATH }, encoding: 'utf8' })
      if (tools.status !== 0) {
        return skipOrFail(`a tool the recipe calls does not run under the stripped PATH (${PATH}), a shim this witness cannot resolve:\n${tools.error?.message ?? tools.stderr}`)
      }
      const probe = spawnSync('sh', ['-c', 'command -v gitleaks'], { env: { PATH } })
      assert.notEqual(probe.status, 0, `the stripped PATH still finds gitleaks — this witness cannot run here (${PATH})`)
      withTmpRepo((dir) => {
        assemble(dir)
        for (const args of [['base=HEAD', 'secret-scan'], ['secret-scan', 'staged']]) {
          const r = runJust(dir, args, { ...baseEnv, PATH })
          assert.notEqual(r.status, 0, `secret-scan must fail, never skip, without gitleaks:\n${r.out}`)
          assert.match(r.out, /gitleaks not installed/)
        }
      })
    } finally {
      rmSync(bin, { recursive: true, force: true })
    }
  })

  // gitleaks 8.30.1 logs git's "unknown revision" and still exits 0: the recipe checks first.
  test('secret-scan fails when base does not resolve', { skip: whyMissing, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const r = runJust(dir, ['base=origin/no-such-branch', 'secret-scan'])
      assert.notEqual(r.status, 0, `an unresolved base must fail closed:\n${r.out}`)
      assert.match(r.out, /does not resolve/)
    })
  })
})
