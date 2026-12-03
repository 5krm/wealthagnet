"""Strategy cards from the Jinai playbook, written as deterministic signal
generators so they can be tested, optimised and then executed exactly as
tested.

Every generator returns a DataFrame with ``time`` (decision time = close of
the signal bar, UTC), ``side``, ``stop``, ``setup`` and context columns
(session, trend, atr, ...) used later for edge analysis.

Cards
-----
A  ``pullback``  Pullback in an established H1 trend, reclaim on M15.
B  ``asia_bo``   Asian-range breakout during London/NY with a retest.
C  ``sweep``     Previous-day high/low liquidity sweep and close back inside.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from . import features as F
from .data import resample


@dataclass
class Frame:
    """Signal-timeframe bars plus causal context."""

    rule: str
    bars: pd.DataFrame
    ctx: pd.DataFrame  # same index as bars

    @property
    def close_time(self) -> pd.DatetimeIndex:
        return self.bars.index + pd.Timedelta(self.rule)


def trading_day(times: pd.DatetimeIndex) -> pd.DatetimeIndex:
    """Gold's trading day rolls at 17:00 New York (DST aware)."""
    ny = times.tz_localize("UTC").tz_convert("America/New_York")
    return pd.DatetimeIndex((ny + pd.Timedelta(hours=7)).tz_localize(None).normalize())


def build_frame(m1: pd.DataFrame, rule: str = "15min", calendar: pd.DataFrame | None = None) -> Frame:
    bars = resample(m1, rule)
    ct = bars.index + pd.Timedelta(rule)
    ctx = pd.DataFrame(index=bars.index)
    ctx["atr"] = F.atr(bars, 14)
    ctx["ema20"] = F.ema(bars["close"], 20)
    ctx["ema50"] = F.ema(bars["close"], 50)
    ctx["adx"] = F.adx(bars, 14)

    h1 = resample(m1, "1h")
    h1_e50, h1_e200 = F.ema(h1["close"], 50), F.ema(h1["close"], 200)
    ctx["h1_close"] = F.align_higher(ct, h1["close"], "1h")
    ctx["h1_e50"] = F.align_higher(ct, h1_e50, "1h")
    ctx["h1_e200"] = F.align_higher(ct, h1_e200, "1h")
    ctx["h1_atr"] = F.align_higher(ct, F.atr(h1, 14), "1h")
    h1_trend = np.sign(h1_e50 - h1_e200) * ((h1["close"] - h1_e50) * np.sign(h1_e50 - h1_e200) > 0)
    ctx["h1_trend"] = F.align_higher(ct, h1_trend, "1h")

    h4 = resample(m1, "4h")
    h4_e50 = F.ema(h4["close"], 50)
    ctx["h4_trend"] = F.align_higher(ct, np.sign(h4["close"] - h4_e50), "4h")

    # daily regime: previous closed trading day vs its 200-day EMA (+1 bull / -1 bear)
    # previous trading day's range, known from the first bar of the new day
    td = trading_day(bars.index)
    ctx["tday"] = td
    daily = bars.groupby(td).agg(high=("high", "max"), low=("low", "min"), close=("close", "last"))
    prev = daily.shift(1)
    ctx["pdh"] = prev["high"].reindex(td).to_numpy()
    ctx["pdl"] = prev["low"].reindex(td).to_numpy()
    d_atr = F.atr(daily, 14).shift(1)
    ctx["d_atr"] = d_atr.reindex(td).to_numpy()
    d_e200 = F.ema(daily["close"], 200)
    d_e50 = F.ema(daily["close"], 50)
    regime = np.sign(daily["close"] - d_e200).where(d_e200.notna(), 0.0)
    ctx["d1_regime"] = regime.shift(1).reindex(td).fillna(0.0).to_numpy()
    ctx["d1_trend"] = np.sign(d_e50 - d_e200).shift(1).reindex(td).fillna(0.0).to_numpy()

    # Asian range: from the day roll until London open
    lo = F.london_open_utc(ct).reindex(ct.normalize()).to_numpy()
    ctx["london_open"] = lo
    ctx["session"] = F.session_of(ct)
    asia_mask = ct.to_numpy() <= lo
    asia = bars[asia_mask].groupby(td[asia_mask]).agg(ah=("high", "max"), al=("low", "min"), an=("high", "size"))
    ctx["asia_hi"] = asia["ah"].reindex(td).to_numpy()
    ctx["asia_lo"] = asia["al"].reindex(td).to_numpy()
    ctx["asia_n"] = asia["an"].reindex(td).to_numpy()
    ctx["blackout"] = F.in_blackout(ct, calendar)
    ctx["dow"] = ct.day_of_week
    ctx["hour"] = ct.hour
    return Frame(rule=rule, bars=bars, ctx=ctx)


