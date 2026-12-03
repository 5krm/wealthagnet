"""Event-driven trade simulator on 1-minute bars.

Fill model (MetaTrader bars are Bid prices):
* buys enter at Ask = Bid + spread, exit at Bid;
* sells enter at Bid, exit at Ask;
* a stop that is gapped through fills at the bar open; slippage is added to
  every market fill (entries, stops, guard and time exits), not to limit fills
  (targets / quick-take);
* inside one bar the worst case is assumed: the stop is checked before the
  target, and the trailing guard uses the peak known *before* the bar.

Exit management implements Akram's law (قانون أكرم):
* ``tp_r``           quick-take threshold, in R (0 = off)
* ``guard_act_r``    trailing guard activation in R (<0 = off, 0 = original
                     version: active from the first positive net profit)
* ``guard_pct``      give-back allowed from the peak (0.10 = exit at 90 % of peak)
* ``be_r``           move the stop to entry (+costs) once MFE >= be_r (0 = off)
* ``max_bars``       time stop in minutes
* ``trail_atr``      ATR trailing stop (chandelier), only ever tightens
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

try:  # numba makes research runs ~100x faster; the live runner does not need it.
    from numba import njit
except Exception:  # pragma: no cover
    def njit(*a, **k):
        def deco(f):
            return f
        return deco if not (len(a) == 1 and callable(a[0])) else a[0]


REASONS = ["stop", "target", "guard", "time", "weekend", "end"]


@dataclass(frozen=True)
class ExitParams:
    tp_r: float = 2.0
    guard_act_r: float = -1.0
    guard_pct: float = 0.10
    be_r: float = 0.0
    max_bars: int = 8 * 60
    slip: float = 0.10  # price units per market fill
    trail_atr: float = 0.0  # chandelier trail: stop follows best price minus k x signal ATR (0 = off)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class RiskRules:
    one_position: bool = True
    daily_loss_r: float = 2.0  # stop new entries after -2R realised on the day
    max_trades_day: int = 3
    max_spread: float = 0.60  # refuse entries above this spread (price units)
    friday_cutoff_utc: int = 20  # flat before the weekend (hour UTC); -1 = off

    def to_dict(self) -> dict:
        return asdict(self)


@njit(cache=True)
def _sim_one(o, h, l, c, s, wkcut, i0, side, stop, tp_r, guard_act_r, guard_pct, be_r, max_bars, slip, trail=0.0):
    """Returns (exit_index, entry_px, exit_px, reason, mfe, mae)."""
    n = len(o)
    if side > 0:
        entry = o[i0] + s[i0] + slip
        risk = entry - stop
    else:
        entry = o[i0] - slip
        risk = stop - entry
    if risk <= 0:
        return -1, entry, entry, -1, 0.0, 0.0
    tp = 0.0
    if tp_r > 0:
        tp = entry + side * tp_r * risk
    cur_stop = stop
    peak = 0.0  # best net profit (price units) seen so far
    mfe = 0.0
    mae = 0.0
    last = min(n - 1, i0 + max_bars)
    for i in range(i0, last + 1):
        if side > 0:
            bo, bh, bl, bc = o[i], h[i], l[i], c[i]  # bid side
        else:
            bo, bh, bl, bc = o[i] + s[i], h[i] + s[i], l[i] + s[i], c[i] + s[i]  # ask side
        best = (bh - entry) * side if side > 0 else (entry - bl)
        worst = (bl - entry) * side if side > 0 else (entry - bh)
        # 1. protective stop (gaps fill at the open)
        if side > 0 and bl <= cur_stop:
            px = (bo if bo < cur_stop else cur_stop) - slip
            return i, entry, px, 0, mfe, min(mae, (px - entry))
        if side < 0 and bh >= cur_stop:
            px = (bo if bo > cur_stop else cur_stop) + slip
            return i, entry, px, 0, mfe, min(mae, (entry - px))
        # 2. trailing guard with the peak known before this bar
        if guard_act_r >= 0 and peak > 0 and peak >= guard_act_r * risk:
            lvl_profit = peak * (1.0 - guard_pct)
            lvl = entry + side * lvl_profit
            hit = (bl <= lvl) if side > 0 else (bh >= lvl)
            if hit:
                if side > 0:
                    px = (bo if bo < lvl else lvl) - slip
                else:
                    px = (bo if bo > lvl else lvl) + slip
                return i, entry, px, 2, mfe, mae
        # 3. quick-take / target (limit fill)
        if tp_r > 0:
            if side > 0 and bh >= tp:
                return i, entry, (bo if bo > tp else tp), 1, max(mfe, tp - entry), mae
            if side < 0 and bl <= tp:
                return i, entry, (bo if bo < tp else tp), 1, max(mfe, entry - tp), mae
        # 4. update excursions / peak at the end of the bar
        if best > mfe:
            mfe = best
        if worst < mae:
            mae = worst
        if best > peak:
            peak = best
            # the new peak may already have been given back inside this bar
            if guard_act_r >= 0 and peak >= guard_act_r * risk:
                close_profit = (bc - entry) * side
                if close_profit <= peak * (1.0 - guard_pct):
                    px = bc - side * slip
                    return i, entry, px, 2, mfe, mae
        # 5. move stop to break-even + costs
        if be_r > 0 and mfe >= be_r * risk:
            be = entry + side * (s[i] + slip)
            if side > 0 and be > cur_stop:
                cur_stop = be
            if side < 0 and be < cur_stop:
                cur_stop = be
        # 6. chandelier trail from the best price so far
        if trail > 0:
            ts = entry + side * (mfe - trail) if side > 0 else entry - (mfe - trail)
            if side > 0 and ts > cur_stop:
                cur_stop = ts
            if side < 0 and ts < cur_stop:
                cur_stop = ts
        # 7. weekend flat
        if wkcut[i]:
            return i, entry, bc - side * slip, 4, mfe, mae
    reason = 3 if last < n - 1 else 5
    return last, entry, (c[last] + (s[last] if side < 0 else 0.0)) - side * slip, reason, mfe, mae


def weekend_cut_mask(times: pd.DatetimeIndex, hour_utc: int) -> np.ndarray:
    if hour_utc < 0:
        return np.zeros(len(times), dtype=np.bool_)
    return np.asarray((times.day_of_week == 4) & (times.hour >= hour_utc))


@dataclass
class Market:
    """1-minute arrays prepared once and shared by every simulation."""

    index: pd.DatetimeIndex
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray
    c: np.ndarray
    s: np.ndarray
    wkcut: np.ndarray

    @classmethod
    def from_m1(cls, m1: pd.DataFrame, friday_cutoff_utc: int = 20) -> "Market":
        return cls(
            index=m1.index,
            o=m1["open"].to_numpy(np.float64),
            h=m1["high"].to_numpy(np.float64),
            l=m1["low"].to_numpy(np.float64),
            c=m1["close"].to_numpy(np.float64),
            s=m1["spread"].to_numpy(np.float64),
            wkcut=weekend_cut_mask(m1.index, friday_cutoff_utc),
        )


@njit(cache=True)
def _sim_all(o, h, l, c, s, wkcut, idx, sides, stops, tp_r, guard_act_r, guard_pct, be_r, max_bars, slip, trails):
    m = len(idx)
    out_x = np.full(m, -1, np.int64)
    out_e = np.zeros(m)
    out_p = np.zeros(m)
    out_r = np.full(m, -1, np.int64)
    out_mfe = np.zeros(m)
    out_mae = np.zeros(m)
    for k in range(m):
        xi, e, p, rsn, mfe, mae = _sim_one(o, h, l, c, s, wkcut, idx[k], sides[k], stops[k],
                                          tp_r, guard_act_r, guard_pct, be_r, max_bars, slip, trails[k])
        out_x[k] = xi
        out_e[k] = e
        out_p[k] = p
        out_r[k] = rsn
        out_mfe[k] = mfe
        out_mae[k] = mae
    return out_x, out_e, out_p, out_r, out_mfe, out_mae


@njit(cache=True)
def _apply_rules(idx, xi, r, day, spread_ok, one_position, daily_loss_r, max_trades_day):
    keep = np.zeros(len(idx), np.bool_)
    busy = -1
    cur_day = -1
    day_r = 0.0
    day_n = 0
    for k in range(len(idx)):
        if xi[k] < 0 or not spread_ok[k]:
            continue
        if one_position and idx[k] <= busy:
            continue
        if day[k] != cur_day:
            cur_day = day[k]
            day_r = 0.0
            day_n = 0
        if day_r <= -daily_loss_r or day_n >= max_trades_day:
            continue
        keep[k] = True
        busy = xi[k]
        day_r += r[k]
        day_n += 1
    return keep


def simulate_signals(market: Market, signals: pd.DataFrame, exits: ExitParams) -> pd.DataFrame:
    """Simulate every signal independently (no portfolio rules yet)."""
    if signals is None or len(signals) == 0:
        return pd.DataFrame()
    sig = signals.sort_values("time", kind="stable").reset_index(drop=True)
    times = pd.DatetimeIndex(sig["time"])
    idx = market.index.searchsorted(times, side="left")
    n = len(market.o)
    valid = idx < n
    sig, idx, times = sig[valid].reset_index(drop=True), idx[valid], times[valid]
    # no stale fills across data gaps
    fresh = (market.index[idx] - times) <= pd.Timedelta(minutes=5)
    sig, idx = sig[fresh].reset_index(drop=True), idx[fresh]
    idx = idx.astype(np.int64)
    xi, e, p, rsn, mfe, mae = _sim_all(
        market.o, market.h, market.l, market.c, market.s, market.wkcut, idx,
        sig["side"].to_numpy(np.int64), sig["stop"].to_numpy(np.float64),
        exits.tp_r, exits.guard_act_r, exits.guard_pct, exits.be_r, exits.max_bars, exits.slip,
        (exits.trail_atr * sig["atr"].to_numpy(np.float64)) if exits.trail_atr > 0 and "atr" in sig else np.zeros(len(sig)),
    )
    side = sig["side"].to_numpy()
    risk = (e - sig["stop"].to_numpy()) * side
    with np.errstate(divide="ignore", invalid="ignore"):
        r = np.where(xi >= 0, (p - e) * side / risk, np.nan)
    out = sig.rename(columns={"time": "signal_time"})
    out["i0"] = idx
    out["xi"] = xi
    out["entry_time"] = market.index[idx]
    out["exit_time"] = market.index[np.clip(xi, 0, n - 1)]
    out["entry"] = e
    out["exit"] = p
    out["risk"] = risk
    out["reason"] = [REASONS[k] if k >= 0 else "invalid" for k in rsn]
    out["r"] = r
    out["mfe_r"] = mfe / np.where(risk > 0, risk, np.nan)
    out["mae_r"] = mae / np.where(risk > 0, risk, np.nan)
    out["minutes"] = xi - idx
    out["spread_at_entry"] = market.s[idx]
    return out


def apply_rules(sim: pd.DataFrame, market: Market, rules: RiskRules) -> pd.DataFrame:
    if sim is None or len(sim) == 0:
        return pd.DataFrame()
    spread_ok = (sim["spread_at_entry"].to_numpy() <= rules.max_spread) & ~market.wkcut[sim["i0"].to_numpy()]
    day = sim["entry_time"].dt.normalize().to_numpy().astype(np.int64)
    keep = _apply_rules(sim["i0"].to_numpy(np.int64), sim["xi"].to_numpy(np.int64), np.nan_to_num(sim["r"].to_numpy()),
                        day, spread_ok, rules.one_position, rules.daily_loss_r, rules.max_trades_day)
    return sim[keep].reset_index(drop=True)


def run_backtest(market: Market, signals: pd.DataFrame, exits: ExitParams, rules: RiskRules) -> pd.DataFrame:
    """Simulate signals in time order under the portfolio rules.

    ``signals`` needs columns ``time`` (decision time = close of the signal
    bar, UTC), ``side`` (+1/-1), ``stop``, ``setup``; extra columns are copied
    to the trade log for later edge analysis.
    """
    return apply_rules(simulate_signals(market, signals, exits), market, rules)
