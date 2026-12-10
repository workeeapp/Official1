# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-12-10 — Generic Monitoring closure pass. Three product decisions locked (composite edge, same-poll one notification / first-event action only, fixed-title one task per watch). **Not committed. Not pushed. Not deployed.** Prompt sync not run. Comprehensive Validation Gate still **NOT COMPLETE**.

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` — local HEAD matches `origin/feat/reminder-recurrence` |
| **HEAD / origin** | **`512caa5`** (`docs(attachments): record File/Photo P0 and P1 closure`). Generic Monitoring, including Mashov structured facts, is **uncommitted working-tree work** on top of that commit. **Not deployed** |
| **Latest on origin (newest first)** | File/Photo closure docs `512caa5` · Attachments Live sendChat `c64b89c` · **P-Out A/B** `b4a3fea` · **Semantic Authority** `370896d` · Tips A+B docs `72a6c0b` · **P2** `ae8d461` · **P0c** `48c2101` · **F5b** `2319e15` · **Hapoel/UWM** `18529c6` · … |
| **Deploy / Live-validated** | **Generic Monitoring** is implemented locally and **not committed / not pushed / not deployed**. Prior S5 Live **17/17** and offline **292/292** stand; this closure did not re-run that full Live suite. Closure eval-db is `generic-monitoring-engine` on `workee_test` :5436 with WhatsApp outbound disabled. **M7 L1–L3** = Live backend behavioral PASS on Official1-live (2026-12-08). **No** origin tip claimed deployed |
| **Audit** | Unified System-Wide Audit **accepted as baseline**; gap closure continues one unit at a time |
| **Pilot release gate** | **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** — **NOT COMPLETE**. Suite PASS ≠ Pilot Ready. Stage 6 **cannot override** incomplete Gate |
| **This work unit** | **Generic Monitoring closure** — S5 engine path retained; Mashov `mashov.grade` expr + three locked decisions below. **Awaiting human closure approval.** No commit, push, deploy, or prompt sync |
| **File/Photo P1** | Same-turn create-and-file — committed locally **`0711ae787dfb699ea982f09ae89a77217d28e9e0`**. **Not** pushed/deployed. **`lucy:sync-prompt` not run** |
| **File/Photo P0** | Five-arm Live Coverage Matrix harness — committed locally **`358f72a1a7e5cb50a9faddf13b9bf07c78388f08`**. **Not** pushed/deployed |
| **F19 (prior)** | Shared-list delete ACL — committed locally **`a790601`**. **Not** pushed/deployed. Soft Try WIP preserved unstaged |
| **M7** | Flag **on** Official1-live only; offline/eval-db accepted earlier; **L1–L3 Live backend behavioral PASS** (2026-12-08). **Not** WhatsApp Desktop. Hard batch-open cap **15s** |
| **CP1–CP3** | **CLOSED** on origin (`c9dcd51` + harness/soft-try wirings); CP1 remains **PARTIAL**; local Live artifacts retained / not re-run this unit |
| **EI / P0c / P2** | **P0c** `48c2101` on origin (Weather+Market; Flights Live **deferred**, not failed). **P2 Places+Weather** `ae8d461` on origin (Live 3/3 recorded). **Not** full EI-Pilot; gate still **NOT COMPLETE** |
| **Hapoel / F5b** | **On origin** (`18529c6` · `2319e15`). **Not deployed.** Do **not** describe as pending commit |
| **Soft Try S2 observability WIP (uncommitted)** | Offline S2 loss **fingerprint** case in `soft-try-settlement-observability.offline.test.ts` only — spies/Live scoring SoT already `ca7a96c` / `ea48734` |
| **Deferred local WIP (not this unit)** | Soft Try stale-show; F1 reminder DeliveryAttempt sourceKey; Prospect cold first-value brief; Soft Try hunks in `chat.service.ts` / `show-button-dump.ts` — **preserve untouched** |
| **Explicitly DEFERRED (not Active next)** | **Model Selection & Runtime Routing** · **Excel** Pre-Pilot candidate (adopted earlier, **not** immediate queue) |
| **OPEN (not next)** | **Dynamic Runtime Source Discovery** — separate from Model Routing; shadow-first research only; **not** the next implementation unit |
| **Active gate** | Comprehensive Validation gate **documented / NOT COMPLETE**. Soft Try Share theme **not** fully closed. **WA-Templates-P0** deferred (cloud + template-capable WA account) |
| **Single next action** | **Pending explicit approval.** Tip-unit-only push Official1-live remains **BLOCKED** |

---

## Generic Monitoring & Notification Architecture — IMPLEMENTED & LIVE-VALIDATED locally (uncommitted, 2026-12-10)

**Status:** **IMPLEMENTED & LIVE-VALIDATED locally (uncommitted)** on `feat/reminder-recurrence`. **Not committed. Not pushed. Not deployed.** Production DB and active production watches (Hapoel `ddc2de5f`, daily weather, Mashov) **untouched**. Canonical detail: roadmap §7 «Generic Monitoring & Notification Architecture».

**Evidence (post-fix):**
- **Live model-in-the-loop `sendChatMessage` (`workee_test` :5436, `WORKEE_DISABLE_WHATSAPP_OUTBOUND=1`, CP1–CP3 captured):** `tests/generic-monitoring-live.live-sendchat.eval-db.test.ts` **17/17 PASS** across all 10 Hebrew & English categories (`S1a`–`S10`, including **S5** tomorrow HE `dayOffset: 1`, **S5b** today EN `dayOffset: 0`, **S5c** day+2 Haifa + `TSLA` HE `dayOffset: 2`, **S5d** tomorrow London + `TSLA` EN `dayOffset: 1`). Fixed composite/child relative-date grounding (`shared/src/llm-message.ts` preserving explicit `dayOffset: 0` & per-child `place`/`symbol`/`child`/`aspects`; `compose-facts.ts` & `watch-expr.ts` passing computed `targetDate` to `fetchWeatherFacts`; `monitoring-adapters.ts` fixing broken `loadComposeFacts` argument names; `compose-condition.ts` preserving `symbol`+meta in `normalizeMarketPriceForLiveQuote`; `LLM.action.json` + `chat.service.ts` runtime rules).
- **Offline/Unit:** **292/292 PASS** across 17 suites (15 monitoring/scheduling/recurrence/delivery/UWM suites + `llm-config` 22/22 + `source-encoding` 4/4).
- **Isolated `eval-db` (`workee_test` :5436, WA outbound disabled):** `generic-monitoring-engine.eval-db.test.ts` covers S5 composite day-offset (#11), `mashov_new` + deferred task (#12), per-grade notify identity (#13), and fixed-title one task per watch (#14). Closure re-run result is recorded under **Closure pass** below.
- **Live setup (2026-12-10):** `generic-monitoring-mashov-grade-expr.live-sendchat.eval-db.test.ts` **1/1** — Hebrew «מתמטיקה מעל 84» persisted `expr` `mashov.grade` entity יואב qualifier מתמטיקה compare `gt` const 84. No prompt sync. S5 Live 17/17 was not re-run in this closure.
- **Product decisions (locked 2026-12-10, behavior not redesigned):**
  1. **Composite edge stays hold-once.** Once `lastReportSha` is `composite:hold`, a new qualifying child grade does not send another edge notification (`composite_edge_already_holding`). Level mode can send again only because the composite is still true, not because the grade is a new event.
  2. **Same poll, one notification, first event only for actions.** Several qualifying Mashov grades in one evaluation produce one gate (`skipSend: false`) and one `shaAfterSend`, the first fresh event id. `fireDueReminders` executes `on_trigger_actions` for that fingerprint only. The other fresh ids are stored in `monitorState.satisfiedEventIds` and do not receive their own action execution on that fire or a later one. This is an accepted limitation.
  3. **Fixed title, one task per watch.** Deferred `lists.add` with a static title stays one task. A later qualifying grade still notifies, and the action ledger records `skipped_duplicate_title`. No per-grade titles and no new fact binds (`mashov.grade` is not in `ALLOWED_FACT_BINDS`).
- **Remaining outside this closure:** `lucy:sync-prompt` not run. `web_monitor` `match_predicate` is schema-only. No Live AviationStack flight arm. No public inbound webhook route. Excel, documents, and Dynamic Runtime Source Discovery were not in scope. Production watches untouched.

### Closure pass (2026-12-10)

Focused regression after the three decisions were locked. Engine behavior was not changed to satisfy these tests.

| Suite | Result |
|---|---|
| `structured-eval-facts.offline.test.ts` | **10/10 PASS** |
| `compose-condition.test.ts` | **49/49 PASS** |
| `generic-monitoring-engine.offline.test.ts` | **18/18 PASS** |
| `generic-monitoring-engine.eval-db.test.ts` (`workee_test` :5436, WhatsApp outbound disabled) | **14/14 PASS** (#11 S5 composite day-offset, #12 `mashov_new`, #13 per-grade notify, #14 fixed-title one task) |

Prior S5 Live **17/17** and the earlier offline **292/292** were not re-run in this pass. Eval-db logs still show pre-existing `prisma.tip.update` noise and one reminder-update miss inside test 3; assertions passed. Those were not investigated.

### Generic Monitoring — remaining-requirements capability matrix (2026-12-10)

| Requirement | Implemented | Validated | Notes |
|-------------|-------------|-----------|--------|
| **S5 composite / relative dates** | Yes | **Yes** — Live 17/17, offline 292/292, eval-db #11 | Closed; do not re-run unless regression |
| **Mashov/Yoav conditional task** | Yes, with locked limits | Live setup 1/1 + eval-db #12–#14 + structured-facts offline | `mashov.grade` expr is the numeric path. `mashov_new` remains whole-report. Locked: composite edge does not re-fire while holding; same poll is one notification and only the first event id is executed as an action; fixed title is one task per watch |
| **NL → watch + deferred capture (Mashov)** | Prompt + schema | **Live 1/1** | Same harness. Without Mashov login filings the model asks for credentials and does not save the watch (observed, then re-run with fixture filings only). |
| **Semantic eval during active monitoring** | Partial | Partial | **`web_monitor` poll:** `enrichCandidatesWithModelExtract` + `extractValidatedEventCandidates` on new page evidence (`uwm-event-candidate-extract` 22/22). Hard filters: `itemMatchesSpec` (entities/geo). **`match_predicate`:** schema only — **not evaluated** in backend |
| **PIE / Value Discovery / IO / InitiativePreference** | By design separate | Read-only OK | Watches = `reminders` + `fireDueReminders`; **no** parallel `InteractionOpportunity`. Setup turn uses normal `sendChatMessage` → PIE/Soft Try/Tips unchanged. Fire path headless (`executeWatchTriggerActions`); **no** proactive slot on poll fire |
| **DDA (Model→ACTION→Engine)** | Yes | Partial | Deferred actions captured only via model `on_trigger_actions`; engine validates owner-only allowlist + consent at exec; **no** server NL interpretation |
| **Flight delay scenario** | Yes | Partial | `flight_eta` / `flight_changed` + eval-db #6 (mocked `fetchFlightEtaWatch`); `compose-condition` unit tests. **No** Live model arm with real AviationStack in this unit |
| **Generic action reliability** | Yes | Yes | `onTriggerExec` ledger per fingerprint; notify vs action independence; `DeliveryAttempt` + `claimDeliverySend`; `watch-trigger-actions` offline 12/12; eval-db #9 + hybrid ledger |

**Single next action:** Human closure approval of this uncommitted unit. Do not commit, push, deploy, or sync prompts until that approval is explicit.

---

## Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate

**Status:** **NOT COMPLETE** (2026-12-01 docs entry). Mandatory **before any Pilot approval**.

**Canonical:** `docs/LUCY_MASTER_ROADMAP.md` §5 (after TQ, before Pilot Readiness) · `docs/qa/README.md` · `docs/qa/test-layer-contract.md`.

**Does not close because:** existing offline/eval-db/Live suites pass; System-Wide Audit baseline alone; TQ alone; UWM alone; P2 Places+Weather alone (focused selection only).

**P0c:** **committed** `48c2101` (Weather+Market Live PASS; Flights Live **deferred**, not failed). Stale “P0c uncommitted” status corrected.

**P2 Places + Weather (this unit):** Live `ei-p2-places-weather.live-sendchat.eval-db.test.ts` **3/3 PASS**; CP1–CP3 each arm; report `.tmp-ei-p2-places-weather-live.json`. **Limitations:** not full EI-Pilot / Market / Jewish / same-thread multi-turn contrast; not uncertainty/conflict/forceRefresh; Act non-reg omitted; not WhatsApp Graph E2E; not Flights; weather tip compose may add auxiliary LLM on W-select. Master Roadmap **sequence unchanged**.

**Evidence already mapped as inputs (Partial, not gate closure):** CP1–CP3 · EI-P0 / EI fault T1–T6 · EI-Freshness-P0/P0b/P0c · **P2 Places+Weather** · UWM/Hapoel · UPI/NI-B4 · Soft Try/Tips/H1b/G4/G5/PIE · Act + Task–Reminder · Orch/WA-Invite · `docs/qa` tracks. See roadmap gate §8 mapping table.

---

## M7 — WhatsApp send-time media grouping — Live backend behavioral L1–L3 PASS (2026-12-08)

**Status:** **Live backend behavioral validation PASS** on **Official1-live** (docs closure this unit). Engine already existed; flag enabled earlier on Live `.env` only (`WHATSAPP_MEDIA_GROUP_BY_SENT_AT=true`, `WHATSAPP_MEDIA_GROUP_WINDOW_SECONDS=10`). **Not** a git commit of the flag. **Not** WhatsApp Desktop UI validation. Hard batch-open cap remains **15 seconds** (`MEDIA_BATCH_MAX_MS`).

**Method:** Graph API media uploads → HMAC-signed (`X-Hub-Signature-256`) POSTs to Live `http://127.0.0.1:3003/api/whatsapp/webhook` as speaker `טל` (`…5812`). Same production path: webhook → `inboundBatcher` / `mediaBatchHoldUntil` → download → `sendChatMessage`.

