# Phase 2 tasks: agents and shops

Phase 1's list is [todo.md](todo.md). After each task the developer clicks through it, then we commit.

**The parts, in order** (part 1 was picked on 2026-12-12; the order after it is a suggestion):

1. **Shops and showrooms, with sending stock to an own showroom** (this list)
2. Sending goods to an external shop, with a Bill + Delivery slip
3. Shop money: cash, baki, credit limit, due days, part payments
4. Shop logins: phone + PIN, "I received it", mismatch alerts
5. Agents: their shops, routes, loading, commission, cash hand-over
6. Returns, dashboards, offline for agents

## Part 1: Shops and showrooms

Design: [shops-and-showrooms-design.md](../docs/superpowers/specs/2026-12-12-shops-and-showrooms-design.md) (approved 2026-12-12). The steps of each task: [the plan](../docs/superpowers/plans/2026-12-12-shops-and-showrooms.md).

- [x] **T26. Drawings.** The list, the form, both kinds of branch page and the counter's top row. **Approved 2026-12-13:** [the drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156).
- [x] **T27. The database.** Shops, their documents and who may do what. Done 2026-12-13: 854 SQL checks pass and the **test** database has it; the real one waits for T31.
- [x] **T28. The Branches list and form.** Done when an external shop can be added on a laptop and a phone, and no stock number changes. Done 2026-12-13, with a small map to place the shop on (the developer's idea).
- [x] **T29. One branch's page.** Details, map link, papers, switch off and on. Done when a removed paper can be restored and each refusal says why. Done 2026-12-13, with the small map on the page, a map that drags and zooms, and a place search on the form (the developer's ideas).
- [x] **T30. Sending stock, and a counter with two places.** Done when Prem Sir can send 20 Harpic to a showroom, sell 1 there, and the counter remembers its place. Done 2026-12-13.
- [x] **T31. Check everything and go live.** Done when all tests pass, both guides have a "Branches" part, and the live site has it. Done 2026-12-13: live as `cf7149a`, and the developer opened Branches there.

**Nothing reaches the live site before T31.** The work stays on the branch `phase-2-shops`.