def _out(frame: Frame, mask: np.ndarray, side: np.ndarray, stop: np.ndarray, setup: str) -> pd.DataFrame:
    idx = np.flatnonzero(mask)
    ctx = frame.ctx.iloc[idx]
    return pd.DataFrame(
        {
            "time": frame.close_time[idx],
            "side": side[idx].astype(int),
            "stop": stop[idx],
            "setup": setup,
            "session": ctx["session"].to_numpy(),
            "h1_trend": ctx["h1_trend"].to_numpy(),
            "h4_trend": ctx["h4_trend"].to_numpy(),
            "d1_regime": ctx["d1_regime"].to_numpy(),
            "d1_trend": ctx["d1_trend"].to_numpy(),
            "adx": ctx["adx"].to_numpy(),
            "atr": ctx["atr"].to_numpy(),
            "dow": ctx["dow"].to_numpy(),
            "hour": ctx["hour"].to_numpy(),
            "blackout": ctx["blackout"].to_numpy(),
            # context for the meta-filter (all known at decision time)
            "close": frame.bars["close"].to_numpy()[idx],
            "ema50": ctx["ema50"].to_numpy(),
            "pdh": ctx["pdh"].to_numpy(),
            "pdl": ctx["pdl"].to_numpy(),
            "d_atr": ctx["d_atr"].to_numpy(),
            "h1_atr": ctx["h1_atr"].to_numpy(),
        }
    )


def _stop_ok(close, stop, side, atr, lo, hi):
    dist = (close - stop) * side
    return (dist >= lo * atr) & (dist <= hi * atr)


SESSIONS = {
    "all": ("asia", "london", "newyork", "late"),
    "ldn_ny": ("london", "newyork"),
    "london": ("london",),
    "newyork": ("newyork",),
}


# --------------------------------------------------------------------------- A
def pullback(frame: Frame, lookback: int = 6, pull_atr: float = 0.3, stop_buf: float = 0.3,
             min_stop: float = 0.8, max_stop: float = 3.0, sessions: str = "ldn_ny", adx_min: float = 0.0,
             trend_tf: str = "h1") -> pd.DataFrame:
    b, x = frame.bars, frame.ctx
    o, h, l, c = (b[k].to_numpy() for k in ("open", "high", "low", "close"))
    atr, e20 = x["atr"].to_numpy(), x["ema20"].to_numpy()
    trend = x[f"{trend_tf}_trend"].to_numpy()
    low_n = pd.Series(l).rolling(lookback).min().to_numpy()
    high_n = pd.Series(h).rolling(lookback).max().to_numpy()
    prev_h = np.roll(h, 1)
    prev_l = np.roll(l, 1)
    touched_up = low_n <= e20 + pull_atr * atr
    touched_dn = high_n >= e20 - pull_atr * atr
    long_sig = (trend > 0) & touched_up & (c > prev_h) & (c > e20) & (c > o)
    short_sig = (trend < 0) & touched_dn & (c < prev_l) & (c < e20) & (c < o)
    side = np.where(long_sig, 1, np.where(short_sig, -1, 0))
    stop = np.where(side > 0, low_n - stop_buf * atr, high_n + stop_buf * atr)
    ok = (side != 0) & _stop_ok(c, stop, side, atr, min_stop, max_stop)
    ok &= np.isin(x["session"].to_numpy(), SESSIONS[sessions]) & (x["adx"].to_numpy() >= adx_min)
    ok[: max(lookback, 200)] = False
    return _out(frame, ok, side, stop, "pullback")


