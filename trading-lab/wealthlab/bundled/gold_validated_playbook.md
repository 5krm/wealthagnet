---
name: gold-validated-playbook
description: The trained, walk-forward-validated XAUUSD playbook of the Jinai agent (version 2026.12.03) — exact entry/stop/exit rules of every strategy, their tested statistics, the lessons from 4,224 backtested variants, and the procedure for using the WealthLab tools. Load before proposing, sizing or managing any gold trade.
---

# Validated gold playbook (v2026.12.03)

Trained on 3,276,127 one-minute XAUUSD bars (2017-04-28 → 2026-08-18) with real
spread and slippage. 4,224 rule variants were tested; each year was then traded with rules chosen
only from earlier years (walk-forward).

| Measure | Result |
|---|---|
| Untrained textbook M15 setups | -0.098R/trade (4,949 trades) |
| Walk-forward, unseen years (with regime gate) | +0.197R/trade, 1,414 trades, PF 1.41, max DD -39R |
| Frozen holdout 2025→ (with regime gate) | +0.471R/trade, 429 trades, PF 2.05 |
| Double spread and slippage | +0.153R/trade |

These are research results on a different broker's price feed, not a promise. Re-train on the user's broker
history (`wealthlab fetch` then `wealthlab train`) and forward-test on demo before trusting them.

## Strategies (the only setups you may execute)
### breakout @ 1h — BUY only (stands aside while the daily regime is bearish)
- **Entry**: a 1h candle closes above the highest high of the previous 20 1h candles (first close above it) and the last closed H4 candle is above its 50-EMA. Stop = close − 2.5 × ATR14(1h).
- **Exit**: take profit at 5.0R; time stop after 72 h; flat before the weekend (Friday 20:00 UTC).
- **Tested**: 615 trades, +0.21R/trade, win 39%, PF 1.38; holdout 110 trades +0.52R.

### pullback @ 1h — BUY only (stands aside while the daily regime is bearish)
- **Entry**: H4 trend is up (EMA50 > EMA200 and close above EMA50). Within the last 8 1h candles price came within 0.3 ATR of the 1h EMA20; the signal candle is bullish, closes above the previous candle's high and above EMA20. Stop = lowest low of those 8 candles − 0.3 ATR (stop distance 0.8–4.0 ATR, else skip).
- **Exit**: Akram trailing guard: once peak profit ≥ 2.0R, close when profit ≤ 50% of the peak; time stop after 72 h; flat before the weekend (Friday 20:00 UTC).
- **Tested**: 924 trades, +0.15R/trade, win 41%, PF 1.28; holdout 164 trades +0.40R.

### breakout @ 4h — BUY only (stands aside while the daily regime is bearish)
- **Entry**: a 4h candle closes above the highest high of the previous 20 4h candles (first close above it) and the last closed H4 candle is above its 50-EMA. Stop = close − 2.5 × ATR14(4h).
- **Exit**: take profit at 1.5R; Akram trailing guard: once peak profit ≥ 1.0R, close when profit ≤ 70% of the peak; move the stop to entry + costs at +1.0R; time stop after 240 h; flat before the weekend (Friday 20:00 UTC).
- **Tested**: 416 trades, +0.12R/trade, win 54%, PF 1.36; holdout 84 trades +0.34R.

### pullback @ 4h — BUY in a bull daily regime, SELL in a bear regime (previous daily close vs 200-day EMA)
- **Entry**: H1 trend is up (EMA50 > EMA200 and close above EMA50). Within the last 4 4h candles price came within 0.3 ATR of the 4h EMA20; the signal candle is bullish, closes above the previous candle's high and above EMA20. Stop = lowest low of those 4 candles − 0.3 ATR (stop distance 0.8–4.0 ATR, else skip). Mirror image for sells (downtrend, rally to EMA20, bearish close below the previous low).
- **Exit**: take profit at 5.0R; Akram trailing guard: once peak profit ≥ 2.0R, close when profit ≤ 50% of the peak; move the stop to entry + costs at +1.0R; time stop after 240 h; flat before the weekend (Friday 20:00 UTC).
- **Tested**: 455 trades, +0.18R/trade, win 56%, PF 1.47; holdout 90 trades +0.33R.

