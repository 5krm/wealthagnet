"""Indicators and market-structure features. All functions are causal: the
value at bar *i* only uses bars ``<= i``."""

from __future__ import annotations

import numpy as np
import pandas as pd


def ema(x: pd.Series, n: int) -> pd.Series:
    return x.ewm(span=n, adjust=False, min_periods=n).mean()


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    prev = df["close"].shift(1)
    tr = pd.concat([df["high"] - df["low"], (df["high"] - prev).abs(), (df["low"] - prev).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()


def adx(df: pd.DataFrame, n: int = 14) -> pd.Series:
    up = df["high"].diff()
    dn = -df["low"].diff()
    plus = np.where((up > dn) & (up > 0), up, 0.0)
    minus = np.where((dn > up) & (dn > 0), dn, 0.0)
    a = atr(df, n)
    pdi = 100 * pd.Series(plus, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / a
    mdi = 100 * pd.Series(minus, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / a
    dx = 100 * (pdi - mdi).abs() / (pdi + mdi).replace(0, np.nan)
    return dx.ewm(alpha=1 / n, adjust=False).mean()


def align_higher(lower_close_times: pd.DatetimeIndex, higher: pd.Series, higher_rule: str) -> np.ndarray:
    """Value of a higher-timeframe series as known at each lower-bar close.

    A higher bar opened at T is only complete at T + rule, so we key it by its
    close time and take the last one at or before the lower bar's close.
    """
    keyed = pd.Series(higher.to_numpy(), index=higher.index + pd.Timedelta(higher_rule)).dropna()
    pos = keyed.index.searchsorted(lower_close_times, side="right") - 1
    out = np.full(len(lower_close_times), np.nan)
    ok = pos >= 0
    out[ok] = keyed.to_numpy()[pos[ok]]
    return out


def london_open_utc(day_index: pd.DatetimeIndex) -> pd.Series:
    """08:00 Europe/London for each date, expressed in naive UTC (DST aware)."""
    days = pd.DatetimeIndex(day_index.normalize().unique())
    local = (days + pd.Timedelta(hours=8)).tz_localize("Europe/London", nonexistent="shift_forward", ambiguous=False)
    return pd.Series(local.tz_convert("UTC").tz_localize(None), index=days)


def ny_open_utc(day_index: pd.DatetimeIndex) -> pd.Series:
    """08:30 America/New_York (US data / pit open) in naive UTC (DST aware)."""
    days = pd.DatetimeIndex(day_index.normalize().unique())
    local = (days + pd.Timedelta(hours=8, minutes=30)).tz_localize(
        "America/New_York", nonexistent="shift_forward", ambiguous=False
    )
    return pd.Series(local.tz_convert("UTC").tz_localize(None), index=days)


def session_of(close_times: pd.DatetimeIndex) -> np.ndarray:
    """asia / london / newyork / late by UTC hour of the decision time (DST aware)."""
    lo = london_open_utc(close_times).reindex(close_times.normalize()).to_numpy()
    ny = ny_open_utc(close_times).reindex(close_times.normalize()).to_numpy()
    t = close_times.to_numpy()
    out = np.full(len(t), "asia", dtype=object)
    out[(t >= lo) & (t < ny)] = "london"
    out[(t >= ny) & (t < ny + np.timedelta64(5, "h"))] = "newyork"
    out[t >= ny + np.timedelta64(5, "h")] = "late"
    return out


def is_nfp_window(times: pd.DatetimeIndex, before_min: int = 30, after_min: int = 90) -> np.ndarray:
    """US payrolls: first Friday of the month at 08:30 New York time."""
    ny = times.tz_localize("UTC").tz_convert("America/New_York")
    first_friday = (ny.day_of_week == 4) & (ny.day <= 7)
    minutes = ny.hour * 60 + ny.minute - (8 * 60 + 30)
    return np.asarray(first_friday & (minutes >= -before_min) & (minutes <= after_min))


def in_blackout(times: pd.DatetimeIndex, calendar: pd.DataFrame | None, before_min: int = 30, after_min: int = 60) -> np.ndarray:
    """Block decision times close to high-impact events.

    ``calendar`` (optional) has a UTC ``time`` column (one row per high impact
    event). Without one, only the NFP rule is applied.
    """
    block = is_nfp_window(times, before_min, after_min)
    if calendar is not None and len(calendar):
        ev = pd.DatetimeIndex(pd.to_datetime(calendar["time"])).sort_values().values
        t = times.values
        nxt = np.searchsorted(ev, t, side="left")
        prv = nxt - 1
        dist_next = np.where(nxt < len(ev), (ev[np.minimum(nxt, len(ev) - 1)] - t) / np.timedelta64(1, "m"), np.inf)
        dist_prev = np.where(prv >= 0, (t - ev[np.maximum(prv, 0)]) / np.timedelta64(1, "m"), np.inf)
        block |= (dist_next <= before_min) | (dist_prev <= after_min)
    return block
