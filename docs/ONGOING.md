# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-12-05 — **Model-led Tips Stage A+B** docs closure for Official1-live commit **`3bd6874`** (offline **69/69**; **not pushed / not deployed**; Live DB tip + Lucy prompt sync outstanding; tip-unit push **BLOCKED**). Prior: **P2** `ae8d461`; **P0c** `48c2101`; gate still **NOT COMPLETE**. Soft Try stale-show / F1 / Prospect still deferred WIP.

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` (**ahead of origin**; includes `c9dcd51` + `18529c6` + `48c2101`) |
| **Latest completed milestone (on origin)** | **H1b Tip-Contract** `6aadcb6`; Keep-Clock `0775a8a`; A+B `b63991e`; WA-Invite `9d66e15`; Orch `04c62b1` |
| **Latest local (not pushed)** | **Official1-live Tips A+B** `3bd6874`; **P2 Places+Weather** suite; **P0c** `48c2101`; **Hapoel/UWM** `18529c6`; CP1–CP3 gap-fix `c9dcd51`; Soft Try owner-only `23c83f6` |
| **Audit** | Unified System-Wide Audit **accepted as baseline** (report reviewed); gap closure started |
| **Pilot release gate** | **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** — **NOT COMPLETE**. Suite PASS ≠ Pilot Ready. Stage 6 **cannot override** incomplete Gate |
| **This work unit** | **Docs closure — Model-led Tips Stage A+B** (`3bd6874` on Official1-live); offline **69/69**; push/deploy/DB/prompt sync **not** done |
| **CP1–CP3** | **CLOSED** — harness `a4a4a25` + soft-try `ea48734` + shopping/g2/ei-p0 `c9dcd51`; CP1 remains **PARTIAL**; P2 artifacts `.tmp-ei-p2-pw-cp-*` retained locally |
| **Additional closed local evidence** | **EI fault-injection T1–T6** (local; not committed); **F5b** `2319e15`; **P0c** `48c2101`; **Hapoel** `18529c6` |
| **Soft Try S2 observability WIP (uncommitted)** | Offline S2 loss **fingerprint** case in `soft-try-settlement-observability.offline.test.ts` only — spies/Live scoring SoT already `ca7a96c` / `ea48734` |
| **Deferred local WIP (not this unit)** | Soft Try stale-show; F1 reminder DeliveryAttempt sourceKey; Prospect cold first-value brief; prior uncommitted docs/WIP |
| **Active gate** | Controlled gap closure (one unit at a time). Comprehensive Validation gate **documented / NOT COMPLETE**. Soft Try Share theme **not** fully closed. **WA-Templates-P0** deferred (cloud + template-capable WA account) |
| **Single next action** | Approve docs commit (Tips A+B closure) — then tip-unit push strategy / Live Tip DB update / Lucy prompt sync / optional Live smoke (separate approvals). Else **P3 Memory contrastive** — or optional Act non-reg Live / Flights P0c Live. Soft Try/Hybrid WIP deferred. **Do not** tip-only-push Live branch (blocked). **Do not** start full EI-Pilot / Templates / Soft Try stale-show without new approval |

---

## Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate

**Status:** **NOT COMPLETE** (2026-12-01 docs entry). Mandatory **before any Pilot approval**.

**Canonical:** `docs/LUCY_MASTER_ROADMAP.md` §5 (after TQ, before Pilot Readiness) · `docs/qa/README.md` · `docs/qa/test-layer-contract.md`.

**Does not close because:** existing offline/eval-db/Live suites pass; System-Wide Audit baseline alone; TQ alone; UWM alone; P2 Places+Weather alone (focused selection only).

**P0c:** **committed** `48c2101` (Weather+Market Live PASS; Flights Live **deferred**, not failed). Stale “P0c uncommitted” status corrected.

**P2 Places + Weather (this unit):** Live `ei-p2-places-weather.live-sendchat.eval-db.test.ts` **3/3 PASS**; CP1–CP3 each arm; report `.tmp-ei-p2-places-weather-live.json`. **Limitations:** not full EI-Pilot / Market / Jewish / same-thread multi-turn contrast; not uncertainty/conflict/forceRefresh; Act non-reg omitted; not WhatsApp Graph E2E; not Flights; weather tip compose may add auxiliary LLM on W-select. Master Roadmap **sequence unchanged**.

**Evidence already mapped as inputs (Partial, not gate closure):** CP1–CP3 · EI-P0 / EI fault T1–T6 · EI-Freshness-P0/P0b/P0c · **P2 Places+Weather** · UWM/Hapoel · UPI/NI-B4 · Soft Try/Tips/H1b/G4/G5/PIE · Act + Task–Reminder · Orch/WA-Invite · `docs/qa` tracks. See roadmap gate §8 mapping table.

---

## Hapoel / UWM incident fix — NARROW-COMMITTED `18529c6` (not pushed)

**Status:** Implemented + validated + **narrow-committed locally** as **`18529c6`** (2026-12-01). **Not pushed / not deployed.** Push and deploy require **separate explicit approval** — not part of Active next as a re-commit.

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

**Not claimed:** Push/deploy; fixing the regex-gate limitation; unrelated post-commit WIP on `chat.service.ts` / `reminder-fire.ts`; complete EI track under the Comprehensive Validation gate.

---

## CP1–CP3 Live evidence standardization — CLOSED (gap-fix `c9dcd51`)

**Status:** **Committed** (not pushed this unit). Harness + offline helpers (`a4a4a25`); soft-try wiring (`ea48734`); shopping · g2 · ei-p0 wirings (`c9dcd51`). Offline helpers **14/14** (re-verified this closure). Existing local Live reports + `.tmp-*-cp-*` side files for all four first suites — **not newly re-run**.

**What:** Shared `captureLiveTurnCheckpoints` / `captureMainLiveTurnCheckpoints` on existing `createLlmCallRecorder` — CP1 liveFacts+instructions+utterance (**PARTIAL**), CP2 raw reply, CP3 final reply+applied; correlatable `correlationId`; privacy-safe JSON + gitignored side files under `backend/scripts/.tmp-*-cp-*`.

**Upgraded first:** `shopping-intent-persist` (Act) · `soft-try-vs-tip-share` (proactive) · `g2-p0-filing-lifecycle` (Memory) · `ei-p0-use-what-we-have` (EI).

**Gate mapping:** Standard for Types A/B/C under Comprehensive Validation — **Partial** coverage until more suites + stronger CP1.

**Not claimed:** Full-wire CP1; PIE decision-time inputs; all Live suites upgraded; Live re-run this unit; push/deploy.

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

### F5b cross-domain compensate — COMMITTED locally (not pushed) — 2026-12-04

**Status:** Product fix **implemented + verified** in working tree. **Not pushed / not deployed.**

**Behavior:** When a later core domain (`reminders` | `directory`) throws after earlier same-ACTION list/reminder creates, engine soft-deletes eligible created rows (exact id allowlist; no itemKey dedupe; no filing/shell/nested), returns honest ApplyResult (`cross_domain_created_then_compensated` / `later_domain_failed`), and HTTP 200. Retry of the same ACTION then yields **one** shopping item + **one** reminder.

**Files:** `backend/src/services/cross-domain-compensate.ts` (new); wire in `chat.service.ts`; offline `cross-domain-compensate-candidates.offline.test.ts` + `cross-domain-compensate-per-id.offline.test.ts`; eval-db `ei-fault-f5-partial-apply.sendchat.eval-db.test.ts` + `cross-domain-compensate-directory.sendchat.eval-db.test.ts` + `cross-domain-compensate-reminder-progress.sendchat.eval-db.test.ts`.

**Evidence (this closure):** Offline **6/6** · eval-db **4/4** (F5a + F5b retry + directory later-fail + reminder-progress). F5b assert: after compensate → shoppingCountMatching **0**; after retry → shopping **1** + reminder **1**.

**O4 update:** Partial-apply cross-domain **compensate path fixed** for lists→reminders/directory. Full cross-domain txn / general idempotency still **not** claimed.

**Not claimed:** Live model-in-loop for F5b; filing compensate; shell/nested compensate; push/deploy.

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

## Proposed next (not approved)

1. **A+B closure** — done `b63991e`  
2. **Keep-Clock Exception** — done `0775a8a`  
3. **H1b Tip-Contract** — done `6aadcb6`; **genuine-silence Live** — done (this closure)  
4. **Soft Try / Tip Share Live unit** — closed with limitations (S1 PASS; S2 PASS after owner-only fix; S3 `pass_model_avoided`; Backend suppress Live + Live co-share/assign open; theme not fully closed)  
5. **Unified System-Wide Audit & Verification** — **accepted as baseline**; gap closure continues one unit at a time  
6. **Cloud migration and WhatsApp account upgrade**  
7. **WA-Templates-P0** — mandatory before pilot; **deferred** until step 6  
8. **WhatsApp E2E**  
9. **TQ** (evidence contribution) → **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** (**NOT COMPLETE**; sole validation owner) → **שלב 6 Pilot Readiness** (ops checklist consuming Gate; **cannot override** incomplete Gate) only after explicit gate approval  

**Deferred (not sequence-blocking):** Soft Try stale-show · F1 DeliveryAttempt sourceKey · Prospect cold first-value.  
**Not default next ahead of this sequence:** PostSave→SoftTry · Comprehensive Validation suite expansion before inventory/matrix authorization · treating Hapoel as still pending commit (`18529c6` already local).  
**NO-GO:** Planner · Tips-P0b · H1b-with-fallback · Templates inside Invite-P0 · starting Templates before cloud + account upgrade · marking Pilot Ready without Comprehensive Validation gate approval · treating UWM/suite PASS as full EI or UPI proof · Stage 6 overriding an incomplete Gate  

---

## Pointers

- Roadmap §5 / §7 · **Comprehensive Validation & Pilot Readiness Gate** · Unified System-Wide Audit · Soft Try/Tip Share · H1b silence · Keep-Clock · Overdue/Stale A+B · WA-Templates-P0 (deferred)  
- `docs/qa/README.md` · `docs/qa/test-layer-contract.md`  
- `.cursor/rules/lucy-master-roadmap.mdc`
