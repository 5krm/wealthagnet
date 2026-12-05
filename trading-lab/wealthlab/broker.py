"""Broker adapters used by the live runner and the MCP server.

``Mt5Broker`` talks to a logged-in MetaTrader 5 terminal through the official
``MetaTrader5`` Python package (Windows only). ``ReplayBroker`` replays
historical 1-minute bars with the same interface so the runner can be tested
anywhere, and so live logic can be checked against the backtest.

Credentials are read from the environment (``MT5_LOGIN``, ``MT5_PASSWORD``,
``MT5_SERVER``, optional ``MT5_PATH``) — never from files in the repository.
"""

from __future__ import annotations

import math
import os
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

GOLD_CANDIDATES = ("XAUUSD", "XAUUSDm", "XAUUSD.", "XAUUSD.a", "XAUUSD.c", "XAUUSD.pro", "XAUUSD+", "GOLD", "XAUUSDc")


@dataclass
class Account:
    login: int
    server: str
    currency: str
    balance: float
    equity: float
    leverage: int
    is_demo: bool
    trade_allowed: bool


@dataclass
class SymbolSpec:
    name: str
    point: float
    digits: int
    volume_min: float
    volume_max: float
    volume_step: float
    stops_level_points: int
    contract_size: float


@dataclass
class Position:
    ticket: int
    side: int
    volume: float
    price_open: float
    sl: float
    tp: float
    time_utc: pd.Timestamp
    magic: int
    profit: float
    comment: str = ""


@dataclass
class OrderResult:
    ok: bool
    retcode: int
    ticket: int = 0
    price: float = 0.0
    volume: float = 0.0
    message: str = ""


def round_volume(lots: float, spec: SymbolSpec) -> float:
    steps = math.floor(lots / spec.volume_step + 1e-9)
    v = round(steps * spec.volume_step, 8)
    return min(v, spec.volume_max)


