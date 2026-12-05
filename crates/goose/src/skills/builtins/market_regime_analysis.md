---
name: market-regime-analysis
description: Read market state before choosing a strategy — multi-timeframe workflow (H4/H1 context, M15 setup, M5 execution), trend vs range vs transition diagnosis with visible evidence, key levels, ATR/VWAP usage, and the conditional market-map sentence. Use at the start of every analysis of XAUUSD or any symbol.
---

# Read the market before picking a strategy

## Start with answerable questions
Where did gold trade yesterday? Which edge of today's range has price tested? Where is the
nearest zone that could stop the move before the target? Record previous-session high/low and
current-session bounds WITH the timezone used. Show the two most relevant levels and why they
matter in THIS session.

## Split work across timeframes
Example: H4 or H1 for context, M15 for the setup, M5 for execution (change if a saved setup
requires it). Write a timeframe and a candle close time for every condition that depends on a
close. Never act on a candle that has not closed. If H1 is up while M5 candles fall, check whether
it is a normal pullback to an expected level or a break of the low the buy idea rests on.

## Diagnose the regime with visible evidence
- Trend: name two consecutive higher highs/lows (or lower) and which one keeps the idea alive.
- Range: name two bounds price re-tested and what happened at each.
- Transition: name the level price left and how well it holds outside it.
- Compare candle range and spread with the same session and a similar hour historically. If
  the sample is small, say so.

## Indicators answer questions
- ATR estimates move size when its data is valid — state period and timeframe.
- VWAP: define the volume source and anchor. Broker tick volume describes one broker's flow;
  label it clearly when comparing with exchange futures volume (COMEX GC).
- If several indicators restate the same price information, keep the clearest one.
- Watch for repainting indicators (Pine `security()` lookahead, zigzag, non-standard charts like
  Heikin-Ashi/Renko) — never use a value that was not available at decision time.

## Conditional market map (one updatable sentence)
"Buying the pullback stays valid while the low at <level> (<timeframe>, <time>) holds; I
re-evaluate if price closes below it." Attach level, timeframe and time in real use.
