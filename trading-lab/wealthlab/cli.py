"""wealthlab command line.

    wealthlab fetch    --days 1500 --out data/broker_xauusd_m1.parquet      (Windows + MT5)
    wealthlab train    --data data/broker_xauusd_m1.parquet --out reports/my-broker
    wealthlab scan     --mt5 | --data FILE                                    current playbook signals
    wealthlab demo     --risk 0.5 --max-lot 0.01 --state-dir runs/demo         forward test on a DEMO account
    wealthlab replay   --data FILE --start 2026-06-01 --end 2026-07-01         runner on history (parity check)
    wealthlab review   --state-dir runs/demo
    wealthlab mcp                                                             MCP server for the agents
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd


def _calendar(path: str | None):
    return pd.read_csv(path) if path else None


def cmd_fetch(a):
    from .broker import Mt5Broker
    from .data import save_cache

    b = Mt5Broker(symbol=a.symbol)
    acct = b.account()
    print(f"connected {acct.login}@{acct.server} demo={acct.is_demo} symbol={b.symbol} server_offset={b.server_offset_hours()}h")
    now = b.now_utc()
    df = b.rates_m1(now - pd.Timedelta(days=a.days), now)
    if len(df) == 0:
        sys.exit("no bars returned — open the symbol chart once in MT5 so history downloads, then retry")
    from .playbook import HOME

    out = a.out or str(HOME / "data" / f"{acct.server}_{b.symbol}_m1.parquet".replace(" ", "_"))
    save_cache(df, out)
    print(f"saved {len(df):,} M1 bars {df.index[0]} -> {df.index[-1]} (UTC) to {out}")
    b.shutdown()


def cmd_train(a):
    from .data import load_any
    from .train import train

    m1 = load_any(a.data, utc_offset_hours=a.utc_offset)
    if a.start:
        m1 = m1[m1.index >= pd.Timestamp(a.start)]
    train(m1, a.out, holdout_start=a.holdout, first_test_year=a.first_test_year, k=a.k, slip=a.slip,
          calendar=_calendar(a.calendar), source=a.source or str(a.data))


def cmd_validate(a):
    """Run the bundled playbook unchanged on another feed (e.g. your broker's history)."""
    from . import metrics as M
    from .data import load_any
    from .playbook import load_playbook
    from .train import Config, Lab

    pb = load_playbook(a.playbook)
    m1 = load_any(a.data, utc_offset_hours=a.utc_offset)
    lab = Lab(m1, slip=a.slip, regime_gate=pb.regime_gate, calendar=_calendar(a.calendar))
    warm = m1.index[0] + pd.Timedelta(days=300)  # D1 200-EMA warm-up
    rows, allt = [], []
    for s in pb.strategies:
        tr = lab.trades(Config(s.card, s.tf, tuple(sorted(s.params.items())), s.side, s.exits))
        tr = tr[tr["entry_time"] >= warm] if len(tr) else tr
        sm = M.summary(tr)
        rows.append({"strategy": s.short_id, "trades": sm["trades"], "exp_r": round(sm["exp_r"], 3),
                     "tested_exp_r": round(s.stats.get("exp_r", 0), 3), "pf": round(sm["pf"], 2),
                     "max_dd_r": round(sm["max_dd_r"], 1)})
        allt.append(tr)
    tot = M.summary(pd.concat([t for t in allt if len(t)]).sort_values("entry_time")) if any(len(t) for t in allt) else M.summary(None)
    spread = m1["spread"]
    print(f"feed {a.data}: {m1.index[0]} -> {m1.index[-1]} UTC, median spread {spread.median():.3f}, 95th pct {spread.quantile(.95):.3f}")
    print(f"evaluated from {warm.date()} (after the 200-day regime warm-up)\n")
    print(pd.DataFrame(rows).to_string(index=False))
    print(f"\nportfolio: {tot['trades']} trades, {tot['exp_r']:+.3f}R/trade, PF {tot['pf']:.2f}, total {tot['total_r']:+.1f}R, max DD {tot['max_dd_r']:.1f}R")
    if tot["trades"] < 50:
        print("fewer than 50 trades: not enough evidence either way — keep forward-testing on demo.")


def _bars_for_scan(a):
    if a.mt5:
        from .broker import Mt5Broker

        b = Mt5Broker(symbol=a.symbol)
        bars = b.rates_m1(b.now_utc() - pd.Timedelta(days=320))
        return bars, b.now_utc(), b
    from .data import load_any

    m1 = load_any(a.data, utc_offset_hours=a.utc_offset)
    m1 = m1[m1.index >= m1.index[-1] - pd.Timedelta(days=320)]
    return m1, m1.index[-1] + pd.Timedelta(minutes=1), None


def cmd_scan(a):
    from .playbook import load_playbook, scan

    pb = load_playbook(a.playbook)
    bars, now, _ = _bars_for_scan(a)
    print(json.dumps(scan(bars, pb, now_utc=now, fresh_minutes=a.fresh, calendar=_calendar(a.calendar)), indent=2, default=str))


def _live_cfg(a):
    from .live import LiveConfig

    return LiveConfig(risk_pct=a.risk / 100, max_lot=a.max_lot, max_positions=a.max_positions,
                      max_open_risk_pct=a.max_open_risk / 100, daily_loss_pct=a.daily_loss / 100, allow_real=getattr(a, "allow_real", False),
                      dry_run=a.dry_run, max_spread=a.max_spread)


def cmd_demo(a):
    from .broker import Mt5Broker
    from .live import Runner
    from .playbook import load_playbook

    b = Mt5Broker(symbol=a.symbol)
    r = Runner(b, load_playbook(a.playbook), _live_cfg(a), a.state_dir, calendar=_calendar(a.calendar))
    print(f"Running. Create the file {Path(a.state_dir) / 'STOP'} to stop new entries (أوقف); Ctrl+C to exit.")
    r.run_forever(a.poll)


def cmd_replay(a):
    from .broker import ReplayBroker
    from .data import load_any
    from .live import Runner
    from .playbook import load_playbook

    m1 = load_any(a.data, utc_offset_hours=a.utc_offset)
    start, end = pd.Timestamp(a.start), pd.Timestamp(a.end)
    m1 = m1[(m1.index >= start - pd.Timedelta(days=330)) & (m1.index < end)]
    b = ReplayBroker(m1, balance=a.balance)
    b.seek(start)
    cfg = _live_cfg(a)
    cfg.max_lot = max(cfg.max_lot, 100.0) if a.uncapped else cfg.max_lot
    state = Path(a.state_dir)
    for f in ("journal.jsonl", "state.json"):
        (state / f).unlink(missing_ok=True)
    r = Runner(b, load_playbook(a.playbook), cfg, state, log=(print if a.verbose else (lambda *_: None)))
    r.bootstrap()
    n = 0
    while b.now_utc() < end and b.i < len(m1) - 1:
        r.step()
        b.step()
        n += 1
    trades = b.closed_trades()
    print(f"replayed {n:,} minutes; closed trades: {len(trades)}; final balance {b.balance:,.2f}")
    if len(trades):
        print(trades.tail(20).to_string())


def cmd_review(a):
    from .live import review
    from .playbook import load_playbook

    print(json.dumps(review(a.state_dir, load_playbook(a.playbook)), indent=2, default=str))


def cmd_publish(a):
    import shutil

    from .playbook import DEFAULT_PLAYBOOK

    src = Path(a.report_dir)
    DEFAULT_PLAYBOOK.parent.mkdir(parents=True, exist_ok=True)
    from .skill import render_skill

    pb = json.loads((src / "playbook.json").read_text())
    (src / "gold_validated_playbook.md").write_text(render_skill(pb, pb.get("grid_stats")), encoding="utf-8")
    for name in ("playbook.json", "training_report.md", "gold_validated_playbook.md"):
        if (src / name).exists():
            shutil.copy2(src / name, DEFAULT_PLAYBOOK.parent / name)
    if a.skill_out:
        shutil.copy2(src / "gold_validated_playbook.md", a.skill_out)
    print(f"published {src} -> {DEFAULT_PLAYBOOK.parent}")


def cmd_mcp(a):
    import os

    if a.mt5_path:
        os.environ["MT5_PATH"] = a.mt5_path
    from .mcp_server import main

    main()


def main(argv=None):
    p = argparse.ArgumentParser(prog="wealthlab", description="WealthAgent quant lab for gold (XAUUSD)")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp, data=True):
        sp.add_argument("--playbook", default=None, help="playbook.json (default: bundled)")
        sp.add_argument("--symbol", default=None, help="broker gold symbol (auto-detected)")
        sp.add_argument("--calendar", default=None, help="CSV with a UTC 'time' column of high-impact events")
        if data:
            sp.add_argument("--data", default=None)
            sp.add_argument("--utc-offset", type=float, default=0.0, help="hours to subtract from file timestamps")

    sp = sub.add_parser("fetch", help="download M1 history from MT5")
    common(sp, data=False)
    sp.add_argument("--days", type=int, default=1500)
    sp.add_argument("--out", default=None)
    sp.set_defaults(fn=cmd_fetch)

    sp = sub.add_parser("train", help="walk-forward training on a data file")
    common(sp)
    sp.add_argument("--out", required=True)
    sp.add_argument("--start", default=None)
    sp.add_argument("--holdout", default="2025-01-01")
    sp.add_argument("--first-test-year", type=int, default=2020)
    sp.add_argument("--k", type=int, default=5)
    sp.add_argument("--slip", type=float, default=0.10)
    sp.add_argument("--source", default="")
    sp.set_defaults(fn=cmd_train)

    sp = sub.add_parser("validate", help="run the playbook unchanged on another feed (your broker's history)")
    common(sp)
    sp.add_argument("--slip", type=float, default=0.10)
    sp.set_defaults(fn=cmd_validate)

    sp = sub.add_parser("scan", help="current playbook signals")
    common(sp)
    sp.add_argument("--mt5", action="store_true")
    sp.add_argument("--fresh", type=int, default=5)
    sp.set_defaults(fn=cmd_scan)

    def live_args(sp):
        sp.add_argument("--risk", type=float, default=0.5, help="percent of equity per trade")
        sp.add_argument("--max-lot", type=float, default=0.01)
        sp.add_argument("--max-positions", type=int, default=5, help="one per strategy, as tested")
        sp.add_argument("--max-open-risk", type=float, default=2.5, help="percent of equity across open trades")
        sp.add_argument("--daily-loss", type=float, default=2.0, help="percent of day-start equity")
        sp.add_argument("--max-spread", type=float, default=None)
        sp.add_argument("--dry-run", action="store_true")
        sp.add_argument("--state-dir", default=None, help="default: ~/.wealthlab/runs/<command>")

    sp = sub.add_parser("demo", help="autonomous forward test on a DEMO account")
    common(sp, data=False)
    live_args(sp)
    sp.add_argument("--poll", type=float, default=5.0)
    sp.add_argument("--allow-real", action="store_true", help=argparse.SUPPRESS)
    sp.set_defaults(fn=cmd_demo)

    sp = sub.add_parser("replay", help="run the live runner on historical data")
    common(sp)
    live_args(sp)
    sp.add_argument("--start", required=True)
    sp.add_argument("--end", required=True)
    sp.add_argument("--balance", type=float, default=10_000.0)
    sp.add_argument("--uncapped", action="store_true", help="ignore --max-lot (to compare R with the backtest)")
    sp.add_argument("--verbose", action="store_true")
    sp.set_defaults(fn=cmd_replay)

    sp = sub.add_parser("review", help="summarise a runner journal")
    sp.add_argument("--state-dir", default=None)
    sp.add_argument("--playbook", default=None)
    sp.set_defaults(fn=cmd_review)

    sp = sub.add_parser("mcp", help="run the MCP server (stdio)")
    sp.add_argument("--mt5-path", default=None, help="terminal64.exe path")
    sp.set_defaults(fn=cmd_mcp)

    sp = sub.add_parser("publish", help="copy a trained report into the package as the bundled playbook")
    sp.add_argument("report_dir")
    sp.add_argument("--skill-out", default=None, help="also write the agent skill Markdown here")
    sp.set_defaults(fn=cmd_publish)

    a = p.parse_args(argv)
    if hasattr(a, "state_dir") and a.state_dir is None:
        from .playbook import runs_dir

        a.state_dir = str(runs_dir() / ("demo" if a.cmd in ("demo", "review") else a.cmd))
    a.fn(a)


if __name__ == "__main__":
    main()
