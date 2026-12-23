#!/usr/bin/env bash
# Exercise the actual CLI, patch and release check without modifying the example.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
run="proof-$(date +%s)-$$"
cp policy/shift.test.mjs examples/rollout/shift.mjs "$work/"
review=(node src/cli.mjs --intent examples/rollout/intent.json --candidate "$work/shift.mjs" --enforce)
status=0
"${review[@]}" --run "$run" || status=$?
if test "$status" != 3; then
  echo "Expected release to be blocked with code 3, got $status" >&2
  exit 1
fi
patch="$PWD/runs/$run/repair.patch"
(
  cd "$work"
  git apply --check "$patch"
  git apply "$patch"
  node --test --test-isolation=none shift.test.mjs daybreak.test.mjs
)
"${review[@]}" --run "$run-fixed"
echo "Verified that the candidate was blocked and the applied repair passed."
