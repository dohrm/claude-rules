# TypeScript Tauri (React webview) gates — a just LIBRARY:
#
#     import '.dev/kit/ts-tauri/ts-tauri.just'
#
# Same React overlay as ts-web (hooks + jsx-a11y + DOM). Zustand / invoke
# stay prose. The Rust side is `just rust-check`, not this recipe.
# Copy eslint.react.js → eslint.config.js and tsconfig.webview.json →
# tsconfig.json. Map: README.md.

ts_tauri_dir := "."   # overridden from the root justfile (managed block)

# Runs a tool from node_modules, here or in a parent (hoisted workspace), and fails when
# it is absent. Not `npm exec`: it falls back to a global install, its cache or the
# registry, where `depcruise` is a placeholder that exits 0.
ts_tauri_local := '''sh -c 'd=$PWD; while :; do b="$d/node_modules/.bin/$0"; [ -x "$b" ] && exec "$b" "$@"; [ "$d" = "$(dirname "$d")" ] && break; d=$(dirname "$d"); done; echo "$0: not in node_modules, here or above — install the devDependencies (npm ci)" >&2; exit 1' '''

ts-tauri-lint:
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} eslint .
ts-tauri-check: ts-tauri-lint
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} tsc --noEmit
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} vitest run

ts-tauri-mutate:
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} stryker run --incremental
