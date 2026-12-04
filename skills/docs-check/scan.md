# Scan docs

- The person named the docs to scan: list those, each a doc or a folder of them.

```bash
node scripts/docs.mjs --all docs/resume.md packages/verify/
```

- Otherwise list every doc:

```bash
node scripts/docs.mjs --all
```

Each line is a doc, then the sources that decide what it says. A doc ending in `/` is every doc
below it, a source ending in `/` every file below it, and `*` stands for one name.

Take the lines one at a time, and finish each before the next: all of them together are more
than can be held at once.

1. Read the doc whole. For each sentence that says what the code does (a name, a default, a
   number, an order, what happens when), open the source that decides it and find the line.
   Write a finding, in the form step 3 of [SKILL.md](SKILL.md) gives, only where that line says
   otherwise. A sentence about how it was before ("up to 0.9", "no longer") is a finding too:
   the rule *A doc is short, and true to the code* in `design/build.md` rules history out. Cite
   that rule in place of a source line.
2. Do steps 4 and 5 of SKILL.md for this doc's findings.
3. Write `<doc>: <number> findings, <number> kept`, so that no doc listed is passed over.

After the last line, go on from step 6 of SKILL.md.
