# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 (EI-P0 Use-what-we-have closed)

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
| **Latest completed milestone** | **EI-P0 Use-what-we-have** (schema `web_lookup` + Live selection gate) |
| **Latest relevant product commits** | EI-P0 *(this)*; NI-P0 `13086ef`; G5-P0a `17999f5`; G4-P0a `9dda0c2` |
| **In-progress** | *(none)* |
| **Paused** | *(none)* |
| **Active gate** | EI-P0 closed; EI-Audit closed; NI-P0/G5/G4 closed; §6.3 in force; TQ planned later — do not start |
| **Blockers** | Unrelated dirty tree must stay out of this commit; push/deploy not approved |
| **Single next action** | **Await product approval:** Tips/Onboarding, EI-Pilot-minimum, G5 expansion, or NI-B4 |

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
| G5-P0a Unified Proactive Slot | `17999f5` | completed |
| NI-P0 Natural Voice Live | `13086ef` | completed |
| EI-Audit | docs (with EI-P0 commit) | completed (read-only) |
| **EI-P0 Use-what-we-have** | *(this commit)* | **completed** |

Also closed earlier: P1.6, P1.7 (no Step 6).

---

## EI-P0 evidence (§6.3)

| Test | Ran? | Result |
|------|------|--------|
| Live `ei-p0-use-what-we-have` | yes | **3/3** hardOk |
| Offline schema + criteria | yes | **5/5** |
| Offline G5 PIE / Soft Try | yes | **53/53** |
| Offline G4 `opportunity` | yes | **30/30** |
| Offline NI-P0 criteria + prompt-voice | yes | **16/16** |
| Privacy `filing-ambient-privacy` | yes | **4/4** |
| `shopping-intent-persist` | yes | **10/10** |
| Live G4/G5 full / WhatsApp E2E / other live domains | **not run** | out of scope |

Report: `backend/scripts/.tmp-ei-p0-use-what-we-have-live.json`

**Not proven:** market/places/routes/flights/mashov Live-model selection; EI-Pilot breadth; production underuse metrics; cold Open-Meteo HTTP on every ESD rerun (cache HIT accepted when labeled facts present).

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

1. Tips/Onboarding → further EI-Pilot.
2. **EI-Pilot-minimum** (§4.6) if product prioritizes EI breadth.
3. G5 expansion (EI/Discovery into slot) if evidence warrants.
4. NI-B4 — broader Voice scenario suite (optional).
5. **שלב TQ** (later) → Pilot Readiness.

---

## Do not start without approval

- Tips overhaul, EI-Pilot, G2 P1, G5 expansion, NI-B4, Calendar/sports
- Testing & Quality Hardening / Test Studio build
- Reopening G1 / G2 / G4 / G5-P0a / G6 / NI-P0 / EI-P0 without new evidence
- Push / Deploy

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§7 EI-P0, §4 EI)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
