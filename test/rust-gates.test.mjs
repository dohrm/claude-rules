// The rust jalon is a just library plus the configs those recipes read. A comment
// that lists `cargo fmt` / `clippy` / `deny` is not a gate — this is: a throwaway
// repo, the shipped rust.just, the shipped rustfmt.toml + deny.toml, then `just`
// itself. Locally, skipped when the toolchain is not installed (Node-only
// `npm test` stays green). The rust-gates CI job sets RUST_GATES=1 so a missing
// tool is a red job, never a skip-as-pass.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { REPO, withTmpRepo, commitBase, auditGateCases } from './helpers.mjs'

const FIXTURE = join(REPO, 'test', 'fixtures', 'rust-gate')
// The one header the docs give a generated member crate; the lint test below proves it.
const GENERATED_HEADER = '#![allow(clippy::all, clippy::restriction, reason = "generated")]'

const KIT_RUST = join(REPO, 'kit', 'rust')
const CARGO_TARGET_DIR = process.env.CARGO_TARGET_DIR || join(tmpdir(), 'claude-rules-rust-gate-target')
const ADVISORY_DB = join(tmpdir(), 'claude-rules-advisory-db')
const HOME_DB = join(homedir(), '.cargo/advisory-db')
const LIB = 'api/src/lib.rs'
const TIMEOUT = 120_000

// Every place a user reads the header from must give the proven one — the installer's
// wiring note first, since `add rust` prints it. Needs no toolchain, so it never skips.
test('every doc gives the generated-crate header rust-lint is proven against', () => {
  const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [])
  const registry = strings(JSON.parse(readFileSync(join(REPO, 'registry.json'), 'utf8'))).join('\n')
  for (const [where, text] of [
    ['registry.json', registry],
    ['kit/README.md', readFileSync(join(REPO, 'kit', 'README.md'), 'utf8')],
    ['kit/rust/README.md', readFileSync(join(REPO, 'kit', 'rust', 'README.md'), 'utf8')],
  ]) {
    const headers = text.match(/#!?\[allow\([^\]]*\bclippy::all\b[^\]]*\]/g) ?? []
    assert.ok(headers.length > 0, `${where}: does not give ${GENERATED_HEADER}`)
    for (const h of headers) assert.equal(h, GENERATED_HEADER, `${where}: gives an unproven header`)
  }
})

const missing = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return Boolean(r.error) || r.status !== 0
}

// cargo deny takes an exclusive lock on the advisory db. The shipped path is
// ~/.cargo/advisory-db, which is often not writable in a sandbox. Copy once
// into tmp so the recipe still runs `cargo deny check …` against the real
// policy, without writing to the user's cargo home.
const seedAdvisoryDb = () => {
  try {
    if (existsSync(join(ADVISORY_DB, 'db.lock'))) return true
    if (!existsSync(HOME_DB)) return false
    mkdirSync(ADVISORY_DB, { recursive: true })
    cpSync(HOME_DB, ADVISORY_DB, { recursive: true })
    return existsSync(join(ADVISORY_DB, 'db.lock'))
  } catch {
    return false
  }
}

const whyMissingLint = missing('just', ['--version']) ? 'just not installed'
  : missing('cargo', ['--version']) ? 'cargo not installed'
  : missing('cargo', ['fmt', '--version']) ? 'rustfmt not installed'
  : missing('cargo', ['clippy', '--version']) ? 'clippy not installed'
  : false
const whyMissingCheck = whyMissingLint
  || (missing('cargo', ['deny', '--version']) ? 'cargo-deny not installed' : false)
  || (missing('cargo', ['machete', '--version']) ? 'cargo-machete not installed' : false)
  || (seedAdvisoryDb() ? false : 'cargo-deny advisory-db not present')

