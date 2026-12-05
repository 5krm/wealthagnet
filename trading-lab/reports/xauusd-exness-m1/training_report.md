# Jinai gold playbook — training report (2026.12.03)

Data: 2017-04-28 00:00:00 → 2026-08-18 07:16:00 (3,276,127 one-minute bars). Source: Exness XAUUSDm M1, public dataset github.com/sherwynjoel/xauusd-historical-data.
Costs: real per-bar spread + 0.1 slippage per market fill. Candidates tested: 4,224.

All numbers are in R (1R = the loss if the stop is hit). They are research results, not promises.

## 0. Untrained baseline (textbook M15 cards, 1.5R target)

4949 trades | expectancy -0.098R | win rate 38% (break-even 42%) | PF 0.84 | total -486.9R | max DD -496.9R | t=-5.82 | 44.3/month

## 1. Walk-forward (the honest number)

Each year is traded with a playbook picked using only the years before it.

1504 trades | expectancy +0.189R | win rate 47% (break-even 39%) | PF 1.39 | total +284.7R | max DD -41.8R | t=4.72 | 18.9/month

| Test year | Trades | Exp R | Total R | Win % | Max DD R | Playbook used |
|---|---|---|---|---|---|---|
| 2020 | 221 | +0.168 | +37.1 | 48% | -17.8 | sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=0.0 guard=1.0/0.3 be=1.0 hold=72h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=240h<br>squeeze@4h[n=7] side=long tp=3.0 guard=-1.0/0.1 be=0.0 hold=240h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=72h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=2.0/0.5 be=0.0 hold=24h |
| 2021 | 183 | -0.062 | -11.4 | 41% | -17.4 | breakout@4h[n=55,stop_atr=1.5] side=long tp=5.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=100,stop_atr=2.5] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=72h<br>sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=0.0 hold=72h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=-1.0/0.1 be=0.0 hold=24h<br>squeeze@4h[n=7] side=long tp=3.0 guard=-1.0/0.1 be=0.0 hold=240h |
| 2022 | 212 | -0.039 | -8.4 | 49% | -18.0 | sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=0.0 hold=72h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=2.0/0.5 be=0.0 hold=240h<br>squeeze@4h[n=7] side=long tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@1h[n=100,stop_atr=2.5] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=72h |
| 2023 | 190 | +0.017 | +3.2 | 46% | -22.1 | pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>sweep@1h[counter_trend_only=False,sweep_min=0.5] side=regime tp=1.5 guard=1.0/0.1 be=0.0 hold=72h<br>squeeze@4h[n=7] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=240h<br>sweep@15min[counter_trend_only=False,sweep_min=0.5] side=long tp=1.5 guard=1.0/0.3 be=1.0 hold=24h<br>breakout@4h[n=55,stop_atr=2.5] side=long tp=1.5 guard=2.0/0.5 be=1.0 hold=240h |
| 2024 | 235 | +0.288 | +67.7 | 48% | -12.5 | sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>squeeze@4h[n=7] side=long tp=3.0 guard=-1.0/0.1 be=0.0 hold=240h<br>breakout@4h[n=55,stop_atr=2.5] side=long tp=1.5 guard=-1.0/0.1 be=1.0 hold=240h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h |
| 2025 | 307 | +0.582 | +178.7 | 51% | -31.0 | pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=0.0 guard=2.0/0.5 be=1.0 hold=240h<br>sweep@1h[counter_trend_only=True,sweep_min=0.5] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=72h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h<br>breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=-1.0/0.1 be=0.0 hold=72h<br>squeeze@4h[n=4] side=long tp=0.0 guard=-1.0/0.1 be=0.0 hold=240h |
| 2026 | 156 | +0.113 | +17.7 | 44% | -41.8 | breakout@1h[n=20,stop_atr=2.5] side=long tp=5.0 guard=-1.0/0.1 be=0.0 hold=72h<br>pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h<br>pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=5.0 guard=2.0/0.5 be=1.0 hold=240h<br>breakout@4h[n=55,stop_atr=1.5] side=long tp=3.0 guard=-1.0/0.1 be=1.0 hold=240h<br>squeeze@4h[n=7] side=long tp=3.0 guard=2.0/0.5 be=0.0 hold=240h |

With the drawdown throttle (half risk while the last 40 trades sum below 0; declared, not tuned): 1504 trades | expectancy +0.178R | win rate 47% (break-even 38%) | PF 1.45 | total +267.4R | max DD -37.5R | t=5.00 | 18.9/month

## 2. Frozen holdout from 2025-01-01

Selected on earlier data only, then run once on the holdout.

Development: 1975 trades | expectancy +0.189R | win rate 39% (break-even 33%) | PF 1.34 | total +372.8R | max DD -106.7R | t=4.19 | 21.5/month