| Arm | Result | Key evidence |
|-----|--------|----------------|
| **L1** co-sent (same `sentAt`, delivered ~5s apart) | **PASS** | Wall sends `23:56:27.819Z` / `+5.031s` / `+5.017s` + text `23:56:38.925Z`; logs `media_batch pending=1→2→3→4`; one `chat_start … files=3`; **3** Attachments (`9f78c087`, `6c1265e1`, `8bfaa070`) + **3** AttachmentLinks → **1** filing `67415f8d` (`בדיקת M7L1-1796687783019`); no dups |
| **L2** after grouping window | **PASS** | New send `23:58:25.832Z`; separate `chat_start … files=1`; **1** Attachment `e3c02a0d` → filing `8c6036d2` (`M7L2-…`); L1 filing **still exactly 3** links |
| **L3** single file | **PASS** | Send `23:59:15.722Z`; `files=1`; **1** Attachment `322ae128` → filing `07162ae8` (`M7L3-…`); ordinary path preserved |

**Prior evidence (unchanged):** offline `whatsapp-media-grouping` + multi-file batch suites; eval-db M7 real-path grouping (flag-on harness).

**Not claimed:** WhatsApp Desktop / consumer Graph multi-select album E2E; album-ID parser; File/Photo **intent** product bugs; deploy of any new commit for M7; Official1 (dev) `.env` flag-on.

