// The go jalon is a just library plus the golangci config those recipes read.
// A comment that lists `gofmt` / `errcheck` / `govulncheck` is not a gate —
// this is: a throwaway repo, the shipped go.just, the shipped
// golangci.base.yml, then `just` itself. Locally, skipped when just / go /
// golangci-lint / govulncheck are missing. The go-gates CI job sets
// GO_GATES=1 so a missing tool is a red job, never a skip-as-pass.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { REPO, withTmpRepo, commitBase, auditGateCases } from './helpers.mjs'

const FIXTURE = join(REPO, 'test', 'fixtures', 'go-gate')
const KIT_GO = join(REPO, 'kit', 'go')
const GOCACHE = join(tmpdir(), 'claude-rules-go-gate-gocache')
const GOMODCACHE = join(tmpdir(), 'claude-rules-go-gate-modcache')
const GOLANGCI_LINT_CACHE = join(tmpdir(), 'claude-rules-go-gate-golangci')
const SRC = 'api/add.go'
const TIMEOUT = 180_000

const missing = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return Boolean(r.error) || r.status !== 0
}

const whyMissingLint = missing('just', ['--version']) ? 'just not installed'
  : missing('go', ['version']) ? 'go not installed'
  : missing('golangci-lint', ['version']) ? 'golangci-lint not installed'
  : false
const whyMissingCheck = whyMissingLint
  || (missing('govulncheck', ['-version']) ? 'govulncheck not installed' : false)

if (process.env.GO_GATES === '1' && whyMissingCheck) {
  throw new Error(`GO_GATES=1 but the go toolchain is incomplete: ${whyMissingCheck}`)
}

const skipLint = whyMissingLint
const skipCheck = whyMissingCheck

