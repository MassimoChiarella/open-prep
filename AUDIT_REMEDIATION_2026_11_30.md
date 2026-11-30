# November 30 audit remediation

The audit baseline is `76319bab6a93e306ae78cdfcf5135714e41cf4c2`. Finding numbers below match the audit report. Practice and grading remain deterministic and local. Preserve existing records, backup interoperability, consent for private drafts, the full set of practice features, and first use offline.

| Phase | Findings | Implementation and acceptance |
| --- | --- | --- |
| 1A. Protect active work | 1, 3 | Make a failed drill startup read visible and recoverable. Require a current storage token before recording attempts. Start fresh clocks when answering becomes available and preserve resumed clocks. Cover a transient read failure, retry, a held first read, and stale storage tokens. |
| 1B. Make exit protection consistent | 2 | Use the same warning for the Full Case header and navigation exits. Declining retains the current answers, accepting follows the requested destination, and private saving remains opt-in. |
| 2A. Repair answer identity | 4 | Use unambiguous session/question identity when deduplicating. Protect ownership in transactional writes for responses, mistakes, and retry records. Cover opaque legacy keys, colliding pairs, and preservation of embedded answers and existing review history. |
| 2B. Repair numeric outputs | 5, 15 | Share locale-aware precision-preserving answer presentation between feedback and summaries. Keep generated integer arithmetic exact within the supported numeric representation. Check localized copy-and-submit, exact small and high-precision values, and large multiplication. |
| 2C. Repair practice guidance | 6, 8, 9 | Launch available recommended practice, mark mastery after an acknowledged save even when the lesson changes, and search translated formula terms alongside English terms. Cover the audited weighted-average case, delayed lesson save, and German search. |
| 3. Refresh supported dependencies | 7 | Refresh the affected lockfile paths using patched compatible releases. Check the audited dependency tree, clean install, static export, catalog generation, tests, and the release audit threshold. Record the withdrawn braces advisory and the current dependency state in SECURITY.md. |
| 4A. Remove avoidable history reads | 10, 11 | Find the newest eligible draft by key, including in databases upgraded from v12. Read the chosen draft with its current write revision. Request only the histories each adaptive mode uses. Check matching, missing, and legacy drafts and compare storage work on the large-history fixture. |
| 4B. Defer chart code | 12 | Load the renderer when opening a chart or starting a sprint that includes charts. Start the sprint clock after loading. Preserve the exhibit data and allow retry when a chart fails to load during untimed or case practice. Keep chart chunks available on first offline use. Compare route payloads and test chart and table views on the production build. |
| 5. Close remaining correctness and accessibility gaps | 13, 14, 16, 17 | Name the Fit checklist group, erase obsolete practice revision metadata when clearing the store with a generation advance, handle the supported calendar year range, and focus the Structuring result heading. Cover stale-tab rejection after clear, streak boundaries, and keyboard results orientation. |
| 6. Verify the integrated build | 1–17 | Run focused regressions as each milestone lands. Verify the final production build, Chromium suite, Firefox/WebKit and backup transfer, package and offline cache budgets, and relevant responsive or accessibility states. Preserve any failure evidence and distinguish operation counts from measured performance. |

## Implementation commits

| Findings | Commits |
| --- | --- |
| 1, 3 | `ecf6b86` for startup recovery and fresh timers. The browser regressions are in `d42b8f9`. |
| 2 | `de86ecf` for both Full Case exits. |
| 4 | `b9bbb25` for identifying answers and protecting ownership in history writes. |
| 5, 6 | `c2c9702` for exact localized answers and recommendations that the active pool can serve. |
| 7 | `7f41618` for the patched dependency tree. |
| 8 | `a959351` for applying lesson mastery when a pending save commits. |
| 9 | `e280d3c` for localized formula search. |
| 10, 14 | `d42b8f9` for the v13 draft index, legacy migration, and private revision cleanup. |
| 11 | `1f1df55` for adaptive history reads. |
| 12 | `24be1f3` and `c5069b3` for deferred chart loading, fallback, and timing. |
| 13, 17 | `a7e8e63` for the Fit checklist name and Structuring result focus. |
| 15 | `cf2759d` for exact integer products. |
| 16 | `e3f90da` for streaks across extended years. |

## Verification

- The clean install resolved Next 16.4.6, Vite 6.4.6, and Vitest 4.1.12. npm reported zero known advisories across 639 dependency entries at verification time.
- `npm run check` passed lint, strict types, 1,843 unit tests, the production export, and 321 Chromium scenarios. The clean runtime export came from `a454cdb`. The Sprint regression used the test-only selector correction in `7dacb02`.
- `npm run e2e:cross-browser` passed all 174 Firefox, WebKit, and cross-browser backup scenarios on that export.
- The IndexedDB v12 upgrade fixture contained 1,206 records. A missing draft visited zero records, and an existing key visited only its six candidates. The adaptive drill checks measured which storage reads each mode requested.
- Initial JavaScript fell by about 113 KiB Brotli per route across six chart-free entry routes. Those navigations made zero foreground chart-chunk requests with the service worker blocked for measurement. The chart chunk stayed in the offline precache, and tests covered a delayed Sprint chunk, a failed download with retry, and first use offline.
- The export used 410.4 KiB for its largest JavaScript chunk, 306.6 KiB Brotli for the largest initial route, and 5,158.7 KiB for the offline precache. Each was within its repository budget.
- Browser verification used automated engines and emulated viewports. Physical-device installation and manual screen-reader checks were outside this run. The current numeric input length still limits entry of extreme imported values.