# --------------------------------------------------------------------------- B
def asia_breakout(frame: Frame, buf: float = 0.1, retest_bars: int = 8, tol: float = 0.25, stop_buf: float = 0.4,
                  window_h: float = 6.0, min_w: float = 0.8, max_w: float = 4.0, with_trend: bool = False) -> pd.DataFrame:
    """Close outside the Asian range after London open, then a retest of the
    broken bound that closes back on the breakout side within ``retest_bars``."""
    b, x = frame.bars, frame.ctx
    h, l, c = b["high"].to_numpy(), b["low"].to_numpy(), b["close"].to_numpy()
    atr = x["atr"].to_numpy()
    hi, lo_, h1atr = x["asia_hi"].to_numpy(), x["asia_lo"].to_numpy(), x["h1_atr"].to_numpy()
    td = x["tday"].to_numpy()
    ct = frame.close_time.to_numpy()
    lopen = x["london_open"].to_numpy()
    trend = x["h4_trend"].to_numpy()
    window = np.timedelta64(int(window_h * 60), "m")
    n = len(c)
    side = np.zeros(n, dtype=int)
    stop = np.full(n, np.nan)
    state_day = None
    armed = {1: -1, -1: -1}
    done = {1: False, -1: False}
    for i in range(n):
        if td[i] != state_day:
            state_day = td[i]
            armed = {1: -1, -1: -1}
            done = {1: False, -1: False}
        if not (ct[i] > lopen[i] and ct[i] <= lopen[i] + window) or np.isnan(hi[i]) or np.isnan(atr[i]):
            continue
        width = (hi[i] - lo_[i]) / h1atr[i] if h1atr[i] > 0 else np.nan
        if not (min_w <= width <= max_w):
            continue
        for d, bound in ((1, hi[i]), (-1, lo_[i])):
            if done[d]:
                continue
            if armed[d] >= 0:
                if i - armed[d] > retest_bars or (c[i] - bound) * d < 0:
                    armed[d] = -1  # expired or closed back inside → idea cancelled
                    done[d] = True
                    continue
                touch = (l[i] <= bound + tol * atr[i]) if d > 0 else (h[i] >= bound - tol * atr[i])
                if touch and (c[i] - bound) * d > 0 and i > armed[d]:
                    if with_trend and trend[i] != d:
                        done[d] = True
                        continue
                    side[i] = d
                    ext = l[i] if d > 0 else h[i]
                    stop[i] = min(ext, bound) - stop_buf * atr[i] if d > 0 else max(ext, bound) + stop_buf * atr[i]
                    done[d] = True
            elif (c[i] - bound) * d > buf * atr[i]:
                armed[d] = i
    ok = side != 0
    ok &= _stop_ok(c, stop, side, atr, 0.5, 4.0)
    return _out(frame, ok, side, stop, "asia_bo")


# --------------------------------------------------------------------------- C
def sweep(frame: Frame, sweep_min: float = 0.2, close_in: float = 0.1, stop_buf: float = 0.3,
          sessions: str = "ldn_ny", counter_trend_only: bool = False, max_stop: float = 4.0) -> pd.DataFrame:
    """Price runs the previous day's high/low (stops above/below get taken),
    then the bar closes back inside the prior range → fade the sweep."""
    b, x = frame.bars, frame.ctx
    h, l, c = b["high"].to_numpy(), b["low"].to_numpy(), b["close"].to_numpy()
    atr = x["atr"].to_numpy()
    pdh, pdl = x["pdh"].to_numpy(), x["pdl"].to_numpy()
    trend = x["h4_trend"].to_numpy()
    short_sig = (h > pdh + sweep_min * atr) & (c < pdh - close_in * atr)
    long_sig = (l < pdl - sweep_min * atr) & (c > pdl + close_in * atr)
    if counter_trend_only:
        short_sig &= trend <= 0
        long_sig &= trend >= 0
    side = np.where(long_sig, 1, np.where(short_sig, -1, 0))
    # running extreme of the day so the stop sits beyond the whole sweep
    td = x["tday"].to_numpy()
    day_hi = pd.Series(h).groupby(td).cummax().to_numpy()
    day_lo = pd.Series(l).groupby(td).cummin().to_numpy()
    stop = np.where(side > 0, day_lo - stop_buf * atr, day_hi + stop_buf * atr)
    ok = (side != 0) & _stop_ok(c, stop, side, atr, 0.5, max_stop)
    ok &= np.isin(x["session"].to_numpy(), SESSIONS[sessions])
    # first signal per side per day only
    sig = pd.DataFrame({"td": td, "side": side, "ok": ok})
    first = sig[sig.ok].groupby(["td", "side"]).cumcount() == 0
    keep = np.zeros(len(ok), dtype=bool)
    keep[first[first].index.to_numpy()] = True
    return _out(frame, keep, side, stop, "sweep")


