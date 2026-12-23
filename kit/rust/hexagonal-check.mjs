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
// Known limit: a path does not say whether it belongs to the crate or to its build
// script, so a feature mix that changes a package used by both can be missed or wrongly
// reported (dohrm/paula#4).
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

// A member's dependency graph with exactly `features` on, from the lines
// `<depth><name> v<version> (<source>)|<features> (*)`. A node is a package with its
// features: resolver 2 can build one version twice, with a different subtree each time.
// Cargo prints a shared subtree once and marks the other places `(*)`, so the graph is
// rebuilt before it is walked. No color: a CI that forces it would wrap that mark.
const graphOf = (name, features, kinds = 'normal,build') => {
  const tree = cargo([
    'tree', '-p', name, '-e', kinds, '--target', 'all', '--no-default-features',
    '--prefix', 'depth', '--format', '{p}|{f}', '--color', 'never',
    ...(features.length ? ['--features', features.join(',')] : []),
  ])
  const children = new Map()
  const at = []
  for (const line of tree.split('\n')) {
    const m = /^(\d+)(\S+ v.*?)(?: \(\*\))?$/.exec(line.trimEnd())
    if (!m) continue
    const depth = Number(m[1])
    at.length = depth
    if (depth) children.set(at[depth - 1], (children.get(at[depth - 1]) ?? new Set()).add(m[2]))
    at.push(m[2])
  }
  return { root: at[0], children }
}
const nameOf = (node) => node.split(' v')[0]
// Compared between trees, so without the features, but with version and source: a graph
// can hold two versions of one crate.
const packageOf = (node) => node.slice(0, node.lastIndexOf('|'))

// Each forbidden package the root reaches, by a shortest path. Nothing below a reported
// one is followed. A path some `known` graph has whole, package by package, does not count:
// sharing only its edges would let two harmless halves hide a new path.
const walk = ({ root, children }, known = []) => {
  const hits = []
  const seen = new Set()
  // `places`: where the same path leads in each known graph.
  const queue = [{ path: [root], places: known.map((g) => new Set([g.root])) }]
  for (const { path, places: before } of queue) {
    for (const node of children.get(path.at(-1)) ?? []) {
      const places = before.map((nodes, i) => new Set([...nodes]
        .flatMap((n) => [...(known[i].children.get(n) ?? [])])
        .filter((n) => packageOf(n) === packageOf(node))))
      const dep = nameOf(node)
      const why = FORBIDDEN.has(dep) ? 'an infrastructure crate'
        : members.has(dep) && !core.includes(dep) ? 'a non-core workspace member (an adapter)'
        : null
      if (why && places.every((nodes) => nodes.size === 0)) {
        hits.push({ dep, why, path: [...path, node].map(nameOf).join(' → ') })
        continue
      }
      // A known forbidden crate may still gain another one below it.
      const state = JSON.stringify([node, places.map((nodes) => [...nodes].sort())])
      if (seen.has(state)) continue
      seen.add(state)
      queue.push({ path: [...path, node], places })
    }
  }
  return hits
}

for (const name of core) {
  const table = members.get(name).features
  const all = Object.keys(table)
  const on = all.filter((f) => !reachesWire(table, f))
  const found = walk(graphOf(name, on))
  // A feature that includes a wire one (`full = ["openapi", "dep:sqlx"]`) is off with
  // it, so the tree above misses what it adds, and so do the wire features alone. With
  // everything on it shows: a path neither of them has.
  const wireOn = wire.filter((f) => all.includes(f))
  // Normal edges alone first: resolver 2 can build a dependency for the build script with
  // features ours does not have, and that path must not stand in for ours.
  for (const kinds of wireOn.length ? ['normal', 'normal,build'] : []) {
    for (const hit of walk(graphOf(name, all, kinds), [graphOf(name, on, kinds), graphOf(name, wireOn, kinds)])) {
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
