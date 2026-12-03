"""WealthLab MCP server — gives the agents the trained playbook, deterministic
risk/exit maths and on-demand backtests.

It exposes **no order-sending tool**: execution stays with the MT5 MCP server
and the mandate, or with the explicit ``wealthlab demo`` runner.

Environment:
    MT5_LOGIN / MT5_PASSWORD / MT5_SERVER / MT5_PATH   optional, for live scans (Windows)
    WEALTHLAB_DATA       M1 parquet/CSV used for backtests and offline scans
    WEALTHLAB_PLAYBOOK   playbook.json (default: bundled report)
    WEALTHLAB_HOME       user folder for data/ and runs/ (default: ~/.wealthlab)
"""

from __future__ import annotations

import json
import math
import os
from functools import lru_cache
from pathlib import Path

import pandas as pd

from .playbook import data_dirs, load_playbook, playbook_path, runs_dir, scan

try:  # mcp >= 2
    from mcp.server.mcpserver import MCPServer as _Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as _Server  # type: ignore

INSTRUCTIONS = """WealthLab: the validated gold (XAUUSD) playbook of the Jinai agent.
Use scan_gold_setups before proposing a trade: only setups it reports as actionable were tested with
real costs and walk-forward validation. Use position_size and akram_guard for exact numbers instead of
mental arithmetic. backtest_rule lets you test an idea before trusting it. Results are in R."""

server = _Server("wealthlab", instructions=INSTRUCTIONS)


def _data_path() -> Path | None:
    env = os.environ.get("WEALTHLAB_DATA")
    if env and Path(env).exists():
        return Path(env)
    files = sorted((f for d in data_dirs() if d.exists() for f in d.glob("*.parquet")),
                   key=lambda p: p.stat().st_mtime, reverse=True)
    return files[0] if files else None


@lru_cache(maxsize=1)
def _m1() -> pd.DataFrame:
    from .data import load_any

    p = _data_path()
    if not p:
        raise RuntimeError("No price data. Run `wealthlab fetch` on the MT5 PC or set WEALTHLAB_DATA.")
    return load_any(p)


_broker = None


def _mt5():
    global _broker
    if _broker is None:
        from .broker import Mt5Broker

        _broker = Mt5Broker()
    return _broker


@server.tool()
def playbook_overview() -> str:
    """The trained playbook: strategies, exit rules, tested statistics (walk-forward, holdout, stress) and risk table."""
    pb = load_playbook()
    raw = pb.raw
    out = {
        "version": raw.get("version"),
        "data": raw.get("data"),
        "regime_gate": pb.regime_gate,
        "untrained_baseline": raw.get("baseline_untrained"),
        "walk_forward": {k: raw["walk_forward"][k] for k in ("summary", "with_throttle", "by_year") if k in raw["walk_forward"]},
        "holdout": raw.get("holdout", {}).get("summary"),
        "stress_2x_costs": raw["final"].get("stress_2x_costs"),
        "strategies": [{"id": s.short_id, "key": s.key, "magic": s.magic, "side": s.side, "exits": s.exits.to_dict(),
                        "tested": s.stats} for s in pb.strategies],
        "monte_carlo_per_year": raw.get("monte_carlo_per_year"),
        "rules": raw.get("rules"),
    }
    return json.dumps(out, indent=1, default=str)


@server.tool()
def scan_gold_setups(fresh_minutes: int = 5, source: str = "auto") -> str:
    """Evaluate every playbook strategy on the latest closed bars. source = auto | mt5 | data.
    Returns signals (actionable only if fresh), plus market context (ATR, ADX, trends, D1 regime, PDH/PDL, Asia range)."""
    pb = load_playbook()
    used = source
    if source in ("auto", "mt5"):
        try:
            b = _mt5()
            bars = b.rates_m1(b.now_utc() - pd.Timedelta(days=320))
            now = b.now_utc()
            used = f"mt5:{b.symbol}"
        except Exception as exc:
            if source == "mt5":
                return json.dumps({"error": f"MT5 unavailable: {exc}"})
            bars, now, used = None, None, f"data (mt5 unavailable: {exc})"
    else:
        bars, now = None, None
    if bars is None:
        m1 = _m1()
        bars = m1[m1.index >= m1.index[-1] - pd.Timedelta(days=320)]
        now = bars.index[-1] + pd.Timedelta(minutes=1)
    res = scan(bars, pb, now_utc=now, fresh_minutes=fresh_minutes)
    res["source"] = used
    return json.dumps(res, indent=1, default=str)


