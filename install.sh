#!/bin/sh
set -eu
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
case "${1:-}" in
  --local) target=${2:-.}/.opencode ;;
  --global) target=${XDG_CONFIG_HOME:-$HOME/.config}/opencode ;;
  --kit) target=$src/dist/schrottplatz/config ;;
  *) echo "Usage: $0 --local [project] | --global | --kit" >&2; exit 2 ;;
esac

copy() {
  for file in agents/*.md commands/*.md skills/*/SKILL.md plugin/index.ts; do
    dest=$target/$file
    if [ "$file" = plugin/index.ts ]; then dest=$target/plugins/schrottplatz/index.ts; fi
    if [ -L "$dest" ] || { [ "$mode" != --kit ] && [ -e "$dest" ] && ! cmp -s "$file" "$dest"; }; then
      echo "Conflict at $dest; move or review it before installing." >&2
      exit 1
    fi
    if [ "$1" = install ] && { [ "$mode" = --kit ] || [ ! -e "$dest" ]; }; then
      mkdir -p "$(dirname "$dest")"
      cp "$file" "$dest"
    fi
  done
}
mode=$1
case "$target" in /*) ;; *) target=$PWD/$target ;; esac
cd "$src"
copy check
copy install
if [ "$1" = --kit ]; then
  cp kit/schrottplatz.* "$target/.."
fi
echo "Schrottplatz installed in $target"
