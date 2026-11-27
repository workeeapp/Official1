# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (G4-P0a Soft Try personalization closed; Act-first non-regression re-verified)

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
| **Latest completed milestone** | **G4-P0a Soft Try personalization** (engine + PERSONAL CONTEXT + channel split + Live) |
| **Latest relevant product commits** | *(this unit — pending commit hash)*; Act-first suite `c92a7da`; Act-first docs `9469c48`; Unified Intelligence `768de0e` |
| **In-progress** | *(none)* |
| **Paused** | *(none for Soft Try — G4-P0a closed)* |
| **Active gate** | G4-P0a closed; §6.3 in force; **no Soft Try/NI/G5 implementation approved next** |
| **Blockers** | Unrelated dirty tree must stay out of this commit; push/deploy not approved |
| **Single next action** | **Await product approval:** NI-P0 Voice, G5 Unified Slot, Tips/Onboarding, or EI-Audit |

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
| §6.3 Non-regression Impact & Regression Testing | docs/rules | completed — permanent |
| **G4-P0a Soft Try personalization** | *(this unit)* | **completed** — Live 6/6; offline 71/71; shopping non-reg 10/10 |

Also closed earlier: P1.6, P1.7 (no Step 6), G1 Audit, G2 Audit.

---

## G4-P0a evidence (§6.3)

| Test | Ran? | Result |
|------|------|--------|
| Offline opportunity/prompt/PERSONAL CONTEXT | yes | 71/71 |
| Live `g4-soft-try-personalization` | yes | 6/6 — photographer vs parent Soft Tries distinct via `opportunity.preview` |
| `shopping-intent-persist` Non-regression | yes | 10/10 after G4 |
| NI-P0 Voice / G5 / WhatsApp full E2E / G1–G2–G6 reopen | **not run** | out of scope |

Report: `backend/scripts/.tmp-g4-soft-try-personalization-live.json`

---

## Permanent engineering rules (pointers)

| Rule | Where |
|------|--------|
| Non-regression of Act capabilities | Roadmap **§2.1** |
| Impact analysis + risk-scoped regression | Roadmap **§6.3** + always-apply `.cursor/rules/lucy-master-roadmap.mdc` work rule 10 |
| Commit / Push / Deploy | **§6.1** |
| Roadmap + ONGOING sync | **§6.2** |

---

## Proposed (not approved)

1. **NI-P0 Voice** — scored Live naturalness.
2. **G5** Unified Proactive Slot (reminder-vs-Soft Try arbitration).
3. Tips/Onboarding → EI-Audit / Pilot Readiness.

---

## Do not start without approval

- NI-P0, G5, EI-Audit, Tips overhaul, G2 P1
- Reopening G1 / G2 / G6 without new evidence
- Push / Deploy

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§2.1, §6.3, §7 G4-P0a)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