**Canonical product note:** `docs/features.md` §16.

---

## File/Photo Intent — P0+P1 COMPLETED locally (2026-12-08)

**Status:** **COMPLETED locally** on `feat/reminder-recurrence`. **Not pushed. Not deployed.** `lucy:sync-prompt` **not run**. Comprehensive Validation Gate remains **NOT COMPLETE**. Canonical detail: roadmap §7 «File/Photo Intent».

| Unit | Commit | Notes |
|------|--------|--------|
| **P1** | `0711ae787dfb699ea982f09ae89a77217d28e9e0` | SAME-TURN CREATE+FILE — `LLM.config.json` + `LLM.action.json` + runtime `ATTACHMENTS_RULE` |
| **P0** | `358f72a1a7e5cb50a9faddf13b9bf07c78388f08` | Five-arm regression harness `attachment-intent-regressions.live-sendchat.eval-db.test.ts` |

**Production path:** `ATTACHMENTS_RULE` is **runtime-critical**; JSON prompt files are SoT/seed alignment; `LLM.action.json` `systemMessage` prose is **not** the runtime instruction path; DB Lucy instructions lag until authorized sync.

**Evidence previously obtained (not re-run during Unit 3 docs):** P0 **5/5** (incl. post-P1 P0-3) · full attachment-intent **13/13** · destination-ladder offline **4/4**.

