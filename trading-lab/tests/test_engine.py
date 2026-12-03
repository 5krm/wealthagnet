"""Fill-model and Akram's-law behaviour tests on hand-made bars."""
import numpy as np
import pandas as pd
import pytest

from wealthlab.engine import ExitParams, Market, RiskRules, run_backtest


def bars(path, spread=0.2, start="2024-01-02 08:00"):
    """path: list of (open, high, low, close) one-minute bars (bid)."""
    idx = pd.date_range(start, periods=len(path), freq="1min")
    df = pd.DataFrame(path, columns=["open", "high", "low", "close"], index=idx)
    df["spread"] = spread
    df["tick_volume"] = 1
    return df


def one(sig_side, stop, path, **ex):
    m1 = bars(path)
    mk = Market.from_m1(m1)
    sig = pd.DataFrame({"time": [m1.index[0]], "side": [sig_side], "stop": [stop], "setup": ["t"]})
    tr = run_backtest(mk, sig, ExitParams(slip=0.0, **ex), RiskRules(max_spread=9))
    return tr.iloc[0]


def test_long_stop_includes_spread():
    # buy at ask 100.2, stop 99 → risk 1.2; bar drops through stop
    t = one(1, 99.0, [(100, 100.1, 99.9, 100), (100, 100, 98.5, 98.6)], tp_r=0)
    assert t.reason == "stop"
    assert t.entry == pytest.approx(100.2)
    assert t.r == pytest.approx(-1.0)


def test_gap_through_stop_fills_at_open():
    t = one(1, 99.0, [(100, 100.1, 99.9, 100), (98.0, 98.2, 97.5, 98.0)], tp_r=0)
    assert t.exit == pytest.approx(98.0)
    assert t.r < -1.0


def test_target_is_limit_fill():
    t = one(1, 99.0, [(100, 100.1, 99.9, 100), (100, 103, 100, 102)], tp_r=2.0)
    assert t.reason == "target"
    assert t.exit == pytest.approx(100.2 + 2 * 1.2)
    assert t.r == pytest.approx(2.0)


def test_short_uses_ask_for_exits():
    # sell at bid 100, stop 101 hit when ask (high+spread) >= 101
    t = one(-1, 101.0, [(100, 100.1, 99.9, 100), (100, 100.85, 99.9, 100.5)], tp_r=0)
    assert t.reason == "stop"
    assert t.r == pytest.approx(-1.0)


def test_akram_guard_exits_at_90pct_of_peak():
    # long entry 100.2, risk 1.2; peak bid 102.2 (profit 2.0) then falls; guard at 1.8 profit = 102.0
    path = [(100, 100.1, 99.9, 100), (100.5, 102.2, 100.5, 102.2), (102.2, 102.2, 101.5, 101.6)]
    t = one(1, 99.0, path, tp_r=0, guard_act_r=1.0, guard_pct=0.10)
    assert t.reason == "guard"
    assert t.exit == pytest.approx(102.0)


def test_guard_not_active_below_activation():
    path = [(100, 100.1, 99.9, 100), (100.5, 101.0, 100.5, 101.0), (101.0, 101.0, 100.3, 100.4),
            (100.4, 100.4, 98.0, 98.2)]
    t = one(1, 99.0, path, tp_r=0, guard_act_r=1.0, guard_pct=0.10)
    assert t.reason == "stop"  # peak 0.8 < 1R activation → guard never armed


def test_breakeven_move():
    path = [(100, 100.1, 99.9, 100), (100.5, 101.6, 100.5, 101.5), (101.5, 101.5, 99.5, 99.6)]
    t = one(1, 99.0, path, tp_r=0, be_r=1.0)
    assert t.reason == "stop"
    assert t.r == pytest.approx((100.2 + 0.2 - 100.2) / 1.2)  # stop moved to entry + spread


def test_daily_loss_rule_blocks_after_limit():
    path = [(100, 100, 100, 100)] * 3 + [(100, 100, 98, 98)] * 3 + [(98, 98, 96, 96)] * 6
    m1 = bars(path)
    mk = Market.from_m1(m1)
    times = m1.index[[0, 4, 8]]
    sig = pd.DataFrame({"time": times, "side": [1, 1, 1], "stop": [99.0, 97.5, 95.5], "setup": "t"})
    tr = run_backtest(mk, sig, ExitParams(tp_r=0, slip=0.0), RiskRules(daily_loss_r=2.0, max_spread=9, one_position=True))
    assert len(tr) == 2  # third blocked after -2R


def test_chandelier_trail_locks_profit():
    # long entry 100.2 (ask), risk 1.2, ATR 1.0 x trail 1.0: best bid 103 -> stop 102 for the next bar
    m1 = bars([(100, 100.1, 99.9, 100), (100.5, 103.0, 100.5, 102.8), (102.8, 102.9, 101.0, 101.2)])
    mk = Market.from_m1(m1)
    sig = pd.DataFrame({"time": [m1.index[0]], "side": [1], "stop": [99.0], "setup": ["t"], "atr": [1.0]})
    t = run_backtest(mk, sig, ExitParams(slip=0.0, tp_r=0, trail_atr=1.0), RiskRules(max_spread=9)).iloc[0]
    assert t.reason == "stop"
    assert t.exit == pytest.approx(102.0)
    assert t.r == pytest.approx((102.0 - 100.2) / 1.2)


def test_trail_off_without_atr_column():
    t = one(1, 99.0, [(100, 100.1, 99.9, 100), (100.5, 103.0, 100.5, 102.8), (102.8, 102.9, 101.0, 101.2)],
            tp_r=0, trail_atr=1.0)
    assert t.reason != "stop"  # no ATR known -> no trail, the original stop is far away