if (process.env.RUST_GATES === '1' && whyMissingCheck) {
  throw new Error(`RUST_GATES=1 but the rust toolchain is incomplete: ${whyMissingCheck}`)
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
  mkdirSync(join(dir, '.dev/kit/rust'), { recursive: true })
  writeFileSync(join(dir, '.dev/kit/common/gate.just'), readFileSync(join(REPO, 'kit/common/gate.just')))
  writeFileSync(join(dir, '.dev/kit/rust/rust.just'), readFileSync(join(KIT_RUST, 'rust.just')))
  cpSync(FIXTURE, join(dir, 'api'), {
    recursive: true,
    filter: (src) => {
      const name = src.split(/[/\\]/).pop()
      return name !== 'target' && name !== 'deny.toml'
    },
  })
  writeFileSync(join(dir, 'api/rustfmt.toml'), readFileSync(join(KIT_RUST, 'rustfmt.toml')))
  writeFileSync(
    join(dir, 'api/deny.toml'),
    readFileSync(join(KIT_RUST, 'deny.toml'), 'utf8').replace(
      'db-path = "~/.cargo/advisory-db"',
      `db-path = "${ADVISORY_DB.split('\\').join('/')}"`,
    ),
  )
  // Same shape `init` writes: common first (`base`), then the language library.
  writeFileSync(
    join(dir, 'justfile'),
    'set allow-duplicate-recipes := true\nset allow-duplicate-variables := true\n'
      + "import '.dev/kit/common/gate.just'\n"
      + "import '.dev/kit/rust/rust.just'\n"
      + 'rust_dir := "api"\n',
  )
}

const runJust = (dir, recipe, overrides = []) => {
  const r = spawnSync('just', [...overrides, recipe], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CARGO_TARGET_DIR },
  })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

const GREEN_LIB = readFileSync(join(FIXTURE, 'src/lib.rs'), 'utf8')