**Limitation (P0-1):** DB contact/attachment link may succeed while spoken verification reports failure.

**Not claimed:** push; deploy; prompt sync; Gate closure.

---

## Semantic Authority + P-Out A/B — COMMITTED + PUSHED (`370896d` · `b4a3fea`)

**Status:** **Committed and pushed** to `origin/feat/reminder-recurrence` (on origin; local tip may be ahead with F19). **Not deployed.** **Not Live-validated** (P-Out A/B = `sendChatMessage` eval-db with stub LLM).

| Commit | What |
|--------|------|
| `370896d` | Model sole SEM; Backend ENF; `high_risk_consent` THIS-turn; P-Mass structured (no NL mass lexicon) |
| `b4a3fea` | P-Out A/B integration proofs via `high-risk-gate-sendchat.eval-db.test.ts` (+ P-Mass multi-id remove) |

**Not claimed:** Deploy; Live model-in-loop SEM/P-Out; closing Comprehensive Validation Gate.

---

## Hapoel / UWM incident fix — ON ORIGIN `18529c6` (not deployed)

**Status:** Implemented + validated + **on origin** as **`18529c6`** (pushed with later stack through `b4a3fea`). **Not deployed.** Do **not** describe as pending commit.

**Architecture:** Model proposes structured event candidates from retrieval prose; Backend independently validates calendar/TZ/UTC and arms only on trusted `eventAt`. Hapoel multi-row listing = regression fixture only (no sports-specific production path).

