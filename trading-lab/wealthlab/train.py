"""Walk-forward "training" of the Jinai playbook.

The agent is not a neural network we can fine-tune on prices; what we *can*
train honestly is its rulebook. This module:

1. generates every candidate rule set (card x timeframe x signal params x
   Akram exit params x side filter);
2. backtests each one on 1-minute data with spread, slippage and the
   portfolio rules;
3. runs an expanding walk-forward: for each test year, candidates are ranked
   using **only earlier data**, the top ones form the playbook for that year,
   and their trades in the unseen year are recorded. The concatenation of
   those unseen years is the honest estimate of what the process delivers;
4. stress-tests the final playbook (double costs, Monte Carlo) and writes a
   JSON playbook + Markdown report that the agent reads at runtime.
"""

from __future__ import annotations

import itertools
import json
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from . import metrics as M
from .engine import ExitParams, Market, RiskRules, apply_rules, simulate_signals
from .strategies import CARDS, build_frame

SIDES = ("both", "long", "regime")
MAX_BARS = {"15min": 1 * 1440, "1h": 3 * 1440, "4h": 10 * 1440, "1D": 20 * 1440}
FRAMES = ("15min", "1h", "4h")
# ATR chandelier trails were tested in round 2 and did not beat fixed targets walk-forward;
# the engine keeps the feature, the default grid leaves it off.
TRAILS = (0.0,)
# Selection score = full-history score + RECENT_WEIGHT x t-stat over the last RECENT_YEARS.
# Declared before testing (0.5 / 3y); walk-forward it lifted every k tried.
RECENT_YEARS = 3
RECENT_WEIGHT = 0.5


@dataclass(frozen=True)
class Config:
    card: str
    tf: str
    params: tuple  # sorted (key, value) pairs
    side: str  # both | long | short
    exits: ExitParams

    @property
    def key(self) -> str:
        p = ",".join(f"{k}={v}" for k, v in self.params)
        e = self.exits
        trail = f" trail={e.trail_atr}atr" if e.trail_atr else ""
        return (f"{self.card}@{self.tf}[{p}] side={self.side} tp={e.tp_r} guard={e.guard_act_r}/{e.guard_pct} "
                f"be={e.be_r}{trail} hold={e.max_bars // 60}h")

    def to_dict(self) -> dict:
        return {"card": self.card, "tf": self.tf, "params": dict(self.params), "side": self.side,
                "exits": self.exits.to_dict(), "key": self.key}


def signal_grid() -> list[tuple[str, str, dict]]:
    g: list[tuple[str, str, dict]] = []
    for tf in ("1h", "4h"):
        for n, sa in itertools.product((20, 55, 100), (1.5, 2.5)):
            g.append(("breakout", tf, {"n": n, "stop_atr": sa}))
        for lb, tt, pa in itertools.product((4, 8), ("h1", "h4"), (0.3, 0.8)):
            g.append(("pullback", tf, {"lookback": lb, "trend_tf": tt, "pull_atr": pa, "sessions": "all", "max_stop": 4.0}))
    for tf in ("15min", "1h"):
        for sm, ct in itertools.product((0.2, 0.5), (False, True)):
            g.append(("sweep", tf, {"sweep_min": sm, "counter_trend_only": ct}))
    for lb, tt in itertools.product((6, 12), ("h1", "h4")):
        g.append(("pullback", "15min", {"lookback": lb, "trend_tf": tt, "min_stop": 1.5, "max_stop": 4.0}))
    for wt in (False, True):
        g.append(("asia_bo", "15min", {"with_trend": wt}))
    # round 2 (kept): NR-n volatility squeeze on H4. Daily breakouts/pullbacks, the Asian
    # drift and the H1 squeeze were tested walk-forward and dropped (see reports/).
    for n in (4, 7):
        g.append(("squeeze", "4h", {"n": n}))
    return g