Holdout: 457 trades | expectancy +0.428R | win rate 47% (break-even 32%) | PF 1.92 | total +195.8R | max DD -38.8R | t=4.82 | 23.5/month

## 2b. With the regime gate (how the live runner trades)

Long-only strategies stand aside while the previous daily close is below its 200-day EMA (rule adopted after inspecting the regime breakdown, so partly in-sample).

Walk-forward: 1414 trades | expectancy +0.197R | win rate 48% (break-even 40%) | PF 1.41 | total +278.7R | max DD -39.2R | t=4.78 | 17.8/month

Holdout: 429 trades | expectancy +0.471R | win rate 49% (break-even 32%) | PF 2.05 | total +202.1R | max DD -31.0R | t=5.11 | 22.0/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2020 | 220 | +0.163 | +35.9 | 48% |
| 2021 | 152 | -0.058 | -8.9 | 43% |
| 2022 | 191 | -0.045 | -8.7 | 50% |
| 2023 | 181 | -0.028 | -5.1 | 45% |
| 2024 | 235 | +0.288 | +67.7 | 48% |
| 2025 | 307 | +0.582 | +178.7 | 51% |
| 2026 | 128 | +0.149 | +19.1 | 48% |

## 3. Production playbook (ranked on all data)

In-sample: 2752 trades | expectancy +0.176R | win rate 44% (break-even 37%) | PF 1.36 | total +484.7R | max DD -70.8R | t=6.05 | 24.7/month

Double costs (with gate): 2244 trades | expectancy +0.153R | win rate 45% (break-even 38%) | PF 1.31 | total +343.1R | max DD -74.5R | t=4.93 | 20.2/month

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

### pullback@1h[lookback=8,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h4] side=long tp=0.0 guard=2.0/0.5 be=0.0 hold=72h

Full: 924 trades | expectancy +0.152R | win rate 41% (break-even 35%) | PF 1.28 | total +140.7R | max DD -31.8R | t=2.80 | 8.3/month

Holdout: 164 trades | expectancy +0.402R | win rate 48% (break-even 33%) | PF 1.89 | total +65.9R | max DD -11.8R | t=2.95 | 8.5/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 55 | +0.276 | +15.2 | 44% |
| 2018 | 98 | -0.156 | -15.3 | 34% |
| 2019 | 105 | +0.062 | +6.5 | 42% |
| 2020 | 107 | +0.188 | +20.2 | 38% |
| 2021 | 90 | -0.146 | -13.1 | 36% |
| 2022 | 92 | +0.154 | +14.1 | 39% |
| 2023 | 99 | +0.184 | +18.2 | 38% |
| 2024 | 114 | +0.254 | +28.9 | 43% |
| 2025 | 111 | +0.484 | +53.7 | 50% |
| 2026 | 53 | +0.230 | +12.2 | 45% |

*direction*: long: +0.15R (924)

*session*: asia: +0.11R (352), late: +0.29R (121), london: +0.21R (256), newyork: +0.06R (195)

*adx_bucket*: 20-30: +0.07R (370), <20: +0.20R (300), >30: +0.21R (254)

### breakout@4h[n=20,stop_atr=2.5] side=long tp=1.5 guard=1.0/0.3 be=1.0 hold=240h

Full: 416 trades | expectancy +0.117R | win rate 54% (break-even 46%) | PF 1.36 | total +48.6R | max DD -14.1R | t=2.72 | 3.8/month

Holdout: 84 trades | expectancy +0.344R | win rate 65% (break-even 42%) | PF 2.63 | total +28.9R | max DD -3.3R | t=3.85 | 4.4/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 19 | +0.323 | +6.1 | 58% |
| 2018 | 40 | -0.096 | -3.8 | 38% |
| 2019 | 47 | +0.128 | +6.0 | 49% |
| 2020 | 53 | +0.143 | +7.6 | 58% |
| 2021 | 36 | -0.232 | -8.3 | 36% |
| 2022 | 43 | -0.028 | -1.2 | 56% |
| 2023 | 44 | +0.105 | +4.6 | 50% |
| 2024 | 50 | +0.174 | +8.7 | 58% |
| 2025 | 58 | +0.424 | +24.6 | 69% |
| 2026 | 26 | +0.166 | +4.3 | 58% |

*direction*: long: +0.12R (416)

*session*: asia: +0.22R (117), late: +0.14R (45), london: +0.16R (103), newyork: +0.01R (151)

*adx_bucket*: 20-30: +0.08R (158), <20: +0.10R (121), >30: +0.17R (137)