**Files (unit scope in `18529c6`):** `uwm-event-candidate-extract.ts` (new); `semantic-web-monitor.service.ts`; `uwm-create-bootstrap.ts`; `reminder-fire.ts` (prefer engine UWM body — surgical hunk); `chat.service.ts` (WEB MONITOR P1 prompt — surgical hunk); `LLM.action.json` (description); tests `uwm-event-candidate-extract.offline.test.ts` + hapoel-like eval-db multi-row + `uwm-hapoel-incident-live.live-sendchat.eval-db.test.ts`; docs snippets in that commit.

**Evidence:**
| Layer | Suite | Result |
|-------|-------|--------|
| Offline | `uwm-event-at` + `uwm-wave1-reliability` + `uwm-event-candidate-extract` | **58/58** |
| Eval-db | `uwm-wave1-hapoel-like-bootstrap` (single-prose + multi-row/model) | **2/2** |
| Live | `uwm-hapoel-incident-live` (L1 multi-event · L2 P1 intent · L3 uncertain · R1 regex-gate) | **4/4** |

**Product locks applied:** P1 solo `time_before_event` 2880; quiet background acquire; no relative countdown without verified `eventAt`; absolute local wall in engine body; missed → at most one honesty notify. Thin Backend objective-strip guard **not required** (Live L2).

**Known Limitation — Regex-gate stale-single-summary:** If deterministic `extractEventAtFromRetrievalText` stamps any `eventAt`, model enrich is skipped. A stale single-prose “next event” summary can therefore win over multi-row truth. Multi-row Hapoel-like corpus left regex null (model ran). **Out of scope to fix in this unit.**

**Not claimed:** Deploy; fixing the regex-gate limitation; unrelated Soft Try / Hybrid WIP on `chat.service.ts` / `reminder-fire.ts`; complete EI track under the Comprehensive Validation gate.

---

## CP1–CP3 Live evidence standardization — CLOSED (gap-fix `c9dcd51` — on origin)

**Status:** **On origin** (ancestor of `b4a3fea`). Harness + offline helpers (`a4a4a25`); soft-try wiring (`ea48734`); shopping · g2 · ei-p0 wirings (`c9dcd51`). Existing local Live reports + `.tmp-*-cp-*` side files — **not newly re-run** this sync.

**What:** Shared `captureLiveTurnCheckpoints` / `captureMainLiveTurnCheckpoints` on existing `createLlmCallRecorder` — CP1 liveFacts+instructions+utterance (**PARTIAL**), CP2 raw reply, CP3 final reply+applied; correlatable `correlationId`; privacy-safe JSON + gitignored side files under `backend/scripts/.tmp-*-cp-*`.

**Upgraded first:** `shopping-intent-persist` (Act) · `soft-try-vs-tip-share` (proactive) · `g2-p0-filing-lifecycle` (Memory) · `ei-p0-use-what-we-have` (EI).

**Gate mapping:** Standard for Types A/B/C under Comprehensive Validation — **Partial** coverage until more suites + stronger CP1.

**Not claimed:** Full-wire CP1; PIE decision-time inputs; all Live suites upgraded; Live re-run this unit; deploy.

---

## EI fault-injection T1–T6 — ACCEPTED (local; not committed)

**Status:** Evidence **accepted** (2026-11-29). Test/harness-only; **not committed / not pushed**. offline + eval-db test/harness paths (eval-db cases use stub LLM where applicable) — **not** broad Live model-in-loop coverage.

