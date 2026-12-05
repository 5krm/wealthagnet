"""Performance statistics in R (risk units) — comparable across account sizes."""

from __future__ import annotations

import numpy as np
import pandas as pd


def summary(trades: pd.DataFrame) -> dict:
    if trades is None or len(trades) == 0:
        return {"trades": 0, "exp_r": 0.0, "win_rate": 0.0, "pf": 0.0, "total_r": 0.0, "max_dd_r": 0.0,
                "t_stat": 0.0, "avg_win_r": 0.0, "avg_loss_r": 0.0, "breakeven_wr": 0.0, "trades_per_month": 0.0}
    r = trades["r"].to_numpy()
    wins, losses = r[r > 0], r[r <= 0]
    eq = np.cumsum(r)
    dd = eq - np.maximum.accumulate(np.concatenate([[0.0], eq]))[1:]
    span_days = max(1.0, (trades["entry_time"].iloc[-1] - trades["entry_time"].iloc[0]).days)
    avg_w = float(wins.mean()) if len(wins) else 0.0
    avg_l = float(losses.mean()) if len(losses) else 0.0
    sd = r.std(ddof=1) if len(r) > 1 else 0.0
    return {
        "trades": int(len(r)),
        "exp_r": float(r.mean()),
        "win_rate": float(len(wins) / len(r)),
        "pf": float(wins.sum() / -losses.sum()) if losses.sum() < 0 else float("inf"),
        "total_r": float(r.sum()),
        "max_dd_r": float(dd.min()),
        "t_stat": float(r.mean() / sd * np.sqrt(len(r))) if sd > 0 else 0.0,
        "avg_win_r": avg_w,
        "avg_loss_r": avg_l,
        "breakeven_wr": float(abs(avg_l) / (abs(avg_l) + avg_w)) if (avg_w or avg_l) else 0.0,
        "trades_per_month": float(len(r) / span_days * 30.4),
    }


def by_year(trades: pd.DataFrame) -> pd.DataFrame:
    if len(trades) == 0:
        return pd.DataFrame()
    g = trades.groupby(trades["entry_time"].dt.year)["r"]
    return pd.DataFrame({"trades": g.size(), "exp_r": g.mean(), "total_r": g.sum(), "win_rate": g.apply(lambda s: (s > 0).mean())})


def breakdown(trades: pd.DataFrame, col: str) -> pd.DataFrame:
    if len(trades) == 0 or col not in trades:
        return pd.DataFrame()
    g = trades.groupby(col)["r"]
    return pd.DataFrame({"trades": g.size(), "exp_r": g.mean(), "total_r": g.sum(), "win_rate": g.apply(lambda s: (s > 0).mean())})


def monte_carlo(r: np.ndarray, risk_pct: float, n_trades: int | None = None, runs: int = 5000,
                ruin_dd: float = 0.30, seed: int = 7) -> dict:
    """Bootstrap the R sequence and compound at ``risk_pct`` of equity per trade."""
    if len(r) == 0:
        return {}
    rng = np.random.default_rng(seed)
    n = n_trades or len(r)
    draws = rng.choice(r, size=(runs, n), replace=True)
    growth = np.cumprod(1 + draws * risk_pct, axis=1)
    peak = np.maximum.accumulate(np.concatenate([np.ones((runs, 1)), growth], axis=1), axis=1)[:, 1:]
    dd = 1 - growth / peak
    max_dd = dd.max(axis=1)
    return {
        "risk_pct": risk_pct,
        "trades": n,
        "median_return": float(np.median(growth[:, -1]) - 1),
        "p05_return": float(np.percentile(growth[:, -1], 5) - 1),
        "median_max_dd": float(np.median(max_dd)),
        "p95_max_dd": float(np.percentile(max_dd, 95)),
        "prob_dd_over_limit": float((max_dd >= ruin_dd).mean()),
        "dd_limit": ruin_dd,
    }


def score(trades: pd.DataFrame, min_trades: int = 40) -> float:
    """Selection score: a t-stat that is penalised for deep drawdowns and thin samples."""
    s = summary(trades)
    if s["trades"] < min_trades or s["exp_r"] <= 0:
        return -1e9 if s["trades"] < min_trades else s["t_stat"]
    dd_pen = 1.0 / (1.0 + abs(s["max_dd_r"]) / max(1.0, s["total_r"]))
    return s["t_stat"] * dd_pen


def throttle(r: np.ndarray, window: int = 40, factor: float = 0.5) -> np.ndarray:
    """Equity-curve throttle declared before testing (not optimised): trade at
    ``factor`` x risk while the previous ``window`` trades have a negative sum."""
    r = np.asarray(r, dtype=float)
    out = r.copy()
    csum = np.concatenate([[0.0], np.cumsum(r)])
    for i in range(window, len(r)):
        if csum[i] - csum[i - window] < 0:
            out[i] = r[i] * factor
    return out
