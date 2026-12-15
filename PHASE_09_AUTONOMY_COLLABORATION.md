# Phase 9 — Advanced Autonomy and Collaboration

## Goal
Support longer-running, multi-agent work while preserving human control.

## Work packages
- Add specialized agent registry and task routing.
- Add multi-step workflows, checkpoints, time budgets and resource budgets.
- Add trusted-user shared projects, delegated tasks and review/approval roles.
- Add decision-support reports with assumptions, options, evidence and uncertainty.
- Add user-defined workflows and templates.
- Add task recovery after service or device interruption.
- Add safe developer workflow: create project, edit code, run predefined tests, summarize diffs; require approval for install, push and deploy.
- Add policy simulation and workflow dry-run.

## Deliverables
Agent orchestration, collaboration controls, reusable workflows and advanced task reporting.

## Acceptance gate
Agents cannot expand their permissions; delegated scopes are intersected with parent scopes; interrupted tasks recover safely; high-impact actions remain gated.
