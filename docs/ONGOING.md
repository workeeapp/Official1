# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-12-01 — **Hapoel/UWM incident fix narrow-committed** (this commit) — model-driven generic event candidates + Backend validate + P1 timed-intent; offline **58/58** · eval-db hapoel-like **2/2** · Live **4/4**. Prior: **CP1–CP3 gap-fix committed** (`c9dcd51`). Soft Try / Tip Share owner-only familiarity remain local WIP; Soft Try stale-show / F1 / Prospect deferred.

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` |
| **This work unit (narrow-committed; not pushed)** | **Hapoel/UWM incident fix** — offline **58/58** · eval-db **2/2** · Live **4/4** (see section below) |
| **Latest completed milestone (on origin before this closure)** | **H1b Tip-Contract** `6aadcb6`; Keep-Clock `0775a8a`; A+B `b63991e`; WA-Invite `9d66e15`; Orch `04c62b1` |
| **This closure (G2 + G3)** | H1b genuine-silence Live; Soft Try / Tip Share Live unit **closed** (S1 PASS; S2/S3 INCONCLUSIVE retained) |
| **CP1–CP3** | **CLOSED (gap-fix)** — harness `a4a4a25` + soft-try `ea48734` + shopping/g2/ei-p0 suite wirings (this commit); CP1 remains **PARTIAL** |
| **Deferred local WIP (not committed)** | Soft Try stale-show; F1 reminder DeliveryAttempt sourceKey (+ compose skipReason / UWM timeout); Prospect cold first-value brief |
| **Active gate** | Authorize **Unified System-Wide Audit & Verification** (mandatory; **not started**). **WA-Templates-P0** deferred (cloud + template-capable WA account) |
| **Single next action** | Next authorized gap unit (push/deploy of Hapoel/UWM only if separately approved) |

---

## Hapoel / UWM incident fix — NARROW-COMMITTED (not pushed)

**Status:** Implemented + validated + **narrow-committed** (2026-12-01). **Not pushed / not deployed**.

**Architecture:** Model proposes structured event candidates from retrieval prose; Backend independently validates calendar/TZ/UTC and arms only on trusted `eventAt`. Hapoel multi-row listing = regression fixture only (no sports-specific production path).

**Files (unit scope):** `uwm-event-candidate-extract.ts` (new); `semantic-web-monitor.service.ts`; `uwm-create-bootstrap.ts`; `reminder-fire.ts` (prefer engine UWM body — surgical hunk); `chat.service.ts` (WEB MONITOR P1 prompt — surgical hunk); `LLM.action.json` (description); tests `uwm-event-candidate-extract.offline.test.ts` + hapoel-like eval-db multi-row + `uwm-hapoel-incident-live.live-sendchat.eval-db.test.ts`.

**Evidence:**
| Layer | Suite | Result |
|-------|-------|--------|
| Offline | `uwm-event-at` + `uwm-wave1-reliability` + `uwm-event-candidate-extract` | **58/58** |
| Eval-db | `uwm-wave1-hapoel-like-bootstrap` (single-prose + multi-row/model) | **2/2** |
| Live | `uwm-hapoel-incident-live` (L1 multi-event · L2 P1 intent · L3 uncertain · R1 regex-gate) | **4/4** |

**Product locks applied:** P1 solo `time_before_event` 2880; quiet background acquire; no relative countdown without verified `eventAt`; absolute local wall in engine body; missed → at most one honesty notify. Thin Backend objective-strip guard **not required** (Live L2).

**Known Limitation — Regex-gate stale-single-summary:** If deterministic `extractEventAtFromRetrievalText` stamps any `eventAt`, model enrich is skipped. A stale single-prose “next event” summary can therefore win over multi-row truth. Multi-row Hapoel-like corpus left regex null (model ran). **Out of scope to fix in this unit.**

**Not claimed:** Push/deploy; fixing the regex-gate limitation; unrelated WIP.

---

## CP1–CP3 Live evidence standardization — CLOSED (gap-fix, 2026-11-30)

**Status:** **Committed** (not pushed this unit). Harness + offline helpers on origin (`a4a4a25`); `soft-try-vs-tip-share` wiring on origin (`ea48734`); this commit adds `shopping-intent-persist` · `g2-p0-filing-lifecycle` · `ei-p0-use-what-we-have` wirings.

**What:** Shared `captureLiveTurnCheckpoints` / `captureMainLiveTurnCheckpoints` on existing `createLlmCallRecorder` — CP1 liveFacts+instructions+utterance (**PARTIAL**), CP2 raw reply, CP3 final reply+applied; correlatable `correlationId`; privacy-safe JSON + gitignored side files under `backend/scripts/.tmp-*-cp-*`.

**Live evidence:** Existing local reports/side files for all four first suites (soft-try, shopping, g2, ei-p0) — **not newly re-run** this closure. Offline helpers committed with harness (not re-run here).

**Not claimed:** Full-wire CP1; PIE decision-time inputs; upgrading every Live suite; Live re-run this unit; push/deploy.

---

## Unified System-Wide Audit & Verification — mandatory (NOT STARTED)

**Status:** Documented in roadmap as required phase. **Not started. Not completed.**

**Placement:** After Soft Try / Tip Share unit closure; **before** broad gap implementation, further capability expansion, final Unified Intelligence verification, and Pilot Readiness. Distinct from later **TQ** hardening.

**Audit = READ-ONLY.** Gap implementation only after report + prioritization review. Reuse existing harness/recorder; no new test framework / recommendation engine. Prior focused audits are background only — they do **not** satisfy this milestone.

---

## Soft Try / Tip Share Live unit — CLOSED (this closure)

**Status:** Closed with documented honesty (2026-11-29). Live harness committed. Report evidence: `backend/scripts/.tmp-soft-try-vs-tip-share-live.json` (local artifact; not SoT).

| Arm | Product outcome |
|-----|-----------------|
| S1 ordinary household shopping | **PASS** — no Soft Try share / no `shopping_adv_share`; Act persisted |
| S2 coordination filing | **INCONCLUSIVE** — filing injected; model did not select Soft Try share |
| S3 soft:share suppress | **INCONCLUSIVE** — correctly gated (no S2 Soft Try baseline) |

**Not claimed:** Soft Try share selection under coordination; Backend `soft_try_suppressed` causal proof; Soft Try-instead-of-Tip; S4 (remains p16).

---

## H1b Tip-Contract Live Closure — COMMITTED `6aadcb6` (on origin)

**Status:** Closed and pushed.

## H1b genuine-silence Live — CLOSED (this closure)

**Status:** Fail-closed Live gate committed (2026-11-29).

**Scenario:** solo · `תוסיפי 2 יוגורטים לקניות` (qty already stated) → no Tip, no Soft Try, no offer prose.

**Evidence:** Live silence **1/1 PASS**. Report `.tmp-h1b-tip-emit-live.json` → `silence` (local artifact; tipEmit section in that file may be empty from silence-only write — tip-fit remains proven by Tip-Contract `6aadcb6`, not that tipEmit blob).

**Not claimed:** Soft Try-instead-of-Tip Live fail-closed; WhatsApp tip E2E; NI-B4 #1; PostSave→SoftTry; Tips-P0b.

---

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
4. **Soft Try / Tip Share Live unit** — closed (this closure; S1 PASS; S2/S3 INCONCLUSIVE)  
5. **Unified System-Wide Audit & Verification** — **mandatory; not started** (READ-ONLY → review → gap closure only after approval)  
6. **Cloud migration and WhatsApp account upgrade**  
7. **WA-Templates-P0** — mandatory before pilot; **deferred** until step 6  
8. **WhatsApp E2E**  
9. **TQ → Pilot Readiness**  

**Deferred (not sequence-blocking):** Soft Try stale-show · F1 DeliveryAttempt sourceKey · Prospect cold first-value.  
**Not default next ahead of this sequence:** PostSave→SoftTry · gap implementation before System-Wide Audit review.  
**NO-GO:** Planner · Tips-P0b · H1b-with-fallback · Templates inside Invite-P0 · starting Templates before cloud + account upgrade · marking System-Wide Audit complete without report+review  

---

## Pointers

- Roadmap §7 · Unified System-Wide Audit & Verification · Soft Try/Tip Share · H1b silence · Keep-Clock · Overdue/Stale A+B · WA-Templates-P0 (deferred)  
- `.cursor/rules/lucy-master-roadmap.mdc`