| Unit | Files | Result (reported) |
|------|-------|-------------------|
| **T3 + T4** | `backend/tests/external-cache-singleflight.offline.test.ts` | external-cache-singleflight suite **10/10**, including T3/T4 additions |
| **Weather offline** | `backend/tests/ei-fault-injection.offline.test.ts` | Offline **1/1** (`resolveWeatherMessages` forecast throw → catch Hebrew) |
| **T1/F3** | `backend/tests/ei-fault-f3-shopping-weather.sendchat.eval-db.test.ts` | Eval-db **1/1** (shopping persist + weather fail; no auto-ESD) |
| **T2/F5** | `backend/tests/ei-fault-f5-partial-apply.sendchat.eval-db.test.ts` | Eval-db **2/2** (F5a compensate; F5b retry no-dup) |
| **T5** | `backend/tests/ei-fault-t5-sequential-live.sendchat.eval-db.test.ts` | Eval-db **1/1** (weather OK → web empty; ordered trace; final reply) |
| **T6 v1** | `backend/tests/helpers/ei-fault-honesty.ts` · `backend/tests/ei-fault-honesty.offline.test.ts` (+ wire into F3/T5/weather/F5a) | Offline honesty **13/13**; wired F3/T5 → `truthful_partial`; weather → `truthful_failure`; F5a → `hard_failure_no_reply` only |

**T6 v1:** Deterministic, **test-only**, cue-based conversational honesty scoring (five classes + separate execution outcome). **No** LLM judge; **no** production runtime import.

### F5b cross-domain compensate — ON ORIGIN `2319e15` (not deployed) — 2026-12-04

**Status:** Product fix **on origin** as **`2319e15`** (pushed with later stack through `b4a3fea`). **Not deployed.**

**Behavior:** When a later core domain (`reminders` | `directory`) throws after earlier same-ACTION list/reminder creates, engine soft-deletes eligible created rows (exact id allowlist; no itemKey dedupe; no filing/shell/nested), returns honest ApplyResult (`cross_domain_created_then_compensated` / `later_domain_failed`), and HTTP 200. Retry of the same ACTION then yields **one** shopping item + **one** reminder.

**Files:** `backend/src/services/cross-domain-compensate.ts` (new); wire in `chat.service.ts`; offline `cross-domain-compensate-candidates.offline.test.ts` + `cross-domain-compensate-per-id.offline.test.ts`; eval-db `ei-fault-f5-partial-apply.sendchat.eval-db.test.ts` + `cross-domain-compensate-directory.sendchat.eval-db.test.ts` + `cross-domain-compensate-reminder-progress.sendchat.eval-db.test.ts`.

**Evidence (this closure):** Offline **6/6** · eval-db **4/4** (F5a + F5b retry + directory later-fail + reminder-progress). F5b assert: after compensate → shoppingCountMatching **0**; after retry → shopping **1** + reminder **1**.

**O4 update:** Partial-apply cross-domain **compensate path fixed** for lists→reminders/directory. Full cross-domain txn / general idempotency still **not** claimed.

**Not claimed:** Live model-in-loop for F5b; filing compensate; shell/nested compensate; deploy.

---

## Unified System-Wide Audit & Verification — ACCEPTED BASELINE

**Status:** Audit report **accepted** as baseline (2026-11-29). Milestone deliverable = report + review; gap implementation now proceeds **one authorized unit at a time**.

**Placement:** After Soft Try / Tip Share unit closure; **before** broad multi-gap closure, further capability expansion, **Comprehensive Validation Gate**, and Pilot Readiness. Distinct from later **TQ** and from the Comprehensive Validation release gate.

**Audit = READ-ONLY.** Reuse existing harness/recorder; no new test framework / recommendation engine. Prior focused audits are background only — they do **not** alone satisfy Comprehensive Validation or Pilot Ready.

---

## Soft Try / Tip Share Live unit — CLOSED WITH LIMITATIONS

**Status:** Re-verified after **owner-only ≠ peer-sharing** familiarity fix. Product Soft Try Share **theme not fully closed**.

**Committed on HEAD:**
- Owner-only fix **`23c83f6`**
- Settlement observability helper/classifiers **`ca7a96c`**
- Live suite production Backend SoT + spies/CP wiring **`ea48734`**

**S2 loss observability:** Finding already established (Backend `capability_using` / `list_share` → PIE deny → `pie_denied_slot`). Committed spies/Live SoT as above. **Uncommitted WIP only:** offline S2 loss fingerprint case in `soft-try-settlement-observability.offline.test.ts`.

