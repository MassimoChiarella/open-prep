# Open Prep remediation plan · 12 December 2026

Baseline [4a2e9b3](https://github.com/MassimoChiarella/open-prep/commit/4a2e9b30461ecfa0014a3eab89905d18fa0d587f). This document tracks the December F01–F20 audit. Each row describes a change and the evidence needed to accept it. Independent work can run in parallel. Integrate changes in dependency order, using focused commits and incremental pushes to main.

Keep all records local, preserve deterministic generation, offline practice and optional private saving. Retain calculation credit when only a unit is wrong. Use synthetic data for testing. Never put raw answers in links or analytics.

## 1. Protect existing data and release tooling

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 1A | F01 | Revalidate the reviewed personal data and installed pack inside destructive transactions. Reject changed content even at identical counts. Check original Prep Plan state on save. Prove newer work survives stale tabs. |
| 1B | F07 | Refresh only affected transitive tooling packages. Retain full release audit scope, label it accurately, clean-install and run both npm audit scopes. |

## 2. Restore grading and record integrity

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 2A | F02 | Round multi-term division exactly at ties. Test seeds 185 and 203, adjacent values and safe-integer zero tolerance including 1552⁵. Preserve explicit tolerances. |
| 2B | F04 | Validate draft references, reserved identifiers and schedule ownership before restoring. Safely handle already affected data. Test malformed imports, real legacy keys and unrelated records surviving completion. |
| 2C | F05 | Bound optional variant generation, skipping invalid candidates. An accepted pack with a zero-margin possibility must retain the submitted answer and navigation. |

## 3. Preserve work during transitions

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 3A | F03 | Guard every Fit rehearsal switch, Full Case history exit and Market Sizing template change. Cancelling preserves text, phase and running timer. |
| 3B | F06 | Keep failed Sprint and lesson writes recoverable. Align all exit warnings with persistence, clear draft errors on final success and enforce note length before saving. Test rejected and delayed writes, retry and deduplication. |
| 3C | F11 | Finalize all-answered instant drafts on conflict recovery. Refresh a stale read-only progress view on return without overwriting active work. |

## 4. Make practice state consistent

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 4A | F08 | Hide correctness from the visual and accessible queue until deferred results are released. Keep instant feedback. |
| 4B | F09 | Match retry drafts by eligible mistake identity. Preserve explicit skips without advancing review counters or the due date. Test stale one-question drafts, wrong answers and timeouts. |
| 4C | F10 | Align retry availability with the live deadline. Reveal and focus the next Sprint prompt and timer on phones. |

## 5. Make next steps and feedback accurate

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 5A | F12 | Resolve recommendations against actual selected content. Provide varied, safe five-term expert products across seeds. |
| 5B | F13 | Match the displayed local date, expose all filtered entries and distinguish filtered retries from retrying all. Test a Toronto evening and more than six matching mistakes. |
| 5C | F15 | Make the recorded unit error agree with the rubric, show precision at range edges and reconcile rounding with tolerance at template extrema. |

## 6. Accessibility and languages

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 6A | F14 | Wrap long answers in feedback, review and Progress. Move focus after scoring and advancing cases or lessons. Check keyboard flows and 320–1280 pixel widths. |
| 6B | F16 | Translate populated recommendations, filters, statuses, counts and comparisons across the nine non-English catalogs. Test localized numbers and RTL layout. |

## 7. Bound the cost of history and input

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 7A | F17 | Skip ineligible personal-best work and share cancellable worker enrichment for eligible live and archived results. Compare exact bests and main-thread cursor reads. |
| 7B | F18 | Keep notebook data out of Dashboard summaries. Serve filtered pages and whole-set counts from local storage or a worker. Recheck a 3,001-mistake history, stale replies and offline fallback. |
| 7C | F19 | Reuse history-derived plan calculations across reference-only edits and bound locale formatter caches. Test unchanged roadmap ranking, separator rules and round trips. |

## 8. Keep offline downloads useful

| Step | Finding | Implementation and acceptance |
| --- | --- | --- |
| 8A | F20 | Retain previously fetched, verified unchanged optional downloads across updates. Test changed and missing assets, failed installation and successful offline restart. Keep the existing precache budget. |

## 9. Verify the integrated result

1. Run focused regressions per milestone. Run version, action, authoring, catalog, translations, lint, strict types, unit, production build and performance gates.
2. Exercise Chromium, Firefox and WebKit on the production output. Check mobile, keyboard, offline and cross-browser backup journeys. Run unit and browser suites separately to reduce contention.
3. Review the final diff, record results and exceptions here, push verification and check the remote commit and available CI status.

## Execution record

The plan was pushed in `c0e10b4` before implementation. Work on independent parts overlapped. The table maps each finding to the commits where a maintainer can review it. All verification data came from synthetic local histories or bundled examples.

| Finding | Result | Commits |
| --- | --- | --- |
| F01 | Personal clear checks the reviewed revision inside the transaction. Pack removal and profile edits verify the reviewed records. Multi-tab tests cover replacement at unchanged counts. | `0717197`, `900829f`, `c123915` |
| F02 | Division ties use exact ratios. Zero-tolerance safe integers require equality. Both audited 11.05 examples accept 11.1. A large product off by seven fails. | `7e537c2` |
| F03 | Running rehearsals lock conflicting story actions. Full Case protects browser navigation before the router unmounts. Market Sizing protects a template change. | `c1f1b64`, `4796281`, `8de591d`, `b732082` |
| F04 | Import checks reject missing draft references, reserved IDs and mismatched schedules. Existing invalid drafts are left intact and ignored during resume. Legacy schedule keys stay associated with the correct record. | `a670822`, `c123915` |
| F05 | Numeric domain failures consume a bounded draw in initial drills. Optional variants cannot break feedback, including after exhaustion. Malformed expressions remain errors. | `bea031e`, `79309b8` |
| F06 | Failed saves stay visible and recoverable. Exit messages follow actual save state. Review notes enforce the storage limit. | `c1f1b64`, `c2d83d9`, `06c83a8`, `4bb9f0c` |
| F07 | Refreshed three transitive packages and corrected the release audit label. Clean install and both npm audit scopes passed. | `605d065` |
| F08 | Deferred feedback withholds verdicts from queue text, badges and accessible names. | `9519843` |
| F09 | Retry drafts match the ordered eligible targets. Matching pre-upgrade drafts migrate on save. Skipping preserves due dates and counters. | `893663e`, `1ca7596` |
| F10 | The feedback clock and retry share a deadline. Sprint advances reveal the prompt and its timer. | `9519843`, `06c83a8` |
| F11 | Conflict recovery finalizes an answered winning draft. Returning to Progress refreshes the read-only view. | `c2d83d9`, `7d8ad01` |
| F12 | Launch checks current pool availability. Expert multiplication samples varied combinations within the safe integer range. | `0cbf5b7` |
| F13 | Local-date filters, whole-set counts, pagination and separate filtered and all retries keep answers out of links. | `7d8ad01`, `e9907c9` |
| F14 | Long numeric answers wrap through feedback, review and Progress. Case and lesson transitions focus the new heading. | `4bb9f0c`, `7d8ad01`, `c6bfb2c` |
| F15 | Market Sizing aligns omitted units, boundary precision and rounding guidance with its scoring rules. Interview Math retains calculation points for a wrong unit. | `d1135a9` |
| F16 | Translated recommendations, progress filters, counts, timing and recovery messages across nine additional languages. | `e9907c9`, `9b2ec37` |
| F17 | Eligible live and archived bests share cancellable background work. Ineligible attempts skip the history scan. | `3606b47` |
| F18 | Dashboard and Prep Plan omit notebook entries. Progress requests six rows at a time and keeps totals over all matches. | `7d8ad01`, `9b2ec37` |
| F19 | Bounded number formatter reuse and memoized attempt aggregates avoid repeated work during input. | `dfd18ae`, `42d716a` |
| F20 | Only previously fetched optional files whose SHA-256 matches the new release carry over. The offline test waits for the previous cache to retire. | `89c1e98`, `84e111f`, `c2c730b` |

The integrated type check picked up previously exported worker files in `out/`. Commit `247c21a` excludes that generated directory. Source and test checks remain enabled.

### Measurements

These measurements used Chromium and a local production export at `9b2ec37`, before the final navigation, formula and legacy draft follow-ups. Byte counts are JSON equivalents of local worker messages. They do not measure network usage or elapsed time.

| Check | Audit baseline | After the change |
| --- | ---: | ---: |
| Dashboard payload with 3,001 mistakes | 2,954,680 bytes | 7,770 bytes, zero rows |
| Progress payload with 3,001 mistakes | 2,954,680 bytes | 10,218 bytes, six rows |
| Window-thread session and response index visits after an eligible drill with 3,002 sessions | 3,008 per index | Zero on both indexes, new best displayed |

A Chromium replay with 7,000 attempts detected zero history timestamp parses for each letter typed into Target firms. The displayed roadmap was unchanged. The original component probe counted 15,984 parses per edit. The initial load still reads history. Personal bests still require background analysis and filtered pages can still scan the notebook, especially relevant on the fallback path without a worker.

A populated Dashboard and Progress at 320 CSS pixels fit in all nine non-English locales, including right-to-left Arabic. The audit checked the recommendation and notebook text against the original English leaks. Full linguistic review and physical device installation prompts remain manual checks.

### Integrated verification

- Clean install with Node 24.22.1 and npm 11.17.0. Full-tree and production-only npm audits both returned zero findings. Version, workflow pin, authoring, catalog and translation checks passed.
- Lint, strict types and 1,912 tests in 215 files passed. Two Sprint tests timed out at five seconds on the four-worker run. Both files passed in isolation and the complete suite passed with three workers at unchanged time limits. The early integration runs caught an incomplete translation catalog, an outdated deletion test double and a widened literal in an import fixture. Those were corrected before the final checks.
- The first integrated export passed all 180 Firefox and WebKit smoke and backup cases and 328 of 330 Chromium cases. The two failures exposed browser history handler order and a race with service worker activation. The fixes moved the history listener to the app shell and made the offline test wait for activation and cache cleanup. Three repetitions of both update paths passed, including a deliberately failed installation.
- The [final application revision](https://github.com/MassimoChiarella/open-prep/commit/c2c730b66f4d691eb160be29f7cd3b54dea8a564) passed a fresh production build and clean export verification. All 23 focused Chromium cases passed, covering both prior failures, stale tabs, retry filtering, long answers, pool selection, Sprint and navigation. Full Case Back cancellation and acceptance also passed in Firefox and WebKit. The later test tag adds these two checks to the normal smoke run.
- Largest chunk 410.4 KiB of 500 KiB. Largest Brotli route 317.2 KiB of 480 KiB, up 10.6 KiB from baseline. Install cache 5,171.7 KiB of 6,144 KiB, up 13.0 KiB. No limits were raised. The build still emits the existing React 18 deprecation warning.
- [GitHub Actions for main](https://github.com/MassimoChiarella/open-prep/actions/workflows/ci.yml?query=branch%3Amain) records the complete checks and deployment status separately for each push. The measurements above describe local builds and do not imply production promotion.
