# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Not** a parallel product roadmap — vision, stage order, and architecture decisions live only in the master roadmap.  
**Update rule:** §6.2 — sync on every completed work unit (audit or implementation). Mandatory; no separate user reminder required.

**Last synced:** 2026-11-28 — **H1a COMPLETED locally** (CK inject + token budget); await Commit; H1b/Tips-P0b **not** approved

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
| **Latest completed milestone** | **H1a** (local) — compact `SPEAKER_CAPABILITY_KNOWLEDGE` |
| **Latest relevant product commits** | Tips-P0a `a95a54c`; NI-B4-P0 `1a8c7ca`; EI-P0 `12334be` |
| **In-progress** | *(none)* |
| **Paused** | *(none)* |
| **Active gate** | Await **Commit H1a**; H1b / Tips-P0b **not** approved; §6.3 in force |
| **Blockers** | Unrelated dirty tree preserved; Commit/Push/Deploy not approved |
| **Single next action** | **Await Commit approval** for H1a (+ docs); then product may approve H1b / Tips-P0b / other |

---

## Completed (recent)

| Milestone | Commit(s) | Status |
|-----------|-----------|--------|
| Tips-P0a | `a95a54c` | completed |
| Tips-P0b-Audit / H1 Feasibility | docs + chat | completed (read-only) |
| **H1a CK inject** | **uncommitted** | **completed locally** |

---

## H1a evidence (retained)

| Kind | Result |
|------|--------|
| Offline H1a + HELP_MEMORY / PIE / Soft Try tip suppress / capability-catalog | Pass |
| G6 filing-ambient-privacy.eval-db | **4/4** |
| Live H1a smoke | **2/2** (`scripts/.tmp-h1a-capability-knowledge-live.json`) |
| tips-phase1-ab (post-H1a) | **7/7** |
| shopping-intent-persist (post-H1a) | **10/10** |
| CK token (heuristic) Live | ~134 / ~120 (≤200; preferred band) — **not** provider delta |
| Provider full-turn input | ~97k measured (`input_tokens` includes cache); uncached = input − cached |
| Provider CK on/off A/B | **Not run** (needs kill-switch / identical dual call) |
| Monetary $/1k turns | **Not established** — no proven in-repo price for `gpt-6-luna` |

**Not run:** WhatsApp tip E2E; provider-token A/B with CK disabled.

---

## Proposed (not approved)

1. **Commit H1a** (+ roadmap/ONGOING/rule docs).
2. **H1b** — Soft Try cover tip-only cases (optional Hybrid next).
3. **Tips-P0b** — only if still needed under Hybrid.
4. EI-Pilot / G5 expansion / **שלב TQ** later.

---

## Do not start without approval

- H1b/H1c, Tips-P0b, catalog rewrite, Soft Try enum expansion
- Commit / Push / Deploy
- Recommendation engine / new tables

---

## Pointers

- Canonical plan: [`docs/LUCY_MASTER_ROADMAP.md`](./LUCY_MASTER_ROADMAP.md) (§7 H1a)
- Always-apply gate: [`.cursor/rules/lucy-master-roadmap.mdc`](../.cursor/rules/lucy-master-roadmap.mdc)
