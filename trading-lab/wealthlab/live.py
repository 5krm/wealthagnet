"""Autonomous forward-test runner: executes the trained playbook on a broker
account with hard guards. Built for **demo** accounts; a real account is
refused unless ``allow_real`` is set explicitly.

Each loop:
1. refresh 1-minute bars;
2. manage own positions (magic numbers from the playbook) with Akram's law:
   trailing guard from peak, break-even move, time stop, weekend flat;
3. when a signal bar closes, scan the playbook and send orders that pass
   every gate (stop file, spread, session/weekend, daily loss, open risk,
   one position per strategy, freshness, broker volume limits).

Everything is journaled to ``<state_dir>/journal.jsonl`` with UTC times and
the R multiple, so ``wealthlab review`` can compare live with backtest.
"""

from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from .broker import Position, round_volume
from .playbook import Playbook, scan

TF_MINUTES = {"15min": 15, "1h": 60, "4h": 240}


@dataclass
class LiveConfig:
    risk_pct: float = 0.005  # equity fraction risked per trade (0.5 %)
    max_lot: float = 0.01  # hard cap, mirrors the mandate default
    max_positions: int = 5  # one per playbook strategy, as tested
    max_open_risk_pct: float = 0.025
    daily_loss_pct: float | None = 0.02  # of day-start equity; None = rules.daily_loss_r * risk_pct
    max_spread: float | None = None  # default: playbook rules
    fresh_minutes: int = 5
    max_risk_stretch: float = 1.5  # skip if price moved so the stop is >1.5x the planned distance
    history_days: int = 320
    allow_real: bool = False
    dry_run: bool = False  # log decisions, send nothing


@dataclass
class PosState:
    strategy: str
    magic: int
    risk: float  # price distance entry -> initial stop
    peak: float = 0.0
    be_done: bool = False
    opened_utc: str = ""
    trail_dist: float = 0.0  # chandelier trail distance in price (0 = off)


@dataclass
class RunnerState:
    day: str = ""
    day_start_equity: float = 0.0
    positions: dict = field(default_factory=dict)  # ticket -> PosState dict
    day_trades: dict = field(default_factory=dict)  # strategy short id -> entries today
    last_scan: dict = field(default_factory=dict)  # tf -> last closed bar handled


