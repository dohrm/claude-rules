# Go gates — a just LIBRARY, imported by the repo's root justfile:
#
#     import '.dev/kit/go/go.just'
#
# `claude-rules init` writes that line for you, and `claude-rules update` refreshes
# THIS file — so a fix here reaches a repo that installed months ago. Do not edit it:
# override instead. A recipe or variable in the root justfile wins over an imported
# one, which is what the `set allow-duplicate-*` lines at the top of that file buy.
#
# Recipes run with the working directory of the ROOT justfile, never of this file, so
# every path below is repo-relative.

go_dir := "."      # overridden from the root justfile (managed block)

# The trunk `*-check` compares the lock against. kit/common/gate.just defines the same
# default; allow-duplicate-variables on the root justfile lets either win. Defined here
# so this file parses without common.
base := "origin/main"

# Config golangci-lint reads — COPY golangci.base.yml → {{go_dir}}/.golangci.yml,
# the installer never merges it. Needs golangci-lint v2 (v1 will not parse the
# shipped file). See README.md.
#
# errcheck is the unhandled-error gate. gofmt lives under formatters in the
# v2 config and still runs as part of `golangci-lint run`.
go-lint:
    cd {{go_dir}} && golangci-lint run ./...
go-check: go-lint && (_audit-gate go_dir "go.sum" go_audit)
    cd {{go_dir}} && go test -race ./...
    cd {{go_dir}} && go build ./...

# The hexagonal dependency rule, opt-in: add `go-arch` to your `check` recipe. The
# `hexagonal-core` depguard rule in {{go_dir}}/.golangci.yml is the declaration —
# which files are core, which imports they may not make — so the recipe fails when
# that rule is absent or its module path is still the placeholder: a green over no
# rule checked nothing. The forbidden list and its why are in golangci.base.yml.
# The absolute path keeps an inherited CDPATH from checking another project.
go-arch:
    @cd {{quote(justfile_directory() / go_dir)}} && grep -Eq '^[[:space:]]*hexagonal-core:' .golangci.yml || { echo "go-arch: no hexagonal-core depguard rule in {{go_dir}}/.golangci.yml. Copy it from .dev/kit/go/golangci.base.yml (linters.settings.depguard.rules) and point its files at your core packages (rules/hexagonal/go.md)." >&2; exit 1; }
    @cd {{quote(justfile_directory() / go_dir)}} && ! grep -q 'example.com/yourmodule' .golangci.yml || { echo "go-arch: the hexagonal-core rule in {{go_dir}}/.golangci.yml still denies example.com/yourmodule/internal/infra. Replace example.com/yourmodule with the module path in go.mod, or the core may import its adapters unseen." >&2; exit 1; }
    cd {{quote(justfile_directory() / go_dir)}} && golangci-lint run --enable-only depguard ./...

# Time-dependent: its verdict moves with the advisory database, not with the diff.
# Override `go_audit`, never the recipe: `go-check` runs the same command when go.sum
# changed. A standard-library finding is fixed by the Go toolchain version (runner
# image, setup action), not by go.mod.
go_audit := "govulncheck ./..."
go-audit:
    cd {{go_dir}} && {{go_audit}}

# The audit leaves the gate unless the diff touches the lock. An advisory database
# moves on its own schedule, not with the diff: an audit inside `*-check` turns a
# docs-only PR red the day a CVE is published (rules/cicd/pipeline.md). So `*-check`
# runs the audit only when the lock changed since the merge base of `base` and HEAD
# (the working tree and an untracked lock included; a branch merely behind a lock bump
# on `base` changed nothing), or when that cannot be known: `base` empty or
# unresolvable, or no merge base (a shallow clone). Not knowing is not a reason to
# skip. It prints `audit: …` (skipped, changed, unresolvable, empty base, no merge
# base) before running or skipping it.
# `*-audit` runs the tool unconditionally — the scheduled job (kit/cicd) calls it
# daily on the default branch.
# This recipe is identical in go.just, python.just and rust.just; the
# allow-duplicate-recipes header keeps one.
_audit-gate dir lock cmd:
    @if [ -z {{quote(base)}} ]; then \
        echo 'audit: base is empty (in CI: kit/common missing, or ci-base failed to fetch)'; \
    elif ! git rev-parse --verify --quiet {{quote(base)}} >/dev/null 2>&1; then \
        echo {{quote("audit: " + base + " unresolvable")}}; \
    elif ! fork="$(git merge-base {{quote(base)}} HEAD 2>/dev/null)"; then \
        echo {{quote("audit: no merge base with " + base + " (a shallow clone?)")}}; \
    elif git diff --quiet "$fork" -- {{quote(dir / lock)}} \
        && [ -z "$(git ls-files --others --exclude-standard -- {{quote(dir / lock)}})" ]; then \
        echo {{quote("audit: skipped — " + dir / lock + " unchanged since its merge base with " + base)}}; exit 0; \
    else \
        echo {{quote("audit: " + dir / lock + " changed")}}; \
    fi; \
    cd {{quote(dir)}} && {{cmd}}

# Go has no production-grade mutation tool, so this is the weaker signal: run
# the suite with coverage and read which statements in the code you just touched
# are still at 0%. The numeric ratchet against .coverage-baseline stays in CI
# (kit/go/coverage-ci.yaml) — here you want the map, not the verdict.
go-cover:
    cd {{go_dir}} && go test -race -count=1 -covermode=atomic -coverprofile=coverage.out ./...
    cd {{go_dir}} && go tool cover -func=coverage.out
