# Open Prep remediation and release plan · 12 December 2026

Scope is the 20 findings of the Ponytail audit at `ccb2b61`. The previously numbered F01–F20 audit is separate. Keep practice local, deterministic, available offline and private. Preserve Interview Math calculation credit when only the unit is wrong.

## Release process

1. Verify the target project, current production identity and access. Restore the existing verified deployment path. Never expose credentials or user records.
2. Work in the phase order below. Independent implementation may overlap while a release is under test. Use descriptive commits and keep each production candidate separate.
3. For each change, add a regression for the failure and a control for the intended case. Run the relevant tests at least twice after implementation, rerunning affected checks after changes. Repeat test runs use isolated synthetic data.
4. Push each phase to main for the existing Windows verification and cross-browser artifact checks. Require the tested commit and artifact inventory at the canonical origin. Exercise the phase-specific scenarios again on the live application in fresh browser contexts. Close each context afterwards. Do not send synthetic answers, saved records or pack contents to external services.
5. Record each result separately. If a release is blocked, retain the phase commits and continue independent local work. Never report a check of an old production build as verification of a new phase.

## Phase 1 · Protect data during replacement

- **1.1 / #1** Reject extra Standard Import stores and restrict the write set. Exercise valid legacy imports and an extra pack store with an existing installation.
- **1.2 / #2** Preserve included versus omitted scopes in backup previews, display affected current and incoming counts, flag selected empty sections and stop on unavailable preference reads. Test both empty cases and failed reads.
- **1.3 / #3** Bind Clear All and Practice Reset to the reviewed data, including same-count changes. Enforce checks inside the transaction. Test a concurrent save and renewed consent.
- **Live** Import into a disposable profile, review empty scopes and exercise two-tab reset and clear.

## Phase 2 · Preserve unfinished work and make recovery reliable

- **2.1 / #4** Prevent an old Full Case draft being activated on a completed result. Confirm replacement of unfinished answers. Retain the old draft on retry.
- **2.2 / #5** Remove private views before redirect, prevent stale unload warnings and keep partial-clear notices visible. Test two tabs with unsaved edits and a preference failure.
- **2.3 / #6** Check review ownership across the full backup before splitting. Expose conflicts during individual recovery. Test records straddling the 5,000 boundary.
- **2.4 / #7** Preserve Fit review state and failed saves. Guard navigation for Fit and Market Sizing, including browser Back. Confirm successful saves clear obsolete warnings.
- **2.5 / #16** Safely show unsupported record identifiers alongside repairable records. Keep unsupported removal disabled.
- **Live** Exercise private draft cleanup and cancellation, unfinished practice, backup preparation and diagnostics.

## Phase 3 · Correct grading and exhibit interpretation

- **3.1 / #8** Bound decimal arithmetic and grade exact percentages independently of floating-point scaling. Check exact and adjacent values, large products and explicit tolerances.
- **3.2 / #9** Make localized Market Sizing units round trip through grading in every locale while retaining missing-unit penalties.
- **3.3 / #10** Repeat a mixed case and arithmetic session without forcing Interview Math. Retain dedicated Interview Math behavior.
- **3.4 / #15** Separate chart category names from imported metric identifiers. Check the label collision in chart rendering.
- **Live** Submit adjacent and exact answers, repeat mixed content, check localized grading and import a colliding metric.

## Phase 4 · Align practice sessions and recommendations

- **4.1 / #11** Stabilize direct-pack draft identity across shuffles. Invalidate replaced benchmark drafts even on same-version reinstallation.
- **4.2 / #12** Include local day and eligible ordered review identities in Daily Workout drafts. Check same-day resume and day or queue changes.
- **4.3 / #13** Use selected content for setup skill options, previews, capacity, Weakness Mode and Daily Workout. Verify advanced-only and empty selections.
- **4.4 / #14** Schedule available modules only, retain baseline recommendations with a profile but no practice, and handle an empty plan.
- **Live** Reopen, replace and retry packs, change review eligibility and confirm every plan link is usable in the selected pool.

## Phase 5 · Reduce repeated work and recover from loading failures

- **5.1 / #17** Avoid per-row scans of cleared practice data during restore. Check the 7,000-attempt case and revision behavior.
- **5.2 / #18** Reuse sorted notebook records for pagination and skip unchanged focus scans. Refresh on writes, resets and date changes. Verify 3,001 mistakes, filtered pages and stale replies.
- **5.3 / #19** Retry locally once after a worker startup failure. Preserve cancellation and generation checks and avoid double publishing.
- **Live** Measure restore and page transitions, verify new cross-tab data and simulate an unavailable worker.

## Phase 6 · Remove unused offline payload

- **6.1 / #20** Remove the obsolete backup parser, worker and install entry. Keep shared file reading and move tests to the active restore path.
- **Live** Check the install cache, complete restore and offline reopening.

