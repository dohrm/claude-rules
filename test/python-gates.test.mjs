// The python jalon is a just library plus the pyproject tables those recipes
// read. A comment that lists `ruff` / `mypy` / `deptry` is not a gate — this
// is: a throwaway repo, the shipped python.just, the shipped snippet merged
// into the witness pyproject, then `just` itself. Locally, skipped when just
// or uv is missing. The python-gates CI job sets PYTHON_GATES=1 so a missing
// tool is a red job, never a skip-as-pass.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { REPO, withTmpRepo, commitBase, auditGateCases } from './helpers.mjs'

const FIXTURE = join(REPO, 'test', 'fixtures', 'python-gate')
const KIT_PY = join(REPO, 'kit', 'python')
const UV_CACHE_DIR = join(tmpdir(), 'claude-rules-python-gate-uv-cache')
const SRC = 'api/src/gate_probe/__init__.py'
const TIMEOUT = 180_000

const missing = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return Boolean(r.error) || r.status !== 0
}

const whyMissing = missing('just', ['--version']) ? 'just not installed'
  : missing('uv', ['--version']) ? 'uv not installed'
  : false

if (process.env.PYTHON_GATES === '1' && whyMissing) {
  throw new Error(`PYTHON_GATES=1 but the python toolchain is incomplete: ${whyMissing}`)
}

const skip = whyMissing

