## WealthAgent 3.0 — ربط حقيقي مع MetaTrader 5

### إصلاح «لا يتصل بـ MT5»
- **السبب:** لوحة التحكم كانت تبحث عن أسماء أدوات خادم آخر (`get_account_info` …) بدلاً من أدوات `mt5_*`، وكانت تشغّل MCP داخل جلسة وكيل تحتاج نموذج ذكاء اصطناعي، ثم تنتقل بصمت إلى المحاكاة.
- **الآن:** رابط MT5 مباشر داخل التطبيق يشغّل خادمك `metatrader5-local-mcp` بالأمر
  `uv --directory "<مجلد المشروع>" run --locked mt5-mcp` ويستدعي `mt5_status / mt5_quote / mt5_bars / mt5_positions / mt5_orders / mt5_history` مباشرة، بدون أي نموذج.
- **رسائل الخطأ الحقيقية:** خطأ `uv`، وآخر أسطر سجل الخادم (Traceback)، ورسالة `mt5_status`، ورسائل التحقق من الأدوات، بدلاً من «Internal error».
- إعداد كامل لمتغيرات الخادم: `MT5_TRADE_MODE`، `MT5_LOGIN`، `MT5_SERVER`، `MT5_PASSWORD` (مشفّر)، `MT5_USE_ACTIVE_ACCOUNT`، `MT5_TERMINAL_PATH`، `MT5_TIMEOUT_MS`، `MT5_MARKET_TIME_OFFSET_MINUTES`، `MT5_ENV_FILE`.
- زر **اختبار الاتصال**: يفحص المجلد و`uv.lock` و`uv` والمصافحة والأدوات و`mt5_status` خطوة بخطوة.
- يبحث عن `uv.exe` تلقائياً (PATH، `.local\bin`، WinGet، Scoop) ويستخدم النسخة المضمّنة في التطبيق كبديل.
- تسجيل الإضافة `metatrader5` للوكلاء بنفس الأمر (stdio، المهلة 120)، مع إدراج المتغيرات المحفوظة فقط في `env_keys`.

### حذف البيانات الوهمية
- حذف المحاكي والحساب الورقي والنماذج التجريبية. عند انقطاع MT5 تعرض اللوحة «غير متصل» مع الخطأ الحقيقي وزر إعادة المحاولة.
- وضع «Simulation» في التفويض أصبح **Dry-run**: الأمر يُفحص لدى الوسيط فقط (`mt5_trade_check`) ويُسجَّل في اليومية.

### الجديد
- **تنفيذ حقيقي من تذكرة الأوامر:** `mt5_trade_check` ← نافذة تأكيد ← `mt5_trade_execute` مع `expected_login` و`expected_server` و`request_id` فريد ← `mt5_trade_status` عند `unknown/submitting`. أوامر سوق ومعلّقة (Limit/Stop).
- **إدارة الصفقات:** إغلاق صفقة وتعديل SL/TP مباشرة، وإلغاء الأوامر المعلّقة، كلها بنفس مسار الفحص والتأكيد.
- **السجل الحقيقي** للصفقات المغلقة من `mt5_history` (يوم / 7 / 30 / 90 يوماً).
- **شريط المؤشرات** من `mt5_analyze` تحت الرسم البياني.
- **حجم اللوت من الوسيط** عبر `mt5_size_position`.
- **صفحة MT5 Console:** كل أدوات الخادم، تشغيل أي أداة بوسائط JSON، وتأكيد إلزامي لأدوات التنفيذ.
- كل أمر يُسجَّل في اليومية مع `request_id` ونتيجة الوسيط.

**تنزيل:**
- **ويندوز 10/11 (x64):** `WealthAgent-…-win-x64-setup.exe`، أو النسخة المحمولة `WealthAgent-win32-x64.zip`.
- **لينكس (x64):** `WealthAgent-…-linux-amd64.deb` ← `sudo apt install ./WealthAgent-*-linux-amd64.deb`

**ابدأ:** افتح **MT5 Console ← Connection**، اختر مجلد مشروع `metatrader5-local-mcp`، ثم «Test connection» ثم «Save & connect».

**ملاحظات:** المثبّت غير موقّع (SmartScreen ← More info ← Run anyway). ابدأ دائماً على حساب **تجريبي**.

---

**English.** WealthAgent 3.0 replaces the MT5 bridge with a direct MCP link in the desktop app that runs `metatrader5-local-mcp` (`uv --directory <project> run --locked mt5-mcp`), calls the `mt5_*` tools without any AI model, and shows the server's real errors. All simulated data is gone. New: real order execution (check → confirm → execute with expected login/server and a unique request_id → status polling), position close/modify, pending-order cancel, real trade history, mt5_analyze indicators, broker-side position sizing, and an MT5 Console for every server tool.
