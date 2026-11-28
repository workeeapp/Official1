# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-11-29 — **H1b Tip-Contract Live Closure** verified locally (await commit); Keep-Clock P0 committed `0775a8a`; A+B `b63991e`; **WA-Templates-P0 deferred**

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` (local ahead; **no push**) |
| **Latest completed milestone (committed)** | **Keep-Clock P0** `0775a8a`; prior **Overdue/Stale A+B** `b63991e`; **WA-Invite-P0** `9d66e15` |
| **Latest in-progress (local)** | **H1b Tip-Contract Live Closure** — §5/schema tip contract align + Soft Try Tip-ladder clarify + Live tip-fit gate (`shopping_mid_qty`) |
| **Active gate** | Commit H1b Tip-Contract Live Closure when approved; **WA-Templates-P0** deferred (cloud + template-capable WA account) |
| **Single next action** | Commit Tip-Contract unit when approved — then cloud/Templates sequence; **not** Templates until infra prerequisites |

---

## H1b Tip-Contract Live Closure — local (await commit)

**Status:** Implementation + verification closed locally (2026-11-29). **Not committed.**

**Product lock (Tal):** after ordinary act → silence / Soft Try / Tip all valid by context; no forced offer every act. Live proves Tip when Tip is best-fit — not `shopping_adv_share` after plain shopping add.

**Evidence:** Offline tip/H1b/complementary/suppress **35/35** · stub chat-path **5/5** · Live tip-emit **1/1** (solo qty) · tips-phase1-ab **7/7** · shopping-intent-persist **10/10**.

**Not claimed:** WhatsApp tip E2E; NI-B4 #1 new↔veteran; PostSave→SoftTry; Tips-P0b.

---

## Keep-Clock P0 — COMMITTED locally `0775a8a` (not pushed)

**Status:** Closed. Structured `lists.update.keep_reminder_time`; ordinary + overdue RESCHEDULE; standing out of scope.

---

## Overdue/Stale A+B — COMMITTED locally `b63991e` (not pushed)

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

## WA-Invite-P0 (committed `9d66e15` — not pushed)

Known+closed → marker + notice; unknown-only invite; body preserved. **No Templates.**

---

## Orch-Outcome-P0 (closed)

`04c62b1` — not pushed.

---

## H1b engine (closed locally — not pushed)

`dcadccc` · `88a51ad` · `44598be` · `be99476` — engine no complementary fallback. Tip-Contract Live Closure closes prior Live tip-emit gap (local, await commit).

---

## Proposed next (not approved)

1. **A+B closure** — done `b63991e`  
2. **Keep-Clock Exception** — done `0775a8a`  
3. **H1b Tip-Contract Live Closure** — verified locally; **commit when approved**  
4. **Cloud migration and WhatsApp account upgrade**  
5. **WA-Templates-P0** — mandatory before pilot; **deferred** until step 4  
6. **WhatsApp E2E**  
7. **TQ → Pilot Readiness**  

**Not default next ahead of this sequence:** Push (Invite/Orch/H1b) · PostSave→SoftTry.  
**NO-GO:** Planner · Tips-P0b · H1b-with-fallback · Templates inside Invite-P0 · starting Templates before cloud + account upgrade  

---

## Pointers

- Roadmap §7 H1b Tip-Contract Live Closure · Keep-Clock · Overdue/Stale A+B · WA-Templates-P0 (deferred)  
- `.cursor/rules/lucy-master-roadmap.mdc`
