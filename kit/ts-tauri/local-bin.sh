#!/bin/sh
# local-bin.sh <repo root> <package dir> <tool> [args…] — runs a tool from the package.
#
# The tool comes from node_modules, in the package or a parent up to the repository root
# (hoisted workspace); absent, the gate fails. Not `npm exec`: it falls back to a global
# install, its cache or the registry, where `depcruise` is a placeholder that exits 0.
# Nothing outside the repository runs: an unrelated install proves nothing.
# The same file ships in every ts* kit, since each installs alone.
set -eu
unset CDPATH # it would let `cd api` land in another project

root=$(cd -- "$1" && pwd -P)
cd -- "$root"
cd -- "$2"
tool=$3
shift 3

package=$(pwd -P)
case "$package/" in
"${root%/}"/*) ;;
*)
    echo "$tool: $package is outside the repository $root" >&2
    exit 1
    ;;
esac

dir=$package
while :; do
    bin="${dir%/}/node_modules/.bin/$tool"
    if [ -x "$bin" ]; then exec "$bin" "$@"; fi
    if [ "$dir" = "$root" ]; then break; fi
    dir=$(dirname "$dir")
done
echo "$tool: not in node_modules, from $package up to $root — install the devDependencies (npm ci)" >&2
exit 1