## Phase 7 · Final regression and delivery

Verify clean source and deployment identity, lint, types, full unit and browser suites, dependency audit, production performance limits and offline behavior. Record any remaining operational preconditions separately from code defects.

## Verification record

The rows below identify the phase commits and the local checks that passed on two separate runs. Unit suites overlap. Counts describe each run and should not be added together. Browser checks used production builds with disposable profiles.

| Phase | Commit | Repeated checks | Browser journeys per run |
| --- | --- | --- | ---: |
| 1 | `6244217` | 26 import tests, 78 backup and settings tests, 64 storage and consent tests, 4 native storage scenarios | 4 |
| 2 | `d5b9ee9` | 89 private work tests, 26 shell and settings tests, 41 recovery and backup tests, 18 recovery tests including linked numeric IDs, 40 final Fit tests | 8 |
| 3 | `40afe0b` | 241 grading and exhibit tests, 40 Market Sizing tests including unitless display | 7 |
| 4 | `cfed022` | 93 draft tests, 80 selection tests, 13 final adaptive tests, 29 plan tests | 10 |
| 5 | `4fd19ea` | 25 storage tests, 2 native replacement scenarios, 73 progress tests, 5 worker contract tests, 93 follow-up tests for fresh reads | 5 |
| 6 | `d7fbe27` | 21 backup and offline tests, two browser scenarios for offline restore and cancellation | 1 live journey plus local cancellation |

The final combined suite passed 76 checks across two runs. Each run covered 36 release journeys, cancellation during backup preparation and the native IndexedDB version transition. The arithmetic sweep also checked 8,000 generated questions with three answers each. The figures below were measured during local verification.

- Every two-part restore of 7,000 attempts checked all 7,000 incoming IDs. The two phase runs took 961 ms and 948 ms from confirmation to redirect. Native instrumentation detected zero reads of old IDs in the cleared-store lookup.
- With 3,001 notebook entries, page and filter worker round trips were 11, 18 and 9 ms on one run and 7, 9 and 6 ms on the other. Focus with unchanged data caused no extra summary request. A save in a different tab refreshed the count. Performance will vary across devices.
- The last local production build precached 201 files at 5,215.4 KiB of the 6,144 KiB budget. Its largest JavaScript chunk measured 410.5 KiB of 500 KiB, and the largest compressed route measured 319.8 KiB of 480 KiB.

### Full regression

The final local suite passed 2,002 tests in 217 unit files and all 366 Chromium tests. The Firefox and WebKit run passed 200 checks including backup transfer from Chromium. All 20 affected smoke checks passed again against the final local build. Version, workflow, authoring and localization checks, lint and TypeScript passed. The dependency check returned zero known advisories.

### Follow-up checks

- [GitHub verification of the complete app](https://github.com/MassimoChiarella/open-prep/actions/runs/49038374009) passed 2,002 unit, 366 Chromium and 200 cross-browser checks. The subsequent Vercel staging attempt failed to retrieve project settings before promotion.
- Two intermediate runs hit the five-second connection check during Japanese header test setup at 320 and 1,280 pixels. The layout test now provides a deterministic local HEAD response while it exercises all six indicator states. Connectivity remains independently tested. All 40 combinations of locale and width passed twice, and the seven connection tests passed. This follow-up changes only test setup and documentation.

- A linked record can have a valid ID while its original session has an unsupported ID. Recovery lists both safely and leaves unrelated records repairable.
- Read-only progress refreshes use fresh generation and revision counters. A stale writer still retains its old authorization and cannot overwrite the new generation.
- The first CI run timed out waiting for service worker readiness. The same Phase 1 commit passed all 335 Chromium tests and 188 cross-browser checks on retry. The app now retries a failed first installation once when online. An existing installation keeps the previous update behavior and manual retry. The initial cause of the timeout was not established. All 18 focused offline tests passed twice.

## Production verification

After promotion, the existing canonical smoke test runs first. The CI job then runs `node node_modules/@playwright/test/cli.js test --config playwright.live.config.ts` against `https://openprep.app`. It requires a full `GITHUB_SHA` and checks the release marker before and after the run. Five automated guard tests cover mismatched commits, dirty builds, wrong branches and invalid targets. They passed twice. The release browser opts out of page-view analytics and uses fresh storage. No test needs a real learner profile.

Only a successful deployment and live test step for the matching revision count as production verification. The [Phase 1 staging job](https://github.com/MassimoChiarella/open-prep/actions/runs/49034292758/job/150837499010) could not retrieve Vercel project settings. The production marker remained `4a2e9b3` and the guard rejected that build when asked to verify Phase 1. The remaining phase milestones were pushed for review while the release was blocked. Confirm project access for the repository's `VERCEL_TOKEN` and rerun the failed deployment of the current main commit. Earlier superseded commits cannot be promoted by this pipeline. The latest candidate checks every phase together.