| Arm | Product outcome |
|-----|-----------------|
| S1 ordinary household shopping | **PASS** — Act persisted; silence when no warranted complementary offer; no Soft Try share / no `shopping_adv_share` |
| S2 coordination filing | **PASS** — owner-only personal visibility no longer false-positive `list_share` using; production Backend `ok` (scoring SoT=`production`); model selected Soft Try share preview; preview **delivered** |
| S3 soft:share suppress | **`pass_model_avoided`** — HELP_MEMORY `soft:share: suppressed`; model did **not** emit Soft Try share (**model avoidance**). **Not** Backend `soft_try_suppressed` Live proof when the model still emits an offer |

**Evidence:**
- Offline approved suites **88/88** (owner-only · co-share · assign · whole-list · duplicate ids · directory cases · filing_store/shopping_list/directory_contacts non-reg).
- Live **one** run · **3/3** · no retries — `tests/soft-try-vs-tip-share.live-sendchat.eval-db.test.ts`; report `backend/scripts/.tmp-soft-try-vs-tip-share-live.json` (`at` 2026-11-29T15:34:50Z).
- All arms: production evaluate/PIE/settle spies observed; CP1–CP3 captured. Production Backend = scoring SoT; reconstructed = diagnostic only.

**Remaining limitations:** Backend `soft_try_suppressed` under model-emitted Soft Try — **unverified in Live**. Co-share/assign familiarity — **offline only** (not Live re-seeded). Soft Try-instead-of-Tip; S4 (p16); full Soft Try Share theme — **not** claimed.

---

## H1b Tip-Contract Live Closure — COMMITTED `6aadcb6` (on origin)

**Status:** Closed and pushed.

## H1b genuine-silence Live — CLOSED (this closure)

**Status:** Fail-closed Live gate committed (2026-11-29).

**Scenario:** solo · `תוסיפי 2 יוגורטים לקניות` (qty already stated) → no Tip, no Soft Try, no offer prose.

**Evidence:** Live silence **1/1 PASS**. Report `.tmp-h1b-tip-emit-live.json` → `silence` (local artifact; tipEmit section in that file may be empty from silence-only write — tip-fit remains proven by Tip-Contract `6aadcb6`, not that tipEmit blob).

**Not claimed:** Soft Try-instead-of-Tip Live fail-closed; WhatsApp tip E2E; NI-B4 #1; PostSave→SoftTry; Tips-P0b.

---


## Model-led Tips Stage A+B — COMMITTED `3bd6874` (Official1-live; not pushed)

**Status:** Implementation + offline evidence **complete** on **Official1-live** `live/feat/reminder-recurrence` as **`3bd6874`** (2026-12-05). **Not pushed / not deployed.** Docs closure recorded here (Official1 `feat/reminder-recurrence`).

**What:**
- Stage A — engine: Action tips require model key; no complementary / `web_lookup_followup` auto-pick.
- Stage B — `AVAILABLE_TIPS` lists `action` + familiarity preamble; `LLM.config` §5 model-led.
- Catalog — `shopping_mid_qty` → `tier: "basic"`; text `רוצה לציין גם כמות ל«{item_label}»?`.

**Evidence:** Offline **69/69** (engine-gate · stage-b · qty-catalog · tips.test · capability-catalog).

**Blocked / outstanding:** tip-unit-only push **BLOCKED** (Live branch ahead **13**, 12 prior unrelated commits; transfer of `3bd6874` alone onto remote tip **BLOCKED** without PIE/familiarity preimage). Live Tip DB row + Lucy prompt sync **not** updated. No Live smoke this unit.

**Not claimed:** Deploy; origin sync of tip unit alone; tip-catalog-general offline fix.
## Deferred local WIP (explicit — not this closure)

| Unit | Status |
|------|--------|
| Soft Try stale-show (scoped dump) | Local verified eval-db 4/4; **deferred** |
| F1 DeliveryAttempt per-occurrence sourceKey | Local; **deferred** (compose `skipReason` / UWM timeout not part of F1) |
| Prospect cold first-value brief | Local; **deferred** |

---

## Keep-Clock P0 — COMMITTED `0775a8a` (on origin)

**Status:** Closed. Structured `lists.update.keep_reminder_time`; ordinary + overdue RESCHEDULE; standing out of scope.

