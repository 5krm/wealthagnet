# Jinai gold playbook — training report (2026.12.03)

Data: 2017-04-28 00:00:00 → 2026-08-18 07:16:00 (3,276,127 one-minute bars). Source: Exness XAUUSDm M1, public dataset github.com/sherwynjoel/xauusd-historical-data.
Costs: real per-bar spread + 0.1 slippage per market fill. Candidates tested: 4,032.

All numbers are in R (1R = the loss if the stop is hit). They are research results, not promises.

## 0. Untrained baseline (textbook M15 cards, 1.5R target)

4949 trades | expectancy -0.098R | win rate 38% (break-even 42%) | PF 0.84 | total -486.9R | max DD -496.9R | t=-5.82 | 44.3/month

## 1. Walk-forward (the honest number)

Each year is traded with a playbook picked using only the years before it.

1749 trades | expectancy +0.136R | win rate 48% (break-even 42%) | PF 1.29 | total +238.7R | max DD -66.2R | t=3.88 | 22.0/month

| Test year | Trades | Exp R | Total R | Win % | Max DD R | Playbook used |
|---|---|---|---|---|---|---|
| 2020 | 291 | +0.144 | +41.9 | 49% | -25.2 | sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=5.0 guard=1.0/0.3 be=0.0 hold=72h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=72h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=2.0/0.5 be=0.0 hold=24h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h4] side=long tp=0.0 guard=-1.0/0.1 be=1.0 hold=72h |
| 2021 | 280 | -0.121 | -34.0 | 42% | -38.0 | breakout@4h[n=55,stop_atr=1.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=1.5 guard=1.0/0.1 be=0.0 hold=72h<br>sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=1.0 hold=72h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=-1.0/0.1 be=0.0 hold=24h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h4] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h |
| 2022 | 236 | -0.020 | -4.8 | 48% | -15.7 | breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=2.0/0.5 be=0.0 hold=240h<br>sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=1.0 hold=72h<br>breakout@1h[n=100,stop_atr=2.5] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=72h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=long tp=1.5 guard=2.0/0.5 be=0.0 hold=24h |
| 2023 | 223 | +0.018 | +4.1 | 49% | -30.6 | sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=0.0 hold=72h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@4h[n=55,stop_atr=2.5] side=long tp=1.5 guard=-1.0/0.1 be=1.0 hold=240h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=long tp=1.5 guard=-1.0/0.1 be=0.0 hold=24h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=72h |
| 2024 | 276 | +0.287 | +79.2 | 50% | -14.9 | pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h<br>breakout@4h[n=55,stop_atr=2.5] side=long tp=1.5 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=2.0/0.5 be=0.0 hold=72h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h |
| 2025 | 299 | +0.475 | +142.0 | 52% | -31.1 | pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=2.0/0.5 be=0.0 hold=240h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=-1.0/0.1 be=0.0 hold=72h |
| 2026 | 144 | +0.071 | +10.3 | 42% | -41.2 | pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=-1.0/0.1 be=0.0 hold=72h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=-1.0/0.1 be=1.0 hold=240h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h<br>sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h |

With the drawdown throttle (half risk while the last 40 trades sum below 0; declared, not tuned): 1749 trades | expectancy +0.139R | win rate 48% (break-even 40%) | PF 1.38 | total +242.5R | max DD -46.3R | t=4.54 | 22.0/month

## 2. Frozen holdout from 2025-01-01

Selected on earlier data only, then run once on the holdout.

Development: 1811 trades | expectancy +0.178R | win rate 43% (break-even 36%) | PF 1.34 | total +322.3R | max DD -76.7R | t=4.42 | 19.8/month

Holdout: 443 trades | expectancy +0.345R | win rate 48% (break-even 34%) | PF 1.77 | total +152.7R | max DD -42.2R | t=4.57 | 22.7/month

## 2b. With the regime gate (how the live runner trades)

Long-only strategies stand aside while the previous daily close is below its 200-day EMA (rule adopted after inspecting the regime breakdown, so partly in-sample).

Walk-forward: 1608 trades | expectancy +0.146R | win rate 48% (break-even 42%) | PF 1.31 | total +235.5R | max DD -63.7R | t=3.95 | 20.2/month