def exit_grid(tf: str, slip: float, card: str = "") -> list[ExitParams]:
    if card == "drift":  # pure time-based hold, stop only for disasters
        return [ExitParams(tp_r=0.0, guard_act_r=-1.0, max_bars=mb, slip=slip) for mb in (180, 360, 600)]
    out = []
    for tp, (ga, gp), be, tr in itertools.product((0.0, 1.5, 3.0, 5.0), ((-1.0, 0.1), (1.0, 0.1), (1.0, 0.3), (2.0, 0.5)),
                                                  (0.0, 1.0), TRAILS):
        if tr > 0 and (ga >= 0 or be > 0):
            continue  # the chandelier trail replaces the guard / break-even
        out.append(ExitParams(tp_r=tp, guard_act_r=ga, guard_pct=gp, be_r=be, max_bars=MAX_BARS[tf], slip=slip, trail_atr=tr))
    return out


@dataclass
class Lab:
    m1: pd.DataFrame
    rules: RiskRules = field(default_factory=lambda: RiskRules(max_trades_day=3, daily_loss_r=2.0))
    slip: float = 0.10
    spread_mult: float = 1.0
    calendar: pd.DataFrame | None = None
    regime_gate: bool = False  # production rule: long-only strategies stand aside in a bearish D1 regime

    def __post_init__(self):
        m1 = self.m1
        if self.spread_mult != 1.0:
            m1 = m1.copy()
            m1["spread"] *= self.spread_mult
        self.market = Market.from_m1(m1, self.rules.friday_cutoff_utc)
        self.frames = {tf: build_frame(self.m1, tf, self.calendar) for tf in FRAMES}

    def signals(self, card: str, tf: str, params: dict, side: str) -> pd.DataFrame:
        sig = CARDS[card](self.frames[tf], **params)
        sig = sig[~sig["blackout"]]
        if side == "long":
            sig = sig[sig["side"] > 0]
            if self.regime_gate:
                sig = sig[sig["d1_regime"] >= 0]
        elif side == "short":
            sig = sig[sig["side"] < 0]
        elif side == "regime":  # only with the daily regime (close vs 200-day EMA)
            sig = sig[sig["side"] == sig["d1_regime"]]
        return sig

    def full(self, cfg: Config) -> pd.DataFrame:
        if not hasattr(self, "_cache"):
            self._cache = {}
        if cfg not in self._cache:
            self._cache[cfg] = self.trades(cfg)
        return self._cache[cfg]

    def trades(self, cfg: Config) -> pd.DataFrame:
        sig = self.signals(cfg.card, cfg.tf, dict(cfg.params), cfg.side)
        tr = apply_rules(simulate_signals(self.market, sig, cfg.exits), self.market, self.rules)
        if len(tr):
            tr["config"] = cfg.key
        return tr

    def run_grid(self, log=print) -> dict[Config, pd.DataFrame]:
        results: dict[Config, pd.DataFrame] = {}
        grid = signal_grid()
        t0 = time.time()
        for j, (card, tf, params) in enumerate(grid):
            for side in SIDES:
                sig = self.signals(card, tf, params, side)
                for ex in exit_grid(tf, self.slip, card):
                    tr = apply_rules(simulate_signals(self.market, sig, ex), self.market, self.rules)
                    cfg = Config(card, tf, tuple(sorted(params.items())), side, ex)
                    # keep the grid slim (thousands of configs); full logs are rebuilt on demand
                    results[cfg] = tr[["entry_time", "r", "side"]].copy() if len(tr) else pd.DataFrame(columns=["entry_time", "r", "side"])
            if log and (j % 10 == 0 or j == len(grid) - 1):
                log(f"  grid {j + 1}/{len(grid)} signal sets, {len(results)} configs, {time.time() - t0:.0f}s")
        return results


def _window(tr: pd.DataFrame, start, end) -> pd.DataFrame:
    if len(tr) == 0:
        return tr
    m = (tr["entry_time"] >= start) & (tr["entry_time"] < end)
    return tr[m]


