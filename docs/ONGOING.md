# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (Act-first Live regression passed; G4 still paused)

---

## Status legend

| Label | Meaning |
|-------|---------|
| **completed** | Done, evidence recorded, not to reopen without new evidence |
| **in-progress** | Explicitly approved and currently underway |
| **proposed** | Recommended next; **not** authorized to start |
| **approved** | User authorized; may start / continue |
| **paused** | Was approved or started; stopped pending product decision — WIP preserved |

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` (local ahead of origin; **no push** unless approved) |
| **Latest completed milestone** | Act-first regression Live (`shopping-intent-persist` 10/10) |
| **Latest relevant product commits** | Unified Intelligence docs `768de0e`; G1 `ff1496b`; G2 `1e9010a`; NI-Audit `6e613a3` |
| **In-progress** | *(none)* |
| **Paused** | **G4 Soft Try personalization** — source WIP **uncommitted**; do not discard; do not resume without approval |
| **Active gate** | Act-first evidence closed; **no Soft Try implementation approved** |
| **Blockers** | G4 WIP + unrelated dirty tree must stay out of docs commits; push/deploy not approved |
| **Single next action** | **Await product approval:** resume **G4 adjusted** (+ §2.1 gate), **NI-P0 Voice**, or other |

---

## Completed (recent)

| Milestone | Commit(s) | Status |
|-----------|-----------|--------|
| G6 Speaker Privacy Boundary | `666d6b5` | completed |
| Roadmap + Natural Intelligence docs | `b5a8c5e` | completed |
| Commit & Version Control Discipline | `1a9f7f4` | completed |
| G1 P0 Durable Soft-Signal Capture | `ff1496b` | completed |
| G2 P0 Filing update discipline | `1e9010a` | completed |
| Continuous Roadmap + ONGOING sync | `6776fe8` | completed |
| NI-Audit (read-only) | `6e613a3` | completed |
| Unified Personal Intelligence + Unified Intelligence Audit | `768de0e` | completed |
| Act-first Live regression (§2.1) | docs sync (this unit); suite uncommitted with WIP | completed as **evidence** — no Production fix required |

Also closed earlier: P1.6, P1.7 (no Step 6), G1 Audit, G2 Audit.

---

## Act-first evidence (2026-11-28)

- Suite: `backend/tests/shopping-intent-persist.live-sendchat.eval-db.test.ts`
- Report: `backend/scripts/.tmp-shopping-intent-persist-live.json`
- Result: **10/10** Live `sendChatMessage` (multi-item shopping DB persist; buy-need≠task; existing list respect; task/reminder/filing smokes; no custom-list invent)
- G4 WIP inspected: Soft Try engine/prompt changes do **not** break shopping apply; no broader fix made

---

## Paused — G4 WIP (do not discard)

| Path | Nature |
|------|--------|
| `backend/src/services/chat.service.ts` | PERSONAL CONTEXT G4 + shopping B-IMPLICIT-SAVE fence; quiet-lists familiarity |
| `backend/src/services/opportunity.service.ts` | filing→lists Soft Try; quiet lists Soft Try; USING_IDS lists → `custom_list` |
| `backend/tests/helpers/eval-live-provider-harness.ts` | + shopping/task DB helpers (+ prior P1.7 harness helpers) |
| `backend/tests/shopping-intent-persist.live-sendchat.eval-db.test.ts` | Act-first Live suite (passed) |

---

## Proposed (not approved)

1. **G4 adjusted** — Soft Try personalization + channel split under §2.1 (may resume WIP).
2. **NI-P0 Voice** — scored Live naturalness.
3. **G5** Unified Proactive Slot.
4. Tips/Onboarding → EI-Audit / Pilot Readiness.

---

## Do not start without approval

- Resume G4, NI-P0, G5, EI-Audit, Tips overhaul, G2 P1
- Reopening G1 / G2 / G6 without new evidence
- Push / Deploy
- Discarding G4 WIP

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§1.1, §2.1, §7 Act-first + Unified Intelligence Audit)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
