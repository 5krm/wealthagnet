# WealthLab — training lab for the Jinai gold agent

WealthLab turns the Jinai playbook (the PDF's strategy cards and Akram's law) into deterministic
rules. It trains them honestly on years of one-minute gold data and serves the result to the
WealthAgent agents through an MCP server. It also ships a guarded runner that forward-tests the
playbook on an MT5 **demo** account.

> A language model cannot learn to trade by being told to try harder. What can be trained is its
> rulebook: which setups, which exits and which filters actually make money after spread and
> slippage on unseen data. WealthLab does that work, and the agent gets the evidence as a skill
> plus tools.

## What the training found (bundled playbook)

Source: 3.28 M one-minute XAUUSD bars (Exness feed, 2017-04 → 2026-08), real per-bar spread
plus $0.10 slippage per market fill. 4,224 rule variants were tested. Each year was traded with
rules chosen only from earlier years. Full details: [`reports/xauusd-exness-m1/training_report.md`](reports/xauusd-exness-m1/training_report.md).

| | Expectancy | Trades | Notes |
|---|---|---|---|
| Untrained textbook M15 cards | **−0.098R** | 4,949 | Costs eat 10–25 % of a tight stop |
| Walk-forward, unseen years (with regime gate) | **+0.197R** | 1,414 | PF 1.41, max DD −39R, t = 4.8; 2021–23 slightly negative |
| Frozen holdout 2025-01 → 2026-08 | **+0.471R** | 429 | PF 2.05 |
| Production playbook with double costs | +0.153R | — | Survives a 2× spread and slippage stress |
| *Previous playbook (phase 2), walk-forward* | *+0.146R* | *1,608* | *PF 1.31, max DD −64R; holdout +0.371R* |

Lessons the agent now carries:
- **Timeframe:** M15 variants averaged −0.056R, H1 +0.018R, H4 +0.073R.
- **Exits:** the tight 10 % Akram guard cuts trend winners (−0.004R vs +0.04R for a wide guard or none). Each strategy therefore declares its own exit variant.
- **Regime:** trade with the daily regime. Long-only strategies stand aside when the previous daily close is below its 200-day EMA.
- **Risk:** at 0.5 % per trade the median yearly max drawdown is about 6 %. At 2 % there is a 23 % chance of a 30 % drawdown.
- **Adaptation:** strategies are ranked on all past years *plus* half the t-stat of the last three years, so the playbook drifts toward what still works.

### Research log, round 2 (kept only what beat the playbook walk-forward)

| Idea | Walk-forward verdict |
|---|---|
| NR4/NR7 volatility squeeze on H4 | **Kept.** +0.11 to +0.13R, positive in 7–8 of 9 years; it lowered the portfolio drawdown |
| Recent-strength blend in the selection score | **Kept.** It helped at every k from 4 to 6 |
| ATR chandelier trail (2–3 ATR) instead of fixed targets | Rejected. It was worse on H1 breakouts and H4 pullbacks, about equal on H4 breakouts. It remains available in the engine and the live runner |
| Daily (D1) breakouts and pullbacks | Rejected: +0.04 to +0.07R and too few trades |
| Asian-session drift (time-of-day longs) | Rejected: about 0R or worse at every hour and hold time |
| Squeeze on H1 | Rejected (weak) |
| Gradient-boosted trade filter (meta-labelling on context) | Rejected. The trades it skipped still earned +0.22R, so it only cut the total R |
| Larger grid with all of the above | Rejected: +0.093R walk-forward. More candidates meant more overfitting |

**Caveats.**
- The data is one broker's feed, and the period is mostly a gold bull market.
- The regime gate, the k=5 family selection, the recent-strength blend and the squeeze card were adopted after looking at walk-forward results, which is mild meta-overfitting. The blend weight (0.5) was fixed before testing; 1.0 looked better and was deliberately not chosen.
- Most of the profit came from 2024–2025.

Re-validate on your broker and forward-test on demo before trusting anything.

## Layout

```
wealthlab/
  data.py        MT5 CSV / parquet loaders, resampling (UTC, bid bars, spread in price units)
  features.py    ATR, EMA, ADX, DST-aware London/NY sessions, NFP / calendar blackout
  strategies.py  Cards: breakout, pullback, sweep, asia_bo, squeeze, drift (causal, look-ahead tested)
  engine.py      1-minute fill model (ask/bid, gaps, slippage) + Akram exits + ATR trail, numba-accelerated
  train.py       Grid → walk-forward → holdout → regime gate → cost stress → report + playbook + skill
  playbook.py    Load playbook, scan live bars with exactly the tested code
  broker.py      Mt5Broker (MetaTrader5 package) and ReplayBroker (historical, same interface)
  live.py        Guarded demo runner + journal review
  mcp_server.py  MCP tools for the agents (no order tools)
  skill.py       Renders the playbook as the `gold-validated-playbook` skill
reports/xauusd-exness-m1/   training report, playbook.json, leaderboard, walk-forward trades
wealthlab/bundled/          the playbook the package ships with (`wealthlab publish`)
tests/                      fill model, Akram guard, look-ahead, runner safety
```