### squeeze @ 4h — BUY only (stands aside while the daily regime is bearish)
- **Entry**: volatility squeeze: the previous 4h candle had the narrowest high-low range of the last 7 candles (NR7). Enter when a 4h candle closes above that candle's high and the H4 trend is up (down for sells). Stop = that candle's low − 0.2 ATR (0.3–3.0 ATR, else skip).
- **Exit**: take profit at 3.0R; time stop after 240 h; flat before the weekend (Friday 20:00 UTC).
- **Tested**: 342 trades, +0.26R/trade, win 37%, PF 1.42; holdout 68 trades +0.57R.

Portfolio rules (as tested): each strategy trades independently with one position at a time and at most
3 trades a day; default risk 0.5 % per trade, so all 5 strategies together risk ≤ 2.5 %.
No new entries after the daily loss limit, none when spread > 0.6, none inside the NFP window or a listed
high-impact event, and flat before the weekend.

## Lessons from the training (evidence, not opinion)
1. **Costs decide intraday trading.** The untrained textbook M15 cards (pullback, Asian breakout, sweep)
   lost -0.098R per trade over 4,949 trades: spread + slippage were 10–25 % of a tight stop.
   Averaged over every tested variant: M15 -0.056R, H1 +0.018R, H4 +0.070R per trade.
   → Do not trade M15 setups with stops under ~1.5 ATR. The edge lives in H1/H4 trend continuation.
2. **Let winners run.** Across all variants the tight Akram guard (exit at 90 % of peak once +1R) averaged
   -0.005R; the wide guard (50 % give-back after +2R) +0.040R and no guard +0.043R. Small 1.5R targets were
   the worst exit. → Use the exact exit of each strategy below; the original 10 % guard is for user-named
   quick-take trades, not for trend trades. Always say which Akram version is active.
3. **Respect the daily regime.** Long breakouts taken while the previous daily close was below its 200-day EMA
   had ~0 expectancy; shorts against an up-regime lost. → Long-only strategies stand aside in a bear regime;
   the `regime` strategies trade both ways, but only with the regime.
4. **Expect flat years.** Walk-forward years 2021–2023 (sideways gold) were negative or flat. A losing month is
   normal; changing rules after a few losses is not. After the last 40 trades sum below zero, halve the risk.
5. **Size small.** Monte Carlo on walk-forward trades: 0.5 % risk per trade → median max drawdown ≈ 6% a year;
   2 % → 23% chance of a 30 % drawdown. Default 0.5 %, never above 1 % per trade, total open risk ≤ 2.5 %.
6. **No signal = WAIT.** The playbook trades ~18 times a month across all strategies. Most hours have no
   edge. Inventing a trade outside the playbook is gambling with the user's money.

## Procedure with the WealthLab tools
1. `scan_gold_setups` → read the context (D1 regime, H4/H1 trend, ATR, PDH/PDL, Asia range) and the signals.
   Only `actionable: true` signals may be traded; an older signal is «فات الدخول».
2. Decision line first: «أدخل / أنتظر / أخرج» + strategy id + the closed candle that triggered it.
3. Size: `mt5_loss_per_lot` (broker-exact) → `position_size` with the mandate's risk % and max lot.
4. Send through the MT5 MCP only in LIVE mode, with the strategy's stop and target attached in the same order.
5. Manage: call `akram_guard` with the strategy's exit parameters on every check; move to break-even only if the
   strategy says so; respect the time stop and Friday flat.
6. Journal the strategy id, R at entry and exit, and anything that differed from the test (slippage, spread).
7. Ideas outside the playbook: test them with `backtest_rule` first and label them «غير مُختبرة» (untested).
   In LIVE mode never execute an untested idea.
