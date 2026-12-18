# Phase 2 tasks: agents and shops

Phase 1's list is [todo.md](todo.md). After each task the developer clicks through it, then we commit.

**The order** (changed 2026-12-13: Prem Sir needs agents as soon as possible):

1. **Part 1: shops and showrooms.** Done and live (below).
2. **A. Selling to shops:** shop prices, Bill + Delivery Slip, credit for each shop, payments, what each shop owes. **Next.**
3. **B. Agents:** logins that show only their own shops, loading the bag, bills and payments on the phone, returning goods. **Design, drawings and plan approved 2026-12-17; T45–T48 built and committed; T49 (check, guide, going live) under way.**
4. **C. Agent money:** cash hand-over confirmed by the office, commission, mismatch warnings. No real agent starts before this is live.
5. Later, order not agreed: routes and visit days, shop logins with "I received it", returns from shops, agent and shop dashboards, offline.

Each step gets its own design, drawings and plan, and goes live by itself. What is agreed is in [the handoff](../docs/HANDOFF.md), section 1.

## B. Agents

- [x] **Design** [approved by the developer, 2026-12-17](../docs/superpowers/specs/2026-12-17-agents-design.md)
- [x] **Drawings** [approved 2026-12-17](https://claude.ai/artifact/Rrmegt8qqi6FeAzs4ckzYV)
- [x] **Plan** [approved 2026-12-17](../docs/superpowers/plans/2026-12-17-agents.md)
- [x] **T45. Agents in the database.** (done 2026-12-17: 1159 PGlite checks pass; committed; on the test database) Done when the PGlite checks show Ram sees only his shops and bag, sells only from his bag, and office calls are unchanged.
- [x] **T46. The office makes agents and gives them shops.** (done 2026-12-17, `85ad4f2`: 30 browser tests pass) Done when Prem Sir switches someone to agent, a bag appears, and a shop gets an agent.
- [x] **T47. The agent's bill and payments.** (done 2026-12-17, `aa1605f`: 57 browser tests pass) Done when an agent sells 10 Harpic from his bag, part baki, takes a payment, and can't open another agent's shop.
- [x] **T48. The agent's Home and menu.** (done 2026-12-18, `fb1722b`: 29 browser tests pass) Done when an agent lands on My bag, My shops and Today, and sees only his menu.
- [ ] **T49. Check everything and go live.** (2026-12-18: full check run; both guides have an "Agents" part; going live waits for the developer's OK at each step) Done when all tests pass, both guides have an "Agents" part, and the live site has it. No real agent works before step C is live.

No code before the design, the drawings and the plan are approved.

## Everything opens (step 2 of the connected system)

- [x] **Design** [approved by the developer, 2026-12-16](../docs/superpowers/specs/2026-12-16-everything-opens-design.md)
- [x] **Plan** [approved 2026-12-16](../docs/superpowers/plans/2026-12-16-everything-opens.md)
- [x] **T40. The product page reads; the form moves to Edit.** Done 2026-12-16 (`831b9e2`).
- [x] **T41. Stock in every place, latest moves, Stock for one product.** Done 2026-12-16 (`26e3112`): 1067 SQL checks pass; the test database has the migration, the real one gets it in T44.
- [x] **T42. Every card filters its list or opens one.** Done 2026-12-16 (`e00ef04`).
- [x] **T43. Back keeps the search.** Done 2026-12-17 (`270b705`).
- [x] **T44. Check everything and go live.** Done when all tests pass, both guides have the Products part, and the live site has it. **Live 2026-12-17** (`1ef5e77`): all tests pass (6 failures explained, two old bugs fixed), both guides.

## A. Selling to shops

- [x] **Design** [approved by the developer, 2026-12-14](../docs/superpowers/specs/2026-12-14-selling-to-shops-design.md)
- [x] **Drawings** [approved 2026-12-14](https://claude.ai/artifact/VFPwBxBC2MvpRYmNRF25rP)
- [x] **Plan** [approved by the developer, 2026-12-14](../docs/superpowers/plans/2026-12-14-selling-to-shops.md)
- [x] **T32. Prices and credit in the database.** Done 2026-12-14: 936 SQL checks pass; the test database has it, the real one gets it in T39.
- [x] **T33. Bills, payments and balances in the database.** Done when oldest-first, a cancelled bill's money and the limit pass their SQL checks, and the counter's own checks still pass. Done 2026-12-15 (`64ec720`): 1041 SQL checks pass.
- [x] **T34. Setting prices and credit.** Done when Prem Sir can set the normal percentage, a shop's own, a product's price for shops, and a shop's credit. Done 2026-12-15 (`a506844`).
- [x] **T35. Making a bill for a shop.** Done when the office sells 10 Harpic, part cash and part baki, on a laptop and a phone, and a bill over the limit is stopped. Done 2026-12-15 (`7b58629`).
- [x] **T36. The two papers, and one bill's page.** Done when both print on A4 and the developer has the Bill for the accountant. Done 2026-12-15 (`9268a5e`). Waiting: the accountant's answer on the Bill.
- [x] **T37. What a shop owes.** Done when a later payment lowers it, oldest bill first, and a wrong payment can be cancelled. Done 2026-12-15 (`c4a38ba`).
- [x] **T38. Sold and received.** Done when every money page shows both, and they differ by the baki. Done 2026-12-15 (`12f2c05`): 1060 SQL checks pass.
- [x] **T39. Check everything and go live.** Done when all tests pass, both guides have a "Selling to shops" part, and the live site has it. **Live 2026-12-15** (`59b634b`): all tests pass, both guides, the accountant approved the Bill.

No code before the design, the drawings and the plan are approved.

## Part 1: Shops and showrooms

Design: [shops-and-showrooms-design.md](../docs/superpowers/specs/2026-12-12-shops-and-showrooms-design.md) (approved 2026-12-12). The steps of each task: [the plan](../docs/superpowers/plans/2026-12-12-shops-and-showrooms.md).

- [x] **T26. Drawings.** The list, the form, both kinds of branch page and the counter's top row. **Approved 2026-12-13:** [the drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156).
- [x] **T27. The database.** Shops, their documents and who may do what. Done 2026-12-13: 854 SQL checks pass and both databases have it.
- [x] **T28. The Branches list and form.** Done when an external shop can be added on a laptop and a phone, and no stock number changes. Done 2026-12-13, with a small map to place the shop on (the developer's idea).
- [x] **T29. One branch's page.** Details, map link, papers, switch off and on. Done when a removed paper can be restored and each refusal says why. Done 2026-12-13, with the small map on the page, a map that drags and zooms, and a place search on the form (the developer's ideas).
- [x] **T30. Sending stock, and a counter with two places.** Done when Prem Sir can send 20 Harpic to a showroom, sell 1 there, and the counter remembers its place. Done 2026-12-13.
- [x] **T31. Check everything and go live.** Done when all tests pass, both guides have a "Branches" part, and the live site has it. Done 2026-12-13: live as `cf7149a`, and the developer opened Branches there.
