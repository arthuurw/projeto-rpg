verified_sha: 75bcffbc30b1d96f078dcf53ca19dca26ff2b947
fix_pass_sha: f0a72127c5201d44e717dd641129a8e8c99d4c68

# Review: Market (OPE-18, OPE-19)

## Verdict

Changes needed, all three in the screen and its input. I found no path on which item or gold is created, lost or
given two owners. Create, cancel, collect and matching are written in one transaction of the single queue, and the
tax, price priority, surplus, 4-offer limit, own-offer exclusion and switch behave as asked in the code I read.

Probes ran against the built client and a real server (`startGame()`, market opened, Chromium in pt-BR). The scripts
are `ui.mjs` and `ui2.mjs` in the session scratch directory `review-market/`.

## Findings

### 1. A price or quantity above 1,000,000,000 drops the connection instead of being refused

The two inputs in `apps/client/src/market-window.ts` have no `max`, and the client sends what was typed. The
protocol caps each field at 1e9 (`packages/protocol/src/index.ts`, `create_offer`), and the server closes the socket
on a message outside the protocol. The window disappears, the player reconnects, and nothing says why.

Probe:
- Input: buy bread, quantity 1, price 2000000000, "Fazer oferta".
- Returned: frame `create_offer ... "price":2000000000` sent, then socket `closed`, then `open`; `#counter` hidden.
- Input: quantity 5000000000, price 1.
- Returned: the same, `closed` then `open`.
- Control: quantity 3, price 500000000 returns `rejected too_much` with the expected text.

### 2. With the keyboard, a second Enter on "Coletar" cancels the offer

When "Coletar" disappears, `update()` in `apps/client/src/panels.ts` puts the focus on the button now at the same
index, which in a partly filled offer is "Cancelar oferta" of that offer. A repeated or doubled Enter cancels what
was left to buy or sell, with no confirmation.

Probe:
- Input: buy 2 bread at 7 with one on sale; focus "Coletar"; Enter.
- Returned: focus on `BUTTON Cancelar oferta`, row "Faltam 1/2".
- Input: Enter again.
- Returned: row "Encerrada, A coletar: 7 × Vintém".

### 3. The window shows prices of offers that no longer exist

`browse` is sent only when the item or side changes and after "Fazer oferta". The form keeps the chosen item and
`state.book` keeps the old answer, so reopening the counter shows the old prices as current. Criterion 15 asks for
the best prices on consulting an item.

Probe:
- Input: Ana sells bread at 8; Bia chooses buy bread and sees "À venda por: 8 (1)"; Bia closes the window; Ana
  cancels; Bia opens the counter again.
- Returned: "À venda por: 8 (1). Compram por: ninguém.", and no `browse` frame was sent.

## Notes

- From reading, not probed: cancelling or collecting does not ask for the prices again, so one's own cancelled offer stays listed until the item is chosen again.
- From reading, not probed: a cancel that loses the race to a full match is refused by the database, counts in `keeper.failures` and would raise the `critical` "gravações recusadas" alert (`monitor.ts`) in normal play; the player reads "Não foi possível gravar".
- From reading, not probed: `deleteAccount` runs outside the writer queue, so a character still in the world in the seconds before being disconnected could create an offer that stays open for a deleted account.
- The book counts the asker's own offers, which never match them, and nothing marks them as their own.
- Choosing an item, or switching side with one chosen, overwrites a price already typed with the reference value.
- "Fazer oferta" with no item chosen does nothing and says nothing, since the item select is not `required`.
- The buy list holds the whole catalogue in content order, unsorted.
- At 1200x760 the counter scrolls (524 px of content in 516 px) with three offers; at 800x560 one offer and a title fit below the form; scrolling reaches the rest.
- At 390x700 the item select and price input are cut off on the right, because of the fixed `width: 11rem` in `style.css`.
- The longest item name tried ("Couraça de aço de maré") fits the select at 1200x760, with no room to spare.
- Not exercised here: database drop in mid-write, restore and version rollback were checked by reading only; the existing test suite was not run.
