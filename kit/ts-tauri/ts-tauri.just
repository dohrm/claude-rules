# TypeScript Tauri (React webview) gates — a just LIBRARY:
#
#     import '.dev/kit/ts-tauri/ts-tauri.just'
#
# Same React overlay as ts-web (hooks + jsx-a11y + DOM). Zustand / invoke
# stay prose. The Rust side is `just rust-check`, not this recipe.
# Copy eslint.react.js → eslint.config.js and tsconfig.webview.json →
# tsconfig.json. Map: README.md.

ts_tauri_dir := "."   # overridden from the root justfile (managed block)

# Runs a tool from the package's node_modules, or fails: local-bin.sh says why not `npm exec`.
ts_tauri_local := "sh " + quote(source_directory() / "local-bin.sh") + " " + quote(justfile_directory()) + " " + quote(ts_tauri_dir)

ts-tauri-lint:
    {{ts_tauri_local}} eslint .
ts-tauri-check: ts-tauri-lint
    {{ts_tauri_local}} tsc --noEmit
    {{ts_tauri_local}} vitest run

ts-tauri-mutate:
    {{ts_tauri_local}} stryker run --incremental
