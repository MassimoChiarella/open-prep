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
