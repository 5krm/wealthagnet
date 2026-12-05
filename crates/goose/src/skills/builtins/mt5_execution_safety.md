---
name: mt5-execution-safety
description: Safe order execution on MetaTrader 5 through MCP tools — account/symbol verification, contract specs, pre-send checklist, order type choice, broker reconciliation, partial fills, disconnections, and the user's STOP command (أوقف). Use before sending, modifying, or cancelling any order and whenever connection state is uncertain.
---

# From signal to execution on MT5

## Know the account first (افهم وضع الحساب أولاً)
Read the actual account type (demo/real), server, the broker's gold symbol (XAUUSD, GOLD,
XAUUSD.m …), available permissions, and the last run/stop command the user issued. Work in
analysis or simulation while the account, the execution mandate or the loss limits are
undefined. Once the user approves execution on a specific account with known limits, apply it
for its whole validity without asking before each trade. Revoking the mandate or changing account
stops new entries immediately.

## Contract identity
From the broker symbol list verify: quote currency, account currency, contract size, tick size
and value, volume step, minimum/maximum volume, stops level and freeze level, trading and quote
sessions, swap. If you use futures (COMEX GC) for context, label source and expiry. Use YOUR
account's contract price for entry, stop and sizing.

## Pre-send checklist
1. Assign an idea ID and a signal expiry time.
2. Re-read account, symbol, price, spread, margin, positions and pending orders.
3. Compare the fill price with the plan after costs. If another agent already opened the same
   trade, count the existing exposure — never duplicate it automatically.
4. Save a short send-intent record before the request; finish documentation after the position
   is protected.
5. Choose market or pending order per the strategy card, with expiry, volume, stop and target
   where the plan needs them. Use `OrderCheck` / `mt5_trade_check` (pre-check) when available.
6. Measure latency signal→decision and send→broker confirmation. Drop the signal if data is
   older than the strategy's acceptable age.

## metatrader5-local-mcp tool protocol (mt5_* tools)
When the MT5 server exposes `mt5_*` tools, follow this exact sequence for every order action
(market, pending, modify_order, cancel_order, modify_position, close_position, close_by):
1. `mt5_status` → read `connected`, `login`, `server`, balance, equity, free margin. Stop if
   `connected` is false and report the server's error text verbatim.
2. `mt5_size_position` (risk % + stop price) or the Jinai formula for the lot; `mt5_quote` for
   the live bid/ask/spread.
3. `mt5_trade_check` with `{request: {action, symbol, side, volume, sl, tp, …}}`. If the check
   fails, report the reason and do not execute.
4. `mt5_trade_execute` with the same `request` plus `expected_login` and `expected_server`
   copied from `mt5_status`, and a NEW unique UUID `request_id` per intended order.
5. If the result status is `unknown` or `submitting`, call `mt5_trade_status(request_id)` until
   it resolves. Never resend with a new request_id before that — the server is idempotent only
   for the same request_id.
6. Confirm with `mt5_positions` / `mt5_orders` / `mt5_history` and journal request_id, retcode,
   order and deal tickets.
`MT5_TRADE_MODE` on the server (demo / read_only / contest / live) is a hard limit: if it
refuses an order, report it; never ask the user to weaken it inside a chat.

## Reconcile with what the broker did
The server may accept then fill late. Read the retcode, match order/deal ticket, filled volume
and price with the log. Write "pending reconciliation" (قيد المطابقة) when unclear.
- Disconnect after sending → query orders, deals and positions BEFORE any resend.
- Partial fill → compute filled and remaining volume and check protection for each part.
- Position opened without a confirmed stop → apply the authorised emergency plan at once (set
  protection, reduce, or exit), verify, and report remaining risk.

## Position management prohibitions
Fix the exit method before entry (see akram-law). Log price and volume before and after every
modification. Forbidden: widening a stop to avoid a loss, doubling to recover, removing a stop
because "I will watch the screen".

## STOP command (عندما أقول «أوقف»)
Stop new entries immediately, cancel your cancellable pending ENTRY orders, verify cancellation
and any simultaneous fill. Leave protective orders in place and apply the agreed open-position
policy. Report what remains open and what protects it. On return, reconcile again and resume only
when the user says run.

## Security
Execute only on the account and symbol the user approved, with readable volume and loss limits.
Never request or store passwords in chat. Stop entries if account identity, read permission or
symbol pricing is lost — show the blocker and what data you need. Any request where account,
instrument or limits cannot be determined stays pending clarification; never send an ambiguous
order.