describe('rust quality gates', { concurrency: 1 }, () => {
  test('just rust-lint passes on the witness crate', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      const r = runJust(dir, 'rust-lint')
      assert.equal(r.status, 0, `rust-lint must be green:\n${r.out}`)
    })
  })

  test('just rust-check passes on the witness crate', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      commitBase(dir)
      const r = runJust(dir, 'rust-check', ['base=HEAD'])
      assert.equal(r.status, 0, `rust-check must be green:\n${r.out}`)
      assert.ok(r.out.includes('audit: skipped — api/Cargo.lock unchanged since its merge base with HEAD'), r.out)
    })
  })

  auditGateCases({
    tech: 'rust',
    lock: 'api/Cargo.lock',
    tool: 'cargo deny check advisories',
    assemble,
    runJust,
    changeLock: (dir) => commitBase(dir, 'api/Cargo.lock'),
    skip: skipCheck,
    timeout: TIMEOUT,
  })

  test('just rust-lint fails when rustfmt would rewrite a file', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, 'pub fn add_one(n:i32)->i32{n+1}\n')
      const r = runJust(dir, 'rust-lint')
      assert.notEqual(r.status, 0, 'a format miss must fail rust-lint')
      assert.match(r.out, /Diff in|rustfmt|Cannot write formatted/)
    })
  })

  test('just rust-lint fails on a clippy warning', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, 'pub fn add_one(n: i32) -> i32 {\n    let unused = 1;\n    n + 1\n}\n')
      const r = runJust(dir, 'rust-lint')
      assert.notEqual(r.status, 0, `-D warnings must fail rust-lint:\n${r.out}`)
      assert.match(r.out, /unused variable/)
    })
  })

  test('just rust-lint fails on unwrap in the lib, not in tests', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        LIB,
        GREEN_LIB.replace(
          '    n + 1',
          '    n.checked_add(1).unwrap()',
        ),
      )
      const r = runJust(dir, 'rust-lint')
      assert.notEqual(r.status, 0, `unwrap in lib must fail rust-lint:\n${r.out}`)
      assert.match(r.out, /unwrap_used|used `unwrap\(\)`/)
    })
  })

  test('just rust-lint fails on unwrap in a bin', {
    skip: skipLint,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        'api/src/main.rs',
        'fn main() {\n    let n: i32 = "1".parse().unwrap();\n    println!("{n}");\n}\n',
      )
      const r = runJust(dir, 'rust-lint')
      assert.notEqual(r.status, 0, `unwrap in a bin must fail rust-lint:\n${r.out}`)
      assert.match(r.out, /unwrap_used|used `unwrap\(\)`/)
    })
  })

  // One lib body per restriction lint rust-lint opts into: each must fail on its own.
  const RESTRICTED = [
    ['dbg!', '    dbg!(n) + 1', /dbg_macro|`dbg!`/],
    ['todo!', '    if n < 0 {\n        todo!()\n    }\n    n + 1', /clippy::todo|`todo` should not be present/],
    ['unimplemented!', '    if n < 0 {\n        unimplemented!()\n    }\n    n + 1', /unimplemented/],
    ['panic! in the lib', '    if n < 0 {\n        panic!("negative")\n    }\n    n + 1', /clippy::panic|`panic` should not be present/],
    ['a &str byte slice', '    let s = "héllo";\n    n + s[1..].len() as i32', /string_slice|indexing into a string/],
    ['unsafe without SAFETY', '    let p = &n as *const i32;\n    unsafe { *p + 1 }', /undocumented_unsafe_blocks|unsafe block missing a safety comment/],
  ]
  for (const [what, body, signal] of RESTRICTED) {
    test(`just rust-lint fails on ${what}`, { skip: skipLint, timeout: TIMEOUT }, () => {
      withTmpRepo((dir) => {
        assemble(dir)
        write(dir, LIB, GREEN_LIB.replace('    n + 1', body))
        const r = runJust(dir, 'rust-lint')
        assert.notEqual(r.status, 0, `${what} must fail rust-lint:\n${r.out}`)
        assert.match(r.out, signal)
      })
    })
  }

  test('just rust-lint lets tests panic and documented unsafe pass', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, GREEN_LIB
        .replace('    n + 1', '    let p = &n as *const i32;\n    // SAFETY: `p` points at `n`, alive for this whole call.\n    unsafe { *p + 1 }')
        .replace('    #[test]\n    fn increments', '    #[test]\n    #[should_panic(expected = "boom")]\n    fn tests_may_panic() {\n        panic!("boom");\n    }\n\n    #[test]\n    fn increments'))
      const r = runJust(dir, 'rust-lint')
      assert.equal(r.status, 0, `panic! in a test and a SAFETY-commented unsafe must pass:\n${r.out}`)
    })
  })

  // The README's header for a generated crate must hold against every flag rust-lint
  // passes: `clippy::all` holds no restriction lint, so it alone lets neither a
  // generator's bare `#[allow]` nor its `unwrap` through.
  test('just rust-lint passes a generated crate under the README header', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, `${GENERATED_HEADER}\n\n`
        + GREEN_LIB
        + '\n#[allow(dead_code)]\npub fn generated(v: Option<u8>) -> u8 {\n    v.unwrap()\n}\n')
      const r = runJust(dir, 'rust-lint')
      assert.equal(r.status, 0, `the documented generated-crate header must pass rust-lint:\n${r.out}`)
    })
  })

  test('honesty: rust-lint fails on #[allow] without reason', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, GREEN_LIB.replace('pub fn add_one', '#[allow(dead_code)]\npub fn add_one'))
      const r = runJust(dir, 'rust-lint')
      assert.notEqual(r.status, 0, `a bare #[allow] must fail rust-lint:\n${r.out}`)
      assert.match(r.out, /allow_attributes_without_reason|without specifying a reason/)
    })
  })

  test('honesty: rust-lint passes #[allow] with reason', { skip: skipLint, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, GREEN_LIB.replace('pub fn add_one', '#[allow(dead_code, reason = "witness")]\npub fn add_one'))
      const r = runJust(dir, 'rust-lint')
      assert.equal(r.status, 0, `an #[allow] with its reason must pass rust-lint:\n${r.out}`)
    })
  })

  test('just rust-check fails when a unit test fails', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(dir, LIB, GREEN_LIB.replace('assert_eq!(add_one(1), 2)', 'assert_eq!(add_one(1), 99)'))
      const lint = runJust(dir, 'rust-lint')
      assert.equal(lint.status, 0, `a red test is not a lint failure:\n${lint.out}`)
      const r = runJust(dir, 'rust-check')
      assert.notEqual(r.status, 0, `a red test must fail rust-check:\n${r.out}`)
      assert.match(r.out, /FAILED|assertion/)
    })
  })

  test('just rust-check fails on a disallowed license', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        'api/vendor/gpl_probe/Cargo.toml',
        '[package]\nname = "gpl_probe"\nversion = "0.1.0"\nedition = "2021"\nlicense = "GPL-3.0-only"\n',
      )
      write(dir, 'api/vendor/gpl_probe/src/lib.rs', 'pub fn mark() {}\n')
      write(
        dir,
        'api/Cargo.toml',
        readFileSync(join(FIXTURE, 'Cargo.toml'), 'utf8') + 'gpl_probe = { path = "vendor/gpl_probe" }\n',
      )
      write(
        dir,
        LIB,
        GREEN_LIB.replace(
          '    n + 1',
          '    gpl_probe::mark();\n    n + 1',
        ),
      )
      const r = runJust(dir, 'rust-check')
      assert.notEqual(r.status, 0, `GPL must fail cargo deny:\n${r.out}`)
      assert.match(r.out, /failed to satisfy license|unlicensed-or-disallowed|GPL-3\.0-only/)
    })
  })

  // deny.toml ships `[bans]`; a repo that lists a crate under `bans.deny` must see
  // rust-check refuse it, so the `bans` check has to run at all.
  test('honesty: rust-check fails on a crate listed in bans.deny', { skip: skipCheck, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        'api/vendor/banned_probe/Cargo.toml',
        '[package]\nname = "banned_probe"\nversion = "0.1.0"\nedition = "2021"\nlicense = "MIT"\npublish = false\n',
      )
      write(dir, 'api/vendor/banned_probe/src/lib.rs', 'pub fn mark() {}\n')
      write(
        dir,
        'api/Cargo.toml',
        readFileSync(join(FIXTURE, 'Cargo.toml'), 'utf8') + 'banned_probe = { path = "vendor/banned_probe" }\n',
      )
      write(dir, LIB, GREEN_LIB.replace('    n + 1', '    banned_probe::mark();\n    n + 1'))
      write(dir, 'api/deny.toml', readFileSync(join(dir, 'api/deny.toml'), 'utf8') + '\n[[bans.deny]]\ncrate = "banned_probe"\n')
      const r = runJust(dir, 'rust-check')
      assert.notEqual(r.status, 0, `a crate in bans.deny must fail rust-check:\n${r.out}`)
      // cargo-deny's own diagnostic code, not the crate name: `Compiling banned_probe`
      // would match any rust-check failure after the probe built.
      assert.match(r.out, /error\[banned\]/)
    })
  })

  test('just rust-check fails on an unused dependency', {
    skip: skipCheck,
    timeout: TIMEOUT,
  }, () => {
    withTmpRepo((dir) => {
      assemble(dir)
      write(
        dir,
        'api/vendor/unused_probe/Cargo.toml',
        '[package]\nname = "unused_probe"\nversion = "0.1.0"\nedition = "2021"\nlicense = "MIT"\npublish = false\n',
      )
      write(dir, 'api/vendor/unused_probe/src/lib.rs', 'pub fn mark() {}\n')
      write(
        dir,
        'api/Cargo.toml',
        readFileSync(join(FIXTURE, 'Cargo.toml'), 'utf8') + 'unused_probe = { path = "vendor/unused_probe" }\n',
      )
      const r = runJust(dir, 'rust-check')
      assert.notEqual(r.status, 0, `machete must fail rust-check:\n${r.out}`)
      assert.match(r.out, /unused_probe/)
      assert.match(r.out, /found unused dependenc|unused dependencies/)
    })
  })
})

