# Daybreak

**A passing test suite can miss a regression. A rollback can erase the feature you needed.** Daybreak compares two versions of a JavaScript policy, checks the intended behavior, and produces a narrow repair with a failing test for each mistake it can prove.

![A sunrise over the lake](src/dawn.svg)

[Morning report](docs/index.html) · [Repair patch](docs/repair.patch) · [Short recovery log](runs/release-example.jsonl) · [Demo and submission guide](docs/submission.md)

## See the difference in under a minute

Use Node.js 24, Git, npm and Bash. Run these commands from the project root.

```sh
npm ci --ignore-scripts
npm run demo
npm run proof
npm run crash
```

Open `runs/rollout/morning.html` in a browser. The report includes an expandable input table, the patch, and the log. No server or provider key is needed. For the saved report, download [docs/index.html](docs/index.html) and open it locally.

The [sample release](examples/rollout/shift.mjs) adds retries for HTTP 408 to Daybreak's own [worker policy](policy/shift.mjs). It also permits a fifth paid call on a four-call budget and retries code 600. The original suite misses both. The [release intent](examples/rollout/intent.json) independently defines the three expected outcomes.

| Version | Original tests | New checks | Result |
| --- | --- | --- | --- |
| Proposed | 3/3 | 1/3 | Exceeds the budget and retries 600 |
| Full rollback | 3/3 | 2/3 | Loses the 408 retry |
| Two operator edits | 3/3 | 3/3 | Meets all 34 input expectations |

This is a reproducible sample, with no claim of a production incident or money saved. The counts come from executing each version. The proof script blocks the candidate, applies the exported patch in a temporary directory, runs the resulting tests and rechecks the repaired module. It leaves source files untouched.

**Build status.** OpenAI Codex built the prototype. The local workflow uses deterministic search. The Omega, Tirion and SonarQube Cloud paths have been exercised with test doubles at their service boundaries. The live services were unavailable here. Tirion was not the primary build tool. The supplied logs are short local runs and do not establish hackathon eligibility.

## Review your own change

Use trusted, self-contained .mjs files with pure, synchronous named function declarations. The accepted folder contains a module, one flat node:test file with strict assertions, and a [daybreak.json](policy/daybreak.json) naming both. For each function supply a written rule and one array of safe integers per positional argument. Outputs must be Boolean or safe integers. Use at most eight arguments, 4,096 combinations per function and 8,192 review inputs across the module.

Keep local inputs under the project root. Use relative paths with forward slashes for the local target directory, candidate (`.mjs`) and intent (`.json`). Daybreak rejects parent traversal and symbolic links in these paths. Audit logs must be `.jsonl` files under `runs/`. A Git review can still use a separate trusted checkout via `--repo`.

Write a separate, trusted intent file. Each entry in `checks` gives a function name, argument list, expected result and reason. Put functions whose existing behavior must remain stable in `preserve`. Explicit checks override preservation, including checks of inputs outside the original grid. Unclassified differences block export.

```sh
npm start -- --target policy --candidate examples/rollout/shift.mjs \
  --intent examples/rollout/intent.json --run inspection --enforce
```

A real Git review reads the module and original tests from the base commit and just the module from the proposed commit. This prevents the proposed revision from silently dropping the original tests. The intent file comes from disk. Inspect it separately. The comparison ignores uncommitted edits and never checks out code.

```sh
npm start -- --repo /path/to/repo --target policy --base main --head feature \
  --intent approved-intent.json --run pr42 --enforce
```

The target is repository-relative. Both refs must be available locally. Run the rest of your project's CI as usual. This tool covers a single module and its declared input space.

| Exit | Meaning |
| --- | --- |
| 0 | Review completed. Without `--enforce`, this includes a patch ready for review |
| 1 | Configuration, baseline or execution error |
| 2 | Review held due to uncertainty, incomplete proof or a non-green live gate |
| 3 | Enforcement blocked the current proposal even though a repair is available |

Read `runs/<name>/morning.html` before applying `runs/<name>/repair.patch`. From a checkout of the candidate, use `git apply --check --directory=policy runs/pr42/repair.patch` and review the diff before applying. Substitute the actual module directory and patch path. Daybreak never commits, pushes, opens a PR or merges. Require fresh CI and SonarQube analysis on the patched commit.

## Watch a trusted branch

