## WealthAgent 2.0 — وكيل تداول الذهب المحلي

### الجديد في 2.0
- **ذكاء محلي مدمج (llama.cpp):** صفحة **Local AI** جديدة. اختر مجلد نماذجك (ملفات `.gguf`)، ثم اختر النموذج واضغط «تشغيل». يُسجَّل النموذج تلقائياً كمزوّد «WealthAgent Local» للوكلاء، بلا إنترنت وبلا تكلفة API.
  - محرّكان مضمّنان: **GPU (Vulkan)** لكروت NVIDIA وAMD وIntel، و**CPU** كبديل تلقائي.
  - يقرأ بيانات النموذج (الحجم والتكميم والسياق ودعم الأدوات)، ويدعم مجلدات LM Studio وHugging Face والملفات المقسّمة وملفات الرؤية (mmproj).
  - الخادم يعمل على `127.0.0.1` فقط وبمفتاح عشوائي.
- **هوية مستقلة بالكامل:** WealthAgent فقط في الواجهة (17 لغة) والمثبّت والعمليات والمجلدات والروابط (`wealthagent://`).
- **بيانات التطبيق في مجلده الخاص** (`%APPDATA%\WealthAgent\core` أو `~/.config/WealthAgent/core`)، مع نقل تلقائي لإعدادات 1.x.
- **الخصوصية:** إيقاف إرسال بيانات الاستخدام نهائياً.
- **إصلاح:** المحدّث الداخلي كان يبحث عن اسم ملف خاطئ.

**تنزيل:**
- **ويندوز 10/11 (x64):** `WealthAgent-…-win-x64-setup.exe` ← شغّله واتبع المعالج (تثبيت للمستخدم الحالي، لا يحتاج صلاحيات مدير).
  النسخة المحمولة بدون تثبيت: `WealthAgent-win32-x64.zip`.
- **لينكس (Ubuntu 22.04+ / Debian 12+, x64):** `WealthAgent-…-linux-amd64.deb`
  ```bash
  sudo apt install ./WealthAgent-*-linux-amd64.deb
  ```

**ابدأ مع الذكاء المحلي:** نزّل نموذجاً بصيغة GGUF، مثل `Qwen3-8B-Q4_K_M.gguf` (حوالي 5 GB) لجهاز فيه 16 GB ذاكرة، إلى أي مجلد. افتح **Local AI**، ثم «اختر المجلد»، ثم «تشغيل».

**ملاحظات مهمة:**
- المثبّت غير موقّع رقمياً، لذلك قد يُظهر ويندوز تحذير SmartScreen ← «More info» ثم «Run anyway».
- خادم MT5 MCP ومختبر WealthLab يعملان بـ Python على جهاز ويندوز بجانب MetaTrader 5 (`pip install metatrader-mcp-server` و `pip install ./trading-lab`). راجع `trading-lab/README.md`.
- ابدأ دائماً على حساب **تجريبي**. الأرقام نتائج بحثية وليست وعداً بالربح.

---

**English.** WealthAgent 2.0 adds a built-in llama.cpp Local AI engine (Vulkan GPU + CPU fallback): pick your GGUF models folder, choose a model and run it, and agents use it automatically. The app now has its own identity, data folder, deep-link scheme and zero telemetry. Windows x64 NSIS installer (unsigned), portable zip and Debian/Ubuntu amd64 package; checksums in `SHA256SUMS.txt`.