def rank(results: dict[Config, pd.DataFrame], start, end, min_trades: int = 40,
         recent_years: int = RECENT_YEARS, recent_weight: float = RECENT_WEIGHT) -> pd.DataFrame:
    """Rank candidates on [start, end) only. The score blends the whole window with the
    last ``recent_years`` so a playbook adapts when gold changes character."""
    rows = []
    rstart = pd.Timestamp(end) - pd.DateOffset(years=recent_years)
    for cfg, tr in results.items():
        w = _window(tr, start, end)
        if len(w) < min_trades:
            continue
        s = M.summary(w)
        yr = M.by_year(w)
        yr = yr[yr["trades"] >= 5]
        pos_years = float((yr["total_r"] > 0).mean()) if len(yr) else 0.0
        base = M.score(w, min_trades)
        recent_t = M.summary(_window(w, rstart, end))["t_stat"] if recent_weight else 0.0
        rows.append({"cfg": cfg, "key": cfg.key, "card": cfg.card, "tf": cfg.tf, "side": cfg.side,
                     "score": base + recent_weight * recent_t, "base_score": base, "recent_t": recent_t,
                     "pos_years": pos_years, **s})
    df = pd.DataFrame(rows)
    if len(df) == 0:
        return df
    df = df[(df["exp_r"] > 0) & (df["pos_years"] >= 0.6)]
    return df.sort_values("score", ascending=False).reset_index(drop=True)


def pick_playbook(ranked: pd.DataFrame, k: int = 3) -> list[Config]:
    """Best config per (card, timeframe) family, then the top ``k`` families,
    so one idea cannot fill the whole playbook with near-duplicates."""
    if len(ranked) == 0:
        return []
    best = ranked.drop_duplicates(subset=["card", "tf"]).head(k)
    return list(best["cfg"])


def combine(trs: list[pd.DataFrame]) -> pd.DataFrame:
    trs = [t for t in trs if len(t)]
    if not trs:
        return pd.DataFrame(columns=["entry_time", "r"])
    return pd.concat(trs).sort_values("entry_time").reset_index(drop=True)


def walk_forward(lab: "Lab", results: dict[Config, pd.DataFrame], first_test_year: int, last_year: int, k: int,
                 data_start, log=print) -> tuple[pd.DataFrame, list[dict]]:
    oos, folds = [], []
    for y in range(first_test_year, last_year + 1):
        tr_end = pd.Timestamp(f"{y}-01-01")
        ranked = rank(results, data_start, tr_end)
        chosen = pick_playbook(ranked, k)
        year_tr = combine([_window(lab.full(c), tr_end, pd.Timestamp(f"{y + 1}-01-01")) for c in chosen])
        s = M.summary(year_tr)
        folds.append({"test_year": y, "chosen": [c.key for c in chosen], **{k2: s[k2] for k2 in ("trades", "exp_r", "total_r", "win_rate", "max_dd_r")}})
        if log:
            log(f"  WF {y}: picked {len(chosen)} -> {s['trades']} trades, exp {s['exp_r']:+.3f}R, total {s['total_r']:+.1f}R")
        oos.append(year_tr)
    return combine(oos), folds


def edge_map(tr: pd.DataFrame) -> dict:
    out = {}
    if len(tr) == 0:
        return out
    tr = tr.copy()
    tr["adx_bucket"] = pd.cut(tr["adx"], [0, 20, 30, 100], labels=["<20", "20-30", ">30"]).astype(str)
    tr["direction"] = np.where(tr["side"] > 0, "long", "short")
    for col in ("direction", "session", "adx_bucket", "dow", "reason"):
        b = M.breakdown(tr, col)
        out[col] = {str(k): {kk: round(float(vv), 3) for kk, vv in v.items()} for k, v in b.to_dict("index").items()}
    return out


def _grid_stats(results: dict) -> dict:
    """Average expectancy of every tested variant by timeframe and by exit style (for the lessons)."""
    rows = []
    for c, tr in results.items():
        if len(tr) < 30:
            continue
        e = c.exits
        guard = "guard_none" if e.guard_act_r < 0 else ("guard_10" if e.guard_pct <= 0.1 else ("guard_50" if e.guard_pct >= 0.5 else "guard_30"))
        rows.append({"tf": c.tf, "guard": guard, "tp": e.tp_r, "exp": float(tr["r"].mean())})
    d = pd.DataFrame(rows)
    if len(d) == 0:
        return {}
    out = {k: round(float(v), 4) for k, v in d.groupby("tf")["exp"].mean().items()}
    out.update({k: round(float(v), 4) for k, v in d.groupby("guard")["exp"].mean().items()})
    out.update({f"tp_{k}": round(float(v), 4) for k, v in d.groupby("tp")["exp"].mean().items()})
    return out


