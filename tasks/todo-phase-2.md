# Phase 2 tasks: agents and shops

Phase 1's list is [todo.md](todo.md). After each task the developer clicks through it, then we commit.

**The order** (changed 2026-12-13: Prem Sir needs agents as soon as possible):

1. **Part 1: shops and showrooms.** Done and live (below).
2. **A. Selling to shops:** shop prices, Bill + Delivery Slip, credit for each shop, payments, what each shop owes. **Next.**
3. **B. Agents:** logins that show only their own shops, loading the bag, bills and payments on the phone, returning goods.
4. **C. Agent money:** cash hand-over confirmed by the office, commission, mismatch warnings. No real agent starts before this is live.
5. Later, order not agreed: routes and visit days, shop logins with "I received it", returns from shops, agent and shop dashboards, offline.

Each step gets its own design, drawings and plan, and goes live by itself. What is agreed is in [the handoff](../docs/HANDOFF.md), section 1.

## A. Selling to shops

- [x] **Design** [approved by the developer, 2026-12-14](../docs/superpowers/specs/2026-12-14-selling-to-shops-design.md)
- [x] **Drawings** [approved 2026-12-14](https://claude.ai/artifact/VFPwBxBC2MvpRYmNRF25rP)
- [ ] **Plan**, with tasks from T32 on, listed here

No code before these three.

## Part 1: Shops and showrooms

Design: [shops-and-showrooms-design.md](../docs/superpowers/specs/2026-12-12-shops-and-showrooms-design.md) (approved 2026-12-12). The steps of each task: [the plan](../docs/superpowers/plans/2026-12-12-shops-and-showrooms.md).

- [x] **T26. Drawings.** The list, the form, both kinds of branch page and the counter's top row. **Approved 2026-12-13:** [the drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156).
- [x] **T27. The database.** Shops, their documents and who may do what. Done 2026-12-13: 854 SQL checks pass and both databases have it.
- [x] **T28. The Branches list and form.** Done when an external shop can be added on a laptop and a phone, and no stock number changes. Done 2026-12-13, with a small map to place the shop on (the developer's idea).
- [x] **T29. One branch's page.** Details, map link, papers, switch off and on. Done when a removed paper can be restored and each refusal says why. Done 2026-12-13, with the small map on the page, a map that drags and zooms, and a place search on the form (the developer's ideas).
- [x] **T30. Sending stock, and a counter with two places.** Done when Prem Sir can send 20 Harpic to a showroom, sell 1 there, and the counter remembers its place. Done 2026-12-13.
- [x] **T31. Check everything and go live.** Done when all tests pass, both guides have a "Branches" part, and the live site has it. Done 2026-12-13: live as `cf7149a`, and the developer opened Branches there.
