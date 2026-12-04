---
name: docs-check
description: Bring this repository's docs back in line with its code. Use after changing source, an option, a script or a package that a README, a docs/ page or a skill describes; before a release; and when asked to scan, review or fix the docs for drift, inconsistency or stale claims.
metadata:
  internal: true
---

# Hold the docs to the code

The docs come from the code. Where a doc and the code disagree, change the doc, even when the code
looks like a mistake: name that place in the report, and the person decides about the code. Never
change code, a test or a comment in code.

Run every command from the repository root.

## 1. Run the check

```bash
node scripts/docs.mjs
```

- It prints nothing: go to step 2.
- It prints lines: each names a file and what the code has instead. Make that file say what the
  code has, then run the check again.
- A line names a file that is code (`.mjs`, `.ts`, `.json`), or says to bring a script up to date:
  leave that file, and name the line in the report as code that looks like a mistake.

Go to step 2 once it prints nothing but such lines.

## 2. List what changed

- Asked to scan docs, all or some, not to check a change: follow [scan.md](scan.md) in place of
  steps 2 to 5.
- The person named a commit to check from, as in "my last commit": give it.

```bash
node scripts/docs.mjs --changed HEAD~1
```

- Otherwise run it bare, for what changed since the branch left `origin/main`, the work not yet
  committed included:

```bash
node scripts/docs.mjs --changed
```

It prints each source that changed, then the command that shows its change, then the docs that
describe it. If it prints `No doc's sources changed since <commit>.`, stop and say so, the commit
included.

## 3. Go through the sources it printed, one at a time

First run the command printed under the source. Write one line for each thing in it that a person
using the package could notice: a default, a name, an option, a message, a number, an order, a
file written.

```text
<source>:<line> was <before>, is <now>
```

A rename inside the code, a comment or a moved function is no such thing. A source with no line
written: go on to the next source.

Only then read each doc printed under that source, whole, one after another. For each line you
wrote, look for every sentence that speaks of it, in whatever words: a doc may write `10` as
"ten seconds". Write each one down as a finding:

```text
<doc>:<line> says <what it says> | <source>:<line> does <what the code does now>
```

Where the change added something and the doc says nothing of it, the finding is
`<doc> says nothing of <it> | <source>:<line>`. After each doc write `<doc>: <number> findings`,
so that no doc printed is passed over.

## 4. Check each finding again

Open the source at the line the finding cites, and read the function around it.

- The code does what the doc says after all: drop the finding.
- Otherwise: keep it.

A scan here lost 4 of 15 findings at this step, so it is never skipped.

## 5. Change the docs

Read *A doc is short, and true to the code* in `design/build.md`, then change each doc a kept
finding names. Then look for copies of each claim, once per finding:

```bash
git grep -n -i "<a phrase of the claim>" -- '*.md'
```

- A copy under `design/`: leave it and name it in the report, since there the design may be what
  is right.
- A copy anywhere else: change it too.

Then run the check of step 1 again.

## 6. Report

In this order: each doc changed, with its finding; copies under `design/` left as they are; code
that looks like a mistake, by file and line; findings dropped at step 4; docs listed for
reading that were not read whole.
