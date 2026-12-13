# OpenPrep usability and functional audit

**13 December 2026 · [openprep.app](https://openprep.app/) · production main `998e7b758d2efffbbd4d750d18dd040c7a600236`**

## What needs attention first

1. **Restore navigation for returning users.** I reproduced the reported failure on the user's regular Chrome profile and independently across a deployment in an extension-free profile. A waiting service worker and incompatible page data let navigation combine two releases. A full document load can work while the next navbar click fails.
2. **Make replacement consent reliable.** Standard Import can erase a completed session saved after the review screen was accepted. A progress-only Complete Restore can discard another tab's unrelated unsaved work. Do not import or restore with other work open.
3. **Protect results.** Prevent duplicate saves, stop accepting incorrect units on ordinary arithmetic, keep the one-retry rule on resume and finalize answered sessions. Then address the configuration, keyboard, mobile and recovery issues below.

This is a diagnostic audit. It does not change application code, production, browser settings or saved user data. All destructive workflow tests used throwaway browser profiles with synthetic data.

## 01 · High · Navbar switches to an error page after a release

**Safe recovery for this installation** — Save, export or copy any unfinished work first. Close **all** OpenPrep tabs and installed OpenPrep windows in the affected Chrome profile. Give the browser a few seconds, then open [Dashboard](https://openprep.app/) online. Click Market Sizing, Drills and Progress without reloading. If needed, save other browser work and fully quit and reopen Chrome. Do **not** clear site data or delete IndexedDB. Incognito is a separate store and will not contain normal-profile progress.

### What was observed

- **Regular Chrome, live site.** Starting in a new tab on the dashboard, More → Market Sizing replaced the whole app with “This page couldn’t load.” Reload displayed Guided Market Sizing. The next Drills click failed again. The app's own scripts threw `TypeError: (0 , c.W) is not a function` at `0y433qsl6xdh2.js:1:23302` and `TypeError: (0 , d.d) is not a function` at `18zvd6__0ndd5.js:1:11596`. Both files are in the current artifact. Chrome showed a worker received November 17 active, another waiting to activate, and both the `efc7834b2003e5b0` and `9e03b880bd071346` static caches. I closed only my new tab. The user's original tabs were left open.
- **Fresh sessions.** The user reported that Incognito worked. All 140 routine navbar transitions in isolated browser profiles succeeded, including warm sessions on the current version, offline and with service workers blocked. A test that only opens a clean profile misses this bug.
- **Independent reproduction.** Serve the November 30 source build (`4a2e9b3`) on localhost, let the service worker finish and reload under its control. Keep that client open. At the same origin switch the server to the verified December 12 GitHub artifact, request a worker update and wait for a new worker. Visit Dashboard in a second tab, follow Market Sizing and Drills, then revisit and repeat to allow prefetched data to refresh. The first pair worked, the next pair gave the same error screen. The November build reported a missing module factory. A document reload restored each individual screen. Keeping one tab open left the worker waiting. Closing both and reopening activated the new cache, preserved an IndexedDB test value and restored navigation through Market Sizing, Drills, Exhibits, Case Practice and Settings.
- **Controlled comparison.** I repeated the deployment with only the dotted page-data aliases served from the old build while the old client was in use. All four pre-activation clicks worked. The server's Market Sizing alias body SHA-256 prefix changed from `8041ee904e` to `79e0edba7d` in the failing run. Drills changed from `4edf38bf40` to `f854d68ad5`. These were successful HTTP responses, so an HTTP status or uptime check alone cannot detect the problem.
- **Older release and proof of concept.** An October 17 build (`76319ba`) also failed on Market Sizing after the switch. For the comparison, I changed only the old worker served by the test harness to resolve matching dotted page URLs to its own precached paths. All four old-client clicks worked. Both runs retained a completed synthetic drill and response (one of each before and after) and all six post-activation routes opened, including Progress. The harness change did not modify production or the app's source.

### Cause and repair

`src/components/AppNav.tsx:112–143` uses Next links. The page data for an in-app transition uses a URL like `/market-sizing/__next.market-sizing.__PAGE__.txt?_rsc=…`. The exported file cached at install is `/market-sizing/__next.market-sizing/__PAGE__.txt`. The Vercel rewrite in `scripts/prepare-vercel-deployment.mts:120–128` maps them to the same file on the server. The browser cache sees different keys. The release inventory includes 24 nested page payloads, including the not-found route.

`public/sw.js:110–113,137–138,160–172,239–268` removes query strings but leaves the dotted spelling intact. The precached document and canonical payload use cache-first. The dotted request misses that list and goes through stale-while-revalidate, allowing a new payload and its module references into the older running application. The old HTML still works on Reload. The generic error page removes the in-app update guidance. `next.config.mjs:7` also reuses a build ID based on package version across these deployments. Treat that as a compatibility risk to test independently.

**Recommended rollout**

1. Map the dotted aliases to their matching precached files using the actual export inventory, including nested paths and `_rsc` requests. Keep each running app on a consistent set of HTML, page data and JavaScript. When a generation's required asset is missing, recover explicitly instead of silently mixing releases.
2. Provide recovery for **already installed** old workers. A newly deployed worker can wait behind open clients. Make save-and-close guidance visible outside the ordinary app shell, on the error screen and in the update notification. Currently the longer instruction is an accessible label and the visible badge only says “Update ready” (`OfflineStatusIndicator.tsx:111–133,149–160`). Protect unsaved answers. Avoid reload loops, indiscriminate cache deletion and forced activation in the middle of practice.
3. Add a release gate using **two genuinely different builds**. Existing `offline-upgrade.spec.ts:9–68` changes asset names within one build. Exercise two open tabs, old and new workers, a previously visited and a cold route, prefetch, Back/Forward, offline navigation and rollback. Assert the correct heading, usable controls, zero uncaught page errors, unchanged saved answers and no current-generation page data served to an older app. Check activation after the last old tab closes.

## Findings in recommended repair order

**Evidence key** — Live means a production journey in a clean synthetic browser profile unless the regular profile is explicitly named. Local means a production export with equivalent app code. Simulated conditions are stated. High priority covers a blocked core workflow or a demonstrated loss of data. Medium covers incorrect results, unfinished work, misleading actions and significant interaction barriers. Lower priority covers narrower usability and resilience problems. Each item includes a way to check the fix.

### High · Prevent data loss

**02 · Standard Import can erase progress created after approval · Live**

In Settings A export empty Standard progress, select it and check the confirmation. In tab B finish and save a drill. A stays authorized. Select Import And Replace in A. Session and response counts both fall from one to zero. The confirmation never included that new session. Complete Restore did request a fresh review for the equivalent drill change. Bind Standard review to the affected stores' revision, check it inside the write transaction and invalidate stale approval even on same-count edits. A stale file must leave B's session untouched. See `LocalSettingsView.tsx:560–623,902–938` and `localProgressExport.ts:146–152`.

**03 · Progress-only restore silently drops another tab's work · Live, 320px**

In B create a numeric content pack, preview it and cancel a normal navigation warning. In A restore a progress-only Complete Backup. Both tabs redirect home. The pack editor reopens empty even though the selected scope describes progress. Warn before invalidating unrelated drafts and let the user finish or cancel the restore. Keep the privacy safeguard that removes obsolete private text after a confirmed clear. Check both the declined and accepted paths. See `LocalizedAppShell.tsx:29–36`.

### Medium · Protect answers, grading and session history

**04 · Several exits lose unsaved work · Live, 375px**

Type three answers in Questioning, switch prompts and switch back, or leave and use Back. Repeat with a Brainstorming reflection and with Target firms → Open Benchmark on Prep Plan. Text disappears with no warning. Apply the same dirty-state guard to prompt changes, links, Back and reload as appropriate. Cancellation must keep exactly what was typed. Do not persist private text without consent. See `QuestioningPractice.tsx:62–71,149`, `BrainstormingDrill.tsx:51–57,114`, `PrepPlanView.tsx:69,142`.

**05 · One click permanently discards the saved Full Case draft · Live**

Enable a private draft, enter a question, wait for the saved notice, then reload. Discard draft sits beside Resume draft. A single click deleted the only saved copy, from one record to zero, with no confirmation or undo. Confirm the specific draft and preserve it on cancel. See `FullCaseSimulation.tsx:254–266,565–566`.

**06 · A fast second click records another score · Live, repeated locally for Lessons**

For City Coffee use 3,000,000 people, 60%, 1, 365, $4, a sense-check, $2.628B and Plausible. Double-click Score Draft. Two identical 100-point attempts were stored 152 ms apart. In Concept Lessons, choose 720 on lesson one and double-click Check Answer for the same duplication. Save once per attempt ID. Enable a new attempt through an explicit retry or a meaningful change. Verify rapid clicks, double taps and repeated Enter. See `MarketSizingGuidedForm.tsx:237–261,483–488` and `ConceptLessonsView.tsx:147–166,369–374`.

**07 · Unitless additions accept percentages 100× apart · Live**

In [the deterministic addition drill](https://openprep.app/drills/session/?categories=arithmetic&tags=addition&count=2&feedbackMode=retry_first&seed=tries) the question is 990 + 375 with “No unit.” Separate fresh attempts gave full credit for both `1365%` and `136500%`. `1365 units` received a unit error. Scope legacy percentage compatibility to explicitly identified percentage questions. Verify ordinary unitless answers and existing percent packs separately. Preserve the Interview Math policy of retaining calculation credit and deducting only unit points for a wrong unit. See `validateAnswer.ts:55–66,89–92,189–192` and `validation.test.ts:210–217`.

**08 · Reload gives unlimited unrecorded retries · Live**

On the same two-question retry-first drill submit −99, reload, submit −100, reload and submit −101. All three got “Try again / Not recorded” on one question with zero recorded responses. A second miss without reloading was recorded. Save retry consumption with the draft and question identity. The second miss must count after either refresh or resume. See `ActiveDrillSession.tsx:148,577–592`.

**09 · A fully answered drill is missing from history until reopened · Live**

Complete the last answer in instant feedback, then use Exit to Drills before View summary. The app says submitted progress is saved. Progress shows no completed session, score or mistake record. A draft remains and reopening the exact drill finalizes it. Persist completion exactly once on the last recorded answer, or make the pending finalization explicit and recoverable from Progress. Test ordinary exit, refresh and immediate close. See `ActiveDrillSession.tsx:104–110,426–460,640–678`.

**10 · Rehearsal changes an edit into a new Fit story · Live and local**

With two saved stories, Edit one → Rehearse Without Saving → Finish → Save Story. The original stays unchanged and a third story appears. Retain the editing ID across rehearsal or explicitly offer Save as new. Confirm the original ID is updated and the count stays at two. See `FitPracticeView.tsx:238–246,265,328,473–479`.

### Medium · Keep settings, practice choices and navigation trustworthy

**11 · Removing a selected pack can strand users without drills · Live, 390px**

Install Example Retail Practice. Set Selected packs only, select it and save. Start a beginner business math revenue drill. Remove the pack under Installed → Manage. The confirmation mentions completed history. The saved pool becomes `selected_only` with zero IDs. The same drill now has no matches and only Exit to Drills. A second Settings tab can even save the deleted ID and report success. Restored preferences may also reference missing packs. Revalidate on save, removal, launch and restore. Offer a deliberate choice of replacement pack or built-ins and a direct settings link. See `QuestionPackPoolSettings.tsx:51–126`, `QuestionPackManager.tsx:328,699` and `questionPackPoolPreference.ts`.

**12 · Complete Restore can silently roll back a newer preference · Live**

A sets Light and approves a Complete Backup that includes preferences. B changes the theme to Dark. A still shows Light and restores without another review, overwriting Dark. Listen for storage changes and recheck the exact included preferences at apply time. A changed included value must invalidate review. Unrelated preferences should survive. See `ThemePreferenceSelect.tsx:16–25`, `completeBackupRestoreData.ts:14–25` and `completeBackupStorage.ts:257`.

**13 · A target of two sessions a week becomes twelve · Live, 375px**

In Prep Plan remove the default 5 with Backspace. The control immediately inserts 1. Type 2 and save. The stored weekly target is 12. Allow an empty editing state and validate the numeric range on blur or submit. Reopen to verify 2. See `PrepPlanView.tsx:314–325`.

**14 · Practice Percentages opens beginner Arithmetic · Live**

Miss one question on [this expert percentages drill](https://openprep.app/drills/session/?categories=percentages&count=1&feedbackMode=instant&difficulty=expert&seed=weakrecommend), then View summary → Practice Percentages. On a profile below the recommendation threshold the generic setup opens with Arithmetic selected. Its launch URL confirms Arithmetic. Adjust Settings also drops the previous choices. Carry the advertised category through the fallback, or label a generic setup link accurately. Verify the launched question as well as the page title. See `SessionSummaryView.tsx:79,319–328`.

**15 · Repeat actions lose the practice mode or timing accommodation · Local**

After a time-and-a-half beginner benchmark, Repeat Benchmark drops the accommodation and Adjust Settings goes to Drills. After a ten-question Daily Workout, Repeat Drill opens a generic tagged practice session. Preserve the selected timing and origin when repeating, or explain any change of mode before launch. Keep the original benchmark question selection. See `ActiveDrillSession.tsx:773–778` and `SessionSummaryView.tsx:503–507`.

**16 · More can cover the focused action · Live Google Chrome**

Open More via Enter, Tab to Benchmark, press Escape and tab past all seven links. More stays open after Escape, after leaving it and after an outside click at the tested 320, 390, 844, 1024 and 1279px widths. At 1024×768 Start Practice received focus while the centre of its hit area was under Settings. A click there can take users to the wrong place. Close on Escape with focus returned to More, and on outside interaction and focus leaving. Check pointer, touch, Shift+Tab, RTL and menu resize. See `AppNav.tsx:73–101`.

**17 · Enlarged labels overlap or clip despite a passing page-width check · Live Google Chrome**

A separate matrix measured the actual text areas of visible navbar items across ten app languages, eight widths (320, 390, 844, 1024, 1279, 1280, 1440 and 1680px) and four root font sizes. Of 320 combinations, **31** showed clipping or intersecting text bounds. All had zero page-width overflow.

| Root text size | Affected combinations out of 80 | Examples |
|---|---:|---|
| 100% | 0 | All sampled widths and languages fit. |
| 125% | 2 | French and Portuguese at 320px. |
| 150% | 8 | Includes German and Portuguese at 1280px. |
| 200% | 21 | English at 320, 390 and 1280px. German and Portuguese still collide at 1680px. |

At 320px with English at 200%, Dashboard is clipped and the four labels run into each other. The French 125% screenshot shows Exercices touching Progression. This is text enlargement, distinct from full-page zoom. Allow labels to wrap and adapt the number of visible columns to available text space. Add assertions on visible text rectangles and hit areas in `header-reflow.spec.ts:7–34`. Check that no two targets intersect and that their labels remain readable. See `AppNav.tsx:73–101,112–143`.

**18 · Mobile Fit actions appear to do nothing · Live and local**

On a 375×667 screen with two saved stories, Edit left the title 1,037px above the visible area. Rehearse left the start control at y=1,461px. At 320px, Rehearse Without Saving put it 1,870px below the top. Move focus and scroll to the editor or rehearsal section when invoked. Restore focus when cancelling. See `FitPracticeView.tsx:238–246,265,328,473–479`.

**19 · Preview Pack puts the result several screens away · Live**

Expand both content pack builders, fill the numeric one and choose Preview Pack. Focus stays on the button with no live announcement. At widths 320, 390, 768 and 1280 in an 820px-high viewport, the preview began at y=2,950, 2,588, 2,184 and 1,704 respectively, below the unrelated case editor. Place the result next to the active form or focus its heading and announce validation. Verify the first error and the success summary without hunting. See `QuestionPackManager.tsx:387–434,765`.

**20 · Market Sizing unit entry is easy to misread on mobile · Local with narrow viewport**

For City Coffee, `60` in the percentage assumption becomes 6,000%. A range warning appears but progression remains possible. The final currency answer asks for a decimal keyboard with no unit control. A bare `2628000000` scored 90/100, while `$2.628B` earned 100/100. The score difference follows the rubric. Actual availability of symbols depends on the phone keyboard. Add explicit unit choices, a visible interpreted-value preview and examples for percent and decimal conventions. Keep intentional out-of-range estimates possible. See `MarketSizingGuidedForm.tsx:372–389,1008–1011`, `marketSizingEvaluation.ts:249–294`.

### Timing and lower-priority usability

**21 · Sleeping or paused sessions distort time reports · Local, simulated clock**

Resume a saved Full Case two days later and finish. It recorded 172,800 seconds of duration. In a time-and-a-half benchmark, advance 7,600 seconds after the first answer. The remaining items correctly expired with 1,800 seconds of total solve time, but completion was recorded roughly 127 minutes after the start. A 15-second session could likewise end over 20 minutes later by leaving final feedback open. This may shift history and streak credit over midnight. Record active time separately from wall time and use the actual terminal event or deadline for credit. Test pause/resume and a midnight boundary. See `FullCaseSimulation.tsx:298,490–493`, `ActiveDrillSession.tsx:330,670–672`, `sessionCompletion.ts:13`, `wholeProductActivity.ts:200–204`, `progressAggregation.ts:514`.

**22 · Skip disappears while a retry is still pending · Live**

After the first incorrect retry-first answer, clear the field. Skip is gone and Submit is disabled. Progress requires guessing or exiting. Keep Skip available until a response is recorded. Check exactly one skipped response and no extra retry. See `ActiveDrillSession.tsx:611,1053`.

**23 · Exhibit keyboard and timer flow breaks at the answer · Live**

Enter in the answer field does nothing in either a single exhibit or a sprint. In a 375×667 sprint the timer was 809px above the screen while answering. Clicking Submit worked but left focus on the page body. The sprint still scored 3/3. Use one submit handler, move focus to feedback or the next question and keep a compact timer near the answer on short screens. See `ExhibitQuestionFlow.tsx:202–229` and `ExhibitSprint.tsx:413–480`.

**24 · Restore preview counts private data as progress · Live, 320px**

Save only Target firms. Export a progress-only Complete Backup. The same file's preview shows one progress record on-device, zero in the backup and one private record being retained. This implies a loss on an unchanged profile. Count the same progress stores on both sides and display private records separately. See `completeBackupRestoreData.ts:18–20`, `completeBackupStorage.ts:237`.

**25 · Feedback shows floating-point noise · Live plus deterministic local sweep**

The expert percentage drill displayed `8.03706249999999 pp` for `57.5% × 1.365 × 0.835 − 57.5%`, whose exact change is `8.0370625 pp`. A sweep flagged 151 suspicious decimal tails among 4,160 generated questions, including `875 × 18.4 = 16099.999999999998`. This count is a heuristic. All 37,440 localized formatted-answer round trips graded correctly. Format tolerant displays to meaningful precision while retaining exact strict answers and preserving parser round trips. See `answerFormatting.ts:6–10`, `questionGenerator.ts:79–80,241–249`, `starterTemplates.ts:973–983`.

**26 · Blocked device storage gives little explanation · Simulated restrictions, 360px**

With IndexedDB denied, a drill shows disabled answer controls and Retry without explaining the storage requirement. With localStorage denied, a theme choice silently reverts on refresh. Explain what failed, what is safely stored and how to retry. Avoid suggesting deletion of site data. Verify settings persistence after access returns. See `ActiveDrillSession.tsx:865,994`, `theme.ts:30–39`.

**27 · Failed backup creation reports the same error twice · Simulated worker failure**

Block the backup worker. “Complete backup creation failed.” appears twice. Retry after recovery worked. Use one actionable, announced failure per attempt and clear it after success. See `LocalSettingsView.tsx:834–835,1256`.

## Test evidence and remaining risks

| Area | Exercise and result |
|---|---|
| Release identity | Checked `open-prep-release.json` before and after release tests. Verified the downloaded release artifact's 240 inventory entries with the repository validator. Inventory SHA-256 `83502bbe5b53fa2c4b796ff69aa899cd2a276fa54ed46d4ed07ef6e32e000794`. |
| Live release suite | **36/36 passed together on the final isolated run**. Initial run during concurrent testing passed 34/36. Same-count Clear All confirmation timed out and passed both targeted repeats. Personal clear removed the private interface but the editor tab's return to Dashboard exceeded 15 seconds twice. It then passed the next targeted attempt and three isolated attempts. Treat redirect latency as a reliability risk. No retained private content was demonstrated by those timeouts. |
| Broader Chromium suite | **362/366 passed initially**, two workers. The four failures passed twice each with one worker (8/8). These covered identical-count personal edits, Full Case draft conflicts, Progress after a silent reset with a retained worker and stale pack installs. The cached local export was built from `f4f7ed5`, whose diff to the audited commit contains documentation and a header test only. Its artifact hash differs. The upgrade tests used the actual current artifact. |
| Routine live navigation | Ten links in each of 14 fresh or current-version configurations. Market Sizing, Exhibits, Case Practice, Content Packs, Progress, Formulas, Settings, Drills, Benchmark and Dashboard. **140/140** reached the destination with a main heading. No full document replacement, crash screen or page-width overflow was observed. This count excludes the affected regular profile and deliberate upgrade tests. Six Back, six Forward and three bursts of five clicks finished on the expected page. Skip to main content worked. |
| Browsers and layouts | Google Chrome 158, Edge 159, Firefox 155 and Playwright WebKit 26.6. Routine sweep included 320×568, 375×667, 390×844, 844×390, 1024×768, 1280×720, 1440×900 and 1680×976. Included cold, warm, pre-hover, worker blocked, offline, French, German, Arabic RTL and Simplified Chinese. The language and text-size matrix is separate. These configurations were sampled across engines. |
| Practice | Daily Workout, timed and accommodated benchmarks, mixed drills, Interview Math, unit/percent feedback, retry, session exit, saved summaries, repeat actions, recommendations and mistake review. Covered correct, incorrect, skipped and incomplete work. Interview Math retained calculation credit under the intended policy. |
| Cases and exhibits | Prep Plan, Fit, Lessons, Questioning, Structuring, Brainstorming, Synthesis, a five-stage Full Case with draft resume, Market Sizing, individual exhibits and a three-question sprint. Completed and persisted representative journeys. |
| Data and recovery | Standard and Complete import/export, multi-tab saves, private clears, progress reset, preferences, pack creation, download, installation, replacement and removal, malformed import, damaged-pack archive, offline reopen, worker retry and simulated unavailable storage. Invalid file rejection and stale Complete Restore protection for saved drill changes worked. |
| Visual and accessibility | Light and dark screenshot baselines, keyboard flows, header localization, focused controls, contrast, narrow layouts, enlarged text, long translations and RTL. The additional text-boundary test exposed the overlap even with green page-width checks. |

### Performance and release improvements

- **First remove redundant page-data work.** The October replay made 31 new-generation dotted alias requests during the old-client phase. The isolated worker mapping made zero. Reuse the installed data rather than adding duplicate downloads. Measure cache misses and uncaught errors alongside response times.
- **Preserve responsiveness under load.** A 7,000-attempt replacement took 2,035 ms from confirmation to redirect in the busy run and 879 ms in the isolated run. The 3,001-mistake notebook operations measured 17/10/16 ms and 3/2/2 ms respectively. These are individual lab measurements. Keep the current worker reuse. Add separate timings for storage, invalidation, route completion and restored interactivity, especially in a background tab. Keep diagnostics local and free of user answers.
- **Expose recovery during an update.** The older test profile showed “Update ready” before navigation, then the generic error page. A visible explanation with the all-tabs remedy would help people already on older builds. Do not rely on a hidden description or ask users to wipe progress.
- **Measure things the current checks miss.** Assert the actual clicked destination, new heading, visible focus and successful first input. Test data changes between preview and commit, double activation after a fast save, dirty forms, transition across true builds, text collisions and long-suspended tabs. Track the transient failures separately and avoid solving them solely by increasing test timeouts.

### Boundaries and evidence

The regular Chrome observation was limited to navigation, reading the app's error and worker status, and closing the temporary tab. I did not deactivate extensions, clear caches, force a worker update or close the user's existing tabs. The recovery was verified in disposable profiles. The exact contents of the old user cache were not copied. The local October and November builds reproduce the failure mechanism independently and have their own cache identifiers.

Mobile sizes were simulated. Native iOS/Android keyboard behavior, a physical screen reader, OS-level PWA installation and recovery on the user's original profile after closing all tabs remain unverified. Testing reflects the named release. Concurrent local Market Sizing edits and snapshots were outside this audit. Source references use the release revision. Coverage is limited to the described journeys, generated cases, configurations and devices.

Local evidence is under `.runtime-cache/dec13-navigation/`, `.runtime-cache/dec13-practice/`, `.runtime-cache/dec13-case/` and `.runtime-cache/dec13-data/`. The companion evidence archive contains selected isolated-profile outputs. It excludes browser profiles, the user’s original screenshot and personal progress. For triage start with `upgradeNov.log`, `pinNov.log`, `upgradeOct.log`, `*-requests.json`, `labels.json`, `focus.log`, `practiceReplay.log`, `stale.log` and `liveFinal.log`. The audit made no release, code commit or GitHub push.
