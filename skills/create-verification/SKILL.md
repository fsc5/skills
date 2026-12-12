---
description: Bootstrap a project-local verification skill during Schrottplatz setup
---
Inspect instructions, user entry points, manifests, tests, CI and existing harnesses. Discover how to start, drive and stop the actual product, needed services, platforms, fixtures, and how to observe success. Ask only about gaps. If a local verify skill already exists, preserve custom procedures and reconcile drift using `maintain-verification`.

Create `.opencode/skills/verify/SKILL.md` with frontmatter `description: Verify this project's changed behavior and regressions`. Give a cold reader:

1. Working directories, prerequisites, setup and teardown with disposable data. Reference credential names only.
2. A feature map: change paths or behavior → affected checks and adjacent regressions. Split large maps into `features/<slug>.md` and load only relevant entries.
3. Exact commands, native platform requirements and how to check the real artifact: e.g. drive a browser flow, CLI exit and output, API state transition, library consumer or desktop control. Include expected observations, failure cases and evidence to retain. Distinguish lint/build from behavior.
4. Instructions to report pass/fail/blocked with actual evidence, manual-only cases and limitations. Include last validated date per tested flow.

Prefer existing tools. Add small harness scripts inside the skill only when needed. Run safe procedures once locally and verify their observations. Use isolated fixtures; avoid destructive actions, production services, secrets in evidence and changing product code. Label untested instructions and exact blockers. Summarize coverage and gaps.
