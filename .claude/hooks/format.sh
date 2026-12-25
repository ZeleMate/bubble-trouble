#!/usr/bin/env bash
# PostToolUse hook: format the file Claude just edited. Never blocks (always exits 0).
set -uo pipefail

command -v jq >/dev/null 2>&1 || exit 0
file=$(jq -r '.tool_input.file_path // empty')
[ -n "$file" ] && [ -f "$file" ] || exit 0

# Only this project's files.
root=$(cd "${CLAUDE_PROJECT_DIR:-.}" && pwd -P) || exit 0
dir=$(cd "$(dirname "$file")" && pwd -P) || exit 0
case "$dir/" in
  "$root"/*) ;;
  *) exit 0 ;;
esac

case "$file" in
  *.ts|*.tsx|*.js|*.mjs|*.cjs|*.json|*.css)
    # Prettier runs the config it finds next to a file, so a downloaded folder could run its own code
    # here. This repo uses Prettier's defaults; if it ever gets a config, name it with --config.
    pnpm --dir "$root/." exec prettier --no-config --no-editorconfig --write --log-level silent "$file" >/dev/null 2>&1
    ;;
esac
exit 0