## Train and validate your Headway demo account (Windows)

1. **MetaTrader 5.** Install Headway's MT5 and log in to the demo account (server `Headway-Demo`).
   Open an XAUUSD chart once so history downloads. Turn on **Algo Trading** (toolbar button).
   Your login was visible in a screenshot, so change the demo password in the Headway cabinet if you
   share screenshots again. Never put it in a file in this repo.
2. **Tools.** Install uv: `powershell -c "irm https://astral.sh/uv/install.ps1 | iex"` (and git).
3. **Get the lab:**
   ```powershell
   git clone https://github.com/5krm/wealthagnet
   cd wealthagnet\trading-lab
   uv sync
   ```
4. **Connect.** With MT5 open and logged in, no credentials are needed: the package attaches to the
   running terminal. To log in from the command line instead, set them for this window only:
   ```powershell
   $env:MT5_LOGIN="<login>"; $env:MT5_SERVER="Headway-Demo"; $env:MT5_PASSWORD=Read-Host "MT5 password"
   ```
5. **Download Headway's own gold history** (spreads included):
   ```powershell
   uv run wealthlab fetch --days 1500
   ```
6. **Validate the trained playbook on Headway's feed** (works with 1+ year of data):
   ```powershell
   uv run wealthlab validate --data $HOME\.wealthlab\data\Headway-Demo_XAUUSD_m1.parquet
   ```
   If Headway serves 4+ years of M1, retrain on it, then make it the active playbook:
   ```powershell
   uv run wealthlab train --data $HOME\.wealthlab\data\Headway-Demo_XAUUSD_m1.parquet --out reports\headway
   uv run wealthlab publish reports\headway --skill-out ..\crates\goose\src\skills\builtins\gold_validated_playbook.md
   ```
7. **Forward-test on the demo.** Run a dry run first (decisions are logged, no orders are sent), then the real demo run:
   ```powershell
   uv run wealthlab demo --dry-run
   uv run wealthlab demo --risk 0.5 --max-lot 0.01
   ```
   Guards:
   - Refuses non-demo accounts.
   - One position per strategy, 0.5 % risk per trade, ≤ 2.5 % open risk, 2 % daily loss stop.
   - Spread cap, NFP blackout, Friday flat.
   - Akram guard, break-even and time stops managed every few seconds.
   - Only its own magic numbers are touched (770100+); manual trades are left alone.

   Create the file `%USERPROFILE%\.wealthlab\runs\demo\STOP` to stop new entries («أوقف»). Ctrl+C exits.
8. **Review:** `uv run wealthlab review` compares realised R per strategy with the tested
   expectancy. Judge only after 50+ trades. The *Quant Coach* agent does this from the app.

Cent accounts: sizing uses MT5's `order_calc_profit`, so risk is computed in the account currency
(USC) automatically. If the broker's minimum volume is larger than the risk budget, the trade is
skipped and logged.

## Use it from WealthAgent

In the app, open **Dashboard → MT5 connection → WealthLab → Install**. Use either the git source
(default) or the local folder path of `trading-lab`. Every built-in agent has *Lab* attached and
loads the `gold-validated-playbook` skill. Jinai only executes signals that `scan_gold_setups`
marks actionable.

MCP tools:

| Tool | What it does |
|---|---|
| `playbook_overview` | Lists the playbook's strategies and their tested statistics. |
| `scan_gold_setups` | Shows current signals and market context, from MT5 or a data file. |
| `position_size` | Calculates lots from the risk budget. |
| `mt5_loss_per_lot` | Gives the broker-exact loss per lot. |
| `akram_guard` | Returns the hold/close decision. |
| `backtest_rule` | Tests any rule variant. |
| `training_report` | Returns the training report. |
| `review_journal` | Summarises the demo runner's journal. |

## Develop

```bash
pip install -e ".[dev]"
pytest -q
python -m wealthlab train --data data/xauusd_m1_exness.parquet --out reports/xauusd-exness-m1
python -m wealthlab replay --data data/xauusd_m1_exness.parquet --start 2026-06-01 --end 2026-06-15 --uncapped
```

The training data (90 MB) is not committed. It comes from the public dataset
[sherwynjoel/xauusd-historical-data](https://github.com/sherwynjoel/xauusd-historical-data)
(`xauusd_m1_full.parquet`): put it in `data/`, or use `wealthlab fetch` for your own broker.
