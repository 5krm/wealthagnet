---
name: risk-position-sizing
description: Compute trade risk in account currency and the lot size for gold/forex/CFD trades on MetaTrader 5 — per-idea budget, daily loss limit, open-risk cap, broker volume step, costs. Use before proposing or sending any order and whenever volatility or quotes change.
---

# Risk first, then lot size (احسب الخطر قبل اللوت)

## Limits to load before anything else
From the mandate file or an explicit user instruction record: max loss per idea, max open
risk, daily loss limit, the definition and timezone of the trading day. Treat pending entry
orders that could fill together as potential exposure. Include manual positions or other agents'
positions in total margin/risk while leaving their management to their owner.

## From invalidation to volume
1. Choose a stop that expresses where the idea is wrong AND is allowed by the contract specs
   (stops level, tick size).
2. Compute the loss of ONE lot from the executable entry price to the stop, in account currency.
   On MT5 use `OrderCalcProfit` (or the MCP equivalent) rather than hand math.
3. Add commission, likely slippage and financing if relevant. Do not count the spread twice if it
   is already inside the Bid/Ask you used.
4. Raw volume = idea budget ÷ estimated loss per lot. Round DOWN to the broker volume step.
5. Recompute risk for the rounded volume (minimum fixed commissions matter).
6. If the minimum volume exceeds the budget, or margin would be exhausted → skip the trade.

Worked example (demo, USD account): idea budget $50; loss per lot to stop $500 + $10 costs
per lot; step 0.01 → raw 0.098 → 0.09 lots → estimated risk $45.90. Recalculate if quotes or
specs change. A stop is the intended exit — gaps can fill worse.

## Remaining room (المساحة الباقية)
- Anchor the daily limit to account equity at the start of the risk day, neutralising deposits
  and withdrawals.
- When estimating what can still be lost to the stop, count only the *additional* loss so the
  floating part is not deducted twice.
- Use the smallest remaining room among: per-trade, daily, total exposure. If any is exhausted,
  block new entries and apply the open-position plan.

## Complementary rules
- 0.01 lot is the candidate size; treat it as a hard cap if the user set it so.
- Use ATR on the setup timeframe to check the stop sits outside normal noise; recalculate when
  volatility rises.
- Maximum tested spread: refuse new entries when Bid/Ask spread exceeds it, even with a good
  signal. Protective exits stay active regardless of spread.
- One signal = one budget. Three setups reading the same candle do not triple the size.
- No stacking, no averaging down, no martingale to recover losses.
- A day is profitable only after marking open positions at the available close
  (+$3 realised and −$5 floating = −$2 day).

## Express results in R
1R = the initial risk at entry. Report every trade result as net P&L ÷ 1R so trades of different
size are comparable.
