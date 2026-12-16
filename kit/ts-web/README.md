# kit/ts-web — the TypeScript web (React) chain

This is a **jalon** derivative of `kit/ts`. Same commands (eslint · tsc ·
vitest), plus `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y`,
and a tsconfig that has the DOM lib + `jsx`. The installer copies this
directory to `.dev/kit/ts-web/` and **never merges** the configs.

`claude-rules init` writes `import '.dev/kit/ts-web/ts-web.just'` and
derives `ts_web_dir` from the lock. Pair with profiles `react` and
`portal-flat` + `portal-http`. Never with `ts-tauri` / `tauri`.

## The chain

| Recipe | Tier | When | What it runs |
|---|---|---|---|
| `just ts-web-lint` | 1 | pre-commit | `eslint .` (floor + react-hooks + jsx-a11y + eslint-comments) |
| `just ts-web-check` | 2 | pre-push, `just check` | ts-web-lint · `tsc --noEmit` · `vitest run` |
| `just ts-web-arch` | 2 | opt-in: add it to `check` | `depcruise src` with the shipped `dependency-cruiser.cjs`: no cross-feature import, `ui/` and `core/` import no feature or page, the generated client only from `features/*/api/` |
| `just ts-web-mutate` | 3 | coherent block, never a hook | `stryker run --incremental` |

`ts-web-arch` is the dependency rule of `rules/portal-flat/principle.md`. The module
map is the declaration: `src/{ui,layouts,core,features,pages}` under `ts_web_dir`, so
the recipe **fails when neither `src/features` nor `src/ui` exists** — a check that
found no map would pass having checked nothing. It reads `dependency-cruiser.cjs`
**in place** from `.dev/kit/ts-web/`; do not copy it. Type-only imports count, so a
component takes a generated type from its feature's `api/`, which re-exports it. The
`@/` alias resolves through `tsconfig.json` `compilerOptions.paths`; a local import
that resolves nowhere fails rather than escaping every rule. dependency-cruiser 18
needs Node.js 22, 24 or >= 26.

## Requirements

Same as `kit/ts` (Node.js >= 18 + npm) — see its Requirements section.

## Configs — copy once, then they are yours

| File | Destination | Read by |
|---|---|---|
| `eslint.react.js` | `<ts_web_dir>/eslint.config.js` | eslint |
| `tsconfig.web.json` | `<ts_web_dir>/tsconfig.json` | tsc |
| `lefthook.snippet.yml` | merge into root `lefthook.yml` | lefthook |
| `dependency-cruiser.cjs` | **not copied**: `ts-web-arch` reads it in place | dependency-cruiser |

```bash
# eslint 9: eslint-plugin-jsx-a11y 6.10 refuses eslint 10 (peer range). Lift it with jsx-a11y.
npm i -D eslint@9 @eslint/js@9 typescript typescript-eslint globals vitest
npm i -D eslint-plugin-react-hooks@7 eslint-plugin-jsx-a11y@6 @eslint-community/eslint-plugin-eslint-comments@4
npm i react
# ts-web-arch only (opt-in)
npm i -D dependency-cruiser@18
```

## What this chain cannot see

kebab-case / barrels (`rules/ts/code-style.md`); derive-don't-sync, no
raw `fetch`+`useEffect`, RTL query-by-role (`rules/react/quality-gates.md`);
TanStack Query / OpenAPI layout (`rules/portal-http/`). Do not invent an
eslint pass to "translate" them.