Add `--hours 6 --interval 120` to the Git command to poll every two minutes. Base content stays pinned for that process. Use a commit ID for the base if its branch may move across restarts. Daybreak only reads local Git refs. Your existing workflow must bring new commits to the local repository. Very short-lived tips can be missed between polls.

Each distinct tip gets a separate journal, report and patch decision under `runs/<name>/<commit>/`. A summary links all reviews. Repeated polls of an unchanged tip skip the agent calls. A quiet branch produces a quiet log. An elapsed timer alone cannot prove six hours of agent work.

### Recovery and auditing

```sh
npm run crash
npm run audit -- runs/release-example.jsonl
```

The crash command waits for the retry-policy trial, sends SIGKILL to its own child and restarts the identical command. It checks that the input comparison and completed budget repair were saved once. For a manual test, interrupt a fresh command while it runs and repeat it with the same name and inputs.

SQLite commits each stage and holds one writer lock. Restart rebuilds the JSONL export, checks a fingerprint of the inputs and reuses committed work. A provider call interrupted before commit can repeat and incur charges. An error stops the affected run. Rerun the command after resolving it. Use a new name after editing inputs or for a fresh evaluation. The audit command checks consistency and identifies resume boundaries. It cannot attest to human absence or clock accuracy.

## Live agent workflow

Only use trusted code you have permission to share. Live providers see relevant function source, inputs, expected outputs and quality context. Model usage can incur charges. Child test processes use temporary files, restricted Node permissions, a minimal environment and timeouts. They cannot safely contain hostile code.

1. Install [Tirion](https://www.tirioncode.com/docs/), configure a provider and verify its [headless mode](https://www.tirioncode.com/docs/automation/).
2. After `npm ci`, install the optional runtime with `npm install --no-save @future-agi/omega-core`. Repeat after a clean install. Set `OMEGA_MODEL` and the provider credential described in the [Omega guide](https://github.com/future-agi/omega).
3. Set `SONAR_PROJECT_KEY`, plus `SONAR_TOKEN` if required. The reader defaults to EU. Set `SONAR_REGION=us` for the US instance. Keep credentials outside source control.
4. Run `npm run review -- --live --run pilot --limit 2` on the sample. Verify the log and provider activity before starting a scheduled run.
5. For a review of a trusted local branch, add `--live` to the Git command. The shortcut `npm run live -- --intent approved-intent.json` watches HEAD against main in the current repo for six hours. The default limit of 16 reserves distinct function cases across the watch. It does not cap tokens, retries or provider bills.

### Who does what

- The lab runs the original tests on both versions, then compares inputs against the approved release rules. With no violations it skips model calls.
- **Triage** runs through Omega's `runAgent`. It receives the affected function, contract differences and main branch SonarQube feedback. It can veto the repair or send guidance to Tirion.
- **Tirion** proposes a single operator edit in headless ask mode. The parser permits only the identifier and expressions of a precomputed edit. No model-generated program is executed. The lab generates test assertions from the trusted expectations.
- The lab checks that the proposal fails the new assertions and the edited function passes. **Reviewer** runs independently on Omega to inspect the change and evidence. It can withhold approval. The local workflow instead searches for a unique matching edit.
- The lab checks all edits together, compares the rollback, and repeats the repaired input grid. One veto or unresolved function blocks the entire patch. A live export also requires a passing main gate. That gate describes main, not the proposed patch. Daybreak owns the SQLite checkpoints and polling.

The GitHub workflow generates LCOV, runs both recovery and patch exercises, and supports [SonarQube Cloud CI analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/test-coverage/javascript-typescript-test-coverage). Import your project, select CI analysis, set repository variables `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY` and secret `SONAR_TOKEN`. The included scanner configuration targets EU. Require the actual quality check on main through branch rules. Unconfigured projects and fork PRs skip the scan. A skipped scan is no gate evidence.

## Other commands

- `npm run mutations` runs the earlier mutation-testing lab. Its [report](docs/mutations.html) describes hypothetical operator changes. Its observed expectations need manual review.
- `npm test` runs the automated suite. `npm run coverage` also emits `coverage/lcov.info`.
- `npm start -- --help` lists command options.

Review exported logs and reports for sensitive source, model responses and session IDs before sharing. Never publish the SQLite data. [MIT license](LICENSE)
