"""Render the trained playbook as a goose skill (Markdown with front matter)
so every agent can load the validated rules and the evidence behind them."""

from __future__ import annotations

import json
from pathlib import Path

LESSONS = """## Lessons from the training (evidence, not opinion)
1. **Costs decide intraday trading.** The untrained textbook M15 cards (pullback, Asian breakout, sweep)
   lost {base_exp:+.3f}R per trade over {base_n:,} trades: spread + slippage were 10–25 % of a tight stop.
   Averaged over every tested variant: M15 {tf_15:+.3f}R, H1 {tf_1h:+.3f}R, H4 {tf_4h:+.3f}R per trade.
   → Do not trade M15 setups with stops under ~1.5 ATR. The edge lives in H1/H4 trend continuation.
2. **Let winners run.** Across all variants the tight Akram guard (exit at 90 % of peak once +1R) averaged
   {g10:+.3f}R; the wide guard (50 % give-back after +2R) {g50:+.3f}R and no guard {gnone:+.3f}R. Small 1.5R targets were
   the worst exit. → Use the exact exit of each strategy below; the original 10 % guard is for user-named
   quick-take trades, not for trend trades. Always say which Akram version is active.
3. **Respect the daily regime.** Long breakouts taken while the previous daily close was below its 200-day EMA
   had ~0 expectancy; shorts against an up-regime lost. → Long-only strategies stand aside in a bear regime;
   the `regime` strategies trade both ways, but only with the regime.
4. **Expect flat years.** Walk-forward years 2021–2023 (sideways gold) were negative or flat. A losing month is
   normal; changing rules after a few losses is not. After the last 40 trades sum below zero, halve the risk.
5. **Size small.** Monte Carlo on walk-forward trades: 0.5 % risk per trade → median max drawdown ≈ {mc05:.0%} a year;
   2 % → {p30_2:.0%} chance of a 30 % drawdown. Default 0.5 %, never above 1 % per trade, total open risk ≤ 2.5 %.
6. **No signal = WAIT.** The playbook trades ~{tpm:.0f} times a month across all strategies. Most hours have no
   edge. Inventing a trade outside the playbook is gambling with the user's money.
"""


def _rule_text(s: dict) -> str:
    p, tf, ex = s["params"], s["tf"], s["exits"]
    two_way = s["side"] in ("both", "regime")
    mirror = " Mirror image for sells (downtrend, rally to EMA20, bearish close below the previous low)." if two_way else ""
    mirror_sweep = " Mirror for sells at the previous day's high." if two_way else ""
    if s["card"] == "breakout":
        tfilt = "" if p.get("trend_filter", True) is False else " and the last closed H4 candle is above its 50-EMA"
        entry = (f"a {tf} candle closes above the highest high of the previous {p.get('n', 20)} {tf} candles "
                 f"(first close above it){tfilt}. Stop = close − {p.get('stop_atr', 2.0)} × ATR14({tf}).")
    elif s["card"] == "pullback":
        entry = (f"{p.get('trend_tf', 'h1').upper()} trend is up (EMA50 > EMA200 and close above EMA50). Within the last "
                 f"{p.get('lookback', 6)} {tf} candles price came within {p.get('pull_atr', 0.3)} ATR of the {tf} EMA20; "
                 f"the signal candle is bullish, closes above the previous candle's high and above EMA20. "
                 f"Stop = lowest low of those {p.get('lookback', 6)} candles − {p.get('stop_buf', 0.3)} ATR "
                 f"(stop distance {p.get('min_stop', 0.8)}–{p.get('max_stop', 3.0)} ATR, else skip).{mirror}")
    elif s["card"] == "sweep":
        ct = (" Only when the sweep runs against the H4 trend (buy a low-sweep while H4 is not down)."
              if p.get("counter_trend_only") else "")
        entry = (f"price trades at least {p.get('sweep_min', 0.2)} ATR below the previous trading day's low, then a {tf} candle "
                 f"closes back at least {p.get('close_in', 0.1)} ATR above it (London/NY only, first signal per day).{ct} "
                 f"Stop = the day's low − {p.get('stop_buf', 0.3)} ATR.{mirror_sweep}")
    elif s["card"] == "asia_bo":
        entry = (f"after London open a {tf} candle closes beyond the Asian range, then within {p.get('retest_bars', 8)} candles "
                 f"price retests the broken bound and closes back outside. Stop beyond the retest candle.")
    elif s["card"] == "squeeze":
        wt = " and the H4 trend is up (down for sells)" if p.get("with_trend", True) else ""
        entry = (f"volatility squeeze: the previous {tf} candle had the narrowest high-low range of the last {p.get('n', 7)} "
                 f"candles (NR{p.get('n', 7)}). Enter when a {tf} candle closes above that candle's high{wt}. "
                 f"Stop = that candle's low − {p.get('stop_buf', 0.2)} ATR (0.3–3.0 ATR, else skip).{' Mirror for sells.' if two_way else ''}")
    elif s["card"] == "drift":
        entry = (f"time-of-day entry at {p.get('entry_ny_hour', 19)}:00 New York time in the direction of the daily regime.")
    else:
        entry = json.dumps(p)
    side = {"long": "BUY only (stands aside while the daily regime is bearish)",
            "regime": "BUY in a bull daily regime, SELL in a bear regime (previous daily close vs 200-day EMA)",
            "both": "both directions", "short": "SELL only"}[s["side"]]
    exits = []
    if ex["tp_r"] > 0:
        exits.append(f"take profit at {ex['tp_r']}R")
    if ex["guard_act_r"] >= 0:
        exits.append(f"Akram trailing guard: once peak profit ≥ {ex['guard_act_r']}R, close when profit ≤ "
                     f"{(1 - ex['guard_pct']) * 100:.0f}% of the peak")
    if ex["be_r"] > 0:
        exits.append(f"move the stop to entry + costs at +{ex['be_r']}R")
    if ex.get("trail_atr", 0) > 0:
        exits.append(f"trail the stop {ex['trail_atr']} × ATR behind the best price (only ever tighten)")
    exits.append(f"time stop after {ex['max_bars'] // 60} h")
    exits.append("flat before the weekend (Friday 20:00 UTC)")
    st, ho = s["full"], s["holdout"]
    return (f"### {s['card']} @ {tf} — {side}\n"
            f"- **Entry**: {entry}\n"
            f"- **Exit**: {'; '.join(exits)}.\n"
            f"- **Tested**: {st['trades']} trades, {st['exp_r']:+.2f}R/trade, win {st['win_rate']:.0%}, PF {st['pf']:.2f}; "
            f"holdout {ho['trades']} trades {ho['exp_r']:+.2f}R.\n")


