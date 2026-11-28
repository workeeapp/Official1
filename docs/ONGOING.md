# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (G5-P0a Unified Proactive Slot closed)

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
| **Latest completed milestone** | **G5-P0a Unified Proactive Slot** (Soft Try↔reminder preference peer in PIE) |
| **Latest relevant product commits** | *(pending this unit)*; G4-P0a `9dda0c2`; TQ docs `a4d2bfa` |
| **In-progress** | *(none)* |
| **Paused** | *(none)* |
| **Active gate** | G5-P0a closed; G4-P0a closed; §6.3 in force; TQ planned later — do not start |
| **Blockers** | Unrelated dirty tree must stay out of this commit; push/deploy not approved |
| **Single next action** | **Await product approval:** NI-P0 Voice, Tips/Onboarding, EI-Audit, or G5 slot expansion |

---

## Completed (recent)

| Milestone | Commit(s) | Status |
|-----------|-----------|--------|
| G6 Speaker Privacy Boundary | `666d6b5` | completed |
| G1 P0 / G2 P0 | `ff1496b` / `1e9010a` | completed |
| NI-Audit / Unified Intelligence | `6e613a3` / `768de0e` | completed |
| Act-first Live + §6.3 permanent | `c92a7da` + docs | completed |
| G4-P0a Soft Try personalization | `9dda0c2` | completed |
| Testing & Quality Hardening (planned docs) | `a4d2bfa` | planned — not started |
| **G5-P0a Unified Proactive Slot** | *(this unit)* | **completed** |

Also closed earlier: P1.6, P1.7 (no Step 6).

---

## G5-P0a evidence (§6.3)

| Test | Ran? | Result |
|------|------|--------|
| Offline `pie-arbitration` + `soft-try-pie-arbitration` + post-save reminder | yes | **58/58** — balanced reminder>Soft Try; proactive Soft Try>reminder; quiet reminder |
| Live `g5-unified-slot` | yes | **3/3** — timed-task reminder balanced+quiet; shopping no forced reminder |
| `shopping-intent-persist` Non-regression | yes | **10/10** |
| Live proactive Soft Try-vs-reminder dual emit | **not run** | offline primary; Live Soft Try on timed task flaky |
| NI-P0 / TQ | **not run** | out of scope |

Report: `backend/scripts/.tmp-g5-unified-slot-live.json`

---

## Planned later — Testing & Quality Hardening (proposed; not approved to start)

See roadmap **שלב TQ**. Entry: implementations done → test-infra Audit → approve comprehensive session. Do **not** start now.

---

## Permanent engineering rules (pointers)

| Rule | Where |
|------|--------|
| Non-regression of Act capabilities | Roadmap **§2.1** |
| Impact analysis + risk-scoped regression | Roadmap **§6.3** |
| Commit / Push / Deploy | **§6.1** |
| Roadmap + ONGOING sync | **§6.2** |

---

## Proposed (not approved)

1. **NI-P0 Voice** — scored Live naturalness.
2. Tips/Onboarding → EI-Audit.
3. G5 expansion (EI/Discovery into slot) if evidence warrants.
4. **שלב TQ** (later) → Pilot Readiness.

---

## Do not start without approval

- NI-P0, Tips overhaul, EI-Audit, G2 P1, G5 expansion
- Testing & Quality Hardening / Test Studio build
- Reopening G1 / G2 / G4 / G5-P0a / G6 without new evidence
- Push / Deploy

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§7 G5-P0a, שלב TQ)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
