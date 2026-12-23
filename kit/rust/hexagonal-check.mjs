#!/usr/bin/env node
// `just rust-arch`: the dependency rule of rules/hexagonal — the core never depends
// on infrastructure, nor on an adapter. Usage: node hexagonal-check.mjs <rust_dir>
//
// The core is declared by the workspace, not guessed:
//
//     [workspace.metadata.hexagonal]
//     core = ["domain"]              # workspace member package names
//     wire-features = ["openapi"]    # optional: core features only an adapter turns on
//
// Each core member is resolved ALONE (`cargo tree -p <member>`): one workspace-wide
// graph unifies features, so an adapter enabling `lib/db` would show `sqlx` under a
// clean core. Every feature of the member is on except the declared wire ones, so an
// optional dependency counts, while a derive that plugs on the data model
// (`utoipa::ToSchema`) may stay behind its wire feature. `{p}` names PACKAGES, so
// `db = { package = "sqlx" }` is still sqlx. The walk is transitive — cargo-deny's
// `wrappers` sees the direct parent only — over normal and build edges on every
// target; dev-dependencies are out, so a core test may drive an adapter.
// Exit 1 on a violation or a missing declaration (a green that checked nothing is a
// lie), 2 when cargo cannot answer.
import { spawnSync } from 'node:child_process'

// Infrastructure the core never reaches: format-specific serialization, database
// drivers, web frameworks, HTTP clients, auth implementations. Each is a decision
// the adapter owns, and swapping it must not recompile — or rewrite — the domain.
const FORBIDDEN = new Set([
  'serde_json', 'bson', 'quick-xml',
  'mongodb', 'sqlx', 'diesel',
  'axum', 'actix-web', 'rocket',
  'reqwest', 'hyper',
  'jsonwebtoken', 'openidconnect',
])

const fail = (code, msg) => {
  process.stderr.write(`rust-arch: ${msg}\n`)
  process.exit(code)
}

const dir = process.argv[2] ?? '.'
const cargo = (args) => {
  const r = spawnSync('cargo', args, { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.error || r.status !== 0) fail(2, `cargo ${args[0]} failed in ${dir}:\n${r.error?.message ?? r.stderr}`)
  return r.stdout
}

let meta
try {
  meta = JSON.parse(cargo(['metadata', '--format-version', '1', '--no-deps']))
} catch (e) {
  fail(2, `cargo metadata printed no readable JSON in ${dir}: ${e.message}`)
}
const members = new Map(meta.packages
  .filter((p) => meta.workspace_members.includes(p.id))
  .map((p) => [p.name, p]))
const declare = `declare it in ${meta.workspace_root}/Cargo.toml:\n\n    [workspace.metadata.hexagonal]\n    core = ["<member>"]\n`

const { core, 'wire-features': wire = [] } = meta.metadata?.hexagonal ?? {}
if (!Array.isArray(core) || core.length === 0) {
  fail(1, `no core declared — the check would pass having checked nothing; ${declare}`)
}
const unknown = core.filter((n) => !members.has(n))
if (unknown.length) {
  fail(1, `core names ${unknown.join(', ')}, not a workspace member (members: ${[...members.keys()].join(', ')})`)
}
if (!Array.isArray(wire) || !wire.every((f) => typeof f === 'string')) {
  fail(1, 'wire-features must be a list of feature names')
}
// A misspelt wire feature would be switched ON, and its red would blame the crate.
const stray = wire.filter((f) => !core.some((n) => Object.hasOwn(members.get(n).features, f)))
if (stray.length) fail(1, `wire-features names ${stray.join(', ')}, a feature of no core member`)

const violations = []
// A feature that includes a wire feature — `default`, an umbrella `full` — would turn
// it back on, so it is off too. Only plain names include features: `dep:x` and
// `x/feat` entries name dependencies.
const reachesWire = (table, f, seen = new Set()) => {
  if (wire.includes(f)) return true
  if (seen.has(f)) return false
  seen.add(f)
  return (table[f] ?? []).some((e) => !/[:/]/.test(e) && reachesWire(table, e, seen))
}

for (const name of core) {
  const table = members.get(name).features
  const features = Object.keys(table).filter((f) => !reachesWire(table, f))
  // A dependency only a switched-off feature names is never walked: a default build
  // could pull `sqlx` in under a green. Refused, not guessed.
  // `x/feat` turns x on, so it covers `dep:x`; the weak `x?/feat` does not. A feature
  // forwarded to a dev-dependency reaches no walked edge.
  const named = [...features, ...wire].flatMap((f) => table[f] ?? [])
  const covered = new Set([...named, ...named.filter((e) => /^[^:?]+\//.test(e)).map((e) => `dep:${e.split('/')[0]}`)])
  const walked = new Set(members.get(name).dependencies.filter((d) => d.kind !== 'dev').map((d) => d.rename ?? d.name))
  const production = (e) => e.startsWith('dep:') || walked.has(e.split(/[?/]/)[0])
  for (const f of Object.keys(table)) {
    if (features.includes(f) || wire.includes(f)) continue
    const hidden = table[f].filter((e) => /[:/]/.test(e) && !covered.has(e) && production(e))
    if (hidden.length) {
      fail(1, `${name} feature \`${f}\` turns on a wire feature and also ${hidden.join(', ')}, which no other feature names, so nothing checks it. Move it to the wire feature if it belongs there, or to a feature of its own that \`${f}\` includes.`)
    }
  }
  const tree = cargo([
    'tree', '-p', name, '-e', 'normal,build', '--target', 'all', '--no-default-features',
    '--prefix', 'depth', '--format', '{p}',
    ...(features.length ? ['--features', features.join(',')] : []),
  ])
  // `<depth><name> v<version> …`: the path to a line is the last name seen at each
  // shallower depth. Below a violation, nothing more is reported.
  const path = []
  const seen = new Set()
  let skipBelow = Infinity
  for (const line of tree.split('\n')) {
    const m = /^(\d+)(\S+) v/.exec(line)
    if (!m) continue
    const depth = Number(m[1])
    const dep = m[2]
    path.length = depth
    path.push(dep)
    if (depth > skipBelow) continue
    skipBelow = Infinity
    if (depth === 0) continue
    const why = FORBIDDEN.has(dep) ? 'an infrastructure crate'
      : members.has(dep) && !core.includes(dep) ? 'a non-core workspace member (an adapter)'
      : null
    if (!why) continue
    skipBelow = depth
    if (seen.has(dep)) continue
    seen.add(dep)
    violations.push(`${name} reaches ${dep}, ${why}: ${path.join(' → ')}`)
  }
}

if (violations.length) {
  fail(1, `the core depends on what it must not (rules/hexagonal: dependencies point inward, so the domain survives a change of database, framework or transport):\n${violations.map((v) => `  - ${v}`).join('\n')}`)
}
const off = wire.length ? `, wire features ${wire.join(', ')} off` : ''
console.log(`rust-arch: core ${core.join(', ')} — no infrastructure crate, no adapter member${off}`)
