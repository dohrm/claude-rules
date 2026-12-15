#!/usr/bin/env node
// `just rust-arch`: the dependency rule of rules/hexagonal — the core never depends
// on infrastructure, nor on an adapter. Usage: node hexagonal-check.mjs <rust_dir>
//
// The core is declared by the workspace, not guessed:
//
//     [workspace.metadata.hexagonal]
//     core = ["domain"]          # workspace member package names
//
// It reads `cargo metadata --all-features`, so an optional dependency counts, and
// matches resolved PACKAGE names, so `db = { package = "sqlx" }` is still sqlx. It
// walks every normal and build edge from each core member, transitively: cargo-deny's
// `wrappers` sees the direct parent only. A dev-dependency edge is skipped edge by
// edge — a core test may drive an adapter. Exit 1 on a violation or a missing
// declaration (a green that checked nothing is a lie), 2 when cargo cannot answer.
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
const r = spawnSync('cargo', ['metadata', '--format-version', '1', '--all-features'], {
  cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
})
if (r.error || r.status !== 0) fail(2, `cargo metadata failed in ${dir}:\n${r.error?.message ?? r.stderr}`)
const meta = JSON.parse(r.stdout)

const byId = new Map(meta.packages.map((p) => [p.id, p]))
const members = new Map(meta.workspace_members.map((id) => [byId.get(id).name, id]))
const declare = `declare it in ${dir}/Cargo.toml:\n\n    [workspace.metadata.hexagonal]\n    core = ["<member>"]\n`

const core = meta.metadata?.hexagonal?.core
if (!Array.isArray(core) || core.length === 0) {
  fail(1, `no core declared — the check would pass having checked nothing; ${declare}`)
}
const unknown = core.filter((n) => !members.has(n))
if (unknown.length) {
  fail(1, `core names ${unknown.join(', ')}, not a workspace member (members: ${[...members.keys()].join(', ')})`)
}
const coreIds = new Set(core.map((n) => members.get(n)))
const memberIds = new Set(members.values())

const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]))
// `dep_kinds[].kind` is null for normal, "build" or "dev"; an edge counts unless
// every kind on it is dev.
const runtimeDeps = (id) => (nodes.get(id)?.deps ?? [])
  .filter((d) => d.dep_kinds.some((k) => k.kind !== 'dev'))
  .map((d) => d.pkg)

const violations = []
for (const root of coreIds) {
  // Breadth-first, so the path reported is a shortest one.
  const via = new Map([[root, null]])
  const queue = [root]
  while (queue.length) {
    const id = queue.shift()
    for (const dep of runtimeDeps(id)) {
      if (via.has(dep)) continue
      via.set(dep, id)
      const name = byId.get(dep).name
      const why = FORBIDDEN.has(name) ? 'an infrastructure crate'
        : memberIds.has(dep) && !coreIds.has(dep) ? 'a non-core workspace member (an adapter)'
        : null
      if (why) {
        const path = []
        for (let at = dep; at; at = via.get(at)) path.unshift(byId.get(at).name)
        violations.push(`${byId.get(root).name} reaches ${name}, ${why}: ${path.join(' → ')}`)
        continue
      }
      queue.push(dep)
    }
  }
}

if (violations.length) {
  fail(1, `the core depends on what it must not (rules/hexagonal: dependencies point inward, so the domain survives a change of database, framework or transport):\n${violations.map((v) => `  - ${v}`).join('\n')}`)
}
console.log(`rust-arch: core ${core.join(', ')} — no infrastructure crate, no adapter member`)
