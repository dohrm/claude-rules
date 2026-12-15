// A rule whose statement a recipe enforces says so on its own line, under that
// statement: Check: `just <recipe>`. The line is a claim that the gate exists, so
// a recipe renamed or dropped from the kit leaves a rule pointing at nothing —
// the lie #129 removed. This suite fails on that, and on a line that only looks
// like the convention, which no reader and no tool could follow.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { REPO, walk, withTmpRepo } from './helpers.mjs'

const CHECK_LINE = /^Check: `just ([a-z0-9][a-z0-9_-]*)`$/
// A just recipe header starts at column 0: `[@]name [params]:`, never `name :=`.
const RECIPE = /^@?([A-Za-z_][A-Za-z0-9_-]*)(?:\s[^:]*)?:(?!=)/

function recipesIn(kitDir) {
  const names = new Set()
  for (const file of walk(kitDir).filter(f => f.endsWith('.just'))) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = RECIPE.exec(line)
      if (m) names.add(m[1])
    }
  }
  return names
}

// Every problem as `<file>:<line>: <why>`, relative to `root`.
function checkLineProblems(root, rulesDir, kitDir) {
  const recipes = recipesIn(kitDir)
  const problems = []
  for (const file of walk(rulesDir).filter(f => f.endsWith('.md'))) {
    readFileSync(file, 'utf8').split('\n').forEach((raw, i) => {
      const line = raw.trim()
      if (!line.startsWith('Check:')) return
      const where = `${relative(root, file)}:${i + 1}`
      const m = CHECK_LINE.exec(line)
      if (!m) problems.push(`${where}: malformed, expected Check: \`just <recipe>\` — got ${line}`)
      else if (!recipes.has(m[1])) problems.push(`${where}: names \`just ${m[1]}\`, which no kit/**/*.just defines`)
    })
  }
  return problems
}

function fixture(dir, rule) {
  mkdirSync(join(dir, 'rules', 'x'), { recursive: true })
  mkdirSync(join(dir, 'kit', 'x'), { recursive: true })
  writeFileSync(join(dir, 'kit', 'x', 'x.just'), 'x_dir := "."\n\nx-arch:\n    echo ok\n')
  writeFileSync(join(dir, 'rules', 'x', 'rule.md'), rule)
  return checkLineProblems(dir, join(dir, 'rules'), join(dir, 'kit'))
}

test('arch: a Check line naming an unknown recipe fails', () => {
  withTmpRepo(dir => {
    const problems = fixture(dir, '# Rule\n\nCore never imports infra.\nCheck: `just x-nope`\n')
    assert.deepEqual(problems, ['rules/x/rule.md:4: names `just x-nope`, which no kit/**/*.just defines'])
  })
})

test('arch: a malformed Check line fails', () => {
  withTmpRepo(dir => {
    const problems = fixture(dir, '# Rule\n\nCheck: just x-arch\n')
    assert.equal(problems.length, 1)
    assert.match(problems[0], /^rules\/x\/rule\.md:3: malformed/)
  })
})

test('arch: a Check line naming a kit recipe passes', () => {
  withTmpRepo(dir => {
    assert.deepEqual(fixture(dir, '# Rule\n\nCore never imports infra.\nCheck: `just x-arch`\n'), [])
  })
})

test('arch: every Check line names a recipe the kit defines', () => {
  // Non-vacuous on the recipe side even while no rule carries a Check line yet:
  // the scan must see the kit's real recipes, parameterised and dependent ones included.
  const recipes = recipesIn(join(REPO, 'kit'))
  for (const name of ['rust-check', 'rust-mutate', 'adr-check']) assert.ok(recipes.has(name), `kit recipe scan missed ${name}`)
  assert.ok(!recipes.has('rust_dir'), 'a variable is not a recipe')
  assert.deepEqual(checkLineProblems(REPO, join(REPO, 'rules'), join(REPO, 'kit')), [])
})
