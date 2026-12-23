# TypeScript Tauri (React webview) gates — a just LIBRARY:
#
#     import '.dev/kit/ts-tauri/ts-tauri.just'
#
# Same React overlay as ts-web (hooks + jsx-a11y + DOM). Zustand / invoke
# stay prose. The Rust side is `just rust-check`, not this recipe.
# Copy eslint.react.js → eslint.config.js and tsconfig.webview.json →
# tsconfig.json. Map: README.md.

ts_tauri_dir := "."   # overridden from the root justfile (managed block)

# Runs a tool from node_modules, in the package or a parent up to the root justfile's
# directory (hoisted workspace), and fails when it is absent. Not `npm exec`: it falls
# back to a global install, its cache or the registry, where `depcruise` is a placeholder
# that exits 0. Nor above the root: an unrelated install there proves nothing.
ts_tauri_local := '''sh -c 'r=$0; t=$1; shift; d=$PWD; while :; do b="$d/node_modules/.bin/$t"; [ -x "$b" ] && exec "$b" "$@"; [ "$d" -ef "$r" ] && break; [ "$d" = / ] && break; d=$(dirname "$d"); done; echo "$t: not in node_modules, from $PWD up to $r — install the devDependencies (npm ci)" >&2; exit 1' ''' + quote(justfile_directory())

ts-tauri-lint:
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} eslint .
ts-tauri-check: ts-tauri-lint
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} tsc --noEmit
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} vitest run

ts-tauri-mutate:
    cd {{ts_tauri_dir}} && {{ts_tauri_local}} stryker run --incremental