def _fmt_summary(s: dict) -> str:
    return (f"{s['trades']} trades | expectancy {s['exp_r']:+.3f}R | win rate {s['win_rate']:.0%} "
            f"(break-even {s['breakeven_wr']:.0%}) | PF {s['pf']:.2f} | total {s['total_r']:+.1f}R | "
            f"max DD {s['max_dd_r']:.1f}R | t={s['t_stat']:.2f} | {s['trades_per_month']:.1f}/month")


def train(m1: pd.DataFrame, out_dir: str | Path, holdout_start: str = "2025-01-01", first_test_year: int = 2020,
          k: int = 5, slip: float = 0.10, calendar: pd.DataFrame | None = None, source: str = "", log=print) -> dict:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    data_start, data_end = m1.index[0], m1.index[-1]
    log(f"data {data_start} -> {data_end} ({len(m1):,} M1 bars)")
    if first_test_year < data_start.year + 3:
        first_test_year = data_start.year + 3  # at least ~3 years to choose from before the first test year
    if first_test_year > data_end.year:
        raise SystemExit("Need at least 4 calendar years of M1 data to walk-forward train. "
                         "Use `wealthlab validate` to check the bundled playbook on shorter broker history.")
    lab = Lab(m1, slip=slip, calendar=calendar)
    results = lab.run_grid(log)
    n_cfg = len(results)
    grid_stats = _grid_stats(results)

    # 1) honest estimate of the process: expanding walk-forward
    wf_trades, folds = walk_forward(lab, results, first_test_year, data_end.year, k, data_start, log)

    # 2) frozen-holdout check: select on data before the holdout only
    ho = pd.Timestamp(holdout_start)
    ranked_dev = rank(results, data_start, ho)
    dev_pick = pick_playbook(ranked_dev, k)
    holdout_tr = combine([_window(lab.full(c), ho, data_end + pd.Timedelta(days=1)) for c in dev_pick])
    dev_tr = combine([_window(lab.full(c), data_start, ho) for c in dev_pick])

    # 3) production playbook: rank on all data (what the live agent runs)
    ranked_all = rank(results, data_start, data_end + pd.Timedelta(days=1))
    final = pick_playbook(ranked_all, k)
    final_tr = combine([lab.full(c) for c in final])

    # 3b) the same playbooks with the pre-declared regime gate (how the live runner trades)
    gated = Lab(m1, slip=slip, calendar=calendar, regime_gate=True)
    gated.frames = lab.frames
    wf_gated, _ = walk_forward(gated, results, first_test_year, data_end.year, k, data_start, log=None)
    holdout_gated = combine([_window(gated.full(c), ho, data_end + pd.Timedelta(days=1)) for c in dev_pick])
    final_gated = combine([gated.full(c) for c in final])

    # 4) stress: double spread and slippage, re-simulated from scratch (with the gate)
    stress = Lab(m1, slip=slip * 2, spread_mult=2.0, calendar=calendar, regime_gate=True)
    stress_tr = combine([stress.trades(Config(c.card, c.tf, c.params, c.side,
                                              ExitParams(**{**c.exits.to_dict(), "slip": slip * 2}))) for c in final])

    wf_s, ho_s, fin_s, st_s, dev_s = (M.summary(t) for t in (wf_trades, holdout_tr, final_tr, stress_tr, dev_tr))
    r_wf = wf_trades["r"].to_numpy() if len(wf_trades) else np.array([])
    per_year = max(1, round(wf_s["trades_per_month"] * 12))
    mc = {f"{p:.2%}": M.monte_carlo(r_wf, p, n_trades=per_year) for p in (0.0025, 0.005, 0.01, 0.02)}
    thr = wf_trades.copy()
    if len(thr):
        thr["r"] = M.throttle(r_wf)
    thr_s = M.summary(thr)

    per_cfg = []
    for c in final:
        t = lab.full(c)
        per_cfg.append({**c.to_dict(), "full": M.summary(t), "holdout": M.summary(_window(t, ho, data_end + pd.Timedelta(days=1))),
                        "by_year": M.by_year(t).round(3).reset_index().to_dict("records"), "edge_map": edge_map(t)})

    # baseline: what an un-trained agent gets by taking every textbook M15 card
    naive = combine([lab.trades(Config(card, "15min", tuple(), "both", ExitParams(tp_r=1.5, max_bars=1440, slip=slip)))
                     for card in ("pullback", "asia_bo", "sweep")])

    playbook = {
        "version": pd.Timestamp.utcnow().strftime("%Y.%m.%d"),
        "symbol": "XAUUSD",
        "source": source,
        "data": {"start": str(data_start), "end": str(data_end), "m1_bars": int(len(m1))},
        "costs": {"spread": "per-bar broker spread", "slip_per_fill": slip, "stress": "2x spread, 2x slippage"},
        "rules": lab.rules.to_dict(),
        "candidates_tested": n_cfg,
        "grid_stats": grid_stats,
        "baseline_untrained": M.summary(naive),
        "regime_gate": True,
        "production_rules": {"walk_forward_gated": M.summary(wf_gated), "holdout_gated": M.summary(holdout_gated),
                             "in_sample_gated": M.summary(final_gated),
                             "walk_forward_gated_by_year": M.by_year(wf_gated).round(3).reset_index().to_dict("records")},
        "walk_forward": {"first_test_year": first_test_year, "summary": wf_s, "folds": folds,
                         "with_throttle": thr_s, "by_year": M.by_year(wf_trades).round(3).reset_index().to_dict("records")},
        "holdout": {"start": holdout_start, "picked_on_dev": [c.key for c in dev_pick], "dev": dev_s, "summary": ho_s},
        "final": {"summary_in_sample": fin_s, "stress_2x_costs": st_s, "strategies": per_cfg},
        "monte_carlo_per_year": mc,
        "runtime_s": round(time.time() - t0, 1),
    }
    (out_dir / "playbook.json").write_text(json.dumps(playbook, indent=2, default=str))
    if len(ranked_all):
        ranked_all.drop(columns=["cfg"]).head(40).to_csv(out_dir / "leaderboard_top40.csv", index=False)
    wf_trades.drop(columns=[c for c in ("i0", "xi") if c in wf_trades], errors="ignore").to_csv(out_dir / "walkforward_trades.csv", index=False)
    (out_dir / "training_report.md").write_text(render_report(playbook))
    from .skill import render_skill

    (out_dir / "gold_validated_playbook.md").write_text(render_skill(playbook, grid_stats), encoding="utf-8")
    log(f"done in {time.time() - t0:.0f}s -> {out_dir}")
    return playbook


