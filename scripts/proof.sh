#!/usr/bin/env bash
# Exercise the actual CLI, patch and release check without modifying the example.
set -euo pipefail
work=$(mktemp -d .daybreak-proof.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
run="proof-$(date +%s)-$$"
cp policy/shift.test.mjs examples/rollout/shift.mjs "$work/"
review=(node src/cli.mjs --intent examples/rollout/intent.json --candidate "$work/shift.mjs" --enforce)
status=0
"${review[@]}" --run "$run" || status=$?
if [[ "$status" != 3 ]]; then
  echo "Expected release to be blocked with code 3, got $status" >&2
  exit 1
fi
patch="runs/$run/repair.patch"
git apply --check --directory="$work" "$patch"
git apply --directory="$work" "$patch"
(
  cd "$work"
  node --test --test-isolation=none shift.test.mjs daybreak.test.mjs
)
"${review[@]}" --run "$run-fixed"
echo "Verified that the candidate was blocked and the applied repair passed."
