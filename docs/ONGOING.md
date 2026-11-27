# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (Unified Personal Intelligence alignment + Unified Intelligence Audit)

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
| **Latest completed milestone** | Unified Personal Intelligence roadmap alignment + Unified Intelligence Audit (docs-only) |
| **Latest relevant product commits** | G1 `ff1496b`; G2 `1e9010a`; docs sync `6776fe8`; NI-Audit `6e613a3` |
| **In-progress** | *(none)* |
| **Paused** | **G4 Soft Try personalization** — source/prompt WIP left **uncommitted** in working tree; do not discard; do not continue without new approval |
| **Active gate** | Docs audit closed; **no approved implementation task** |
| **Blockers** | Unrelated dirty working-tree files + G4 WIP must stay unstaged from docs commits; push/deploy not approved |
| **Single next action** | **Await product approval** on next unit: (א) G4 adjusted + Act-first, (ב) Act-first regression only, (ג) NI-P0 Voice, or (ד) other — see roadmap §7 Unified Intelligence Audit §6 |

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
| NI-Audit (read-only) | `6e613a3` | completed — implementation not approved |
| Unified Personal Intelligence + Unified Intelligence Audit | docs commit (this unit) | completed — **implementation not approved**; G4 paused |

Also closed earlier: P1.6, P1.7 (no Step 6), G1 Audit, G2 Audit.

---

## Paused — G4 WIP (do not discard)

Preserved in working tree (not part of this docs commit):

| Path | Nature |
|------|--------|
| `backend/src/services/chat.service.ts` | PERSONAL CONTEXT G4 + shopping B-IMPLICIT-SAVE fence; quiet-lists familiarity resolve |
| `backend/src/services/opportunity.service.ts` | filing→lists Soft Try support; quiet lists Soft Try; USING_IDS lists narrowed to `custom_list` |
| `backend/tests/helpers/eval-live-provider-harness.ts` | + `listLiveShoppingItemNames` / `listLiveTaskTitles` (file also had prior uncommitted P1.7 harness helpers) |
| `backend/tests/shopping-intent-persist.live-sendchat.eval-db.test.ts` | **new** Live persist suite — **not run** (spawn aborted); no report file |

**Not modified for G4 (yet):** `LLM.config.json` STRUCTURED LIST OFFER HOW / DURABLE SOFT SIGNALS carve-out (planned, not applied).  
**Tests run in G4 attempt:** none completed (shopping Live aborted before results).

---

## Proposed (not approved)

1. **G4 adjusted** — Soft Try personalization + channel split **with** §2.1 Act-first / shopping persist gate (may resume preserved WIP after approval).
2. **Act-first regression only** — Live DB-persist shopping/tasks/reminders/filing before Soft Try work.
3. **NI-P0 Voice** — scored Live naturalness suite.
4. **G5** Unified Proactive Slot.
5. Tips/Onboarding → EI-Audit / Pilot Readiness.

---

## Do not start without approval

- Resume G4, NI-P0, G5, EI-Audit, Tips overhaul, G2 P1 backend
- Reopening G1 / G2 / G6 without new evidence
- Push / Deploy
- Treating Unified Intelligence Audit / NI-Audit recommendations as approved build
- Discarding or committing G4 WIP without explicit product instruction

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§1.1 Unified Personal Intelligence; §2.1 non-regression; §7 Unified Intelligence Audit)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