def render_skill(pb: dict, grid_stats: dict | None = None) -> str:
    wf = pb["walk_forward"]["summary"]
    pr = pb.get("production_rules", {})
    wfg = pr.get("walk_forward_gated", wf)
    hog = pr.get("holdout_gated", pb["holdout"]["summary"])
    st = pb["final"]["stress_2x_costs"]
    mc = pb.get("monte_carlo_per_year", {})
    g = grid_stats or {}
    lessons = LESSONS.format(
        base_exp=pb["baseline_untrained"]["exp_r"], base_n=pb["baseline_untrained"]["trades"],
        tf_15=g.get("15min", -0.056), tf_1h=g.get("1h", 0.018), tf_4h=g.get("4h", 0.073),
        g10=g.get("guard_10", -0.004), g50=g.get("guard_50", 0.038), gnone=g.get("guard_none", 0.040),
        mc05=mc.get("0.50%", {}).get("median_max_dd", 0.07), p30_2=mc.get("2.00%", {}).get("prob_dd_over_limit", 0.3),
        tpm=wfg.get("trades_per_month", 20),
    )
    rules = "\n".join(_rule_text(s) for s in pb["final"]["strategies"])
    return f"""---
name: gold-validated-playbook
description: The trained, walk-forward-validated XAUUSD playbook of the Jinai agent (version {pb['version']}) — exact entry/stop/exit rules of every strategy, their tested statistics, the lessons from {pb['candidates_tested']:,} backtested variants, and the procedure for using the WealthLab tools. Load before proposing, sizing or managing any gold trade.
---

# Validated gold playbook (v{pb['version']})

Trained on {pb['data']['m1_bars']:,} one-minute XAUUSD bars ({pb['data']['start'][:10]} → {pb['data']['end'][:10]}) with real
spread and slippage. {pb['candidates_tested']:,} rule variants were tested; each year was then traded with rules chosen
only from earlier years (walk-forward).

| Measure | Result |
|---|---|
| Untrained textbook M15 setups | {pb['baseline_untrained']['exp_r']:+.3f}R/trade ({pb['baseline_untrained']['trades']:,} trades) |
| Walk-forward, unseen years (with regime gate) | {wfg['exp_r']:+.3f}R/trade, {wfg['trades']:,} trades, PF {wfg['pf']:.2f}, max DD {wfg['max_dd_r']:.0f}R |
| Frozen holdout 2025→ (with regime gate) | {hog['exp_r']:+.3f}R/trade, {hog['trades']} trades, PF {hog['pf']:.2f} |
| Double spread and slippage | {st['exp_r']:+.3f}R/trade |

These are research results on a different broker's price feed, not a promise. Re-train on the user's broker
history (`wealthlab fetch` then `wealthlab train`) and forward-test on demo before trusting them.

## Strategies (the only setups you may execute)
{rules}
Portfolio rules (as tested): each strategy trades independently with one position at a time and at most
{pb['rules']['max_trades_day']} trades a day; default risk 0.5 % per trade, so all {len(pb['final']['strategies'])} strategies together risk ≤ 2.5 %.
No new entries after the daily loss limit, none when spread > {pb['rules']['max_spread']}, none inside the NFP window or a listed
high-impact event, and flat before the weekend.

{lessons}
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
"""


def write_skill(playbook_json: str | Path, out: str | Path, grid_stats: dict | None = None) -> Path:
    pb = json.loads(Path(playbook_json).read_text())
    out = Path(out)
    out.write_text(render_skill(pb, grid_stats), encoding="utf-8")
    return out