class Runner:
    def __init__(self, broker, pb: Playbook, cfg: LiveConfig, state_dir: str | Path, log=print,
                 calendar: pd.DataFrame | None = None):
        self.b, self.pb, self.cfg, self.log, self.calendar = broker, pb, cfg, log, calendar
        self.dir = Path(state_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.state = self._load_state()
        self.by_magic = {s.magic: s for s in pb.strategies}
        self.max_spread = cfg.max_spread if cfg.max_spread is not None else pb.rules.max_spread
        self.daily_loss_pct = cfg.daily_loss_pct if cfg.daily_loss_pct is not None else pb.rules.daily_loss_r * cfg.risk_pct
        self.bars: pd.DataFrame | None = None

    # ------------------------------------------------------------------ io
    def _load_state(self) -> RunnerState:
        p = self.dir / "state.json"
        if p.exists():
            raw = json.loads(p.read_text())
            return RunnerState(**raw)
        return RunnerState()

    def _save_state(self):
        (self.dir / "state.json").write_text(json.dumps(asdict(self.state), indent=1, default=str))

    def journal(self, event: str, **data):
        rec = {"utc": str(self.b.now_utc()), "event": event, **data}
        with open(self.dir / "journal.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, default=str) + "\n")
        self.log(f"[{rec['utc']}] {event} " + " ".join(f"{k}={v}" for k, v in data.items() if k not in ("context",)))

    # ------------------------------------------------------------------ lifecycle
    def bootstrap(self):
        acct = self.b.account()
        if not acct.is_demo and not self.cfg.allow_real:
            raise RuntimeError(
                f"Account {acct.login}@{acct.server} is NOT a demo account. Refusing to trade. "
                "Use a demo account, or pass --allow-real after approving a live mandate.")
        self.spec = self.b.spec()
        now = self.b.now_utc()
        self.bars = self.b.rates_m1(now - pd.Timedelta(days=self.cfg.history_days))
        self.journal("start", account=acct.login, server=acct.server, currency=acct.currency, demo=acct.is_demo,
                     equity=acct.equity, symbol=self.spec.name, bars=len(self.bars), playbook=self.pb.raw.get("version"),
                     strategies=[s.short_id for s in self.pb.strategies], risk_pct=self.cfg.risk_pct, max_lot=self.cfg.max_lot,
                     dry_run=self.cfg.dry_run)
        self.reconcile()

    def reconcile(self):
        """Drop state of positions that no longer exist; adopt unknown own positions."""
        live = {p.ticket: p for p in self.b.positions() if p.magic in self.by_magic}
        for t in list(self.state.positions):
            if int(t) not in live:
                self.journal("closed_by_broker", ticket=int(t), strategy=self.state.positions[t]["strategy"])
                del self.state.positions[t]
        for t, p in live.items():
            if str(t) not in self.state.positions:
                risk = abs(p.price_open - p.sl) if p.sl else 0.0
                self.state.positions[str(t)] = asdict(PosState(self.by_magic[p.magic].key, p.magic, risk,
                                                               opened_utc=str(p.time_utc)))
                self.journal("adopted_position", ticket=t, strategy=self.by_magic[p.magic].short_id, risk=risk)
        self._save_state()

    def refresh_bars(self):
        if self.bars is None or len(self.bars) == 0:
            self.bars = self.b.rates_m1(self.b.now_utc() - pd.Timedelta(days=self.cfg.history_days))
            return
        new = self.b.rates_m1(self.bars.index[-1] - pd.Timedelta(minutes=2))
        if len(new):
            self.bars = pd.concat([self.bars[self.bars.index < new.index[0]], new])
            cutoff = self.bars.index[-1] - pd.Timedelta(days=self.cfg.history_days)
            self.bars = self.bars[self.bars.index >= cutoff]

    # ------------------------------------------------------------------ guards
    def _day_check(self, equity: float):
        today = str(self.b.now_utc().date())
        if self.state.day != today:
            self.state.day, self.state.day_start_equity = today, equity
            self.state.day_trades = {}
            self.journal("new_day", equity=equity)

    def stop_file(self) -> bool:
        return (self.dir / "STOP").exists()

    def entry_gates(self, sig: dict, acct, positions: list[Position]) -> str | None:
        now = self.b.now_utc()
        if self.stop_file():
            return "STOP file present (أوقف) — no new entries"
        if not acct.trade_allowed:
            return "trading not allowed on this account"
        if now.day_of_week >= 5 or (now.day_of_week == 4 and now.hour >= self.pb.rules.friday_cutoff_utc >= 0):
            return "weekend cutoff"
        if acct.equity <= self.state.day_start_equity * (1 - self.daily_loss_pct):
            return f"daily loss limit reached ({self.daily_loss_pct:.2%})"
        own = [p for p in positions if p.magic in self.by_magic]
        if self.state.day_trades.get(sig["short_id"], 0) >= self.pb.rules.max_trades_day:
            return "strategy reached its trades-per-day limit"
        if any(p.magic == sig["magic"] for p in own):
            return "strategy already has an open position"
        if len(own) >= self.cfg.max_positions:
            return "max open positions"
        open_risk = sum(self._pos_risk_money(p) for p in own)
        if open_risk / max(acct.equity, 1e-9) + self.cfg.risk_pct > self.cfg.max_open_risk_pct + 1e-12:
            return "open risk cap"
        if not sig["actionable"]:
            return f"stale signal ({sig['age_minutes']} min) — فات الدخول"
        bid, ask, _ = self.b.tick()
        if ask - bid > self.max_spread:
            return f"spread {ask - bid:.2f} > {self.max_spread:.2f}"
        return None

    def _pos_risk_money(self, p: Position) -> float:
        if not p.sl:
            return float("inf")
        remaining = (p.price_open - p.sl) * p.side
        if remaining <= 0:
            return 0.0  # stop at/after break-even
        return self.b.loss_per_lot(p.side, p.price_open, p.sl) * p.volume

    # ------------------------------------------------------------------ entries
    def try_enter(self, sig: dict):
        acct = self.b.account()
        positions = self.b.positions()
        why = self.entry_gates(sig, acct, positions)
        if why:
            self.journal("skip", strategy=sig["short_id"], side=sig["side"], reason=why)
            return
        side, stop = sig["side_int"], sig["stop"]
        bid, ask, _ = self.b.tick()
        entry = ask if side > 0 else bid
        dist = (entry - stop) * side
        strat = self.by_magic[sig["magic"]]
        planned = abs(self.bars["close"].iloc[-1] - stop)
        if dist <= 0 or dist > planned * self.cfg.max_risk_stretch:
            self.journal("skip", strategy=sig["short_id"], reason="price moved past the plan — فات الدخول",
                         entry=entry, stop=stop)
            return
        min_dist = self.spec.stops_level_points * self.spec.point
        if dist < min_dist:
            self.journal("skip", strategy=sig["short_id"], reason="stop inside broker stops level")
            return
        lpl = self.b.loss_per_lot(side, entry, stop)
        budget = acct.equity * self.cfg.risk_pct
        lots = round_volume(min(budget / lpl, self.cfg.max_lot), self.spec) if lpl > 0 else 0.0
        if lots < self.spec.volume_min:
            self.journal("skip", strategy=sig["short_id"], reason="minimum volume exceeds risk budget",
                         budget=round(budget, 2), loss_per_lot=round(lpl, 2))
            return
        tp = round(entry + side * strat.exits.tp_r * dist, self.spec.digits) if strat.exits.tp_r > 0 else 0.0
        sl = round(stop, self.spec.digits)
        intent = dict(strategy=strat.short_id, side=sig["side"], lots=lots, entry=entry, sl=sl, tp=tp,
                      risk_money=round(lpl * lots, 2), r_distance=round(dist, 3), decision_time=sig["decision_time_utc"])
        if self.cfg.dry_run:
            self.journal("dry_run_order", **intent)
            return
        res = self.b.market_order(side, lots, sl, tp, strat.magic, f"WA {strat.short_id}")
        if not res.ok:
            self.journal("order_rejected", retcode=res.retcode, message=res.message, **intent)
            return
        self.journal("order_filled", ticket=res.ticket, fill=res.price, **intent)
        self.state.day_trades[strat.short_id] = self.state.day_trades.get(strat.short_id, 0) + 1
        # find the position ticket (MT5 order ticket == position ticket for market deals)
        for p in self.b.positions():
            if p.magic == strat.magic and str(p.ticket) not in self.state.positions:
                risk = (p.price_open - sl) * side
                trail = strat.exits.trail_atr * float(sig.get("atr") or 0.0)
                self.state.positions[str(p.ticket)] = asdict(PosState(strat.key, strat.magic, risk, opened_utc=str(p.time_utc),
                                                                      trail_dist=trail))
        self._save_state()

    # ------------------------------------------------------------------ management
    def manage(self):
        bid, ask, _ = self.b.tick()
        now = self.b.now_utc()
        friday_cut = now.day_of_week == 4 and now.hour >= self.pb.rules.friday_cutoff_utc >= 0
        for p in self.b.positions():
            if p.magic not in self.by_magic:
                continue  # manual / other agents' positions: never touched
            st = self.state.positions.get(str(p.ticket))
            if st is None:
                continue
            strat = self.by_magic[p.magic]
            ex = strat.exits
            px = bid if p.side > 0 else ask
            profit = (px - p.price_open) * p.side
            risk = st["risk"] or abs(p.price_open - p.sl)
            reason = None
            if ex.guard_act_r >= 0 and st["peak"] > 0 and st["peak"] >= ex.guard_act_r * risk \
                    and profit <= st["peak"] * (1 - ex.guard_pct):
                reason = f"akram_guard peak={st['peak']:.2f} now={profit:.2f}"
            elif (now - p.time_utc) >= pd.Timedelta(minutes=ex.max_bars):
                reason = "time_stop"
            elif friday_cut:
                reason = "weekend_flat"
            if reason:
                res = self.b.close(p, reason[:20])
                r = profit / risk if risk else float("nan")
                self.journal("close", ticket=p.ticket, strategy=strat.short_id, reason=reason, ok=res.ok,
                             retcode=res.retcode, r=round(r, 3), profit_money=round(p.profit, 2))
                if res.ok:
                    self.state.positions.pop(str(p.ticket), None)
                continue
            if profit > st["peak"]:
                st["peak"] = profit
            if ex.be_r > 0 and not st["be_done"] and st["peak"] >= ex.be_r * risk:
                be = round(p.price_open + p.side * (ask - bid + 0.10), self.spec.digits)
                if (p.side > 0 and be > p.sl) or (p.side < 0 and (p.sl == 0 or be < p.sl)):
                    res = self.b.modify_sl(p, be)
                    self.journal("move_stop_breakeven", ticket=p.ticket, strategy=strat.short_id, sl=be, ok=res.ok)
                    st["be_done"] = bool(res.ok)
            trail = st.get("trail_dist", 0.0)
            if trail > 0 and st["peak"] > 0:  # chandelier: best price minus k x ATR, only ever tightens
                lvl = round(p.price_open + p.side * st["peak"] - p.side * trail, self.spec.digits)
                if (p.side > 0 and lvl > p.sl) or (p.side < 0 and (p.sl == 0 or lvl < p.sl)):
                    res = self.b.modify_sl(p, lvl)
                    self.journal("trail_stop", ticket=p.ticket, strategy=strat.short_id, sl=lvl, ok=res.ok)
        self._save_state()

    # ------------------------------------------------------------------ main loop
    def due_timeframes(self) -> list[str]:
        """Timeframes whose bar closed since the last scan."""
        now = self.b.now_utc()
        due = []
        for tf in self.pb.timeframes:
            mins = TF_MINUTES[tf]
            closed = now.floor(f"{mins}min")
            if self.state.last_scan.get(tf) != str(closed):
                due.append(tf)
                self.state.last_scan[tf] = str(closed)
        return due

    def step(self):
        self.refresh_bars()
        acct = self.b.account()
        self._day_check(acct.equity)
        self.reconcile()
        self.manage()
        due = self.due_timeframes()
        if not due or self.bars is None or len(self.bars) < 1000:
            return
        result = scan(self.bars, self.pb, now_utc=self.b.now_utc(), fresh_minutes=self.cfg.fresh_minutes,
                      calendar=self.calendar)
        for sig in result["signals"]:
            strat = self.by_magic[sig["magic"]]
            if strat.tf in due and sig["actionable"]:
                self.try_enter(sig)
        self._save_state()

    def run_forever(self, poll_seconds: float = 5.0):
        self.bootstrap()
        self.journal("running", poll_seconds=poll_seconds, stop_file=str(self.dir / "STOP"))
        try:
            while True:
                try:
                    self.step()
                except Exception as exc:  # keep protective management alive; log and retry
                    self.journal("error", error=repr(exc))
                time.sleep(poll_seconds)
        except KeyboardInterrupt:
            self.journal("stopped_by_user", open_positions=len(self.state.positions))


def review(state_dir: str | Path, pb: Playbook | None = None) -> dict:
    """Summarise a journal: realised R per strategy vs the tested expectancy."""
    path = Path(state_dir) / "journal.jsonl"
    if not path.exists():
        return {"error": f"no journal at {path}"}
    ev = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    closes = [e for e in ev if e["event"] == "close" and e.get("ok")]
    skips = pd.Series([e["reason"] for e in ev if e["event"] == "skip"]).value_counts().to_dict()
    df = pd.DataFrame(closes)
    out = {"events": len(ev), "orders": sum(e["event"] == "order_filled" for e in ev),
           "rejected": sum(e["event"] == "order_rejected" for e in ev), "skip_reasons": skips,
           "closed_by_runner": len(df), "errors": sum(e["event"] == "error" for e in ev)}
    if len(df):
        g = df.groupby("strategy")["r"].agg(["size", "mean", "sum"]).round(3)
        out["by_strategy"] = g.to_dict("index")
        out["total_r"] = float(df["r"].sum())
    if pb:
        out["tested"] = {s.short_id: round(s.stats.get("exp_r", 0.0), 3) for s in pb.strategies}
    out["note"] = ("Positions closed by the broker stop/target are logged as closed_by_broker; check MT5 history "
                   "for their exact R. Judge the playbook only after 50+ trades.")
    return out
