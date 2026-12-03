"""Runner safety gates and replay parity on synthetic data."""
import json

import pandas as pd
import pytest

from wealthlab.broker import ReplayBroker
from wealthlab.live import LiveConfig, Runner
from wealthlab.playbook import load_playbook
from tests.test_strategies import synthetic


def make_playbook(tmp_path, exits=None):
    pb = {
        "version": "test",
        "rules": {"one_position": True, "daily_loss_r": 2.0, "max_trades_day": 3, "max_spread": 0.6, "friday_cutoff_utc": 20},
        "final": {"strategies": [{
            "key": "breakout@1h test", "card": "breakout", "tf": "1h", "params": {"n": 20, "stop_atr": 2.0, "trend_filter": False},
            "side": "both", "exits": exits or {"tp_r": 2.0, "guard_act_r": 1.0, "guard_pct": 0.3, "be_r": 0.0, "max_bars": 1440, "slip": 0.1},
            "full": {"exp_r": 0.1, "win_rate": 0.4}}]},
    }
    p = tmp_path / "playbook.json"
    p.write_text(json.dumps(pb))
    return load_playbook(p)


def test_refuses_real_account(tmp_path):
    m1 = synthetic(20)
    b = ReplayBroker(m1, is_demo=False)
    b.seek(m1.index[len(m1) // 2])
    r = Runner(b, make_playbook(tmp_path), LiveConfig(), tmp_path / "run", log=lambda *_: None)
    with pytest.raises(RuntimeError, match="NOT a demo"):
        r.bootstrap()


def test_replay_trades_and_respects_caps(tmp_path):
    m1 = synthetic(30)
    b = ReplayBroker(m1, balance=10_000)
    b.seek(m1.index[len(m1) // 3])
    cfg = LiveConfig(risk_pct=0.005, max_lot=0.05, history_days=60)
    r = Runner(b, make_playbook(tmp_path), cfg, tmp_path / "run", log=lambda *_: None)
    r.bootstrap()
    for _ in range(6 * 1440):
        r.step()
        if not b.step():
            break
    ev = [json.loads(x) for x in (tmp_path / "run" / "journal.jsonl").read_text().splitlines()]
    fills = [e for e in ev if e["event"] == "order_filled"]
    assert fills, "runner should trade on synthetic breakouts"
    assert all(e["lots"] <= 0.05 for e in fills)
    assert len(b.positions()) <= 1  # one position per strategy


def test_stop_file_blocks_entries(tmp_path):
    m1 = synthetic(30)
    b = ReplayBroker(m1)
    b.seek(m1.index[len(m1) // 3])
    run = tmp_path / "run"
    run.mkdir()
    (run / "STOP").write_text("")
    r = Runner(b, make_playbook(tmp_path), LiveConfig(history_days=60), run, log=lambda *_: None)
    r.bootstrap()
    for _ in range(4 * 1440):
        r.step()
        b.step()
    text = (run / "journal.jsonl").read_text()
    assert "order_filled" not in text


def test_runner_trails_stop_when_playbook_asks(tmp_path):
    m1 = synthetic(30)
    b = ReplayBroker(m1, balance=10_000)
    b.seek(m1.index[len(m1) // 3])
    ex = {"tp_r": 0.0, "guard_act_r": -1.0, "guard_pct": 0.1, "be_r": 0.0, "max_bars": 1440, "slip": 0.1, "trail_atr": 1.0}
    r = Runner(b, make_playbook(tmp_path, ex), LiveConfig(history_days=60), tmp_path / "run", log=lambda *_: None)
    r.bootstrap()
    for _ in range(6 * 1440):
        r.step()
        if not b.step():
            break
    ev = [json.loads(x) for x in (tmp_path / "run" / "journal.jsonl").read_text().splitlines()]
    trails = [e for e in ev if e["event"] == "trail_stop"]
    assert trails, "a chandelier playbook must move the stop"
    side = {e["ticket"]: (1 if e["side"] == "BUY" else -1) for e in ev if e["event"] == "order_filled"}
    sl = {e["ticket"]: e["sl"] for e in ev if e["event"] == "order_filled"}
    for e in trails:  # the stop only ever tightens
        assert (e["sl"] - sl[e["ticket"]]) * side[e["ticket"]] > 0
        sl[e["ticket"]] = e["sl"]