### pullback@4h[lookback=4,max_stop=4.0,pull_atr=0.3,sessions=all,trend_tf=h1] side=regime tp=5.0 guard=2.0/0.5 be=1.0 hold=240h

Full: 455 trades | expectancy +0.175R | win rate 56% (break-even 46%) | PF 1.47 | total +79.7R | max DD -10.4R | t=2.86 | 4.5/month

Holdout: 90 trades | expectancy +0.330R | win rate 60% (break-even 43%) | PF 1.96 | total +29.7R | max DD -8.4R | t=2.38 | 4.6/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2018 | 41 | -0.052 | -2.1 | 49% |
| 2019 | 58 | -0.035 | -2.1 | 48% |
| 2020 | 53 | +0.308 | +16.3 | 51% |
| 2021 | 53 | +0.111 | +5.9 | 53% |
| 2022 | 59 | +0.143 | +8.4 | 61% |
| 2023 | 47 | +0.208 | +9.8 | 57% |
| 2024 | 54 | +0.252 | +13.6 | 63% |
| 2025 | 61 | +0.394 | +24.0 | 64% |
| 2026 | 29 | +0.197 | +5.7 | 52% |

*direction*: long: +0.20R (339), short: +0.11R (116)

*session*: asia: +0.19R (200), late: +0.21R (31), london: +0.13R (128), newyork: +0.18R (96)

*adx_bucket*: 20-30: +0.16R (176), <20: +0.32R (178), >30: -0.05R (101)

### squeeze@4h[n=7] side=long tp=3.0 guard=-1.0/0.1 be=0.0 hold=240h

Full: 342 trades | expectancy +0.260R | win rate 37% (break-even 29%) | PF 1.42 | total +88.9R | max DD -12.8R | t=2.76 | 3.1/month

Holdout: 68 trades | expectancy +0.568R | win rate 50% (break-even 31%) | PF 2.24 | total +38.6R | max DD -4.9R | t=2.75 | 3.5/month

| Year | Trades | Exp R | Total R | Win % |
|---|---|---|---|---|
| 2017 | 18 | +1.207 | +21.7 | 56% |
| 2018 | 36 | +0.099 | +3.5 | 36% |
| 2019 | 38 | +0.124 | +4.7 | 32% |
| 2020 | 40 | +0.180 | +7.2 | 32% |
| 2021 | 35 | -0.027 | -0.9 | 29% |
| 2022 | 31 | +0.212 | +6.6 | 39% |
| 2023 | 33 | +0.218 | +7.2 | 30% |
| 2024 | 43 | +0.005 | +0.2 | 28% |
| 2025 | 46 | +0.757 | +34.8 | 52% |
| 2026 | 22 | +0.173 | +3.8 | 46% |

*direction*: long: +0.26R (342)

*session*: asia: +0.34R (274), london: -0.23R (39), newyork: +0.15R (29)

*adx_bucket*: 20-30: +0.12R (130), <20: +0.34R (108), >30: +0.35R (104)

## 4. Risk per trade (Monte Carlo on walk-forward trades, one year)

| Risk/trade | Median return | 5th pct return | Median max DD | 95th pct max DD | P(DD ≥ 30%) |
|---|---|---|---|---|---|
| 0.25% | +11.0% | +1.0% | 3.2% | 5.8% | 0.0% |
| 0.50% | +22.7% | +1.7% | 6.4% | 11.3% | 0.0% |
| 1.00% | +48.5% | +2.4% | 12.5% | 21.6% | 0.4% |
| 2.00% | +109.1% | +0.3% | 23.7% | 39.4% | 22.8% |

Monte Carlo resamples trades independently and compounds one trade at a time; concurrent positions from several strategies make real drawdowns larger. Keep total open risk capped.

## 5. Caveats — read before trusting any number

- The data is one broker's feed (Exness, UTC). Spreads, swaps and fills on other brokers differ: re-train on your broker's history and forward-test on demo.
- 2017–2026 was mostly a gold bull market. Long trend-following looks good in it; a long bear market has not been tested. The regime gate is the defence, and it was adopted after looking at the data.
- The family-diversified selection (k strategies, one per card/timeframe) was chosen after comparing a few selection methods on walk-forward results. The selection score adds half the t-stat of the last 3 years (weight declared before testing; it helped at every k tried, and a weight of 1.0 looked even better but was not adopted). Squeeze@H4 joined the grid after a round of tests in which daily breakouts, the Asian drift, ATR trails and an ML trade filter were rejected. That is a small amount of meta-overfitting.
- Most of the walk-forward profit comes from 2024–2025. Sideways years were flat to negative.
- News: only the NFP window is blocked unless a calendar CSV is supplied. FOMC/CPI spikes are inside the results.
- Past results do not guarantee future results. Size small, and judge the live record only after 50+ trades.
