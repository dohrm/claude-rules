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

// Every forbidden edge of a member's tree with exactly `features` on, each with a
// shortest path to it. Nothing below a forbidden crate is followed.
const forbiddenEdges = (name, features) => {
  const tree = cargo([
    'tree', '-p', name, '-e', 'normal,build', '--target', 'all', '--no-default-features',
    '--prefix', 'depth', '--format', '{p}',
    ...(features.length ? ['--features', features.join(',')] : []),
  ])
  // `<depth><name> v<version> (<source>) (*)`. The whole identity is the key: a graph can
  // hold two versions of one crate. Cargo prints a shared subtree once and marks the
  // other places `(*)`, so the graph is rebuilt before it is walked.
  const nameOf = (pkg) => pkg.split(' v')[0]
  const graph = new Map()
  const at = []
  for (const line of tree.split('\n')) {
    const m = /^(\d+)(\S+ v.*?)(?: \(\*\))?$/.exec(line.trimEnd())
    if (!m) continue
    const depth = Number(m[1])
    at.length = depth
    if (depth) graph.set(at[depth - 1], (graph.get(at[depth - 1]) ?? new Set()).add(m[2]))
    at.push(m[2])
  }
  const edges = new Map()
  const queue = [[at[0]]]
  const seen = new Set()
  for (const path of queue) {
    const parent = path.at(-1)
    for (const pkg of graph.get(parent) ?? []) {
      const dep = nameOf(pkg)
      const why = FORBIDDEN.has(dep) ? 'an infrastructure crate'
        : members.has(dep) && !core.includes(dep) ? 'a non-core workspace member (an adapter)'
        : null
      if (why) edges.set(`${parent} → ${pkg}`, { dep, why, path: [...path, pkg].map(nameOf).join(' → ') })
      else if (!seen.has(pkg)) {
        seen.add(pkg)
        queue.push([...path, pkg])
      }
    }
  }
  return edges
}

for (const name of core) {
  const table = members.get(name).features
  const all = Object.keys(table)
  const checked = forbiddenEdges(name, all.filter((f) => !reachesWire(table, f)))
  const found = [...checked.values()]
  // A feature that includes a wire one (`full = ["openapi", "dep:sqlx"]`) is off with
  // it, so the tree above misses what it adds. With everything on it shows, and what
  // the wire features alone bring in stays allowed.
  const wireOn = wire.filter((f) => all.includes(f))
  if (wireOn.length) {
    const allowed = forbiddenEdges(name, wireOn)
    for (const [edge, hit] of forbiddenEdges(name, all)) {
      if (checked.has(edge) || allowed.has(edge)) continue
      found.push({ ...hit, path: `${hit.path} (only when a wire feature and another one are both on)` })
    }
  }
  const seen = new Set()
  for (const { dep, why, path } of found) {
    if (seen.has(dep)) continue
    seen.add(dep)
    violations.push(`${name} reaches ${dep}, ${why}: ${path}`)
  }
}

if (violations.length) {
  fail(1, `the core depends on what it must not (rules/hexagonal: dependencies point inward, so the domain survives a change of database, framework or transport):\n${violations.map((v) => `  - ${v}`).join('\n')}`)
}
const off = wire.length ? `, wire features ${wire.join(', ')} off` : ''
console.log(`rust-arch: core ${core.join(', ')} — no infrastructure crate, no adapter member${off}`)
