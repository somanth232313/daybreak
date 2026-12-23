# Daybreak · Night Shift worksheet

[Form](https://www.wemakedevs.org/hackathons/nightshift/submit) · [Rules](https://www.wemakedevs.org/hackathons/nightshift/rules) · [Schedule](https://www.wemakedevs.org/hackathons/nightshift/schedule) · [FAQ and judging](https://www.wemakedevs.org/hackathons/nightshift)

## Eligibility

The published deadline is December 23, 2026 at 11:59 PM IST. A new six-hour run started after 5:59 PM IST cannot finish in time. The FAQ requires Tirion as the primary coding tool. Codex built this prototype. Running Tirion later as a worker cannot establish primary authorship. Verify any exceptions with the organizers before submitting. No listed integration tier has been demonstrated live.

## Project title

Daybreak — Catch regressions that pass CI

## Project description

A worker should retry timeouts. A worker with a four-call budget should stop after four calls. Can you ship the first change without breaking the second?

Daybreak compares a proposed JavaScript policy with an accepted revision and the team's written expectations. It can watch a local Git branch and review each new tip it sees. Its morning report compares the proposal, a full rollback and a narrow repair on the same tests. If a behavior change is unexplained, it withholds the patch.

The local example starts with three passing tests. New checks expose a budget overrun and a retry outside the approved range. The proposed code passes four of six tests. A full rollback passes five because it loses the new timeout behavior. Two operator edits pass all six and match all 34 checked inputs. A forced stop during the retry review proved the completed budget repair survived restart.

The live workflow is designed for an Omega triage agent to read SonarQube results and route a case to Tirion. Tirion proposes a bounded source edit. A second Omega agent reviews replay evidence. SQLite checkpoints track completed work. A failed or unavailable main gate blocks live patch export. Actual provider runs and branch protection still need verification.

## Recording plan · 2 minutes 45 seconds

| Time | Evidence to capture |
| --- | --- |
| 0–15 s | Show the three green tests and the four-call budget. Ask whether the fifth paid call can sneak through. |
| 15–40 s | Show genuine Tirion build history, a substantive code change and its checks. |
| 40–75 s | Follow an actual live case from Triage to Tirion and Reviewer. Show the proposed expression and failing test. |
| 75–110 s | In a separate run, stop the process during a review, restart and show the persisted first result. |
| 110–135 s | Open the repo's real unattended log and the verified SonarQube Cloud gate on main. |
| 135–165 s | Expand the report table. Show the one requested change a rollback loses. Inspect the repair patch and approval boundary. |

Use the local example only as a labeled walkthrough. The live recording and long run must be genuine. Remove credentials and session details before sharing.

## Form checklist

| Field | Current status |
| --- | --- |
| Demo video | Needs a public or unlisted YouTube or Loom link under three minutes |
| GitHub | Local source, README, CI and MIT license ready. Needs publication and real history |
| SonarQube Cloud | Needs a verified project link and passing event gate on main |
| Run log | Short local example only. Needs a reviewed public log under runs/ with six consecutive unattended hours in the event window |
| Integration tier | No tier verified. The highest tier requires actual Tirion changes and enforced SonarQube gates before merge |
| Best Morning Report | Open index.html in this directory. Publish the report of the qualifying live run if available |
| Feedback | Use firsthand experience of each tool. Record the task, success or failure, and one reproducible improvement |

## Optional social copy

**X**

For Night Shift I built Daybreak. In a sample worker update, all 3 tests passed. New checks exposed two regressions. Reverting lost the feature. Two edits kept it and passed 6/6. @SonarSource @FutureAGI_ @WeMakeDevs

**LinkedIn**

Three green tests. One extra paid call.

I built Daybreak for Night Shift to find regressions that slip through a passing test suite. In a sample rollout, the worker gained timeout retries and quietly exceeded its call budget.

The morning report showed why reverting was the wrong move. The proposal passed four of six tests, the rollback passed five, and the repair passed all six. I also killed the process during review and verified that it kept its first repair after restart.

Thanks to Sonar, Future AGI and WeMakeDevs for the challenge.