// `just rust-arch` over `cargo tree -p <core member>`: the workspace declares its
// core, and the core reaches no infrastructure crate and no adapter member. Path
// crates only — `sqlx` and `serde_json` here are local stand-ins, matched by package
// name — so it runs offline.
const ARCH_FIXTURE = join(REPO, 'test', 'fixtures', 'rust-arch')
const DOMAIN = 'ws/domain/Cargo.toml'
const DOMAIN_TOML = readFileSync(join(ARCH_FIXTURE, 'domain/Cargo.toml'), 'utf8')
const skipArch = missing('just', ['--version']) ? 'just not installed'
  : missing('cargo', ['--version']) ? 'cargo not installed'
  : false

const assembleArch = (dir) => {
  mkdirSync(join(dir, '.dev/kit/rust'), { recursive: true })
  for (const f of ['rust.just', 'hexagonal-check.mjs']) {
    writeFileSync(join(dir, '.dev/kit/rust', f), readFileSync(join(KIT_RUST, f)))
  }
  cpSync(ARCH_FIXTURE, join(dir, 'ws'), { recursive: true })
  writeFileSync(
    join(dir, 'justfile'),
    'set allow-duplicate-recipes := true\nset allow-duplicate-variables := true\n'
      + "import '.dev/kit/rust/rust.just'\n"
      + 'rust_dir := "ws"\n',
  )
}

