"""Selection rules: the recent-strength blend must prefer the idea that still works."""
import numpy as np
import pandas as pd

from wealthlab.engine import ExitParams
from wealthlab.train import Config, rank


def _trades(seed, early, late):
    rng = np.random.default_rng(seed)
    t = pd.date_range("2017-01-05", "2024-12-20", freq="5D")
    r = np.where(t < pd.Timestamp("2022-01-01"), early, late) + rng.normal(0, 1.0, len(t))
    return pd.DataFrame({"entry_time": t, "r": r, "side": 1})


def test_recent_weight_prefers_current_edge():
    fading = Config("breakout", "1h", (("n", 20),), "long", ExitParams())
    rising = Config("pullback", "4h", (("lookback", 4),), "long", ExitParams())
    res = {fading: _trades(1, 0.40, -0.10), rising: _trades(2, 0.15, 0.30)}
    end = pd.Timestamp("2025-01-01")
    plain = rank(res, pd.Timestamp("2017-01-01"), end, recent_weight=0.0)
    blend = rank(res, pd.Timestamp("2017-01-01"), end, recent_weight=0.5)
    assert plain.iloc[0]["card"] == "breakout"
    assert blend.iloc[0]["card"] == "pullback"
    assert (blend["recent_t"].notna()).all()
