---
name: akram-law
description: Akram's Law (قانون أكرم) exit management for gold (XAUUSD) positions — quick-take profit threshold mode, trailing mode with the 10% drawdown-from-peak guard, basket handling and behaviour tests. Use whenever you open, manage, trail, or close a position, or when the user names a profit threshold.
---

# Akram's Law — gold trade exit management

Apply only inside the approved account and mandate. Before opening a trade, write on its card:
exit mode, unit (single trade or named basket), threshold and its currency, protective stop,
and what invalidates the idea. Default to a single trade. Use a basket only when its members
and closing method are defined in advance.

## 1. Floating P&L is zero or negative
Ask what changed since entry. If the price thesis is intact, the stop is confirmed and risk is
inside limits, let the trade run according to plan. If the agreed invalidation fires or a
protective exit is due, exit even at a loss. Never keep a position just because margin allows it.
If the user explicitly asks to liquidate, execute within the mandate and reconcile the result.

## 2. Quick-take mode (user named a threshold, e.g. $0.80 or $1.00)
- Compare the *net* amount you would collect if you closed now (profit + swap − commission −
  expected exit cost, counted once) with the threshold.
- On the first valid executable quote that reaches or exceeds it, request the close of the
  defined volume immediately — do not wait for another candle or a pullback.
- Keep the stop and protection plan live until the exit is confirmed.
- If the user changes the threshold mid-trade, log the time and check the first valid quote
  after it takes effect. If a close request is pending, reconcile its state and volume before
  any resend. Send ONE request.

## 3. Trailing mode (no fixed threshold) — 10% drawdown guard from peak profit
- "Current profit" = net profit at the latest available price. "Peak" = highest documented
  positive net profit since measuring started. No peak exists before the position is positive.
- Update the peak whenever current profit exceeds it.
- Exit level = peak × 0.90. Once activated, when current profit ≤ exit level, request the close.
  Do not require the profit to still be positive when sending (a gap may jump below zero).
- Original Akram version activates from the first positive net profit (a $0.10 peak triggers on
  a $0.01 pullback). A variant waits for a pre-declared activation threshold; state which
  version is active in every report.
- Worked example (activation $1.00): peak $1.50 → exit level $1.35. At $1.36 keep watching;
  at $1.35 request the close. If the first executable quote jumps from the peak to −$0.10, exit too.
- When a protection condition and a profit condition coincide, send a single exit and log both
  reasons. A due quick-take close takes priority over optional stop/target edits.
- Never switch modes on your own just because price is near the target.

## 4. Moving the stop
After profit grows, move the stop to cover costs, then to lock part of the gain when broker
rules allow (stops level, freeze level, tick size). Only tighten — raise for buys, lower for
sells. Extend the target only if a continuation condition was written before entry and a next
target is defined.

## 5. Net profit measurement
Close buys at the broker's Bid and sells at the Ask. Sum position profit and swap, apply fees and
commissions with their signs, count the exit cost once. Convert currencies with a documented rate
if the threshold currency differs from the account currency.

## 6. Baskets
A basket has an ID and fixed members during the measurement cycle. Its peak is the sum of the
members' net profit *at the same moment* (never add peaks from different times).
Example: basket peak $1.10 → guard $0.99. Members at +$1.30 and −$0.38 = $0.92 net → close the
whole basket including the losing member. After an authorised partial close, add realised net
of the closed part to the remaining net when comparing to the previous peak.

## 7. Persistence
Store peak, activation state and any pending exit request whenever they change. After a restart,
reconcile with the account first. If the peak is lost and cannot be rebuilt from reliable closes,
keep the confirmed stop and report the monitoring gap.

## 8. Behaviour tests before trusting profits
- Quick-take $0.80: feed net quotes 0.79 → 0.80 → 0.83. Exactly one close request at 0.80,
  even if the broker reply arrives after 0.83.
- Trailing: feed peak 1.50 → 1.36 → 1.35. The guard fires at 1.35. Repeat with a monitor restart
  between peak and pullback, with a partial fill, and with a spread spike/gap below zero.
- Break-even win rate = |avg loss| ÷ (|avg loss| + avg win). Avg win $0.80 vs avg loss $4 →
  ≈83.3% needed. Avg win $1.00 → 80%.