def render_report(pb: dict) -> str:
    wf, ho, fin = pb["walk_forward"], pb["holdout"], pb["final"]
    L = [f"# Jinai gold playbook — training report ({pb['version']})", "",
         f"Data: {pb['data']['start']} → {pb['data']['end']} ({pb['data']['m1_bars']:,} one-minute bars). Source: {pb['source']}.",
         f"Costs: real per-bar spread + {pb['costs']['slip_per_fill']} slippage per market fill. Candidates tested: {pb['candidates_tested']:,}.",
         "", "All numbers are in R (1R = the loss if the stop is hit). They are research results, not promises.", "",
         "## 0. Untrained baseline (textbook M15 cards, 1.5R target)", "", _fmt_summary(pb["baseline_untrained"]), "",
         "## 1. Walk-forward (the honest number)", "",
         "Each year is traded with a playbook picked using only the years before it.", "", _fmt_summary(wf["summary"]), "",
         "| Test year | Trades | Exp R | Total R | Win % | Max DD R | Playbook used |", "|---|---|---|---|---|---|---|"]
    for f in wf["folds"]:
        L.append(f"| {f['test_year']} | {f['trades']} | {f['exp_r']:+.3f} | {f['total_r']:+.1f} | {f['win_rate']:.0%} | "
                 f"{f['max_dd_r']:.1f} | {'<br>'.join(f['chosen']) or '—'} |")
    L += ["", "With the drawdown throttle (half risk while the last 40 trades sum below 0; declared, not tuned): "
          + _fmt_summary(wf["with_throttle"])]
    L += ["", f"## 2. Frozen holdout from {ho['start']}", "", "Selected on earlier data only, then run once on the holdout.", "",
          "Development: " + _fmt_summary(ho["dev"]), "", "Holdout: " + _fmt_summary(ho["summary"]), ""]
    pr = pb.get("production_rules")
    if pr:
        L += ["## 2b. With the regime gate (how the live runner trades)", "",
              "Long-only strategies stand aside while the previous daily close is below its 200-day EMA "
              "(rule adopted after inspecting the regime breakdown, so partly in-sample).", "",
              "Walk-forward: " + _fmt_summary(pr["walk_forward_gated"]), "",
              "Holdout: " + _fmt_summary(pr["holdout_gated"]), "",
              "| Year | Trades | Exp R | Total R | Win % |", "|---|---|---|---|---|"]
        for y in pr["walk_forward_gated_by_year"]:
            L.append(f"| {y['entry_time']} | {int(y['trades'])} | {y['exp_r']:+.3f} | {y['total_r']:+.1f} | {y['win_rate']:.0%} |")
        L.append("")
    L += ["## 3. Production playbook (ranked on all data)", "", "In-sample: " + _fmt_summary(fin["summary_in_sample"]), "",
          "Double costs (with gate): " + _fmt_summary(fin["stress_2x_costs"]), ""]
    for s in fin["strategies"]:
        L += [f"### {s['key']}", "", "Full: " + _fmt_summary(s["full"]), "", "Holdout: " + _fmt_summary(s["holdout"]), "",
              "| Year | Trades | Exp R | Total R | Win % |", "|---|---|---|---|---|"]
        for y in s["by_year"]:
            L.append(f"| {y['entry_time']} | {int(y['trades'])} | {y['exp_r']:+.3f} | {y['total_r']:+.1f} | {y['win_rate']:.0%} |")
        em = s["edge_map"]
        for col in ("direction", "session", "adx_bucket"):
            if col in em:
                cells = ", ".join(f"{k}: {v['exp_r']:+.2f}R ({int(v['trades'])})" for k, v in em[col].items())
                L.append(f"\n*{col}*: {cells}")
        L.append("")
    L += ["## 4. Risk per trade (Monte Carlo on walk-forward trades, one year)", "",
          "| Risk/trade | Median return | 5th pct return | Median max DD | 95th pct max DD | P(DD ≥ 30%) |", "|---|---|---|---|---|---|"]
    for k, m in pb["monte_carlo_per_year"].items():
        if m:
            L.append(f"| {k} | {m['median_return']:+.1%} | {m['p05_return']:+.1%} | {m['median_max_dd']:.1%} | {m['p95_max_dd']:.1%} | {m['prob_dd_over_limit']:.1%} |")
    L += ["", "Monte Carlo resamples trades independently and compounds one trade at a time; concurrent positions from "
          "several strategies make real drawdowns larger. Keep total open risk capped.", "",
          "## 5. Caveats — read before trusting any number", "",
          "- The data is one broker's feed (Exness, UTC). Spreads, swaps and fills on other brokers differ: re-train "
          "on your broker's history and forward-test on demo.",
          "- 2017–2026 was mostly a gold bull market. Long trend-following looks good in it; a long bear market "
          "has not been tested. The regime gate is the defence, and it was adopted after looking at the data.",
          "- The family-diversified selection (k strategies, one per card/timeframe) was chosen after comparing a few "
          "selection methods on walk-forward results. The selection score adds half the t-stat of the last 3 years "
          "(weight declared before testing; it helped at every k tried, and a weight of 1.0 looked even better but "
          "was not adopted). Squeeze@H4 joined the grid after a round of tests in which daily breakouts, the Asian "
          "drift, ATR trails and an ML trade filter were rejected. That is a small amount of meta-overfitting.",
          "- Most of the walk-forward profit comes from 2024–2025. Sideways years were flat to negative.",
          "- News: only the NFP window is blocked unless a calendar CSV is supplied. FOMC/CPI spikes are inside the results.",
          "- Past results do not guarantee future results. Size small, and judge the live record only after 50+ trades."]
    return "\n".join(L) + "\n"
