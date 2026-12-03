"""Load a trained playbook and scan live data with exactly the tested rules."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from .engine import ExitParams, RiskRules
from .strategies import CARDS, build_frame

PACKAGE_DIR = Path(__file__).resolve().parent
PACKAGE_ROOT = PACKAGE_DIR.parent  # trading-lab/ in a source checkout
DEFAULT_PLAYBOOK = PACKAGE_DIR / "bundled" / "playbook.json"
# user data (broker history, runner journals) lives outside the package
HOME = Path(os.environ.get("WEALTHLAB_HOME", Path.home() / ".wealthlab"))


def data_dirs() -> list[Path]:
    return [HOME / "data", PACKAGE_ROOT / "data"]


def runs_dir() -> Path:
    return Path(os.environ.get("WEALTHLAB_RUNS", HOME / "runs"))


def playbook_path() -> Path:
    return Path(os.environ.get("WEALTHLAB_PLAYBOOK", DEFAULT_PLAYBOOK))


@dataclass(frozen=True)
class Strategy:
    key: str
    card: str
    tf: str
    params: dict
    side: str
    exits: ExitParams
    magic: int
    stats: dict

    @property
    def short_id(self) -> str:
        return f"{self.card}@{self.tf}"


@dataclass
class Playbook:
    raw: dict
    strategies: list[Strategy]
    rules: RiskRules
    regime_gate: bool = True  # long-only strategies stand aside when the D1 regime is bearish

    @property
    def timeframes(self) -> list[str]:
        return sorted({s.tf for s in self.strategies})


def load_playbook(path: str | Path | None = None) -> Playbook:
    raw = json.loads(Path(path or playbook_path()).read_text())
    strategies = []
    for i, s in enumerate(raw["final"]["strategies"]):
        strategies.append(Strategy(
            key=s["key"], card=s["card"], tf=s["tf"], params=dict(s["params"]), side=s["side"],
            exits=ExitParams(**s["exits"]), magic=770100 + i, stats=s.get("full", {}),
        ))
    rules = RiskRules(**raw.get("rules", {}))
    return Playbook(raw=raw, strategies=strategies, rules=rules, regime_gate=raw.get("regime_gate", True))


def strategy_signals(frame, strat: Strategy, regime_gate: bool) -> pd.DataFrame:
    sig = CARDS[strat.card](frame, **strat.params)
    sig = sig[~sig["blackout"]]
    if strat.side == "long":
        sig = sig[sig["side"] > 0]
        if regime_gate:
            sig = sig[sig["d1_regime"] >= 0]
    elif strat.side == "short":
        sig = sig[sig["side"] < 0]
        if regime_gate:
            sig = sig[sig["d1_regime"] <= 0]
    elif strat.side == "regime":
        sig = sig[sig["side"] == sig["d1_regime"]]
    return sig


def scan(m1: pd.DataFrame, pb: Playbook, now_utc: pd.Timestamp | None = None, fresh_minutes: int = 5,
         calendar: pd.DataFrame | None = None) -> dict:
    """Evaluate every playbook strategy on the latest closed bars.

    Returns ``{"signals": [...], "context": {...}}``. A signal is *actionable*
    only if its decision time (signal bar close) is within ``fresh_minutes`` of
    ``now_utc``; older ones are reported as missed («فات الدخول»).
    """
    now_utc = now_utc or (m1.index[-1] + pd.Timedelta(minutes=1))
    frames = {tf: build_frame(m1, tf, calendar) for tf in pb.timeframes}
    out, ctx = [], {}
    for tf, fr in frames.items():
        # only bars that have fully closed by now
        closed = fr.close_time <= now_utc
        last = int(np.flatnonzero(closed)[-1]) if closed.any() else -1
        if last >= 0:
            c = fr.ctx.iloc[last]
            ctx[tf] = {
                "last_closed_bar": str(fr.close_time[last]),
                "close": float(fr.bars["close"].iloc[last]),
                "atr": float(c["atr"]), "adx": float(c["adx"]),
                "h1_trend": float(c["h1_trend"]), "h4_trend": float(c["h4_trend"]),
                "d1_regime": float(c["d1_regime"]), "session": str(c["session"]),
                "pdh": float(c["pdh"]), "pdl": float(c["pdl"]),
                "asia_hi": float(c["asia_hi"]) if pd.notna(c["asia_hi"]) else None,
                "asia_lo": float(c["asia_lo"]) if pd.notna(c["asia_lo"]) else None,
                "blackout": bool(c["blackout"]),
            }
    for strat in pb.strategies:
        fr = frames[strat.tf]
        sig = strategy_signals(fr, strat, pb.regime_gate)
        sig = sig[sig["time"] <= now_utc]
        if len(sig) == 0:
            continue
        last = sig.iloc[-1]
        age = (now_utc - last["time"]).total_seconds() / 60
        out.append({
            "strategy": strat.key, "short_id": strat.short_id, "magic": strat.magic,
            "decision_time_utc": str(last["time"]), "age_minutes": round(age, 1),
            "actionable": bool(age <= fresh_minutes),
            "side": "BUY" if last["side"] > 0 else "SELL", "side_int": int(last["side"]),
            "stop": round(float(last["stop"]), 3),
            "tp_r": strat.exits.tp_r, "guard_act_r": strat.exits.guard_act_r, "guard_pct": strat.exits.guard_pct,
            "be_r": strat.exits.be_r, "trail_atr": strat.exits.trail_atr, "atr": round(float(last["atr"]), 3),
            "max_hold_hours": strat.exits.max_bars / 60,
            "session": last["session"], "d1_regime": float(last["d1_regime"]),
            "tested_expectancy_r": round(strat.stats.get("exp_r", 0.0), 3),
            "tested_win_rate": round(strat.stats.get("win_rate", 0.0), 3),
        })
    out.sort(key=lambda s: s["age_minutes"])
    return {"now_utc": str(now_utc), "signals": out, "context": ctx}