const write = (dir, rel, body) => {
  const abs = join(dir, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}

const assemble = (dir) => {
  mkdirSync(join(dir, '.dev/kit/common'), { recursive: true })
  mkdirSync(join(dir, '.dev/kit/go'), { recursive: true })
  writeFileSync(join(dir, '.dev/kit/common/gate.just'), readFileSync(join(REPO, 'kit/common/gate.just')))
  writeFileSync(join(dir, '.dev/kit/go/go.just'), readFileSync(join(KIT_GO, 'go.just')))
  cpSync(FIXTURE, join(dir, 'api'), { recursive: true })
  writeFileSync(join(dir, 'api/.golangci.yml'), readFileSync(join(KIT_GO, 'golangci.base.yml')))
  writeFileSync(
    join(dir, 'justfile'),
    'set allow-duplicate-recipes := true\nset allow-duplicate-variables := true\n'
      + "import '.dev/kit/common/gate.just'\n"
      + "import '.dev/kit/go/go.just'\n"
      + 'go_dir := "api"\n',
  )
}

const runEnv = {
  ...process.env,
  GOCACHE,
  GOMODCACHE,
  GOLANGCI_LINT_CACHE,
  GOTOOLCHAIN: 'local',
}

const runJust = (dir, recipe, overrides = [], env = {}) => {
  const r = spawnSync('just', [...overrides, recipe], { cwd: dir, encoding: 'utf8', env: { ...runEnv, ...env } })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

const GREEN = readFileSync(join(FIXTURE, 'add.go'), 'utf8')

test('the shipped golangci config is v2 and names the jalon linters', () => {
  const yml = readFileSync(join(KIT_GO, 'golangci.base.yml'), 'utf8')
  assert.match(yml, /^version:\s*"2"/m)
  for (const name of ['errcheck', 'govet', 'staticcheck', 'unused', 'gosec', 'bodyclose', 'sqlclosecheck',
    'rowserrcheck', 'noctx', 'contextcheck', 'containedctx', 'errorlint', 'nilerr', 'exhaustive', 'nolintlint'])
    assert.match(yml, new RegExp(`- ${name}\\b`))
  assert.match(yml, /formatters:[\s\S]*- gofmt/)
})

describe('go quality gates', { concurrency: 1 }, () => {
  test('just go-lint passes on the witness module', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const r = runJust(dir, 'go-lint')
      assert.equal(r.status, 0, `go-lint must be green:\n${r.out}`)
    })
  })

  test('just go-check passes on the witness module', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      commitBase(dir)
      const r = runJust(dir, 'go-check', ['base=HEAD'])
      assert.equal(r.status, 0, `go-check must be green:\n${r.out}`)
      assert.ok(r.out.includes('audit: skipped — api/go.sum unchanged since its merge base with HEAD'), r.out)
    })
  })

  // The witness has no dependency, so no go.sum: a new one is the changed lock.
  auditGateCases({
    tech: 'go',
    lock: 'api/go.sum',
    tool: 'govulncheck',
    assemble,
    runJust,
    changeLock: (dir) => {
      commitBase(dir)
      write(dir, 'api/go.sum', '')
    },
    skip: skipCheck,
    timeout: TIMEOUT,
  })

  test('just go-lint fails when gofmt would rewrite a file', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'package gateprobe\n\nfunc AddOne(n int) int {return n+1}\n')
      const r = runJust(dir, 'go-lint')
      assert.notEqual(r.status, 0, 'a format miss must fail go-lint')
      assert.match(r.out, /gofmt|File is not/)
    })
  })

  test('just go-lint fails on an unhandled error', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        SRC,
        'package gateprobe\n\nimport "os"\n\nfunc AddOne(n int) int {\n	os.Open("x")\n	return n + 1\n}\n',
      )
      const r = runJust(dir, 'go-lint')
      assert.notEqual(r.status, 0, `errcheck must fail go-lint:\n${r.out}`)
      assert.match(r.out, /errcheck|Error return value/)
    })
  })

  test('just go-lint fails on unused code', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, GREEN.replace(
        'func AddOne',
        'var leftover = 1\n\nfunc AddOne',
      ))
      const r = runJust(dir, 'go-lint')
      assert.notEqual(r.status, 0, `unused must fail go-lint:\n${r.out}`)
      assert.match(r.out, /unused|leftover/)
    })
  })

  // One source per lifecycle/context linter: golangci names the linter in parentheses.
  const PKG = 'package gateprobe\n\n'
  const ADD = '\nfunc AddOne(n int) int {\n\treturn n + 1\n}\n'
  const LINTED = [
    ['bodyclose', 'import (\n\t"context"\n\t"net/http"\n)\n\nfunc Ping(ctx context.Context, url string) (int, error) {\n\treq, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)\n\tif err != nil {\n\t\treturn 0, err\n\t}\n\tres, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\treturn 0, err\n\t}\n\treturn res.StatusCode, nil\n}\n'],
    ['noctx', 'import "net/http"\n\nfunc Ping() error {\n\tres, err := http.Get("http://localhost/health")\n\tif err != nil {\n\t\treturn err\n\t}\n\treturn res.Body.Close()\n}\n'],
    ['sqlclosecheck', 'import (\n\t"context"\n\t"database/sql"\n)\n\nfunc Names(ctx context.Context, db *sql.DB) error {\n\trows, err := db.QueryContext(ctx, "SELECT name FROM t")\n\tif err != nil {\n\t\treturn err\n\t}\n\tfor rows.Next() {\n\t}\n\treturn rows.Err()\n}\n'],
    ['rowserrcheck', 'import (\n\t"context"\n\t"database/sql"\n)\n\nfunc Names(ctx context.Context, db *sql.DB) error {\n\trows, err := db.QueryContext(ctx, "SELECT name FROM t")\n\tif err != nil {\n\t\treturn err\n\t}\n\tdefer rows.Close()\n\tfor rows.Next() {\n\t}\n\treturn nil\n}\n'],
    ['contextcheck', 'import "context"\n\nfunc wait(ctx context.Context) error {\n\treturn ctx.Err()\n}\n\nfunc Run(ctx context.Context) error {\n\t_ = ctx\n\treturn wait(context.Background())\n}\n'],
    ['errorlint', 'import (\n\t"fmt"\n\t"os"\n)\n\nfunc Open(p string) error {\n\tf, err := os.Open(p)\n\tif err != nil {\n\t\treturn fmt.Errorf("open %s: %v", p, err)\n\t}\n\treturn f.Close()\n}\n'],
    ['containedctx', 'import "context"\n\ntype Job struct {\n\tCtx context.Context\n}\n\nfunc (j Job) Done() bool {\n\treturn j.Ctx.Err() != nil\n}\n'],
    ['nilerr', 'import "os"\n\nfunc Exists(p string) error {\n\tf, err := os.Open(p)\n\tif err != nil {\n\t\treturn nil\n\t}\n\treturn f.Close()\n}\n'],
    ['exhaustive', 'type Op int\n\nconst (\n\tInc Op = iota\n\tDec\n)\n\nfunc Apply(op Op, n int) int {\n\tswitch op {\n\tcase Inc:\n\t\treturn n + 1\n\tdefault:\n\t\treturn n\n\t}\n}\n'],
  ]
  for (const [linter, body] of LINTED) {
    test(`just go-lint fails on ${linter}`, { skip: skipLint, timeout: TIMEOUT }, () => {
      withTmpRepo((dir) => {
        assemble(dir)
        write(dir, SRC, PKG + body + ADD)
        const r = runJust(dir, 'go-lint')
        assert.notEqual(r.status, 0, `${linter} must fail go-lint:\n${r.out}`)
        assert.match(r.out, new RegExp(`\\(${linter}\\)`))
      })
    })
  }

  // A //nolint is a soft bypass: it names the linter it silences and says why.
  const SUPPRESSED = (directive) =>
    `package gateprobe\n\nimport "os"\n\nfunc AddOne(n int) int {\n\tos.Open("x") ${directive}\n\treturn n + 1\n}\n`
  test('honesty: go-lint fails on //nolint without explanation', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, SUPPRESSED('//nolint:errcheck,gosec'))
      const r = runJust(dir, 'go-lint')
      assert.notEqual(r.status, 0, `a //nolint without explanation must fail go-lint:\n${r.out}`)
      assert.match(r.out, /\(nolintlint\)/)
      assert.match(r.out, /explanation/)
    })
  })

  test('honesty: go-lint fails on //nolint without a linter name', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, SUPPRESSED('//nolint // the probe file is never opened'))
      const r = runJust(dir, 'go-lint')
      assert.notEqual(r.status, 0, `a blanket //nolint must fail go-lint:\n${r.out}`)
      assert.match(r.out, /\(nolintlint\)/)
      assert.match(r.out, /specific linter/)
    })
  })

  test('just go-lint passes a //nolint naming its linter and its reason', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, SUPPRESSED('//nolint:errcheck,gosec // the probe file is never opened'))
      const r = runJust(dir, 'go-lint')
      assert.equal(r.status, 0, `a reasoned, specific //nolint must pass go-lint:\n${r.out}`)
    })
  })

  test('just go-check fails when a unit test fails', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        'api/add_test.go',
        'package gateprobe\n\nimport "testing"\n\nfunc TestAddOne(t *testing.T) {\n	if AddOne(1) != 99 {\n		t.Fatal("expected 99")\n	}\n}\n',
      )
      const lint = runJust(dir, 'go-lint')
      assert.equal(lint.status, 0, `a red test is not a lint failure:\n${lint.out}`)
      const r = runJust(dir, 'go-check')
      assert.notEqual(r.status, 0, `a red test must fail go-check:\n${r.out}`)
      assert.match(r.out, /FAIL|expected 99/)
    })
  })
})

