# GSD workflow for DayEnglish

[AGENTS.md](AGENTS.md) defines project rules and authorization. The repository's
[dayenglish-workflow skill](.agents/skills/dayenglish-workflow/SKILL.md) explains
how to research, test and review changes to DayEnglish. The global GSD skills
organize multi-step work into milestones, phases, plans and verification records.

## Open an existing checkout

Use the globally installed GSD skills from the repository root. Run
`$gsd-progress` in Codex to see the current phase and the relevant next step.
On a fresh checkout or worktree, `.planning/config.json` supplies the shared
defaults. Restore the private planning files for that workstream from your local
copy, or use `$gsd-onboard` to build a new baseline for the existing codebase.
Ignored files are local to each checkout. Keep one authoritative plan per task.

To check the global runtime on Windows with PowerShell, run from this repository:

```powershell
$gsdCodexDir = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$gsdTools = Join-Path $gsdCodexDir 'gsd-core/bin/gsd-tools.cjs'
node $gsdTools runtime-identity --raw
node $gsdTools init onboard --raw
node $gsdTools query init.progress --raw
```

The identity should report `@opengsd/gsd-core`. The onboarding response shows
which local files exist and which step comes next. The repository uses the
global installation and has no GSD dependency in its npm packages or CI.

## Choose the workflow

| Work                                | Start here                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Small, clear fix                    | Make the targeted edit and run the relevant checks.                                                                                  |
| New approved milestone              | `$gsd-new-milestone` to define its scope, requirements and phases.                                                                   |
| Phase with an open product decision | `$gsd-discuss-phase <number>` before planning.                                                                                       |
| Phase with agreed behavior          | `$gsd-plan-phase <number>` to capture acceptance, dependencies and checks.                                                           |
| Agreed plan ready to implement      | Apply it directly in the current session. Use `$gsd-execute-phase <number>` when its code commits and any delegation are authorized. |
| Check a delivered phase             | `$gsd-verify-work <number>` for user acceptance. Record the automated checks, browser evidence and any scenarios still open.         |
| Resume work                         | `$gsd-progress` or `$gsd-resume-work`. For older work, open its existing private plan.                                               |

For a substantial UI change, follow the prototype and browser checks in
[AGENTS.md](AGENTS.md). For API, storage and game contract changes, verify the
relevant boundaries and mirrored tests. Record the environment for verification
that depends on a browser, device, cloud service or deployed release.

## Files and Git

- `.planning/PROJECT.md` describes the product and durable decisions.
  `REQUIREMENTS.md` and `ROADMAP.md` describe the selected milestone. `STATE.md`
  records the current position and how to resume.
- `.planning/codebase/` is a source-backed map. `.planning/phases/` holds active
  plans and evidence. Refresh the relevant entries when their code changes.
- `docs/work-queue.md`, when present, is the private backlog and history. Keep
  older plans in `docs/` and link to them from GSD when needed. Add work to a GSD
  roadmap after the owner selects it. Source code and tests are the baseline for
  current behavior. Use dated release evidence for production claims.
- [`config.json`](.planning/config.json) is the only shared GSD file. The rest of
  `.planning/` and `docs/` are gitignored. Keep credentials and user data out of
  planning artifacts. Read relevant private records by path before bringing
  their decisions into a local plan.
- `planning.commit_docs: false` disables GSD planning commits. Execution skills
  such as `$gsd-quick` and `$gsd-execute-phase` can still commit code. The project
  disables automatic phase advance, parallel execution, executor worktrees and
  milestone tagging.
  Work in the selected branch. Use `dev` for normal integration and `main` for
  production hotfixes when authorized. Check the target before opening a PR.
  Commits and publication follow [AGENTS.md](AGENTS.md), including when a GSD
  command offers to ship or merge.