# --------------------------------------------------------------------------- MT5
class Mt5Broker:
    """Thin wrapper around the MetaTrader5 package."""

    def __init__(self, symbol: str | None = None, login: str | None = None, password: str | None = None,
                 server: str | None = None, path: str | None = None):
        try:
            import MetaTrader5 as mt5  # type: ignore
        except ImportError as exc:  # pragma: no cover - Windows only
            raise RuntimeError("The MetaTrader5 package is Windows-only: pip install MetaTrader5 (on the PC running MT5).") from exc
        self.mt5 = mt5
        login = login or os.environ.get("MT5_LOGIN") or os.environ.get("login")
        password = password or os.environ.get("MT5_PASSWORD") or os.environ.get("password")
        server = server or os.environ.get("MT5_SERVER") or os.environ.get("server")
        path = path or os.environ.get("MT5_PATH")
        kwargs = {}
        if path:
            kwargs["path"] = path
        if login and password and server:
            kwargs.update(login=int(login), password=password, server=server)
        if not mt5.initialize(**kwargs):
            raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
        self.symbol = symbol or self.detect_gold_symbol()
        if not mt5.symbol_select(self.symbol, True):
            raise RuntimeError(f"Cannot select symbol {self.symbol}: {mt5.last_error()}")
        self._offset_h: int | None = None

    # ---- discovery
    def detect_gold_symbol(self) -> str:
        mt5 = self.mt5
        for name in GOLD_CANDIDATES:
            if mt5.symbol_info(name) is not None:
                return name
        found = [s.name for s in (mt5.symbols_get("*XAU*") or []) if "USD" in s.name.upper()]
        if not found:
            raise RuntimeError("No gold symbol found (looked for XAUUSD*, GOLD).")
        return sorted(found, key=len)[0]

    def server_offset_hours(self) -> int:
        """Broker server time minus UTC, from the last tick (rounded to the hour)."""
        if self._offset_h is None:
            tick = self.mt5.symbol_info_tick(self.symbol)
            if tick is None or tick.time == 0:
                self._offset_h = 0
            else:
                self._offset_h = int(round((tick.time - time.time()) / 3600.0))
                if abs(time.time() - (tick.time - self._offset_h * 3600)) > 3 * 86400:
                    self._offset_h = int(os.environ.get("MT5_SERVER_UTC_OFFSET", "2"))  # market closed: fallback
        return self._offset_h

    # ---- state
    def account(self) -> Account:
        a = self.mt5.account_info()
        if a is None:
            raise RuntimeError(f"account_info failed: {self.mt5.last_error()}")
        return Account(login=a.login, server=a.server, currency=a.currency, balance=a.balance, equity=a.equity,
                       leverage=a.leverage, is_demo=(a.trade_mode == self.mt5.ACCOUNT_TRADE_MODE_DEMO),
                       trade_allowed=bool(a.trade_allowed))

    def spec(self) -> SymbolSpec:
        s = self.mt5.symbol_info(self.symbol)
        return SymbolSpec(name=s.name, point=s.point, digits=s.digits, volume_min=s.volume_min, volume_max=s.volume_max,
                          volume_step=s.volume_step, stops_level_points=s.trade_stops_level, contract_size=s.trade_contract_size)

    def tick(self) -> tuple[float, float, pd.Timestamp]:
        t = self.mt5.symbol_info_tick(self.symbol)
        ts = pd.Timestamp(t.time - self.server_offset_hours() * 3600, unit="s")
        return float(t.bid), float(t.ask), ts

    def now_utc(self) -> pd.Timestamp:
        return pd.Timestamp(datetime.now(timezone.utc).replace(tzinfo=None))

    def rates_m1(self, start_utc: pd.Timestamp, end_utc: pd.Timestamp | None = None) -> pd.DataFrame:
        """M1 bars (UTC index, spread in price units). Fetched in 30-day chunks."""
        mt5, off = self.mt5, self.server_offset_hours()
        end_utc = end_utc or self.now_utc()
        chunks, cur = [], start_utc
        point = self.spec().point
        while cur < end_utc:
            nxt = min(cur + pd.Timedelta(days=30), end_utc)
            a = (cur + pd.Timedelta(hours=off)).to_pydatetime().replace(tzinfo=timezone.utc)
            b = (nxt + pd.Timedelta(hours=off)).to_pydatetime().replace(tzinfo=timezone.utc)
            r = mt5.copy_rates_range(self.symbol, mt5.TIMEFRAME_M1, a, b)
            if r is not None and len(r):
                chunks.append(pd.DataFrame(r))
            cur = nxt
        if not chunks:
            return pd.DataFrame(columns=["open", "high", "low", "close", "spread", "tick_volume"])
        df = pd.concat(chunks).drop_duplicates("time")
        df.index = pd.to_datetime(df["time"], unit="s") - pd.Timedelta(hours=off)
        df["spread"] = df["spread"].astype(float) * point
        out = df[["open", "high", "low", "close", "spread", "tick_volume"]].astype(float).sort_index()
        out.attrs["point"] = point
        return out

    def positions(self) -> list[Position]:
        off = self.server_offset_hours()
        res = []
        for p in self.mt5.positions_get(symbol=self.symbol) or []:
            res.append(Position(ticket=p.ticket, side=1 if p.type == self.mt5.POSITION_TYPE_BUY else -1, volume=p.volume,
                                price_open=p.price_open, sl=p.sl, tp=p.tp,
                                time_utc=pd.Timestamp(p.time - off * 3600, unit="s"), magic=p.magic, profit=p.profit,
                                comment=p.comment))
        return res

    def loss_per_lot(self, side: int, entry: float, stop: float) -> float:
        mt5 = self.mt5
        typ = mt5.ORDER_TYPE_BUY if side > 0 else mt5.ORDER_TYPE_SELL
        p = mt5.order_calc_profit(typ, self.symbol, 1.0, entry, stop)
        if p is None:
            raise RuntimeError(f"order_calc_profit failed: {mt5.last_error()}")
        return abs(float(p))

    def _filling(self) -> int:
        mt5 = self.mt5
        fm = mt5.symbol_info(self.symbol).filling_mode
        if fm & 1:
            return mt5.ORDER_FILLING_FOK
        if fm & 2:
            return mt5.ORDER_FILLING_IOC
        return mt5.ORDER_FILLING_RETURN

    def _send(self, req: dict) -> OrderResult:
        r = self.mt5.order_send(req)
        if r is None:
            return OrderResult(False, -1, message=str(self.mt5.last_error()))
        ok = r.retcode in (self.mt5.TRADE_RETCODE_DONE, self.mt5.TRADE_RETCODE_PLACED)
        return OrderResult(ok, r.retcode, ticket=getattr(r, "order", 0), price=getattr(r, "price", 0.0),
                           volume=getattr(r, "volume", 0.0), message=getattr(r, "comment", ""))

    def market_order(self, side: int, volume: float, sl: float, tp: float, magic: int, comment: str) -> OrderResult:
        mt5 = self.mt5
        bid, ask, _ = self.tick()
        req = {"action": mt5.TRADE_ACTION_DEAL, "symbol": self.symbol, "volume": volume,
               "type": mt5.ORDER_TYPE_BUY if side > 0 else mt5.ORDER_TYPE_SELL, "price": ask if side > 0 else bid,
               "sl": sl, "tp": tp or 0.0, "deviation": 30, "magic": magic, "comment": comment[:31],
               "type_time": mt5.ORDER_TIME_GTC, "type_filling": self._filling()}
        return self._send(req)

    def modify_sl(self, pos: Position, sl: float) -> OrderResult:
        mt5 = self.mt5
        return self._send({"action": mt5.TRADE_ACTION_SLTP, "position": pos.ticket, "symbol": self.symbol,
                           "sl": sl, "tp": pos.tp})

    def close(self, pos: Position, comment: str = "close") -> OrderResult:
        mt5 = self.mt5
        bid, ask, _ = self.tick()
        req = {"action": mt5.TRADE_ACTION_DEAL, "symbol": self.symbol, "volume": pos.volume, "position": pos.ticket,
               "type": mt5.ORDER_TYPE_SELL if pos.side > 0 else mt5.ORDER_TYPE_BUY, "price": bid if pos.side > 0 else ask,
               "deviation": 30, "magic": pos.magic, "comment": comment[:31], "type_time": mt5.ORDER_TIME_GTC,
               "type_filling": self._filling()}
        return self._send(req)

    def shutdown(self):
        self.mt5.shutdown()


