## WealthAgent — وكيل تداول الذهب المحلي

**تنزيل:**
- **ويندوز 10/11 (x64):** `WealthAgent-…-win-x64-setup.exe` ← شغّله واتبع المعالج (تثبيت للمستخدم الحالي، لا يحتاج صلاحيات مدير).
  النسخة المحمولة بدون تثبيت: `WealthAgent-win32-x64.zip`.
- **لينكس (Ubuntu 22.04+ / Debian 12+, x64):** `WealthAgent-…-linux-amd64.deb`
  ```bash
  sudo apt install ./WealthAgent-*-linux-amd64.deb
  ```

**ما بداخله:** لوحة تداول، 7 وكلاء (منهم Jinai للذهب وQuant Coach)، دعم النماذج المحلية (Ollama / LM Studio) والسحابية بمفاتيحك، إدارة MCP، والدليل المدرّب للذهب (walk-forward +0.197R، holdout 2025→ +0.471R).

**ملاحظات مهمة:**
- المثبّت غير موقّع رقمياً، لذلك قد يُظهر ويندوز تحذير SmartScreen ← «More info» ثم «Run anyway».
- خادم MT5 MCP ومختبر WealthLab يعملان بـ Python على جهاز ويندوز بجانب MetaTrader 5 (`pip install metatrader-mcp-server` و `pip install ./trading-lab`) — راجع `trading-lab/README.md`.
- ابدأ دائماً على حساب **تجريبي**. الأرقام نتائج بحثية وليست وعداً بالربح.

---

**English.** Windows x64 NSIS installer (unsigned — SmartScreen will warn), portable Windows zip, and a Debian/Ubuntu amd64 package. Built from source by GitHub Actions; checksums in `SHA256SUMS.txt`.