Holdout: 420 trades | expectancy +0.371R | win rate 50% (break-even 35%) | PF 1.85 | total +155.8R | max DD -31.1R | t=4.81 | 21.6/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2020 | 291 | +0.144 | +41.9 | 49% |
| 2021 | 214 | -0.114 | -24.5 | 42% |
| 2022 | 194 | -0.060 | -11.7 | 49% |
| 2023 | 213 | -0.015 | -3.2 | 49% |
| 2024 | 276 | +0.287 | +79.2 | 50% |
| 2025 | 299 | +0.475 | +142.0 | 52% |
| 2026 | 121 | +0.097 | +11.8 | 46% |

## 3. Production playbook (ranked on all data)

In-sample: 2255 trades | expectancy +0.212R | win rate 45% (break-even 36%) | PF 1.42 | total +477.0R | max DD -76.1R | t=5.93 | 20.3/month

Double costs (with gate): 1876 trades | expectancy +0.173R | win rate 46% (break-even 38%) | PF 1.35 | total +325.2R | max DD -63.9R | t=4.70 | 16.9/month

### pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h

Full: 453 trades | expectancy +0.219R | win rate 56% (break-even 44%) | PF 1.58 | total +99.1R | max DD -12.2R | t=2.87 | 4.5/month

Holdout: 90 trades | expectancy +0.303R | win rate 60% (break-even 44%) | PF 1.88 | total +27.3R | max DD -8.4R | t=2.32 | 4.6/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2018 | 41 | -0.096 | -3.9 | 49% |
| 2019 | 57 | +0.099 | +5.7 | 47% |
| 2020 | 53 | +0.510 | +27.0 | 51% |
| 2021 | 53 | +0.082 | +4.3 | 53% |
| 2022 | 59 | +0.151 | +8.9 | 61% |
| 2023 | 47 | +0.223 | +10.5 | 57% |
| 2024 | 53 | +0.364 | +19.3 | 62% |
| 2025 | 61 | +0.394 | +24.0 | 64% |
| 2026 | 29 | +0.111 | +3.2 | 52% |

*direction*: long: +0.27R (337), short: +0.09R (116)

*session*: asia: +0.22R (199), late: +0.23R (31), london: +0.21R (128), newyork: +0.23R (95)

*adx_bucket*: 20-30: +0.20R (176), <20: +0.41R (178), >30: -0.10R (99)

### breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=-1.0/0.1 be=0.0 hold=72h

Full: 615 trades | expectancy +0.206R | win rate 39% (break-even 31%) | PF 1.38 | total +126.8R | max DD -24.4R | t=3.02 | 5.5/month

Holdout: 110 trades | expectancy +0.520R | win rate 46% (break-even 29%) | PF 2.15 | total +57.2R | max DD -9.9R | t=2.95 | 5.7/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 38 | +0.515 | +19.6 | 58% |
| 2018 | 59 | -0.135 | -8.0 | 25% |
| 2019 | 73 | +0.113 | +8.3 | 30% |
| 2020 | 76 | +0.239 | +18.2 | 36% |
| 2021 | 66 | -0.191 | -12.6 | 30% |
| 2022 | 62 | +0.059 | +3.6 | 42% |
| 2023 | 58 | +0.311 | +18.0 | 43% |
| 2024 | 73 | +0.309 | +22.5 | 40% |
| 2025 | 74 | +0.710 | +52.6 | 49% |
| 2026 | 36 | +0.129 | +4.6 | 42% |

*direction*: long: +0.21R (615)

*session*: asia: +0.26R (158), late: +0.24R (78), london: +0.07R (171), newyork: +0.27R (208)

*adx_bucket*: 20-30: +0.30R (235), <20: +0.18R (234), >30: +0.10R (146)

### breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=-1.0/0.1 be=1.0 hold=240h

Full: 271 trades | expectancy +0.238R | win rate 55% (break-even 44%) | PF 1.56 | total +64.4R | max DD -11.3R | t=2.73 | 2.5/month

Holdout: 63 trades | expectancy +0.402R | win rate 63% (break-even 44%) | PF 2.23 | total +25.3R | max DD -8.0R | t=2.16 | 3.3/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 14 | +0.534 | +7.5 | 79% |
| 2018 | 24 | -0.316 | -7.6 | 38% |
| 2019 | 28 | +0.499 | +14.0 | 61% |
| 2020 | 28 | +0.407 | +11.4 | 61% |
| 2021 | 23 | +0.058 | +1.3 | 48% |
| 2022 | 25 | -0.217 | -5.4 | 36% |
| 2023 | 33 | +0.141 | +4.6 | 42% |
| 2024 | 33 | +0.401 | +13.2 | 64% |
| 2025 | 45 | +0.539 | +24.2 | 69% |
| 2026 | 18 | +0.059 | +1.1 | 50% |

