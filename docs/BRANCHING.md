# Branching model

**Version**: 12.3.44
**Last Updated**: 2026-09-28
_Verified @ 4ec9b90_

Camera uses a **single long-lived branch, `main`**, plus short-lived feature/fix
branches. There is no `dev` or `preview` branch — an earlier draft of this
policy proposed a three-branch model (`main`/`preview`/`dev`) that was never
adopted; only `main` was ever created, and this document previously kept
describing the unadopted plan as current practice. `git branch -a` confirms the
real shape: one local/remote `main`, zero `dev`/`preview` refs, and per-task
branches (`feature/*`, `feat/*`, `fix/*`, `chore/*`, `docs/*`, `dependabot/*`)
merged into `main` and then left in place or deleted.

| Branch | Role |
|--------|------|
| `main` | **Production.** Single source of truth. Every push to `main` builds a production deployment via the Vercel Git integration; since 2026-12-02 Vercel promotes it only after the commit's GitHub `Verify` check is green (Deployment Checks, P0-02; see [RUNBOOK.md](../RUNBOOK.md)). Keep it deployable at all times. |
| `feature/*`, `feat/*`, `fix/*`, `chore/*`, `docs/*`, … | **Ephemeral task branches.** Cut from `main` for one change, named for the change (`feature/…`, `fix/…`, `chore/…`), merged back into `main`, then safe to delete. No fixed prefix list is enforced — the names above are what's in use. Branch names never carry an assistant/tool name (see `CLAUDE.md`). |
| `dependabot/*` | Automated dependency-bump branches opened by Dependabot. |

## Current practice (2026-12-02)

- `main` has a GitHub branch protection rule that blocks force-pushes and
  deletion, enforced for admins. It no longer requires a pull request: the owner
  ordered on 2026-11-30 that changes are pushed straight to `main` after the full
  local gate (the sole developer, no pull requests).
- **Production gate (P0-02, camera issue 809):** Vercel project `04_camera`
  requires the GitHub check named `Verify` (`.github/workflows/ci.yml`) before it
  promotes a production deployment. A red, cancelled or skipped `Verify` leaves
  production on the previous deployment. Rollback: remove the check in Vercel,
  Settings -> Build and Deployment -> Deployment Checks.
- History: from 2026-09-30 to 2026-11-30 a pull request and `Verify` were required
  on `main`; before 2026-09-30 most changes were pushed directly and CI was red on
  `main` from `887cadf` to `50ac93b` while each of those commits deployed.

## Recommended flow

1. Work in a worktree branch cut from `origin/main`.
2. Run the release gate before the push, with its real exit code:
   `npm run inventory:check && TZ=UTC npm run release:check`
   (inventory drift + links; gds manifest + compliance + boundary, type-check,
   lint, test:unit, production-guards, build — the same checks
   `.github/workflows/ci.yml` runs; see [docs/GDS_RELEASE_GATE.md](GDS_RELEASE_GATE.md)).
3. `git push origin HEAD:main`; on rejection fetch, rebase onto `origin/main`,
   re-run the gate, push again.
4. Watch `main`'s `Verify` until it is green; Vercel then promotes the deployment.

## Rules

- `main` is the only long-lived branch. Do not create `dev` or `preview` —
  they are not part of the real workflow and nothing consumes them.
- Prefer small, short-lived task branches over long-running ones; merge and
  delete promptly rather than accumulating parallel branches.
- Keep `main` deployable at all times — every push to it ships.
- Run the release gate (`npm run inventory:check && npm run release:check`)
  before anything lands on `main`.
