---
name: dayenglish-workflow
description: Research, plan, implement, debug, or review substantial DayEnglish changes using GSD and private local plans, appropriate tests, browser evidence, and the owner's commit/release conventions.
---

# DayEnglish development workflow

Root `AGENTS.md` defines architecture, retention rules, tools, and authorization.
This skill replaces Claude's research/plan/implement/iterate/validate/debug/review/
commit commands. Do not copy their tool names, model choices, Jira prefix, NestJS
assumptions, or mandatory pauses into Codex.

## Research and planning

Trace the trigger through the relevant code, mirrored contracts/resolvers, tests,
and affected UI. Read the relevant private plan and `docs/work-queue.md` if present;
historical summaries and old pending-ops lists can be stale. Separate implemented,
deployed-at-a-known-date, planned, deliberately deferred, and unknown states.

Use the global GSD workflow described in [GSD_WORKFLOW.md](../../../GSD_WORKFLOW.md)
for new milestones and phases. Put the active plan in ignored `.planning/`, with
the problem, observable behavior, code boundaries, ordered steps, and checks.
Continue existing work from its private plan in `docs/` and link to it if it
enters a GSD phase. A small fix may need only a concise plan in the conversation.

The owner's recurring flow includes independent plan and implementation review
for substantial changes. When requested or authorized for this task, use available
Codex delegation and give the reviewer the raw request and code without steering
it to the desired verdict. Do not assume Fable/advisor exists or claim an
independent review when only self-review ran. Otherwise review directly and state
the limitation when it matters. Routine docs/setup edits do not need delegation.

## Implementation and debugging

For new or substantially reworked UI flows, use `ux-ui-design`: task/current-flow
evidence → real reference flows → evidence synthesis → UX/walkthrough → UI →
interactive HTML → browser verification and owner review. New features and redesign
have different starting evidence; do not invent demand or skip the current path.
Use requested research tools for their intended role; a generator does not replace
research or user observation. Continue
to product implementation and DevTools verification within the authorized scope.
Use available `ux-audit`, `product-ux`, `frontend-design`, and `web-accessibility`
skills as appropriate. Existing palette, fonts and navigation take precedence
over generic visual examples. Prototype generation/testing and product browser
testing are distinct evidence. Translation's main action belongs at initial
input; optional acquisition settings must not hide it. Define error, offline,
manual-edit, cancellation and ownership behavior before implementing async UI.

Proceed through the authorized scope without artificial per-phase pauses. Adapt
routine details to the code; clarify material product decisions that cannot be
inferred. Keep completed work and private plan status current.
Check GSD execution skills for code commits, worktrees, and delegated agents.
When those effects fall outside the user's authorization, implement the plan
directly, verify it, and record the outcome in the local GSD artifacts.

Reproduce a bug at the boundary that matters: an API-only check once passed while
the production account UI was disabled by missing `VITE_API_BASE`. UI errors need
real browser verification. For sync, distinguish sign-out, same-account return,
cross-account handover, anonymous work, retries, and late network completion.
For billing, distinguish active plan from successful extension, pending callback,
spent local token, second purchase, and return in a browser with no session.

Run the checks required by changed areas (root/API/authoring checks are in
`AGENTS.md`). A regression test should fail for the original bug or a realistic
mutation, not merely restate implementation. Do not create production test
accounts, purchase subscriptions, run migrations, or deploy merely for validation.
An explicitly authorized test-account scenario is a different scope.

## Review and delivery

Review the full requested scope and sibling call sites. Report actionable defects
with location, trigger, impact, evidence, and a fix. Check historical claims
against current code before repeating them. “Review” does not mean silently apply
every stylistic refactor. Keep review findings local unless publication is requested.

Summarize what changed, verification actually performed, remaining limits, and any
pending product decision. Do not mark unperformed manual/live tests complete.

Commit and push only when requested for the concrete work. Stage explicit paths;
use English conventional subjects without Jira `TD-XXX` or AI trailers. Keep
logical tasks separable. Before push run required checks including `npm test`;
remember pushing `main` deploys the website, while the API and Android release have
separate delivery steps. Do not import secrets or private plans into commits.