const write = (dir, rel, body) => {
  const abs = join(dir, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}

const assemble = (dir) => {
  mkdirSync(join(dir, '.dev/kit/common'), { recursive: true })
  mkdirSync(join(dir, '.dev/kit/python'), { recursive: true })
  writeFileSync(join(dir, '.dev/kit/common/gate.just'), readFileSync(join(REPO, 'kit/common/gate.just')))
  writeFileSync(join(dir, '.dev/kit/python/python.just'), readFileSync(join(KIT_PY, 'python.just')))
  cpSync(FIXTURE, join(dir, 'api'), {
    recursive: true,
    filter: (src) => {
      const name = src.split(/[/\\]/).pop()
      return name !== '.venv' && name !== '__pycache__' && name !== '.ruff_cache' && name !== '.mypy_cache'
    },
  })
  writeFileSync(
    join(dir, 'justfile'),
    'set allow-duplicate-recipes := true\nset allow-duplicate-variables := true\n'
      + "import '.dev/kit/common/gate.just'\n"
      + "import '.dev/kit/python/python.just'\n"
      + 'python_dir := "api"\n',
  )
}

const runEnv = {
  ...process.env,
  UV_CACHE_DIR,
  UV_PYTHON: '3.12',
  UV_LINK_MODE: 'copy',
}

const runJust = (dir, recipe, overrides = [], env = {}) => {
  const r = spawnSync('just', [...overrides, recipe], { cwd: dir, encoding: 'utf8', env: { ...runEnv, ...env } })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

const GREEN_SRC = readFileSync(join(FIXTURE, 'src/gate_probe/__init__.py'), 'utf8')

const selectOf = (text) => {
  const m = text.match(/select = \[([\s\S]*?)\]/)
  assert.ok(m, 'pyproject is missing [tool.ruff.lint] select')
  return m[1].trim()
}

test('the witness pyproject ships the snippet ruff select and mypy strict', () => {
  const fixture = readFileSync(join(FIXTURE, 'pyproject.toml'), 'utf8')
  const snippet = readFileSync(join(KIT_PY, 'pyproject.snippet.toml'), 'utf8')
  assert.equal(selectOf(fixture), selectOf(snippet))
  assert.match(fixture, /strict = true/)
  assert.match(fixture, /files = \["src", "tests"\]/)
})

describe('python quality gates', { concurrency: 1 }, () => {
  test('just python-lint passes on the witness package', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const r = runJust(dir, 'python-lint')
      assert.equal(r.status, 0, `python-lint must be green:\n${r.out}`)
    })
  })

  // With a base and an untouched lock, the audit is skipped: this case stays green
  // whatever advisories are published against the fixture's pinned dependencies.
  test('just python-check passes on the witness package', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      commitBase(dir)
      const r = runJust(dir, 'python-check', ['base=HEAD'])
      assert.equal(r.status, 0, `python-check must be green:\n${r.out}`)
      assert.match(r.out, /deptry/)
      assert.ok(r.out.includes('audit: skipped — api/uv.lock unchanged since its merge base with HEAD'), r.out)
    })
  })

  auditGateCases({
    tech: 'python',
    lock: 'api/uv.lock',
    tool: 'pip-audit',
    assemble,
    runJust,
    changeLock: (dir) => commitBase(dir, 'api/uv.lock'),
    skip,
    timeout: TIMEOUT,
  })

  test('just python-lint fails when ruff format would rewrite a file', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'def add_one(n: int) -> int:\n    return n+1\n')
      const r = runJust(dir, 'python-lint')
      assert.notEqual(r.status, 0, 'a format miss must fail python-lint')
      assert.match(r.out, /Would reformat|error/)
    })
  })

  test('just python-lint fails on a ruff finding', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'import os\n\n\ndef add_one(n: int) -> int:\n    return n + 1\n')
      const r = runJust(dir, 'python-lint')
      assert.notEqual(r.status, 0, `ruff check must fail python-lint:\n${r.out}`)
      assert.match(r.out, /F401|imported but unused/)
    })
  })

  test('just python-lint fails on a swallowed exception', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        SRC,
        'def add_one(n: int) -> int:\n'
          + '    try:\n        return n + 1\n    except Exception:\n        pass\n    return n\n',
      )
      const r = runJust(dir, 'python-lint')
      assert.notEqual(r.status, 0, `S110/TRY must fail python-lint:\n${r.out}`)
      assert.match(r.out, /S110|TRY|pass/)
    })
  })

  // One source per ruff family the snippet opts into beyond the floor.
  const FAMILIES = [
    ['ASYNC', 'import time\n\n\nasync def add_one(n: int) -> int:\n    time.sleep(1)\n    return n + 1\n'],
    ['BLE', 'import logging\n\nlogger = logging.getLogger(__name__)\n\n\ndef add_one(n: int) -> int:\n    try:\n        return n + 1\n    except Exception as err:\n        logger.warning("failed: %s", err)\n        return n\n'],
    ['DTZ', 'from datetime import datetime\n\n\ndef add_one(n: int) -> int:\n    return n + 1 + datetime.now().microsecond * 0\n'],
    ['T20', 'def add_one(n: int) -> int:\n    print(n)\n    return n + 1\n'],
    ['PERF', 'def add_one(n: int) -> list[int]:\n    out = []\n    for x in range(n):\n        out.append(x + 1)\n    return out\n'],
  ]
  for (const [family, body] of FAMILIES) {
    test(`just python-lint fails on ${family}`, { skip, timeout: TIMEOUT }, () => {
      withTmpRepo((dir) => {
        assemble(dir)
        write(dir, SRC, body)
        const r = runJust(dir, 'python-lint')
        assert.notEqual(r.status, 0, `${family} must fail python-lint:\n${r.out}`)
        assert.match(r.out, new RegExp(`\\b${family}\\d+`))
      })
    })
  }

  // A suppression names what it silences: ruff PGH004 / PGH003 refuse the blanket form.
  test('honesty: python-lint fails on a bare noqa', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'import os  # noqa\n\n\ndef add_one(n: int) -> int:\n    return n + 1\n')
      const r = runJust(dir, 'python-lint')
      assert.notEqual(r.status, 0, `a bare noqa must fail python-lint:\n${r.out}`)
      assert.match(r.out, /PGH004/)
    })
  })

  test('honesty: python-lint fails on a bare type ignore', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'def add_one(n: int) -> int:\n    return n + "1"  # type: ignore\n')
      const r = runJust(dir, 'python-lint')
      assert.notEqual(r.status, 0, `a bare type ignore must fail python-lint:\n${r.out}`)
      assert.match(r.out, /PGH003/)
    })
  })

  test('just python-check passes a noqa and a type ignore that name their code', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        SRC,
        'import os  # noqa: F401\n\n\ndef add_one(n: int) -> int:\n    return n + 1\n\n\n'
          + 'def label() -> int:\n    return "one"  # type: ignore[return-value]\n',
      )
      commitBase(dir)
      const r = runJust(dir, 'python-check', ['base=HEAD'])
      assert.equal(r.status, 0, `a coded noqa and type ignore must pass python-check:\n${r.out}`)
    })
  })

  test('just python-check fails on a mypy error that lint does not see', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, SRC, 'def add_one(n):\n    return n + 1\n')
      const lint = runJust(dir, 'python-lint')
      assert.equal(lint.status, 0, `missing annotations are not a ruff finding:\n${lint.out}`)
      const r = runJust(dir, 'python-check')
      assert.notEqual(r.status, 0, `mypy must fail python-check:\n${r.out}`)
      assert.match(r.out, /no-untyped-def|annotation/)
    })
  })

  test('just python-check fails when a unit test fails', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, 'api/tests/test_add.py', 'from gate_probe import add_one\n\n\ndef test_increments() -> None:\n    assert add_one(1) == 99\n')
      const lint = runJust(dir, 'python-lint')
      assert.equal(lint.status, 0, `a red test is not a lint failure:\n${lint.out}`)
      const r = runJust(dir, 'python-check')
      assert.notEqual(r.status, 0, `a red test must fail python-check:\n${r.out}`)
      assert.match(r.out, /failed|AssertionError/)
    })
  })

  test('just python-check fails when pyproject has drifted from the lock', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const toml = readFileSync(join(dir, 'api/pyproject.toml'), 'utf8')
      write(dir, 'api/pyproject.toml', toml.replace('dependencies = []', 'dependencies = ["httpx"]'))
      const r = runJust(dir, 'python-check')
      assert.notEqual(r.status, 0, `--locked must fail python-check:\n${r.out}`)
      assert.match(r.out, /--locked|lockfile|uv.lock/)
    })
  })

  test('just python-check fails on an unused dependency', {
    skip,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const toml = readFileSync(join(dir, 'api/pyproject.toml'), 'utf8')
      write(dir, 'api/pyproject.toml', toml.replace('dependencies = []', 'dependencies = ["requests"]'))
      const locked = spawnSync('uv', ['lock', '--python', '3.12'], {
        cwd: join(dir, 'api'),
        encoding: 'utf8',
        env: runEnv,
      })
      assert.equal(locked.status, 0, `uv lock must refresh after the extra dep:\n${locked.stdout}${locked.stderr}`)
      const r = runJust(dir, 'python-check')
      assert.notEqual(r.status, 0, `deptry must fail python-check:\n${r.out}`)
      assert.match(r.out, /DEP002|requests/)
    })
  })
})