---

## Overdue/Stale A+B — COMMITTED `b63991e` (on origin)

**Status:** Implementation + verification closed; committed `b63991e` (2026-11-28/29).

**Evidence (consolidated):** Offline Reminder↔Task **55/55** · lifecycle **20/20** · VIEW precedence **3/3** · eval-db **7/7** · Live S1–S4 **PASS** · Live S5 VIEW re-proof **PASS**.

**Not claimed by A+B:** standing-move / ordinary list-update atomicity; dedicated “reminder-moved” spoken Live gate.

---

## Task–Reminder Synchronization Policy (LOCKED)

| Clause | Status |
|--------|--------|
| Default Task→Reminder (preserve time offset) | **Implemented** |
| Explicit user notice reminder moved | **Locked** |
| Keep-clock exception | **Committed** `0775a8a` — one-off only |
| Reminder → Task forbidden | **Implemented** |

---

## Product principles (Templates — locked)

1. Any business-initiated WhatsApp **outside** an open 24h CS window **must** use a Meta-approved **Template**.
2. Applies to **both** known/existing users (window closed) **and** unknown/unlinked acquisition invitations.
3. Recipient identity · onboarding · 24h eligibility remain **separate**.
4. Acquisition vs existing-user messaging stay **distinct flows**, sharing Template delivery when outside window.
5. **WA-Templates-P0** remains **mandatory before pilot**.
6. **Undecided until Templates-P0:** auto-send authorization · template selection · no-suitable-template behavior.

---

## WA-Templates-P0 — deferred on infrastructure (not started)

**Still mandatory before pilot.** **Not** the immediate next task. **Not** a blocker for current development.

**Must wait until both:**
1. Lucy has moved to **cloud infrastructure**.
2. WhatsApp is upgraded from the current **free-account** setup to a **template-capable business account**.

Then implement shared Template delivery for known closed-window **and** unknown acquisition.

---

## WA-Invite-P0 (committed `9d66e15` — on origin)

Known+closed → marker + notice; unknown-only invite; body preserved. **No Templates.**

---

## Orch-Outcome-P0 (closed)

`04c62b1` — on origin.

---

## H1b engine (closed — on origin)

`dcadccc` · `88a51ad` · `44598be` · `be99476` — engine no complementary fallback. Tip-Contract Live Closure closes prior Live tip-emit gap.

---

## Proposed next (priority lock — 2026-12-08)

**Active next:** **Pending explicit approval.**

**Background (not authorized as next):**
- **File/Photo Intent P0+P1** — **COMPLETED locally** (`0711ae7` · `358f72a`); **not** pushed/deployed; sync **not** run
- **F19** — local `a790601` (push/deploy = separate approvals only if later authorized)
- **M7** — Live backend L1–L3 **PASS**; do **not** reopen without new evidence
- **Semantic Authority / P-Out** — on origin `370896d`/`b4a3fea`; deploy + Live validation **separate** later
- **Cloud + WA business account** → then **WA-Templates-P0** (mandatory before pilot; not immediate)
- **WhatsApp E2E** → **TQ** → **Comprehensive Validation Gate** (**NOT COMPLETE**) → **שלב 6 Pilot Readiness** only after explicit gate approval

**Explicitly DEFERRED (not Active next):** **Model Selection & Runtime Routing**.  
**OPEN but not next:** **Dynamic Runtime Source Discovery** (separate from Model Routing).  
**Pre-Pilot candidate, not immediate queue:** **Excel** analysis.  
**Deferred local WIP:** Soft Try stale-show · F1 DeliveryAttempt sourceKey · Prospect cold first-value · Soft Try hunks in chat/show-button-dump.  
**NO-GO without new approval:** Planner · Tips-P0b · PostSave→SoftTry · Templates before cloud+account · marking Pilot Ready without Comprehensive Validation gate · tip-only-push Official1-live · treating suite/UWM PASS as Gate closure · nominating F19 push / product-bug triage / deploy without explicit approval


---

## Pointers

- Roadmap §5 / §7 · **Comprehensive Validation & Pilot Readiness Gate** · Unified System-Wide Audit · Soft Try/Tip Share · H1b silence · Keep-Clock · Overdue/Stale A+B · WA-Templates-P0 (deferred)  
- `docs/qa/README.md` · `docs/qa/test-layer-contract.md`  
- `.cursor/rules/lucy-master-roadmap.mdc`
