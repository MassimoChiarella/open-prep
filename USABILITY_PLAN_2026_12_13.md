# OpenPrep usability remediation · 13 December 2026

[Findings, reproductions and acceptance criteria](USABILITY_AUDIT_2026_12_13.md) use the original audit numbers throughout. Ship three production milestones in order. Each milestone may have several focused commits. Push the verified tip of each milestone to main and test the exact production revision before advancing.

## Phase 1 — Navigation across releases

- 1a · 01. Match the router's dotted page-data requests to the canonical files already installed with the active service worker. Include nested pages and query variants. Keep offline support, saved answers and optional downloads.
- 1b · 01. Show actionable guidance for an update waiting on open tabs and a recoverable app-level error. Avoid automatic reload loops and forcing an update into active practice.
- 1c · 01. Exercise an older controlled page during a deploy, including two tabs, repeated transitions, failed install, activation, offline reopening and stored answers. Replay a prior export and check real production links, cache identity and lack of mixed page data.

## Phase 2 — Protect work and local data

- 2a · 02, 03, 12, 24, 27. Bind Standard replacement to reviewed data, check restored preferences, compare like-for-like counts, disclose cross-tab interruption and provide one backup failure message. Test stale and unchanged approvals, cancel and worker recovery.
- 2b · 11, 19. Revalidate selected pack availability, offer an explicit path out of empty pools and focus the active preview. Check stale saves, removal of the last selection and narrow screens.
- 2c · 04, 05, 10, 13, 18. Guard dirty practice and plan transitions, confirm draft discard, preserve Fit edits through rehearsal and move focus. Verify cancellation, persistence after editing the weekly target and single-record saves.
- 2d · 06, 20. Prevent duplicate attempts and make Market Sizing unit entry explicit without changing grading intent. Verify double activation and both unit-bearing and unitless input.

## Phase 3 — Scoring, timing and accessible practice

- 3a · 07, 25. Scope percentage compatibility to the right questions and format display values without hiding significant digits. Check generated questions, round trips and Interview Math partial credit.
- 3b · 08, 09, 21, 22. Persist retry consumption, keep Skip available, finalize the last answer exactly once and record actual terminal/active time. Test reload, immediate exit, long pauses, deadlines and resume.
- 3c · 14, 15, 26. Preserve the advertised drill, mode and timing choices. Explain unavailable browser storage. Verify actual launch parameters and storage recovery.
- 3d · 16, 17, 23. Dismiss More on outside interaction, Escape and focus departure. Keep translated labels readable with enlarged text. Support keyboard submission and a visible mobile sprint timer. Test across ten locales, mixed widths, touch and keyboard.

## Verification and release rules

Run focused unit and browser checks locally on the phase changes. Inspect intentional visual differences. Use the repository's verified GitHub Actions deployment with its Windows, cross-browser, hosted artifact, commit and live journey checks. Exercise new behavior on the canonical site with disposable browser storage and Do Not Track. Retain the running site's release identity and test results for each phase. Stop promotion on an unresolved gate, correct the cause and rerun. Never clear real progress to recover a stale install.

Keep all calculation, content, scoring and storage deterministic and local. Preserve the documented Interview Math rule for correct calculations with a wrong unit. Avoid runtime services and extra analytics.

### Two-release upgrade check

Before each promotion, extract the preceding verified `web-output` artifact into a separate directory. Set `OPEN_PREP_PREVIOUS_OUTPUT` to that directory and run `npm run e2e -- offline-upgrade --repeat-each=2` after building the candidate. To replay two downloaded artifacts, also set `OPEN_PREP_UPGRADE_OUTPUT` to the candidate directory. The additional test rejects identical cache IDs, starts with a saved drill, navigates with both releases installed, closes both clients and checks offline navigation and the saved result again. Without a previous artifact the regular CI suite still exercises installation, failed upgrades and recovery using its generated fixture.