const runArch = (dir, env = {}) => {
  const r = spawnSync('just', ['rust-arch'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CARGO_NET_OFFLINE: 'true', ...env },
  })
  if (r.error) throw r.error
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

// `tail` is raw TOML appended to the domain manifest: other tables, `[features]`.
const domainDeps = (dir, deps, tail = '') => write(
  dir,
  DOMAIN,
  DOMAIN_TOML.replace('[dependencies]\n', `[dependencies]\n${deps}`) + tail,
)

const hexagonal = (dir, body) => {
  const root = join(dir, 'ws/Cargo.toml')
  writeFileSync(root, readFileSync(root, 'utf8').replace(/\[workspace\.metadata\.hexagonal\][^[]*/, body))
}

describe('rust-arch boundary check', { concurrency: 1 }, () => {
  test('arch: rust-arch fails without a declared core', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      hexagonal(dir, '')
      const r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /no core declared/)
      assert.match(r.out, /ws\/Cargo\.toml:/)
      assert.match(r.out, /\[workspace\.metadata\.hexagonal\]/)
    })
  })

  test('arch: rust-arch fails on a forbidden crate behind an optional renamed dependency', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      domainDeps(dir, 'db = { package = "sqlx", path = "../vendor/sqlx", optional = true }\n')
      let r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain reaches sqlx, an infrastructure crate: domain → sqlx/)
      // Transitive: the wrapper is not forbidden, what it pulls in is.
      domainDeps(dir, 'store = { package = "orm", path = "../vendor/orm", optional = true }\n')
      r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain reaches sqlx, an infrastructure crate: domain → orm → sqlx/)
    })
  })

  test('arch: rust-arch fails when core depends on an adapter member', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      // The adapter stops depending on the domain, else cargo refuses the cycle.
      const adapter = join(dir, 'ws/adapter/Cargo.toml')
      writeFileSync(adapter, readFileSync(adapter, 'utf8').replace(/^domain = .*\n/m, ''))
      domainDeps(dir, 'adapter = { path = "../adapter" }\n')
      const r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain reaches adapter, a non-core workspace member/)
    })
  })

  test('arch: rust-arch passes a clean core with a dev-dependency on an adapter', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      domainDeps(dir, '', '\n[dev-dependencies]\nadapter = { path = "../adapter" }\n')
      const r = runArch(dir)
      assert.equal(r.status, 0, r.out)
      assert.match(r.out, /rust-arch: core domain — no infrastructure crate, no adapter member/)
    })
  })

  test('arch: rust-arch passes a clean core when an adapter enables a feature that pulls a forbidden crate', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      // One workspace graph would unify `lib/db` into the domain's view of lib.
      domainDeps(dir, 'lib = { path = "../vendor/lib" }\n')
      const adapter = join(dir, 'ws/adapter/Cargo.toml')
      writeFileSync(adapter, `${readFileSync(adapter, 'utf8')}lib = { path = "../vendor/lib", features = ["db"] }\n`)
      const r = runArch(dir)
      assert.equal(r.status, 0, r.out)
      assert.match(r.out, /rust-arch: core domain — no infrastructure crate/)
    })
  })

  test('arch: rust-arch passes a declared wire feature that pulls serde_json', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      domainDeps(dir, 'utoipa = { path = "../vendor/utoipa", optional = true }\n', '\n[features]\nopenapi = ["dep:utoipa"]\n')
      // Undeclared, the feature is on like any other, and its serde_json is caught.
      let r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain reaches serde_json, an infrastructure crate: domain → utoipa → serde_json/)
      hexagonal(dir, '[workspace.metadata.hexagonal]\ncore = ["domain"]\nwire-features = ["openapi"]\n')
      r = runArch(dir)
      assert.equal(r.status, 0, r.out)
      assert.match(r.out, /wire features openapi off/)
      // Neither `default` nor an umbrella feature turns it back on.
      domainDeps(dir, 'utoipa = { path = "../vendor/utoipa", optional = true }\n', '\n[features]\ndefault = ["full"]\nfull = ["openapi"]\nopenapi = ["dep:utoipa"]\n')
      r = runArch(dir)
      assert.equal(r.status, 0, r.out)
    })
  })

  const WIRED = '[workspace.metadata.hexagonal]\ncore = ["domain"]\nwire-features = ["openapi"]\n'
  const optional = (name) => `${name} = { path = "../vendor/${name}", optional = true }\n`

  test('arch: rust-arch fails on a crate only a mix with a wire feature brings in', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      hexagonal(dir, WIRED)
      const crate = (at, name, version, rest) => {
        write(dir, `ws/vendor/${at}/Cargo.toml`, `[package]\nname = "${name}"\nversion = "${version}"\nedition = "2021"\n\n[dependencies]\n${rest}`)
        write(dir, `ws/vendor/${at}/src/lib.rs`, '')
      }
      crate('lib2', 'lib', '0.2.0', 'sqlx = { path = "../sqlx", optional = true }\n\n[features]\ndb = ["dep:sqlx"]\n')
      crate('bson', 'bson', '0.1.0', 'lib = { path = "../lib" }\n')
      crate('helper', 'helper', '0.1.0', 'serde_json = { path = "../serde_json" }\n')
      crate('utoipa', 'utoipa', '0.1.0', 'serde_json = { path = "../serde_json" }\nhelper = { path = "../helper" }\n')
      // Each default build compiles the crate; the first case once passed.
      for (const [deps, features, path] of [
        [optional('utoipa') + optional('sqlx'), 'openapi = ["dep:utoipa"]\nfull = ["openapi", "dep:sqlx"]', 'sqlx, an infrastructure crate: domain → sqlx'],
        [optional('lib'), 'openapi = ["dep:lib"]\nstore = ["lib?/db"]\nfull = ["openapi", "store"]', 'sqlx, an infrastructure crate: domain → lib → sqlx'],
        // The wire feature brings serde_json in too, but not from the domain itself.
        [optional('utoipa') + optional('serde_json'), 'openapi = ["dep:utoipa"]\nfull = ["openapi", "dep:serde_json"]', 'serde_json, an infrastructure crate: domain → serde_json'],
        // Two versions of lib: the wire one is allowed, the other is not.
        [`${optional('lib')}lib2 = { package = "lib", path = "../vendor/lib2", optional = true }\n`, 'openapi = ["lib/db"]\nfull = ["openapi", "lib2/db"]', 'sqlx, an infrastructure crate: domain → lib → sqlx'],
        // Cargo prints lib's subtree under bson, which the wire feature allows.
        [optional('bson') + optional('lib'), 'openapi = ["dep:bson"]\nfull = ["openapi", "lib/db"]', 'sqlx, an infrastructure crate: domain → lib → sqlx'],
        // utoipa already reaches serde_json through helper; the domain now does itself.
        [optional('utoipa') + optional('helper'), 'openapi = ["dep:utoipa"]\nfull = ["openapi", "dep:helper"]', 'serde_json, an infrastructure crate: domain → helper → serde_json'],
      ]) {
        domainDeps(dir, deps, `\n[features]\ndefault = ["full"]\n${features}\n`)
        const r = runArch(dir)
        assert.equal(r.status, 1, `${features}\n${r.out}`)
        assert.ok(r.out.includes(`domain reaches ${path} (only when a wire feature and another one are both on)`), r.out)
        // GitHub's Rust action forces color.
        assert.equal(runArch(dir, { CARGO_TERM_COLOR: 'always' }).status, 1, `colored: ${features}`)
      }
    })
  })

  test('rust-arch passes a mixed feature that reaches nothing forbidden', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      hexagonal(dir, WIRED)
      write(dir, 'ws/vendor/lib/Cargo.toml', `${readFileSync(join(ARCH_FIXTURE, 'vendor/lib/Cargo.toml'), 'utf8')}extra = []\n`)
      const dev = '\n[dev-dependencies]\nlib = { path = "../vendor/lib" }\n'
      // Resolver 2 builds lib twice: with `db` for bson's build script, without for us.
      write(dir, 'ws/vendor/bson/Cargo.toml', '[package]\nname = "bson"\nversion = "0.1.0"\nedition = "2021"\n\n[build-dependencies]\nlib = { path = "../lib", features = ["db"] }\n')
      write(dir, 'ws/vendor/bson/src/lib.rs', '')
      write(dir, 'ws/vendor/bson/build.rs', 'fn main() {}\n')
      for (const [deps, tail, features, wire = '"dep:utoipa"'] of [
        [`${optional('bson')}lib = { path = "../vendor/lib" }\n`, '', 'full = ["openapi"]', '"dep:utoipa", "dep:bson"'],
        [optional('lib'), '', 'full = ["openapi", "dep:lib"]'],
        [optional('lib'), '', 'store = ["lib/extra"]\nfull = ["openapi", "lib?/extra"]'],
        ['lib = { path = "../vendor/lib", features = ["extra"] }\n', '', 'full = ["openapi", "lib/extra"]'],
        ['', dev, 'full = ["openapi", "lib/db"]'],
      ]) {
        domainDeps(dir, optional('utoipa') + deps, `${tail}\n[features]\nopenapi = [${wire}]\n${features}\n`)
        const r = runArch(dir)
        assert.equal(r.status, 0, `${features}\n${r.out}`)
      }
      // The same two builds of lib, but a mix turns `db` on in ours.
      domainDeps(dir, `${optional('bson')}lib = { path = "../vendor/lib" }\n`, '\n[features]\nopenapi = ["dep:bson"]\nfull = ["openapi", "lib/db"]\n')
      let r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain → lib → sqlx/)
      // One package path twice: `openapi` builds lib with `db` for our build script only.
      const build = '\n[build-dependencies]\nlib = { path = "../vendor/lib", features = ["db"], optional = true }\n\n[features]\nopenapi = ["dep:lib"]\n'
      domainDeps(dir, optional('lib'), `${build}full = ["openapi"]\n`)
      r = runArch(dir)
      assert.equal(r.status, 0, r.out)
      domainDeps(dir, optional('lib'), `${build}full = ["openapi", "lib/db"]\n`)
      r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain → lib → sqlx/)
      // A crate the wire feature allows still gains nothing forbidden.
      write(dir, 'ws/vendor/bson/Cargo.toml', '[package]\nname = "bson"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nsqlx = { path = "../sqlx", optional = true }\n\n[features]\ndb = ["dep:sqlx"]\n')
      domainDeps(dir, optional('bson'), '\n[features]\nopenapi = ["dep:bson"]\nfull = ["openapi", "bson/db"]\n')
      r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain → bson → sqlx/)
    })
  })

  test('rust-arch fails on a forbidden crate behind a build-dependency', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      domainDeps(dir, '', '\n[build-dependencies]\nstore = { package = "orm", path = "../vendor/orm" }\n')
      const r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /domain reaches sqlx, an infrastructure crate: domain → orm → sqlx/)
    })
  })

  test('rust-arch fails when the core or a wire feature names nothing', { skip: skipArch, timeout: TIMEOUT }, () => {
    withTmpRepo((dir) => {
      assembleArch(dir)
      hexagonal(dir, '[workspace.metadata.hexagonal]\ncore = ["domian"]\n')
      let r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /core names domian, not a workspace member \(members: domain, adapter\)/)
      hexagonal(dir, '[workspace.metadata.hexagonal]\ncore = ["domain"]\nwire-features = ["opnapi"]\n')
      r = runArch(dir)
      assert.equal(r.status, 1, r.out)
      assert.match(r.out, /wire-features names opnapi, a feature of no core member/)
    })
  })
})