*direction*: long: +0.24R (271)

*session*: asia: +0.58R (85), late: +0.18R (24), london: +0.19R (71), newyork: -0.04R (91)

*adx_bucket*: 20-30: +0.21R (97), <20: +0.31R (63), >30: +0.22R (111)

### pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h

Full: 802 trades | expectancy +0.175R | win rate 41% (break-even 34%) | PF 1.32 | total +140.6R | max DD -36.5R | t=2.89 | 7.2/month

Holdout: 156 trades | expectancy +0.312R | win rate 45% (break-even 33%) | PF 1.64 | total +48.7R | max DD -17.2R | t=2.35 | 8.0/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 45 | +0.397 | +17.9 | 49% |
| 2018 | 91 | -0.193 | -17.5 | 33% |
| 2019 | 98 | +0.056 | +5.5 | 39% |
| 2020 | 96 | +0.290 | +27.8 | 35% |
| 2021 | 77 | -0.135 | -10.4 | 35% |
| 2022 | 70 | +0.289 | +20.3 | 44% |
| 2023 | 77 | +0.219 | +16.9 | 42% |
| 2024 | 92 | +0.343 | +31.5 | 46% |
| 2025 | 105 | +0.433 | +45.5 | 48% |
| 2026 | 51 | +0.062 | +3.2 | 39% |

*direction*: long: +0.17R (802)

*session*: asia: +0.07R (311), late: +0.49R (98), london: +0.21R (204), newyork: +0.14R (189)

*adx_bucket*: 20-30: +0.10R (328), <20: +0.25R (258), >30: +0.19R (216)

### sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h

Full: 114 trades | expectancy +0.405R | win rate 38% (break-even 26%) | PF 1.73 | total +46.1R | max DD -8.3R | t=1.88 | 1.0/month

Holdout: 23 trades | expectancy -0.087R | win rate 30% (break-even 34%) | PF 0.86 | total -2.0R | max DD -5.0R | t=-0.30 | 1.2/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 7 | +0.413 | +2.9 | 57% |
| 2018 | 9 | -0.656 | -5.9 | 11% |
| 2019 | 11 | +0.479 | +5.3 | 36% |
| 2020 | 14 | -0.147 | -2.1 | 36% |
| 2021 | 14 | +0.579 | +8.1 | 43% |
| 2022 | 13 | +1.597 | +20.8 | 38% |
| 2023 | 10 | +0.708 | +7.1 | 50% |
| 2024 | 13 | +0.922 | +12.0 | 46% |
| 2025 | 13 | -0.014 | -0.2 | 38% |
| 2026 | 10 | -0.183 | -1.8 | 20% |

*direction*: long: +0.41R (114)

*session*: london: +0.84R (40), newyork: +0.17R (74)

*adx_bucket*: 20-30: +0.26R (53), <20: +0.40R (41), >30: +0.81R (20)

## 4. Risk per trade (Monte Carlo on walk-forward trades, one year)

| Risk/trade | Median return | 5th pct return | Median max DD | 95th pct max DD | P(DD ≥ 30%) |
|---|---|---|---|---|---|
| 0.25% | +9.0% | -0.6% | 3.5% | 6.6% | 0.0% |
| 0.50% | +18.5% | -1.5% | 7.0% | 12.9% | 0.0% |
| 1.00% | +38.6% | -3.9% | 13.6% | 24.4% | 1.1% |
| 2.00% | +82.2% | -11.4% | 25.8% | 43.6% | 31.9% |

Monte Carlo resamples trades independently and compounds one trade at a time; concurrent positions from several strategies make real drawdowns larger. Keep total open risk capped.

## 5. Caveats — read before trusting any number

- The data is one broker's feed (Exness, UTC). Spreads, swaps and fills on other brokers differ: re-train on your broker's history and forward-test on demo.
- 2017–2026 was mostly a gold bull market. Long trend-following looks good in it; a long bear market has not been tested. The regime gate is the defence, and it was adopted after looking at the data.
- The family-diversified selection (k strategies, one per card/timeframe) was chosen after comparing a few selection methods on walk-forward results. That is a small amount of meta-overfitting.
- Most of the walk-forward profit comes from 2024–2025. Sideways years were flat to negative.
- News: only the NFP window is blocked unless a calendar CSV is supplied. FOMC/CPI spikes are inside the results.
- Past results do not guarantee future results. Size small, and judge the live record only after 50+ trades.
