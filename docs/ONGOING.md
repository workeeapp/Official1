# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-11-29 — **Keep-Clock P0** implemented locally (await verification close / commit); A+B committed `b63991e`; **WA-Templates-P0 deferred**

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` (local ahead; **no push**) |
| **Latest completed milestone (committed)** | **Overdue/Stale A+B** `b63991e` (not pushed); prior **WA-Invite-P0** `9d66e15` |
| **Latest in-progress (local)** | **Keep-Clock P0** — `keep_reminder_time` schema + engine gate + overdue honor + prompts/tests |
| **Active gate** | Close Keep-Clock verification (offline / eval-db / Live) then **commit**; **WA-Templates-P0** deferred (cloud + template-capable WA account) |
| **Single next action** | Finish Keep-Clock verification report → commit Keep-Clock when approved — **not** Templates until infra prerequisites |

---

## Overdue/Stale A+B — COMMITTED locally `b63991e` (not pushed)

**Status:** Implementation + verification closed; committed `b63991e` (2026-11-28/29).

**Evidence (consolidated):** Offline Reminder↔Task **55/55** · lifecycle **20/20** · VIEW precedence **3/3** · eval-db **7/7** · Live S1–S4 **PASS** · Live S5 VIEW re-proof **PASS**.

**Not claimed by A+B:** standing-move / ordinary list-update atomicity; dedicated “reminder-moved” spoken Live gate (Keep-Clock is a separate unit).

---

## Task–Reminder Synchronization Policy (LOCKED)

| Clause | Status |
|--------|--------|
| Default Task→Reminder (preserve time offset) | **Implemented** |
| Explicit user notice reminder moved | **Locked** — not a dedicated A+B Live gate |
| Keep-clock exception | **P0 implemented locally** — `keep_reminder_time`; one-off only; await verification close |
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

## H1b (closed)

`dcadccc` · `88a51ad` · `44598be` · `be99476` — not pushed.

---

## Proposed next (not approved)

1. **A+B closure** — done locally `b63991e`  
2. **Task→Reminder Keep-Clock Exception** — P0 implemented locally; close verification + commit  
3. **Remaining Intelligence and Onboarding verification**  
4. **Cloud migration and WhatsApp account upgrade**  
5. **WA-Templates-P0** — mandatory before pilot; **deferred** until step 4 (cloud + template-capable WA business account)  
6. **WhatsApp E2E**  
7. **TQ → Pilot Readiness**  

**Not default next ahead of this sequence:** Push (Invite/Orch/H1b) · PostSave→SoftTry.  
**NO-GO:** Planner · Tips-P0b · H1b-with-fallback · Templates inside Invite-P0 · starting Templates before cloud + account upgrade · claiming keep-clock / standing-move ordinary-update atomicity covered by A+B  

---

## Pointers

- Roadmap §7 Overdue/Stale A+B · Task–Reminder Synchronization Policy · WA-Templates-P0 (deferred) · WA-Invite-P0  
- `.cursor/rules/lucy-master-roadmap.mdc`
