# Lucy — ONGOING execution state

**Role:** Short execution mirror of `docs/LUCY_MASTER_ROADMAP.md` §7.  
**Update rule:** §6.2 — sync on every completed work unit.

**Last synced:** 2026-11-28 — **WA-Invite-P0** local + bounded verification; **Templates outside 24h for known AND unknown** (product lock)

---

## Current snapshot

| Field | Value |
|-------|--------|
| **Branch** | `feat/reminder-recurrence` (local ahead; **no push**) |
| **Latest completed milestone** | **WA-Invite-P0** (local impl + verification; awaiting commit) |
| **In-progress** | *(none — verification done; await commit)* |
| **Active gate** | Invite-P0 local — **await commit**; **WA-Templates-P0** mandatory pre-pilot (both flows; not started) |
| **Single next action** | Product: **commit WA-Invite-P0**, or push Orch/H1b, or approve Templates-P0 later |

---

## Product principles (Templates — locked)

1. Any business-initiated WhatsApp **outside** an open 24h CS window **must** use a Meta-approved **Template**.
2. Applies to **both** known/existing users (window closed) **and** unknown/unlinked acquisition invitations.
3. Recipient identity · onboarding · 24h eligibility remain **separate**.
4. Acquisition vs existing-user messaging stay **distinct flows**, sharing Template delivery when outside window.
5. **WA-Templates-P0** mandatory before pilot; covers **both** flows.
6. **Undecided until Templates-P0:** auto-send authorization · template selection · no-suitable-template behavior.

---

## Product target (routing)

| Condition | Invite-P0 (now) | Templates-P0 (pre-pilot) |
|-----------|-----------------|--------------------------|
| Open + known | Free-form WA | Free-form OK |
| Closed + known | Preservation **marker** + honest notice; **not** invite | **Template** send |
| Closed + unknown | Acquisition invite UX (asker forward) | **Template** for acquisition too |

---

## WA-Invite-P0 (this unit)

**Done:** Known+closed → marker + notice; unknown-only invite; body preserved. **No Templates.**

**Marker ≠ queue:** AuditEvent + DeliveryAttempt `failed`/`no_session:awaiting_template` = observability/preservation only — **not** a durable Templates claim-queue. Audit inserts not idempotent; `failed` reclaimable.

**Verification (bounded):** offline **29/29** — `wa-session-expired-pending` 9/9 (helpers + routing wire + audit non-idempotent) · `whatsapp-invite` 12/12 · `proactive-whatsapp-session` 8/8. Identity/privacy/marker notes in roadmap. Live/DB/prod **not** run.

**Files:** `wa-session-expired-pending.ts`, `chat.service.ts`, `audit.service.ts`, tests, docs + rule.

**Not in unit:** Template send; auto-send policy; selection; no-template policy; F9/F10.

---

## WA-Templates-P0 (mandatory pre-pilot — not started)

Shared Template capability for **known closed-window** and **unknown acquisition**. Selection / auth / no-template policy deferred to that unit.

---

## Orch-Outcome-P0 (closed)

`04c62b1` — not pushed.

---

## H1b (closed)

`dcadccc` · `88a51ad` · `44598be` · `be99476` — not pushed.

---

## Proposed next (not approved)

1. **Commit** WA-Invite-P0  
2. **WA-Templates-P0** (mandatory before pilot; both flows)  
3. Optional **push** Orch / H1b / Invite  
4. PostSave→SoftTry (later)  
5. TQ — not now  

**NO-GO:** Planner · Tips-P0b · H1b-with-fallback · Templates inside Invite-P0  

---

## Pointers

- Roadmap §7 WA-Invite-P0 / WA-Templates-P0  
- `.cursor/rules/lucy-master-roadmap.mdc`