@server.tool()
def position_size(equity: float, risk_pct: float, loss_per_lot: float, volume_step: float = 0.01,
                  volume_min: float = 0.01, max_lot: float = 0.01) -> str:
    """Lot size from risk: budget = equity*risk_pct/100; lots = floor(budget/loss_per_lot to step), capped by max_lot.
    loss_per_lot = loss of 1.0 lot from executable entry to stop in account currency (incl. costs)."""
    budget = equity * risk_pct / 100.0
    raw = budget / loss_per_lot if loss_per_lot > 0 else 0.0
    lots = math.floor(min(raw, max_lot) / volume_step + 1e-9) * volume_step
    blocked = lots < volume_min
    return json.dumps({"budget": round(budget, 2), "raw_lots": round(raw, 4), "lots": 0.0 if blocked else round(lots, 4),
                       "estimated_risk": 0.0 if blocked else round(lots * loss_per_lot, 2),
                       "capped_by_max_lot": raw > max_lot, "blocked": blocked,
                       "reason": "minimum volume exceeds the risk budget" if blocked else ""})


@server.tool()
def mt5_loss_per_lot(side: str, entry: float, stop: float) -> str:
    """Broker-exact loss of 1.0 lot from entry to stop (MT5 order_calc_profit), plus symbol volume limits."""
    b = _mt5()
    s = b.spec()
    lpl = b.loss_per_lot(1 if side.upper().startswith("B") else -1, entry, stop)
    acct = b.account()
    return json.dumps({"symbol": s.name, "loss_per_lot": round(lpl, 2), "currency": acct.currency, "equity": acct.equity,
                       "volume_min": s.volume_min, "volume_step": s.volume_step, "volume_max": s.volume_max,
                       "stops_level_points": s.stops_level_points, "point": s.point, "is_demo": acct.is_demo})


@server.tool()
def akram_guard(peak_profit: float, current_profit: float, initial_risk: float, activation_r: float = 0.0,
                guard_pct: float = 10.0, quick_take: float = 0.0) -> str:
    """Akram's law decision. Profits/risk in the same unit (money or price). activation_r: guard activates once
    peak >= activation_r * initial_risk (0 = original version, from first positive peak). guard_pct: give-back %.
    quick_take > 0: close on the first quote with net profit >= quick_take."""
    if quick_take > 0 and current_profit >= quick_take:
        return json.dumps({"action": "CLOSE", "reason": f"quick-take reached ({current_profit} >= {quick_take})"})
    peak = max(peak_profit, current_profit)
    active = peak > 0 and peak >= activation_r * initial_risk
    level = peak * (1 - guard_pct / 100.0)
    if active and current_profit <= level and current_profit < peak:
        return json.dumps({"action": "CLOSE", "reason": f"guard: profit {current_profit} <= {level:.4f} (peak {peak})",
                           "peak": peak, "exit_level": level})
    return json.dumps({"action": "HOLD", "peak": peak, "guard_active": active, "exit_level": level if active else None,
                       "activation_at": activation_r * initial_risk})


@server.tool()
def backtest_rule(card: str, timeframe: str = "1h", params_json: str = "{}", side: str = "both", tp_r: float = 2.0,
                  guard_act_r: float = -1.0, guard_pct: float = 0.1, be_r: float = 0.0, hold_hours: float = 72,
                  start: str = "", end: str = "") -> str:
    """Backtest one rule on the local M1 data with real spread + slippage. card: breakout | pullback | sweep | asia_bo.
    timeframe: 15min | 1h | 4h. side: both | long | short | regime. Returns summary, per-year and per-session stats in R.
    Remember: one good backtest is a hypothesis, not proof — compare with the walk-forward numbers."""
    from . import metrics as M
    from .engine import ExitParams
    from .train import Config, Lab

    m1 = _m1()
    if start:
        m1 = m1[m1.index >= pd.Timestamp(start) - pd.Timedelta(days=320)]
    if end:
        m1 = m1[m1.index < pd.Timestamp(end)]
    lab = Lab(m1)
    params = json.loads(params_json or "{}")
    cfg = Config(card, timeframe, tuple(sorted(params.items())), side,
                 ExitParams(tp_r=tp_r, guard_act_r=guard_act_r, guard_pct=guard_pct, be_r=be_r, max_bars=int(hold_hours * 60)))
    tr = lab.trades(cfg)
    if start and len(tr):
        tr = tr[tr["entry_time"] >= pd.Timestamp(start)]
    return json.dumps({"config": cfg.key, "summary": M.summary(tr),
                       "by_year": M.by_year(tr).round(3).reset_index().to_dict("records"),
                       "by_session": M.breakdown(tr, "session").round(3).reset_index().to_dict("records") if len(tr) else []},
                      indent=1, default=str)


@server.tool()
def training_report() -> str:
    """The full Markdown training report of the bundled playbook (walk-forward table, holdout, stress, risk)."""
    p = playbook_path().parent / "training_report.md"
    return p.read_text(encoding="utf-8") if p.exists() else "no report found"


@server.tool()
def review_journal(run_name: str = "demo") -> str:
    """Summarise a forward-test journal (wealthlab demo runner): orders, skips, realised R vs tested expectancy."""
    from .live import review

    return json.dumps(review(runs_dir() / run_name, load_playbook()), indent=1, default=str)


def main():
    server.run()


if __name__ == "__main__":
    main()
