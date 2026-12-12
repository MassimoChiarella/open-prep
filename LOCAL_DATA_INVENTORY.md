# Open Prep Local Data Inventory

Status: Frozen implementation contract for complete backup and shared-device clearing

Open Prep has no account, server synchronization, or external learner-data service. The data below remains in the current browser profile unless the user exports a cleartext file. Browser-local does not mean permanent or encrypted: browser, operating-system, and storage policies may evict or clear data even after a persistence request, and another person with access to the same browser profile may be able to read it.

Production-only Vercel Web Analytics reports static page views with query strings and fragments removed from the reported page URL, along with standard visitor metadata. It does not read or transmit the local records inventoried below. See the [privacy disclosure in README.md](README.md#privacy-and-local-data).

## IndexedDB

Database: `consulting_math_drill_tool`

IndexedDB version 14 retires writers that lack the shared revision counter. Upgrading preserves existing records. The coordination store tracks a revision for saves and a generation for destructive replacements. These counters stay on the device and are excluded from backups.

| Store | Data | Classification | Standard Progress Export | Complete Backup |
| --- | --- | --- | --- | --- |
| `drill_sessions` | Settings snapshot, question IDs, optional question/draft snapshot, responses, score, timestamps | Practice progress; answer text may be present | Included | Included with progress |
| `responses` | Raw answer, normalized answer, timing, errors, skill metadata | Practice progress | Included | Included with progress |
| `benchmark_results` | Benchmark identity, score, difficulty, timing policy, timestamps | Practice progress | Included | Included with progress |
| `user_settings` | Explicitly saved drill defaults | Preference/progress | Included | Included with progress |
| `market_sizing_attempts` | Inputs, final answer, score, optional self-review note | Practice progress; `note` is private free text | Included, with `note` removed from newly generated schema-v4 Standard exports | Note requires Private Text selection in the new format |
| `exhibit_attempts` | Raw answer, result, score, timing policy | Practice progress | Included | Included with progress |
| `mistake_notebook` | Prompt/answer snapshot, raw answer, errors, retry state | Practice progress | Included | Included with progress |
| `retry_schedules` | Due dates and retry intervals | Practice progress | Included | Included with progress |
| `practice_records` | Case attempts, preparation profile, Fit stories, optional full-case drafts | Mixed progress and private text/profile | Included except private records | Fit stories, preparation profile, and full-case drafts require Private Text selection |
| `question_packs` | Imported pack content and repository-catalog provenance | User-installed content; readable authored text | Excluded | Requires Installed Packs selection |

Standard Progress Export remains import-compatible with schema v3/v4. A newly
generated schema-v4 Standard export includes the nine progress stores, excludes
`question_packs`, and removes Fit stories, preparation profiles, full-case drafts, and
market-sizing notes. Older supported files may still contain fields permitted
by their original schema and are disclosed during import review. Standard imports preserve existing private records and notes excluded from their scope. Standard export validates its own result before offering a download; larger histories use the Complete Backup workflow below.

## Browser preferences

| Storage | Key | Value | Backup behavior |
| --- | --- | --- | --- |
| `localStorage` | `consulting_math_locale_preference` | Locale or Auto | Complete Backup Preferences selection only |
| `localStorage` | `consulting_math_theme_preference` | System, Light, or Dark | Complete Backup Preferences selection only |
| `localStorage` | `open_prep_timing_accommodation` | Standard, 1.5x, 2x, or Untimed | Complete Backup Preferences selection only |
| `localStorage` | `open_prep_question_pack_pool` | Built-in-only, built-in plus selected packs, or selected-packs-only mode with up to 200 pack IDs | Complete Backup Preferences selection only; missing legacy values normalize to built-in-only |

Timing stores only the functional policy identifier, never a diagnosis or reason. Missing, invalid, and legacy timing values normalize to Standard.

## Excluded transient data

- The Progress view can reuse sorted notebook records while it is mounted. A change to the database revision or generation invalidates that snapshot. Leaving the view releases its worker and cached records.

- `sessionStorage` nonce keys matching `consulting-practice:<scope>:nonce` select fresh deterministic practice variants. They are not progress and are never backed up.
- Unsaved React state, including current form drafts, unsubmitted answers, scratchpad text, and authoring-builder edits, is not backed up. An explicitly saved full-case draft is a private `practice_records` entry and follows the Private Text scope.
- CacheStorage contains static app files, routes, the catalog, and resources opened on demand. It contains no authoritative user record and is never backed up.
- Service-worker cache-ready markers and generated release metadata are application artifacts, not user data.
- Files already downloaded by the user are outside browser storage control and cannot be recalled or cleared by Open Prep.

## Backup scopes

Complete Backup always includes the selected progress stores and exposes three independent, unchecked optional scopes:

1. **Private Text**: Fit stories, preparation profile, saved full-case drafts, and optional free-text notes.
2. **Installed Packs**: every validated `question_packs` record, including app-owned catalog provenance.
3. **Preferences**: locale, theme, remembered timing policy, and question-pool selection.

Each complete-backup file is bounded to 40 MiB, 10,000 records per ordinary store, 200 packs, 20,200 total records, 10,000 items per nested collection, and 100,000 characters per string. Larger histories are partitioned into numbered files; a complete set supports up to 64 files and 128 MiB of serialized JSON. These aggregate limits apply to both creation and restoration. The app never prunes history to fit a backup. If the set exceeds capacity, keep existing backups before removing any history or large installed packs.

Download every numbered part, then select every part together in Restore Complete Backup. A part uses the `open-prep-complete-backup-part` schema-v1 envelope with an embedded complete backup, one-based part number, total part count, set ID, and SHA-256 checksum over its content and metadata. The set ID is the SHA-256 checksum of the ordered embedded-backup checksums. Every part must agree on export time, optional scopes, and preferences. Missing, repeated, mixed, corrupted, or duplicate-record parts are rejected before any write. A session record and its question/response snapshots remain intact within a part; separate response records may occupy another part. All parts are validated and restored in one atomic IndexedDB transaction so related records cannot become partially visible. Single-file schema-v1 complete backups remain compatible.

Validation rejects malformed, oversized, unsupported, checksum-invalid, or internally inconsistent input before any write. Missing or unselected sections preserve existing local data. Full-set creation and restoration use an in-memory snapshot; the aggregate cap bounds file input, not all temporary memory used by the browser.

Complete Backup and Standard Progress Export are UTF-8 JSON and readable cleartext. Export creation and validation remain offline and make no network request.

## Clear scopes

| Action | Removes | Preserves |
| --- | --- | --- |
| Personal Data | Fit stories, preparation profile, full-case drafts, and private optional note fields | Math/case attempts, benchmark/exhibit/sizing scores, retry history, packs, non-personal settings, preferences, caches |
| Reset Practice Progress | All nine progress stores, matching existing reset semantics | Installed packs, locale/theme/timing/question-pool preferences, caches, downloaded files |
| Clear All Saved App Data | All ten IndexedDB stores and the four durable preference keys | Static CacheStorage assets and files already downloaded by the user |

Every destructive action previews affected counts and requires separate explicit confirmation. Multi-store changes are atomic. Personal Data, Clear All, practice reset, and progress replacement broadcast on `open-prep-local-data`, with `open_prep_local_data_invalidation` as a storage-event fallback. A failed database mutation sends no success message. If preference removal fails after a successful database clear, invalidation still occurs and the preference failure is reported separately. Other tabs discard rendered private text and navigate to neutral state after successful invalidation; existing storage handles reject resumed writes from stale work.

## Compatibility

- Legacy records with no timing policy are Standard.
- Standard Progress Import continues to accept supported v3/v4 files.
- Complete Backup uses its own versioned envelope and explicit section presence; it does not silently widen Standard Export.
- Unknown future required sections or versions fail before mutation. Optional unselected sections never imply deletion.
- Standard imports reject extra stores, including installed packs. A Complete Backup preview shows whether a section will be kept, populated, or emptied. If a selected preference cannot be read, prepare the file again after resolving the read failure or excluding preferences.
- Review reset, clear and restore previews again after a concurrent save, even when the record counts are unchanged. Preferences use separate browser storage and may still require a retry after the database transaction succeeds.
- Two review schedules for one mistake block Complete Backup even if they would occupy different files. Review individual records to archive and remove the extra schedule. Records with unsupported keys are listed separately and cannot be removed automatically.