// go-arch is the hexagonal dependency rule: the shipped `hexagonal-core` depguard
// rule, with its placeholder module path filled as a consumer would. The fixture's
// infra imports github.com/lib/pq — a local stand-in — so a clean core passes while
// an adapter uses a driver.
const ARCH_FIXTURE = join(REPO, 'test', 'fixtures', 'go-arch')
const SHIPPED = readFileSync(join(KIT_GO, 'golangci.base.yml'), 'utf8')
const assembleArch = (dir, config = SHIPPED.replaceAll('example.com/yourmodule', 'example.com/gatearch')) => {
  assemble(dir)
  cpSync(ARCH_FIXTURE, join(dir, 'api'), { recursive: true })
  writeFileSync(join(dir, 'api/.golangci.yml'), config)
}
const CORE_IMPORTS = (path, use) =>
  `package core\n\nimport "${path}"\n\n// Leak is what the core must not reach.\nvar Leak = ${use}\n`

describe('go-arch', { concurrency: 1 }, () => {
  test('arch: go-arch passes a clean core whose infra imports a driver', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      const r = runJust(dir, 'go-arch')
      assert.equal(r.status, 0, `a clean core must pass go-arch:\n${r.out}`)
    })
  })

  test('arch: go-arch fails when core imports infra', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, 'api/internal/core/sub/leak.go',
        CORE_IMPORTS('example.com/gatearch/internal/infra', 'infra.Key').replace('package core', 'package sub'))
      const r = runJust(dir, 'go-arch')
      assert.notEqual(r.status, 0, `core importing infra must fail go-arch:\n${r.out}`)
      assert.match(r.out, /internal\/core\/sub\/leak\.go.*'example\.com\/gatearch\/internal\/infra' is not allowed from list 'hexagonal-core'/)
    })
  })

  test('arch: go-arch fails when core imports a forbidden driver', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, 'api/internal/core/leak.go', CORE_IMPORTS('github.com/lib/pq', 'pq.Driver'))
      const r = runJust(dir, 'go-arch')
      assert.notEqual(r.status, 0, `core importing a driver must fail go-arch:\n${r.out}`)
      assert.match(r.out, /'github\.com\/lib\/pq' is not allowed from list 'hexagonal-core': a database driver is an adapter/)
    })
  })

  test('arch: go-arch passes a core test that drives an adapter', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, 'api/internal/core/order_test.go',
        'package core_test\n\nimport (\n\t"testing"\n\n\t"example.com/gatearch/internal/core"\n\t"example.com/gatearch/internal/infra"\n)\n\nfunc TestKey(t *testing.T) {\n\tif infra.Key(core.Order{ID: "1"}) == "" {\n\t\tt.Fatal("empty key")\n\t}\n}\n')
      const r = runJust(dir, 'go-arch')
      assert.equal(r.status, 0, `a core test may use an adapter:\n${r.out}`)
    })
  })

  test('arch: go-arch fails without the hexagonal-core rule', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      const withoutRule = SHIPPED.replace(/^ {4}depguard:[\s\S]*?(?=^formatters:)/m, '')
      assert.doesNotMatch(withoutRule, /hexagonal-core:/)
      assembleArch(dir, withoutRule)
      // A leaking core: the missing rule, not a clean tree, is what must fail.
      write(dir, 'api/internal/core/leak.go', CORE_IMPORTS('github.com/lib/pq', 'pq.Driver'))
      const r = runJust(dir, 'go-arch')
      assert.notEqual(r.status, 0, `go-arch without the rule must fail:\n${r.out}`)
      assert.match(r.out, /go-arch: no hexagonal-core depguard rule in api\/\.golangci\.yml/)
    })
  })

  test('arch: go-arch checks this repository when CDPATH names a clean one', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((outer) => {
      for (const name of ['repo', 'other']) {
        mkdirSync(join(outer, name))
        assembleArch(join(outer, name))
      }
      const dir = join(outer, 'repo')
      write(dir, 'api/internal/core/leak.go', CORE_IMPORTS('github.com/lib/pq', 'pq.Driver'))
      const r = runJust(dir, 'go-arch', [], { CDPATH: join(outer, 'other') })
      assert.notEqual(r.status, 0, `the leaking core must fail go-arch:\n${r.out}`)
      assert.match(r.out, /'github\.com\/lib\/pq' is not allowed/)
    })
  })

  test('arch: go-arch fails while the infra placeholder is unfilled', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir, SHIPPED)
      const r = runJust(dir, 'go-arch')
      assert.notEqual(r.status, 0, `the placeholder module path must fail go-arch:\n${r.out}`)
      assert.match(r.out, /go-arch: the hexagonal-core rule .* still denies example\.com\/yourmodule/)
    })
  })
})
