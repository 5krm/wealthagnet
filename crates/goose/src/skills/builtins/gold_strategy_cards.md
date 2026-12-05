---
name: gold-strategy-cards
description: Strategy cards for gold (XAUUSD) — trend pullback, breakout and retest, range-edge fade — with entry, invalidation, exit and timeout rules, plus how to resolve conflicting setups and build up/down/range/no-fill scenarios before every entry. Use when selecting or comparing setups such as setup, setup-engulfing, setup-minute-stack, setup-upgrade-*.
---

# Strategy cards and scenarios

Treat each method as a candidate to test on the user's broker data. Every card holds: regime
where it applies, required evidence, invalidation price, exit policy, date of last independent
test. If the user has a saved version with a stricter definition (e.g. `setup-upgrade-hybrid`),
use it and log its version. Never change a signal definition after seeing its result.

Saved setups to look for (identifiers, read each file before attributing logic to it):
setup, setup-engulfing, setup-minute-stack, setup-upgrade, setup-upgrade-basket,
setup-upgrade-fast, setup-upgrade-hybrid, setup-upgrade-multiple, setup-upgrade-risk.
If an `mt5_saved_agent_preview` tool exists, pass the setup name without extension; treat its
output as a preview (execution disabled). For basket setups use the gold output only. When two
setups agree, check whether they read the same candle/indicator before calling it confirmation.

## Card A — Pullback with an established trend
Higher-timeframe trend and the swing it rests on are defined. Wait for a return to a
pre-defined zone, then a reclaim of a small level in the trend direction; a confirmation-candle
close after the reclaim can be the entry condition. Invalidation behind the structure that
justifies the trade; target at a pre-defined obstacle. If the confirmation candle is so long
that reward at the fill price becomes small — let it go.

## Card B — Breakout and retest
Draw a range completed BEFORE the signal. Define the breakout (e.g. a close outside the bound on
the chosen timeframe), then require price to hold the new side on the return within N candles
set by the card. A close back inside per the invalidation rule cancels the idea. Log breakouts
that never retested to know the cost of waiting instead of chasing.

## Card C — Range-edge fade
Only when observations support the range holding. Define the edge and response zone; wait for a
definable rejection (poke beyond the bound, close back inside). Exit near mid-range or a closer
obstacle. Stop using it when extensions beyond the edge grow and closes start settling outside.
Never add to a losing fade.

## When two methods disagree
Example: engulfing sees a buy at the range top while the breakout card has no close yet.
Separate the horizons, compare invalidation and cost, pick the card whose conditions are met and
whose evidence suits this regime — or wait for the deciding condition. Log the reason even if
the rejected direction wins.

## Scenarios before every new entry
Write up-path, down-path, stay-in-range, and cannot-execute. For each: visible sign, action, plan
expiry. Also: what if price jumps over the entry, reverses instantly, or quotes freeze while a
position is open.
Training drill (hypothetical): range 2390–2400, setup requires an M5 close then a retest within
three candles.
- Up: close above 2400, return to the bound, hold per card → compute entry/stop/reward from the
  new quote. If the spread widens at the retest, wait until it returns to the tested limit within
  the signal window.
- Down: break above 2400 then close back inside → cancel the buy. Consider a sell only with an
  independent failed-breakout card whose conditions are met.
- Mid-range: name the nearest edge worth watching and keep liquidity.
- Stale quote → the send decision expires until pricing is restored.

## Honest probability
With comparable past results state the success definition, number of cases, period, and costs.
Without a sample say "more likely, conditional on the level holding" and give the counter-
evidence. Never turn an impression into a precise percentage.
