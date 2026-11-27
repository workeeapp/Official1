# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (§6.3 Non-regression Impact & Regression Testing Discipline; G4 still paused)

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
| **Latest completed milestone** | §6.3 Non-regression Impact & Regression Testing Discipline (docs/rules) |
| **Latest relevant product commits** | Act-first suite `c92a7da`; Act-first docs `9469c48`; Unified Intelligence `768de0e` |
| **In-progress** | *(none)* |
| **Paused** | **G4 Soft Try personalization** — source WIP **uncommitted**; do not discard; do not resume without approval |
| **Active gate** | Permanent §6.3 in force; **no Soft Try implementation approved** |
| **Blockers** | G4 WIP + unrelated dirty tree must stay out of docs commits; push/deploy not approved |
| **Single next action** | **Await product approval:** resume **G4 adjusted** (under §2.1 + §6.3), **NI-P0 Voice**, or other |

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
| Act-first Live regression (§2.1) | docs `9469c48`; suite `c92a7da` | completed as **evidence** |
| §6.3 Non-regression Impact & Regression Testing | docs commit (this unit) | completed — **docs/rules only**; no product code |

Also closed earlier: P1.6, P1.7 (no Step 6), G1 Audit, G2 Audit.

---

## Permanent engineering rules (pointers)

| Rule | Where |
|------|--------|
| Non-regression of Act capabilities | Roadmap **§2.1** |
| Impact analysis + risk-scoped regression | Roadmap **§6.3** + always-apply `.cursor/rules/lucy-master-roadmap.mdc` work rule 10 |
| Commit / Push / Deploy | **§6.1** |
| Roadmap + ONGOING sync | **§6.2** |

---

## Paused — G4 WIP (do not discard)

| Path | Nature |
|------|--------|
| `backend/src/services/chat.service.ts` | PERSONAL CONTEXT G4 + shopping B-IMPLICIT-SAVE fence; quiet-lists familiarity |
| `backend/src/services/opportunity.service.ts` | filing→lists Soft Try; quiet lists Soft Try; USING_IDS lists → `custom_list` |
| `backend/tests/helpers/eval-live-provider-harness.ts` | unstaged extras beyond Act-first commit (`tipKeysOfferedSince`, `helpMemoryLines`, `wrapLlmClientWithRecording`, …) |

---

## Proposed (not approved)

1. **G4 adjusted** — Soft Try personalization + channel split under §2.1 + §6.3.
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

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§2.1, §6.3, §7)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