# --------------------------------------------------------------------------- D
def breakout(frame: Frame, n: int = 20, stop_atr: float = 2.0, trend_filter: bool = True,
             sessions: str = "all", long_only: bool = False) -> pd.DataFrame:
    """Donchian channel breakout (time-series momentum): close above the
    highest high of the previous ``n`` bars, stop ``stop_atr`` ATR away."""
    b, x = frame.bars, frame.ctx
    c = b["close"].to_numpy()
    atr = x["atr"].to_numpy()
    hh = b["high"].rolling(n).max().shift(1).to_numpy()
    ll = b["low"].rolling(n).min().shift(1).to_numpy()
    prev_c = np.roll(c, 1)
    long_sig = (c > hh) & (prev_c <= hh)
    short_sig = (c < ll) & (prev_c >= ll)
    if trend_filter:
        long_sig &= x["h4_trend"].to_numpy() > 0
        short_sig &= x["h4_trend"].to_numpy() < 0
    if long_only:
        short_sig[:] = False
    side = np.where(long_sig, 1, np.where(short_sig, -1, 0))
    stop = c - side * stop_atr * atr
    ok = (side != 0) & np.isfinite(stop) & np.isin(x["session"].to_numpy(), SESSIONS[sessions])
    ok[: n + 200] = False
    return _out(frame, ok, side, stop, "breakout")


# --------------------------------------------------------------------------- E
def drift(frame: Frame, entry_ny_hour: int = 19, stop_atr: float = 2.0, regime_only: bool = True) -> pd.DataFrame:
    """Asian-session drift: gold has tended to rise from the New York evening into
    the Asian session. Buy at the close of the bar ending at ``entry_ny_hour`` (New
    York time), hold with a time stop; optionally only in a bullish D1 regime."""
    b, x = frame.bars, frame.ctx
    c = b["close"].to_numpy()
    atr = x["atr"].to_numpy()
    ct = frame.close_time
    ny_hour = ct.tz_localize("UTC").tz_convert("America/New_York").hour
    mask = np.asarray(ny_hour == entry_ny_hour) & (ct.day_of_week <= 4)
    mask &= np.asarray(ct.tz_localize("UTC").tz_convert("America/New_York").day_of_week) != 4  # no Friday-night holds
    if regime_only:
        mask &= x["d1_regime"].to_numpy() > 0
    side = np.where(mask, 1, 0)
    stop = c - stop_atr * atr
    ok = mask & np.isfinite(stop)
    ok[:200] = False
    return _out(frame, ok, side, stop, "drift")


# --------------------------------------------------------------------------- F
def squeeze(frame: Frame, n: int = 7, stop_buf: float = 0.2, with_trend: bool = True) -> pd.DataFrame:
    """Volatility contraction breakout: the previous bar had the narrowest range of
    the last ``n`` (NR-n). Enter on the first close beyond its high/low; stop on the
    other side of that bar."""
    b, x = frame.bars, frame.ctx
    h, l, c = b["high"].to_numpy(), b["low"].to_numpy(), b["close"].to_numpy()
    atr = x["atr"].to_numpy()
    rng = pd.Series(h - l)
    nr = (rng == rng.rolling(n).min()).to_numpy()
    prev_nr = np.roll(nr, 1)
    ph, pl = np.roll(h, 1), np.roll(l, 1)
    long_sig = prev_nr & (c > ph)
    short_sig = prev_nr & (c < pl)
    if with_trend:
        long_sig &= x["h4_trend"].to_numpy() > 0
        short_sig &= x["h4_trend"].to_numpy() < 0
    side = np.where(long_sig, 1, np.where(short_sig, -1, 0))
    stop = np.where(side > 0, pl - stop_buf * atr, ph + stop_buf * atr)
    ok = (side != 0) & _stop_ok(c, stop, side, atr, 0.3, 3.0)
    ok[: n + 200] = False
    return _out(frame, ok, side, stop, "squeeze")


CARDS = {"drift": drift, "squeeze": squeeze, "breakout": breakout, "pullback": pullback, "asia_bo": asia_breakout, "sweep": sweep}