# --------------------------------------------------------------------------- Replay
@dataclass
class _ReplayPos:
    pos: Position
    closed: bool = False
    exit_price: float = 0.0
    exit_time: pd.Timestamp | None = None
    reason: str = ""


@dataclass
class ReplayBroker:
    """Historical replay with the broker interface. Fills market orders at the
    current bar open (+spread for buys), stops/targets on bar extremes."""

    m1: pd.DataFrame
    balance: float = 10_000.0
    contract_size: float = 100.0
    is_demo: bool = True
    slip: float = 0.10
    symbol: str = "XAUUSD"
    i: int = 0
    _book: list = field(default_factory=list)
    _next_ticket: int = 1

    def __post_init__(self):
        self.o = self.m1["open"].to_numpy()
        self.h = self.m1["high"].to_numpy()
        self.l = self.m1["low"].to_numpy()
        self.c = self.m1["close"].to_numpy()
        self.s = self.m1["spread"].to_numpy()

    # clock: the runner sees bars < i (closed) and trades at bar i's open
    def seek(self, ts: pd.Timestamp):
        self.i = int(self.m1.index.searchsorted(ts))

    def step(self) -> bool:
        """Advance one minute, processing broker-side stops/targets on bar i."""
        if self.i >= len(self.o):
            return False
        for rp in self._book:
            if rp.closed:
                continue
            p, i = rp.pos, self.i
            if p.side > 0:
                if p.sl and self.l[i] <= p.sl:
                    self._fill_close(rp, min(self.o[i], p.sl) - self.slip, "sl")
                elif p.tp and self.h[i] >= p.tp:
                    self._fill_close(rp, max(self.o[i], p.tp), "tp")
            else:
                if p.sl and self.h[i] + self.s[i] >= p.sl:
                    self._fill_close(rp, max(self.o[i] + self.s[i], p.sl) + self.slip, "sl")
                elif p.tp and self.l[i] + self.s[i] <= p.tp:
                    self._fill_close(rp, min(self.o[i] + self.s[i], p.tp), "tp")
        self.i += 1
        return self.i < len(self.o)

    def _fill_close(self, rp: _ReplayPos, px: float, reason: str):
        rp.closed, rp.exit_price, rp.exit_time, rp.reason = True, px, self.m1.index[min(self.i, len(self.o) - 1)], reason
        self.balance += (px - rp.pos.price_open) * rp.pos.side * rp.pos.volume * self.contract_size

    def now_utc(self) -> pd.Timestamp:
        return self.m1.index[min(self.i, len(self.o) - 1)]

    def account(self) -> Account:
        eq = self.balance + sum(self._float(rp) for rp in self._book if not rp.closed)
        return Account(login=1, server="Replay", currency="USD", balance=self.balance, equity=eq, leverage=500,
                       is_demo=self.is_demo, trade_allowed=True)

    def spec(self) -> SymbolSpec:
        return SymbolSpec(self.symbol, 0.01, 2, 0.01, 100.0, 0.01, 0, self.contract_size)

    def tick(self):
        i = min(self.i, len(self.o) - 1)
        return float(self.o[i]), float(self.o[i] + self.s[i]), self.m1.index[i]

    def rates_m1(self, start_utc, end_utc=None) -> pd.DataFrame:
        lo = self.m1.index.searchsorted(start_utc)
        return self.m1.iloc[lo:self.i]

    def positions(self) -> list[Position]:
        out = []
        for rp in self._book:
            if not rp.closed:
                rp.pos.profit = self._float(rp)
                out.append(rp.pos)
        return out

    def _float(self, rp: _ReplayPos) -> float:
        bid, ask, _ = self.tick()
        px = bid if rp.pos.side > 0 else ask
        return (px - rp.pos.price_open) * rp.pos.side * rp.pos.volume * self.contract_size

    def loss_per_lot(self, side: int, entry: float, stop: float) -> float:
        return abs(entry - stop) * self.contract_size

    def market_order(self, side, volume, sl, tp, magic, comment) -> OrderResult:
        bid, ask, ts = self.tick()
        px = (ask + self.slip) if side > 0 else (bid - self.slip)
        pos = Position(self._next_ticket, side, volume, px, sl, tp or 0.0, ts, magic, 0.0, comment)
        self._book.append(_ReplayPos(pos))
        self._next_ticket += 1
        return OrderResult(True, 10009, pos.ticket, px, volume)

    def modify_sl(self, pos: Position, sl: float) -> OrderResult:
        pos.sl = sl
        return OrderResult(True, 10009, pos.ticket)

    def close(self, pos: Position, comment: str = "close") -> OrderResult:
        bid, ask, _ = self.tick()
        px = (bid - self.slip) if pos.side > 0 else (ask + self.slip)
        for rp in self._book:
            if rp.pos.ticket == pos.ticket and not rp.closed:
                self._fill_close(rp, px, comment)
        return OrderResult(True, 10009, pos.ticket, px, pos.volume)

    def closed_trades(self) -> pd.DataFrame:
        rows = [{"ticket": rp.pos.ticket, "magic": rp.pos.magic, "side": rp.pos.side, "entry_time": rp.pos.time_utc,
                 "exit_time": rp.exit_time, "entry": rp.pos.price_open, "exit": rp.exit_price, "reason": rp.reason,
                 "volume": rp.pos.volume} for rp in self._book if rp.closed]
        return pd.DataFrame(rows)

    def shutdown(self):
        pass
