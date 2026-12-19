# System Monitor — گزارش کار

**نسخه:** 1.1.0  
**تاریخ:** 2026-12-19  

---

## 1. نمای کلی

مانیتور سیستمِ لوکال و کراسپلتفرم (لینوکس / ویندوز) با داشبورد **Liquid Glass**.

- بهصورت کاملاً محلی اجرا میشود (`127.0.0.1`) و از طریق تب مرورگر باز نمیشود.
- نوتیفیکیشن دسکتاپ، هشدارها، رویداد دستگاهها و ربات Telegram/Bale دارد.
- نسخه قابل حمل (Portable) و بدون نصبکننده هم ساخته شده است.

---

## 2. معماری

| لایه | تکنولوژی |
|---|---|
| Backend | Node.js + Express + `systeminformation` v6 |
| Frontend | React 18 + Vite 6 + TypeScript |
| پنجره دسکتاپ | Electron 31 (با `app.asar`) + `launch-app.mjs` بهعنوان fallback با Chrome/Edge `--app` |
| ذخیرهسازی | `~/.config/system-monitor/settings.json` و `history.json` |

### APIها

`GET`: `/api/health`, `/api/settings`, `/api/stats`, `/api/history`, `/api/export`, `/api/alert-log`, `/api/diagnostics`

`POST`: `/api/settings`, `/api/autostart`, `/api/notify`, `/api/process/kill`, `/api/telegram/detect-chat`, `/api/telegram/test`, `/api/telegram/send`

---

## 3. امکانات برنامه

### آمار سیستم
- CPU: مصرف کل + per-core + load + فرکانس + دما
- Memory / Swap
- Disk usage + Disk I/O (خواندن/نوشتن)
- Network: RX/TX، IP، latency، Ping target قابل تنظیم، مجموع ترافیک نشست
- GPU: مدل، VRAM، دما، درایور و در صورت پشتیبانی utilization
- Battery: وضعیت، سلامت، توان و شارژ (در صورت موجود بودن سختافزار)
- Processes: جستجو، مرتبسازی، جزئیات، کپی PID/Command، پایان دادن با تأیید

### دستگاهها
- شناسایی USB / Removable / Storage
- نمایش اتصال و قطع دستگاهها بهصورت زنده (Toast + نوتیف + ربات)

### هشدار و اعلان
- آستانههای CPU / Memory / Disk / Temp / Battery قابل تنظیم
- لاگ هشدارها و ریکاوریها در تنظیمات
- نوتیفیکیشن دسکتاپ (درخواست مجوز + تست)
- پروفایل اعلان: بیصدا / عادی / فقط بحرانی
- تمام هشدارها، ریکاوریها و رویدادهای دستگاه به ربات Telegram/Bale هم ارسال میشوند (با dedupe و cooldown)

### ربات
- پشتیبانی Telegram و Bale
- وارد کردن توکن، تشخیص خودکار Chat ID، تست اتصال
- تنظیم ارسال startup / هشدارها / رویدادهای دستگاه / خلاصه

### ابزارها
- نمودار تاریخچه 5/30/60 دقیقهای
- Export JSON / CSV
- Import / Export / Reset تنظیمات
- Diagnostics / self-test
- Autostart در لینوکس و ویندوز
- چیدمان فشرده و ساعت 24 ساعته
- زبان فارسی و انگلیسی + تم Dark/Light/Auto

---

## 4. تغییرات این مرحله

1. تمام گزینههای پیشنهادی اضافه شدند: Compact layout، ساعت 24 ساعته، پروفایل اعلان، جزئیات پردازش، Ping target، Autostart ویندوز.
2. مسیر ارسال اعلانها به ربات یکپارچه شد: بکاند هشدارها/ریکاوری/دستگاهها را مستقیم میفرستد و frontend از `/api/notify` فقطبرای لاگ و پیامهای دستی استفاده میکند؛ نتیجه بدون ارسال تکراری است.
3. فیلدهای جدید تنظیمات (`compact`, `clock24`, `alertProfile`) در بکاند نرمالایز و در UI ذخیره میشوند.
4. Autostart ویندوز با فایل `.bat` در پوشه Startup پیاده شد.
6. نسخه پرتابل لینوکس و ویندوز از روی سورس اصلی ساخته و بستهبندی شد.

---

## 5. تستها

| تست | نتیجه |
|---|---|
| `npm run build` | ✅ موفق |
| `node --check server/index.js` | ✅ موفق |
| `/api/health`, `/api/stats`, `/api/settings` | ✅ پاسخ صحیح |
| CPU زنده (چند نمونه متوالی) | ✅ مقادیر متغیر، 4 core |
| `/api/export?format=json` | ✅ HTTP 200 |
| `/api/notify` + `/api/alert-log` | ✅ لاگ و dedupe عادی |
| `/api/diagnostics` | ✅ موفق |
| اجرای نسخه پرتابل لینوکس | ✅ Health/Stats/Settings کار میکند |
| بررسی محتوای `app.asar` | ✅ شامل `dist`, `server`, `electron` |

---

## 6. خروجیها و اجرا

### سورس اصلی
```bash
cd ~/system-monitor
npm run app
```

### نسخه پرتابل
- لینوکس: `release/linux-unpacked/system-monitor`
- آرشیو لینوکس: `release/System-Monitor-Portable-Linux-x64.tar.gz`
- ویندوز: `release/win-unpacked/System Monitor.exe`
- آرشیو ویندوز: `release/System-Monitor-Portable-Windows-x64.zip`

### ساخت مجدد
```bash
npm run pack:linux
npm run pack:win
```

---

## 7. محدودیتها و نکات

- GPU utilization روی این دستگاه `null` است (درایور/سیستم پشتیبانی نمیکند)؛ مدل، VRAM و دما قابل اعتمادند.
- برخی مقادیر باتری (مثل cycle count) بسته به سختافزار ممکن است موجود نباشد.
- ارسال واقعی به ربات نیاز به توکن معتبر + Chat ID و تست اتصال دارد؛ تنظیمات ذخیره شدهاند ولی ارسال زنده نیاز به تأیید کاربر دارد.
- نوتیفیکیشن دسکتاپ نیاز به دادن مجوز اعلان دارد.
- پوشه پرتابل ویندوز روی لینوکس از cached Electron runtime ساخته شده؛ برای اطمینان کامل در ویندوز میشود `npm run pack:win` را اجرا کرد.

---
