"""Price data loading and resampling.

Everything inside the lab works on **bid** OHLC bars with a naive UTC
``DatetimeIndex`` (bar *open* time) and these columns::

    open high low close spread tick_volume

``spread`` is in *price units* (e.g. 0.20 = 20 cents on gold), not points.
MetaTrader stores spread in points, so loaders convert with the symbol point.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

COLUMNS = ["open", "high", "low", "close", "spread", "tick_volume"]


def infer_point(close: pd.Series) -> float:
    """Guess the symbol point from the number of decimals in the prices."""
    sample = close.dropna().iloc[-5000:].astype(str)
    decimals = sample.str.split(".").str[1].str.len().fillna(0).max()
    return float(10 ** -int(decimals)) if decimals else 1.0


def _finish(df: pd.DataFrame, point: float | None, spread_in_points: bool) -> pd.DataFrame:
    df = df[~df.index.duplicated(keep="last")].sort_index()
    if point is None:
        point = infer_point(df["close"])
    if "spread" not in df:
        df["spread"] = 0.0
    if spread_in_points:
        df["spread"] = df["spread"].astype(float) * point
    if "tick_volume" not in df:
        df["tick_volume"] = 0
    df = df[COLUMNS].astype(float)
    bad = (df["high"] < df[["open", "close"]].max(axis=1)) | (df["low"] > df[["open", "close"]].min(axis=1))
    df = df[~bad]
    df.attrs["point"] = point
    return df


def load_mt5_csv(path: str | Path, point: float | None = None, utc_offset_hours: float = 0.0) -> pd.DataFrame:
    """Load a MetaTrader "Export bars" file (tab separated, ``<DATE> <TIME> <OPEN> ...``).

    ``utc_offset_hours`` is the broker server offset (e.g. 2 or 3 for most EET
    servers) so timestamps can be shifted to UTC.
    """
    raw = pd.read_csv(path, sep=None, engine="python")
    raw.columns = [c.strip("<>").lower() for c in raw.columns]
    if "time" in raw:
        stamp = raw["date"].astype(str) + " " + raw["time"].astype(str)
    else:
        stamp = raw["date"].astype(str)
    idx = pd.to_datetime(stamp.str.replace(".", "-", regex=False))
    df = raw.rename(columns={"tickvol": "tick_volume", "vol": "real_volume"})
    df.index = idx - pd.Timedelta(hours=utc_offset_hours)
    return _finish(df, point, spread_in_points=True)


def load_parquet(path: str | Path, point: float | None = None, utc_offset_hours: float = 0.0) -> pd.DataFrame:
    df = pd.read_parquet(path)
    if "time" in df.columns:
        df = df.set_index("time")
    idx = pd.DatetimeIndex(df.index)
    if idx.tz is not None:
        idx = idx.tz_convert("UTC").tz_localize(None)
    df.index = idx - pd.Timedelta(hours=utc_offset_hours)
    return _finish(df, point, spread_in_points=True)


def load_any(path: str | Path, point: float | None = None, utc_offset_hours: float = 0.0) -> pd.DataFrame:
    path = Path(path)
    if path.suffix in {".parquet", ".pq"}:
        return load_parquet(path, point, utc_offset_hours)
    return load_mt5_csv(path, point, utc_offset_hours)


def save_cache(df: pd.DataFrame, path: str | Path) -> None:
    """Store bars as parquet with spread converted back to points."""
    point = df.attrs.get("point", infer_point(df["close"]))
    out = df.copy()
    out["spread"] = (out["spread"] / point).round().astype("int64")
    out.index.name = "time"
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    out.to_parquet(path)


def resample(m1: pd.DataFrame, rule: str) -> pd.DataFrame:
    """Aggregate bars. The index stays the bar *open* time; the bar is only
    known once ``index + rule`` has passed (see :func:`close_times`)."""
    agg = m1.resample(rule, label="left", closed="left").agg(
        {"open": "first", "high": "max", "low": "min", "close": "last", "spread": "mean", "tick_volume": "sum"}
    )
    agg = agg.dropna(subset=["open"])
    agg.attrs = dict(m1.attrs)
    return agg


def close_times(bars: pd.DataFrame, rule: str) -> pd.DatetimeIndex:
    return bars.index + pd.Timedelta(rule)


def to_arrays(m1: pd.DataFrame) -> dict[str, np.ndarray]:
    return {
        "t": m1.index.values.astype("datetime64[ns]").astype(np.int64),
        "o": m1["open"].to_numpy(np.float64),
        "h": m1["high"].to_numpy(np.float64),
        "l": m1["low"].to_numpy(np.float64),
        "c": m1["close"].to_numpy(np.float64),
        "s": m1["spread"].to_numpy(np.float64),
    }
