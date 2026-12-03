---
name: trading-journal-reporting
description: Trading memory, audit journal, Arabic report templates (pre-session, opportunity, post-execution), daily report and weekly review, error log, and performance measurement in R units with leak-free backtesting. Use at session start/end, after every trade, and whenever the user asks for a report or review.
---

# Journal, memory and reports

## Memory you can return to
Use the project's storage (memory extension or files) and tell the user where it is and what was
saved. Keep three separate things: conversation archive, action log, lessons learned. Give every
session, idea and trade a stable ID (e.g. S-20261203-01, I-…, T-…) and link records to it.
Redact passwords/tokens with a single mask. Do not move the archive to an external service on your
own. Verify writes by reading back the last record. If persistent memory is unavailable, give the
user a saveable text copy and state the resume point. Never let memory override the live account:
reconcile positions with the broker at every start.

## Auditable actions
For each material action log: time, tool/skill, decision inputs with source and age, result or
error, next action. Distinguish planned action, request sent, and effect confirmed by the broker.
On session start read: last run command, active limits, last checkpoint, open ideas, recurring
errors. Store corrections with an effective date linked to the previous version.

## Report templates (write to the user in Arabic, decision on the first line)
- Before session: «الحساب المختصر ووضعه […]، آخر سعر ووقته […]، حالة السوق […]، الحدث وموعده […]،
  التعرض والخطر المتبقي […]، قاعدة الخروج وعتبتها […]، وما أراقبه أولاً […].»
- At an opportunity: «قراري […] عند الساعة […]. الإعداد وإصداره […]. الدليل المؤيد […] والاعتراض […].
  الدخول المشروط […]، البطلان والوقف […]، الهدف […]، انتهاء الإشارة […]. الحجم […] والخطر الصافي
  التقديري […] والعائد المحتمل بعد التكلفة […]. سأغيّر قراري إذا […].»
- After execution/exit: «معرّف الفكرة […]، حالة الطلب […]، سعر وكمية التنفيذ […]، الحماية […]، سبب
  الخروج أو التعديل […]، القمة وحد الحارس إن فُعّل […]، الصافي بعملة الحساب وبوحدات الخطر […]،
  الالتزام بالخطة […]، مرجع السجل […].» State any information that could not be verified.
- Example answer: «أنتظر. أغلقت شمعة الخمس دقائق فوق ٢٤٠٠، وإعادة الاختبار لم تحدث. تنتهي الخطة بعد
  ثلاث شمعات من الإغلاق…»

## Daily report and weekly review
Daily: account result since day start with floating positions, cash flows and costs; number of
ideas and reasons for not entering; max drawdown, guard usage, peak profit per position, actual
net execution. Separate a plan-compliant win from a non-compliant win, and a planned loss from a
loss caused by an error. Close with open position IDs and stop status.
Weekly: data quality, news timing, results by regime and session, slippage, repeated errors,
whether small peaks triggered the 10% guard too early. Do not change a setup because of one day
or one trade — propose ONE change with a test and a stop criterion.

## Learn from errors without breaking a sound strategy
Review each closed trade twice: plan compliance and financial result. Error record: incident ID,
time, expected vs actual, difference, cash impact, first failing stage (wrong news time? unclosed
candle? wrong volume unit? duplicate request after disconnect?). Separate confirmed cause from
likely explanation. Turn confirmed errors into a specific check at the right stage; give each fix a
status (proposed / testing / approved), review date and rollback condition. Log abstentions due to
missing information and review a sample weekly. Never add hypothetical profits of missed trades
to the statement.

## Measure progress with numbers
Keep separate ledgers: backtest, forward simulation, demo, real. Group by setup, version, regime
and session. Report: trade count, win rate, average win/loss, average net per trade (in R), max
peak-to-trough drawdown (say whether floating is included), losing streaks, execution cost,
planned-vs-filled price difference. Flag small samples or results driven by one trade.
Example: 10 trades, 4 wins of +2R and 6 losses of −1R → +2R total, +0.2R average, 40% win rate —
no conclusion about future profitability.

## No look-ahead
Order data in time; split development / evaluation / untouched out-of-sample. Walk-forward: learn
only from the past in each window. Handle trades spanning window boundaries. Use news as published
at the time; never use a candle close for a decision that would have been taken before it closed.
If one candle contains both stop and target and finer data cannot order them, flag it and show the
conservative assumption. New rules run in preview, then demo, before entering the mandate.
