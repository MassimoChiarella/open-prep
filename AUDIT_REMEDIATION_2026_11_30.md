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
| 4A. Remove avoidable history reads | 10, 11 | Look up a resume candidate by draft key and latest revision ordering, including databases upgraded from v12. Request only the histories each adaptive mode uses. Check matching, missing, and legacy drafts and compare storage work on the large-history fixture. |
| 4B. Defer chart code | 12 | Load the chart renderer when a chart is shown. Keep chart chunks available on first offline use. Compare route payloads and test chart and table views on the production build. |
| 5. Close remaining correctness and accessibility gaps | 13, 14, 16, 17 | Name the Fit checklist group, erase obsolete practice revision metadata when clearing the store with a generation advance, handle the supported calendar year range, and focus the Structuring result heading. Cover stale-tab rejection after clear, streak boundaries, and keyboard results orientation. |
| 6. Verify the integrated build | 1–17 | Run focused regressions as each milestone lands. Verify the final production build, Chromium suite, Firefox/WebKit and backup transfer, package and offline cache budgets, and relevant responsive or accessibility states. Preserve any failure evidence and distinguish operation counts from measured performance. |

Keep each milestone reviewable as a focused Git commit. Record results after verification.