// python-arch is the hexagonal dependency rule: the shipped import-linter contracts,
// with the placeholder root package filled as a consumer would. The fixture's
// adapter imports sqlalchemy, so a clean domain passes while an adapter uses a driver.
const ARCH_FIXTURE = join(REPO, 'test', 'fixtures', 'python-arch')
const SNIPPET = readFileSync(join(KIT_PY, 'pyproject.snippet.toml'), 'utf8')
const CONTRACTS = SNIPPET.slice(SNIPPET.indexOf('[tool.importlinter]'))
const DOMAIN = 'api/src/gate_arch/domain/leak.py'

const assembleArch = (dir, contracts = CONTRACTS.replaceAll('your_package', 'gate_arch')) => {
  assemble(dir)
  rmSync(join(dir, 'api'), { recursive: true })
  cpSync(ARCH_FIXTURE, join(dir, 'api'), { recursive: true })
  const toml = readFileSync(join(dir, 'api/pyproject.toml'), 'utf8')
  writeFileSync(join(dir, 'api/pyproject.toml'), `${toml}\n${contracts}`)
}

describe('python-arch', { concurrency: 1 }, () => {
  test('the shipped contracts forbid infrastructure roots and leave pydantic out', () => {
    assert.match(CONTRACTS, /include_external_packages = true/)
    assert.match(CONTRACTS, /"sqlalchemy"/)
    assert.match(CONTRACTS, /"fastapi"/)
    assert.doesNotMatch(CONTRACTS, /"pydantic"/)
  })

  test('arch: python-arch passes pydantic in domain', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, DOMAIN, 'from pydantic import BaseModel\n\n\nclass Order(BaseModel):\n    id: str\n')
      const r = runJust(dir, 'python-arch')
      assert.equal(r.status, 0, `a pydantic domain with a sqlalchemy adapter must pass python-arch:\n${r.out}`)
      assert.match(r.out, /Contracts: 2 kept, 0 broken/)
    })
  })

  test('arch: python-arch fails when domain imports an adapter', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, DOMAIN, 'from gate_arch.adapters.store import SqlOrderStore\n\nSTORE = SqlOrderStore\n')
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `domain importing an adapter must fail python-arch:\n${r.out}`)
      assert.match(r.out, /hexagonal: the domain never imports an adapter BROKEN/)
      assert.match(r.out, /gate_arch\.domain is not allowed to import gate_arch\.adapters/)
    })
  })

  test('arch: python-arch fails when domain imports sqlalchemy', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, DOMAIN, 'import sqlalchemy.orm\n\nBASE = sqlalchemy.orm.DeclarativeBase\n')
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `domain importing sqlalchemy must fail python-arch:\n${r.out}`)
      assert.match(r.out, /gate_arch\.domain is not allowed to import sqlalchemy/)
      assert.match(r.out, /Put it behind a port the domain owns/)
    })
  })

  test('arch: python-arch fails when domain reaches sqlalchemy through a helper', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      write(dir, 'api/src/gate_arch/db.py', 'import sqlalchemy\n\nENGINE = sqlalchemy.Engine\n')
      write(dir, DOMAIN, 'from gate_arch.db import ENGINE\n\nUSED = ENGINE\n')
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `an indirect import of sqlalchemy must fail python-arch:\n${r.out}`)
      assert.match(r.out, /gate_arch\.domain is not allowed to import sqlalchemy/)
    })
  })

  test('arch: python-arch fails without a contract', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir, '')
      // A leaking domain: the missing contract, not a clean tree, is what must fail.
      write(dir, DOMAIN, 'import sqlalchemy\n\nUSED = sqlalchemy\n')
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `python-arch without a contract must fail:\n${r.out}`)
      assert.match(r.out, /python-arch: no import-linter contract in api\/pyproject\.toml/)
    })
  })

  test('arch: python-arch checks this repository when CDPATH names a clean one', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((outer) => {
      for (const name of ['repo', 'other']) {
        mkdirSync(join(outer, name))
        assembleArch(join(outer, name))
      }
      const dir = join(outer, 'repo')
      write(dir, DOMAIN, 'import sqlalchemy\n\nUSED = sqlalchemy\n')
      const r = runJust(dir, 'python-arch', [], { CDPATH: join(outer, 'other') })
      assert.notEqual(r.status, 0, `the leaking domain must fail python-arch:\n${r.out}`)
      assert.match(r.out, /gate_arch\.domain is not allowed to import sqlalchemy/)
    })
  })

  test('arch: python-arch fails when import-linter is only on PATH or PYTHONPATH', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      const pyproject = join(dir, 'api/pyproject.toml')
      writeFileSync(pyproject, readFileSync(pyproject, 'utf8').replace(/^dev = \["import-linter==.*"\]$/m, 'dev = []'))
      // Synced first: the decoys below would break the package's own build.
      const sync = spawnSync('uv', ['sync'], { cwd: join(dir, 'api'), encoding: 'utf8', env: runEnv })
      assert.equal(sync.status, 0, sync.stderr)
      write(dir, 'decoy/lint-imports', '#!/bin/sh\necho DECOY\n')
      chmodSync(join(dir, 'decoy/lint-imports'), 0o755)
      write(dir, 'decoy/importlinter/__init__.py', '')
      write(dir, 'decoy/importlinter/cli.py', 'def lint_imports_command():\n    print("DECOY")\n')
      write(dir, 'decoy/tomllib.py', 'def load(f):\n    return {}\n')
      const r = runJust(dir, 'python-arch', [], {
        PATH: `${join(dir, 'decoy')}:${process.env.PATH}`,
        PYTHONPATH: join(dir, 'decoy'),
      })
      assert.notEqual(r.status, 0, `a missing import-linter must fail python-arch:\n${r.out}`)
      assert.doesNotMatch(r.out, /DECOY/)
      assert.match(r.out, /No module named 'importlinter'/)
    })
  })

  test('arch: python-arch fails when a contract names a domain that does not exist', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir, CONTRACTS.replaceAll('your_package', 'gate_arch').replaceAll('gate_arch.domain', 'gate_arch.core'))
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `a contract over a missing module must fail python-arch:\n${r.out}`)
      assert.match(r.out, /Module 'gate_arch\.core' does not exist/)
    })
  })

  test('arch: python-arch fails while the root package placeholder is unfilled', { skip, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir, CONTRACTS)
      const r = runJust(dir, 'python-arch')
      assert.notEqual(r.status, 0, `the placeholder root package must fail python-arch:\n${r.out}`)
      assert.match(r.out, /Could not find package 'your_package'/)
    })
  })
})
