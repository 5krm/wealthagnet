"""Look-ahead protection: signals must not change when future bars are appended."""
import numpy as np
import pandas as pd

from wealthlab.strategies import CARDS, build_frame


def synthetic(days=40, seed=3):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2024-01-01", periods=days * 1440, freq="1min")
    idx = idx[idx.dayofweek < 5]
    ret = rng.normal(0, 0.0004, len(idx)) + 0.000002
    close = 2000 * np.exp(np.cumsum(ret))
    o = np.concatenate([[close[0]], close[:-1]])
    h = np.maximum(o, close) + rng.random(len(idx)) * 0.3
    l = np.minimum(o, close) - rng.random(len(idx)) * 0.3
    return pd.DataFrame({"open": o, "high": h, "low": l, "close": close, "spread": 0.2, "tick_volume": 1}, index=idx)


def test_no_lookahead():
    m1 = synthetic()
    cut = m1.index[int(len(m1) * 0.7)]
    for tf in ("15min", "1h"):
        full = build_frame(m1, tf)
        part = build_frame(m1[m1.index < cut], tf)
        for name, fn in CARDS.items():
            a = fn(full)
            b = fn(part)
            # compare signals whose decision time is safely before the cut
            lim = cut - pd.Timedelta(hours=8)
            a = a[a.time < lim].reset_index(drop=True)
            b = b[b.time < lim].reset_index(drop=True)
            pd.testing.assert_frame_equal(a[["time", "side", "stop"]], b[["time", "side", "stop"]], check_dtype=False)
