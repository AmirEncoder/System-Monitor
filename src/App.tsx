import React, { useEffect, useMemo, useState } from 'react'

type Page = 'overview'|'cpu'|'memory'|'disks'|'network'|'gpu'|'devices'|'processes'|'battery'|'settings'

type Proc = { pid:number; name:string; cpu:number; mem:number; rss:number; state?:string; user?:string; command?:string }

type Stats = {
  time: number
  system: { uptimeSec: number; bootTime:number; hostname: string; platform: string; release: string; arch: string; distro: string; user: string; modelName?:string; manufacturer?:string }
  cpu: { usage: number; cores: number; physicalCores?:number; model: string; speedMHz: number; load1: number; load5: number; load15: number; perCore: {core:number;usage:number}[] }
  memory: { total: number; used: number; available: number; free: number; buffers: number; cached: number; usedPercent: number; swapTotal: number; swapUsed: number; swapFree: number; swapPercent: number }
  disks: { fs: string; mount: string; size: number; used: number; avail: number; usedPercent: number }[]
  diskIO: { readSec:number; writeSec:number; readIOPerSec:number|null; writeIOPerSec:number|null }
  network: { items: { iface: string; rxBytes: number; txBytes: number; rxSec: number; txSec: number; ip4?:string; mac?:string; type?:string; speedMbps?:number|null; operstate?:string; ssid?:string; signal?:number|null }[]; totalRxSec: number; totalTxSec: number; latencyMs:number|null; primaryIp?:string; primaryIface?:string }
  battery: { hasBattery: boolean; name?: string; status?: string; capacity?: number|null; energyNowWh?: number|null; energyFullWh?: number|null; energyFullDesignWh?:number|null; powerW?: number|null; healthPercent?: number|null; timeRemainingMin?: number|null; cycleCount?: number|null; technology?: string|null; modelName?: string|null; manufacturer?: string|null; acConnected?:boolean; voltageV?:number|null }
  processes: { all:number; running:number; sleeping:number; blocked:number; list: Proc[] }
  temps: { main: number|null; max?:number|null; items: {label:string; value:number}[] }
  gpu: { controllers: { model:string; vendor:string; vram:number|null; utilizationGpu:number|null; utilizationMemory:number|null; temperatureGpu:number|null; powerDraw?:number|null; driverVersion?:string }[]; displays: {model:string; main:boolean; resolutionX:number|null; resolutionY:number|null; currentRefreshRate:number|null}[] }
  devices: {
    usb: { key:string; kind:'usb'; name:string; vendor:string|null; type:string|null; removable:boolean|null; serial:string|null; id:string|null }[]
    storage: { key:string; kind:'storage'; name:string; device:string|null; mount:string|null; fsType:string|null; size:number; used:number|null; available:number|null; usedPercent:number|null; removable:boolean; isUsb:boolean; type:string|null; model:string|null; vendor:string|null }[]
    removable: { key:string; kind:'storage'; name:string; device:string|null; mount:string|null; fsType:string|null; size:number; used:number|null; available:number|null; usedPercent:number|null; removable:boolean; isUsb:boolean; type:string|null; model:string|null; vendor:string|null }[]
    events: { time:number; type:'connected'|'disconnected'; name:string; kind:string; key:string }[]
    counts: { usb:number; storage:number; removable:number }
  }
  health: { score:number; label:string; issues:{level:string; key:string; value:number; mount?:string}[] }
  alerts: { id:string; level:string; message:string; value:number; threshold:number; mount?:string }[]
  settings: { refreshMs:number; historyMinutes:number; language:'en'|'fa'; theme:'dark'|'light'|'auto'; pingHost?:string };
  alertLog?: { time:number; type:string; level:string; id?:string; message:string }[];
}

type HistoryPoint = { t:number; cpu:number; mem:number; rx:number; tx:number; dr:number; dw:number; temp:number|null; gpu:number|null }

type Settings = {
  refreshMs:number; historyMinutes:number; theme:'dark'|'light'|'auto'; defaultPage:Page; language:'en'|'fa'; alertsEnabled:boolean;
  thresholds:{ cpu:number; memory:number; disk:number; temp:number; batteryLow:number };
  telegram?: { enabled:boolean; provider?:'telegram'|'bale'; botToken:string; chatId:string; sendOnStartup:boolean; sendAlerts:boolean; sendDeviceEvents:boolean; sendSummary:boolean };
  notifications?: { desktop:boolean; onAlerts:boolean; onDeviceEvents:boolean; onRecovery?:boolean };
  pingHost?: string;
  autostart?: boolean;
  autostartSupported?: boolean;
  autostartEnabled?: boolean;
  compact?: boolean;
  clock24?: boolean;
  alertProfile?: 'silent'|'normal'|'critical';
}

const fmtBytes = (n: number, decimals = 1) => {
  if (n == null || !isFinite(n)) return '—'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs < 1024) return sign + abs.toFixed(0) + ' B'
  const units = ['KB','MB','GB','TB','PB']
  let u = -1; let v = abs
  do { v /= 1024; u++ } while (v >= 1024 && u < units.length - 1)
  return sign + v.toFixed(v >= 100 ? 0 : decimals) + ' ' + units[u]
}
const fmtBps = (n:number) => fmtBytes(n) + '/s'
const fmtPct = (n: number, d=1) => (isFinite(n) ? n.toFixed(d) + '%' : '—')
const fmtUptime = (sec: number) => {
  sec = Math.max(0, Math.floor(sec))
  const d = Math.floor(sec / 86400); sec %= 86400
  const h = Math.floor(sec / 3600); sec %= 3600
  const m = Math.floor(sec / 60)
  const parts = [] as string[]
  if (d) parts.push(d + 'd')
  parts.push(String(h).padStart(2,'0') + 'h')
  parts.push(String(m).padStart(2,'0') + 'm')
  return parts.join(' ')
}
const fmtTimeLeft = (min: number|null|undefined) => {
  if (min == null || !isFinite(min) || min <= 0) return '—'
  const h = Math.floor(min/60); const m = Math.round(min%60)
  if (h <= 0) return `${m} min`
  return `${h}h ${m}m`
}
const fmtNum = (n:number|null|undefined, d=0) => (n==null || !isFinite(n)) ? '—' : n.toFixed(d)
const fmtClock = (ts:number) => {
  try {
    return new Date(ts).toLocaleTimeString(undefined, { hour12: document.documentElement?.dataset?.clock24 === 'false' })
  } catch { return new Date(ts).toISOString().slice(11,19) }
}
const notifAllowed = (type:'alert'|'recovery'|'device'|'manual', level?:string) => {
  const p = (document.documentElement?.dataset?.alertProfile || 'normal')
  if (p === 'silent') return false
  if (p === 'critical') return type === 'alert' && level === 'critical'
  return true
}

const I18N: Record<string, Record<'en'|'fa', string>> = {
  overview:{en:'Overview',fa:'نمای کلی'}, cpu:{en:'CPU',fa:'پردازنده'}, memory:{en:'Memory',fa:'حافظه'}, disks:{en:'Disks',fa:'دیسک‌ها'},
  network:{en:'Network',fa:'شبکه'}, gpu:{en:'GPU',fa:'گرافیک'}, devices:{en:'Devices',fa:'دستگاه‌ها'}, processes:{en:'Processes',fa:'پردازش‌ها'}, battery:{en:'Battery',fa:'باتری'}, settings:{en:'Settings',fa:'تنظیمات'},
  live:{en:'Live',fa:'زنده'}, refresh:{en:'Refresh',fa:'بروزرسانی'}, history:{en:'History',fa:'تاریخچه'},
  health:{en:'Health',fa:'سلامت'}, alerts:{en:'Alerts',fa:'هشدارها'}, noAlerts:{en:'No active alerts',fa:'هشداری فعال نیست'},
  export:{en:'Export',fa:'خروجی'}, search:{en:'Search process...',fa:'جستجوی پردازش...'},
  kill:{en:'End task',fa:'پایان دادن'}, confirmKill:{en:'End this process?',fa:'این پردازش پایان داده شود؟'},
  uptime:{en:'Uptime',fa:'زمان روشن بودن'}, hostname:{en:'Hostname',fa:'نام میزبان'}, user:{en:'User',fa:'کاربر'}, os:{en:'OS',fa:'سیستم‌عامل'},
  kernel:{en:'Kernel',fa:'کرنل'}, model:{en:'Model',fa:'مدل'}, load:{en:'Load average',fa:'میانگین بار'}, temp:{en:'Temperature',fa:'دما'},
  used:{en:'Used',fa:'استفاده‌شده'}, available:{en:'Available',fa:'در دسترس'}, free:{en:'Free',fa:'آزاد'}, total:{en:'Total',fa:'کل'},
  download:{en:'Download',fa:'دانلود'}, upload:{en:'Upload',fa:'آپلود'}, interface:{en:'Interface',fa:'رابط'},
  charge:{en:'Charge',fa:'شارژ'}, status:{en:'Status',fa:'وضعیت'}, power:{en:'Power draw',fa:'مصرف توان'},
  healthLabel:{en:'Health',fa:'سلامت باتری'}, cycles:{en:'Cycle count',fa:'چرخه شارژ'},
  save:{en:'Save settings',fa:'ذخیره تنظیمات'}, saved:{en:'Saved',fa:'ذخیره شد'},
  bot:{en:'Bot notifications',fa:'اعلان‌های ربات'}, botSub:{en:'Send alerts and events to Telegram/Bale bot',fa:'ارسال هشدارها و رویدادها به ربات تلگرام/بله'},
  enableBot:{en:'Enable bot notifications',fa:'فعال‌سازی اعلان ربات'},
  provider:{en:'Provider',fa:'سرویس'},
  botToken:{en:'Bot token',fa:'توکن ربات'},
  chatId:{en:'Chat ID',fa:'شناسه چت (Chat ID)'},
  sendOnStartup:{en:'Send message on startup',fa:'ارسال پیام هنگام روشن شدن'},
  sendAlertsBot:{en:'Send alerts',fa:'ارسال هشدارها'},
  sendDeviceEvents:{en:'Send device connect/disconnect',fa:'ارسال اتصال/قطع دستگاه'},
  testBot:{en:'Test connection',fa:'تست اتصال'},
  testSent:{en:'Test message sent',fa:'پیام تست ارسال شد'},
  botHelp:{en:'Create a bot with @BotFather (Telegram) or BotFather in Bale, paste the token, then put your chat ID. The bot will send startup, alert, and device events.',fa:'با BotFather در تلگرام/بله یک ربات بسازید، توکن را اینجا بگذارید و Chat ID خود را وارد کنید. ربات پیام شروع، هشدارها و اتصال/قطع دستگاه را ارسال می‌کند.'},
  detectChat:{en:'Auto-detect Chat ID',fa:'تشخیص خودکار Chat ID'},
  detectHelp:{en:'After creating the bot, send any message to it, then click Auto-detect.',fa:'بعد از ساخت ربات، یک پیام به آن ارسال کنید و سپس روی تشخیص خودکار بزنید.'},
  helpGuide:{en:'Setup guide',fa:'راهنما'},
  maker:{en:'Developer',fa:'سازنده'},
  desktopNotif:{en:'Desktop notifications',fa:'نوتیفیکیشن دسکتاپ'},
  desktopNotifSub:{en:'Show system notifications for alerts and device events',fa:'نمایش اعلان سیستم برای هشدارها و رویدادهای دستگاه'},
  enableDesktopNotif:{en:'Enable desktop notifications',fa:'فعال‌سازی نوتیفیکیشن دسکتاپ'},
  notifPermission:{en:'Permission',fa:'مجوز'},
  requestPermission:{en:'Allow notifications',fa:'اجازه اعلان'},
  testNotif:{en:'Test notification',fa:'تست نوتیفیکیشن'},
  notifOnAlerts:{en:'Notify on alerts',fa:'نوتیف هنگام هشدار'},
  notifOnDevices:{en:'Notify on device connect/disconnect',fa:'نوتیف هنگام اتصال/قطع دستگاه'},
  notifOnRecovery:{en:'Notify on recovery',fa:'نوتیف هنگام رفع مشکل'},
  notifGranted:{en:'Allowed',fa:'مجاز'},
  notifDenied:{en:'Blocked',fa:'مسدود'},
  notifDefault:{en:'Not requested',fa:'درخواست نشده'},
  lastUpdate:{en:'Last update',fa:'آخرین بروزرسانی'},
  noGpuUtil:{en:'GPU utilization is not reported by the driver/OS on this system. Model/VRAM/temperature (if available) are shown.',fa:'درصد مصرف GPU توسط درایور/سیستم روی این دستگاه گزارش نمی‌شود. مدل/VRAM/دما (در صورت وجود) نمایش داده می‌شود.'},
  alertHistory:{en:'Alert & event history',fa:'تاریخچه هشدارها و رویدادها'},
  noAlertHistory:{en:'No alerts/events recorded yet.',fa:'هنوز هشداری ثبت نشده است.'},
  diagnostics:{en:'Diagnostics',fa:'عیب‌یابی'},
  pingTarget:{en:'Ping target (latency)',fa:'مقصد پینگ (تاخیر)'},
  autostart:{en:'Start with system (Linux)',fa:'اجرای خودکار با سیستم (لینوکس)'},
  autostartOn:{en:'Enable autostart',fa:'فعال‌سازی اجرای خودکار'},
  autostartUnsupported:{en:'Autostart toggle is supported on Linux in this build.',fa:'در این نسخه، دکمه اجرای خودکار روی لینوکس پشتیبانی می‌شود.'},
  exportSettings:{en:'Export settings',fa:'خروجی تنظیمات'},
  importSettings:{en:'Import settings',fa:'ورود تنظیمات'},
  resetDefaults:{en:'Reset defaults',fa:'بازگشت به پیش‌فرض'},
  selfTest:{en:'Run self-test',fa:'اجرای خودآزمایی'},
  selfTestOk:{en:'Self-test passed',fa:'خودآزمایی موفق بود'},
  copied:{en:'Copied',fa:'کپی شد'},
  compactMode:{en:'Compact layout',fa:'چیدمان فشرده'},
  clock24:{en:'24-hour clock',fa:'ساعت ۲۴ ساعته'},
  alertProfile:{en:'Notification profile',fa:'پروفایل اعلان'},
  profileSilent:{en:'Silent',fa:'بیصدا'},
  profileNormal:{en:'Normal',fa:'عادی'},
  profileCritical:{en:'Critical only',fa:'فقط بحرانی'},
  thresholds:{en:'Alert thresholds',fa:'آستانه هشدارها'}, general:{en:'General',fa:'عمومی'}, appearance:{en:'Appearance',fa:'ظاهر'},
  language:{en:'Language',fa:'زبان'}, theme:{en:'Theme',fa:'تم'}, dark:{en:'Dark',fa:'تیره'}, light:{en:'Light',fa:'روشن'}, auto:{en:'Auto',fa:'خودکار'},
  refreshInterval:{en:'Refresh interval',fa:'بازه بروزرسانی'}, defaultPage:{en:'Default page',fa:'صفحه پیش‌فرض'},
  enableAlerts:{en:'Enable alerts',fa:'فعال‌سازی هشدارها'}, minutes:{en:'minutes',fa:'دقیقه'}, seconds:{en:'seconds',fa:'ثانیه'},
  diskUsage:{en:'Disk usage',fa:'مصرف دیسک'}, diskIO:{en:'Disk I/O',fa:'خواندن/نوشتن دیسک'}, read:{en:'Read',fa:'خواندن'}, write:{en:'Write',fa:'نوشتن'},
  noBattery:{en:'No battery detected',fa:'باتری پیدا نشد'},
  devicesSub:{en:'USB and removable devices currently attached',fa:'دستگاه‌های USB و قابل جدا شدن متصل‌شده'},
  connected:{en:'Connected',fa:'متصل شد'},
  disconnected:{en:'Disconnected',fa:'قطع شد'},
  noDevices:{en:'No removable/USB devices detected right now.',fa:'هم اکنون دستگاه USB یا قابل جدا شدنی شناسایی نشد.'},
  usbs:{en:'USB devices',fa:'دستگاه‌های USB'},
  externalStorage:{en:'Removable storage',fa:'ذخیره قابل جدا شدن'},
  recentActivity:{en:'Recent activity',fa:'فعالیت اخیر'},
  allStorage:{en:'All storage devices',fa:'همه دستگاه‌های ذخیره'},
  ejectNote:{en:'Safely eject removable devices from your OS before unplugging.',fa:'قبل از جدا کردن، دستگاه را از سیستم عامل به صورت ایمن خارج کنید.'}, noGpu:{en:'No GPU usage data exposed by the system/driver. Basic info is shown when available.',fa:'اطلاعات مصرف GPU توسط سیستم/درایور در دسترس نیست. اطلاعات پایه در صورت وجود نمایش داده می‌شود.'},
  topProcesses:{en:'Top processes',fa:'پردازش‌های پرمصرف'}, perCore:{en:'Per-core usage',fa:'مصرف هر هسته'}, all:{en:'All',fa:'همه'},
}
const t = (key:string, lang:'en'|'fa') => I18N[key]?.[lang] ?? key

function useTheme(setting: 'dark'|'light'|'auto') {
  const [osDark, setOsDark] = useState(() => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const fn = () => setOsDark(mq.matches)
    fn(); mq.addEventListener('change', fn); return () => mq.removeEventListener('change', fn)
  }, [])
  return setting === 'auto' ? (osDark ? 'dark' : 'light') : setting
}

function useStats(refreshMs: number, sortBy: 'cpu'|'mem') {
  const [stats, setStats] = useState<Stats | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer: any = null
    const tick = async () => {
      try {
        const r = await fetch(`/api/stats?sortBy=${sortBy}`)
        if (!r.ok) throw new Error('HTTP ' + r.status)
        const j: Stats = await r.json()
        if (!alive) return
        setStats(j); setErr(null)
      } catch (e: any) {
        if (alive) setErr(e.message || 'Failed to fetch stats')
      } finally {
        if (alive) timer = setTimeout(tick, refreshMs)
      }
    }
    tick()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [refreshMs, sortBy])
  return { stats, err }
}

function useHistory(minutes: number, refreshMs: number) {
  const [points, setPoints] = useState<HistoryPoint[]>([])
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const r = await fetch(`/api/history?minutes=${minutes}`)
        if (!r.ok) return
        const j = await r.json()
        if (alive) setPoints(j.points || [])
      } catch {}
    }
    load()
    const id = setInterval(load, Math.max(3000, refreshMs))
    return () => { alive = false; clearInterval(id) }
  }, [minutes, refreshMs])
  return points
}

async function apiGetSettings(): Promise<Settings> {
  const r = await fetch('/api/settings'); return r.json()
}
async function apiSaveSettings(s: Settings): Promise<Settings> {
  const r = await fetch('/api/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(s) })
  return r.json()
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Vazirmatn:wght@400;500;600;700&display=swap');
:root{
  --bg:#0b1622; --text:#f1f5f3; --muted:rgba(241,245,243,.66); --faint:rgba(241,245,243,.44);
  --glass:rgba(16,30,28,.38); --glass-strong:rgba(16,30,28,.74);
  --edge:rgba(255,255,255,.10); --edge-hi:rgba(255,255,255,.32); --rim:rgba(255,255,255,.55);
  --grid:rgba(255,255,255,.08); --ring:#18302c;
  --coral:#ff8d6e; --mint:#6fe3c6; --blue:#5a9ce8; --amber:#f2a600; --pink:#ee7fac; --green:#7ee081;
  --chip:rgba(255,255,255,.08);
  --shadow:0 40px 90px -40px rgba(0,0,0,.75),0 12px 32px -16px rgba(0,0,0,.45);
  --good:#8cf0d6; --bad:#ffb39e;
}
[data-theme="light"]{
  --bg:#cfe5f8; --text:#0e1f2a; --muted:rgba(14,31,42,.64); --faint:rgba(14,31,42,.46);
  --glass:rgba(255,255,255,.42); --glass-strong:rgba(255,255,255,.86);
  --edge:rgba(255,255,255,.60); --edge-hi:rgba(255,255,255,.95); --rim:rgba(255,255,255,.95);
  --grid:rgba(14,31,42,.10); --ring:#f2f8fd;
  --coral:#e2603f; --mint:#0f9e82; --blue:#257de0; --amber:#e69500; --pink:#e45f95; --green:#1a9a4a;
  --chip:rgba(255,255,255,.58);
  --shadow:0 40px 90px -40px rgba(30,70,110,.40),0 12px 32px -16px rgba(30,70,110,.22);
  --good:#0b7d66; --bad:#b8401f;
}
*{box-sizing:border-box}
html,body,#root{margin:0;min-height:100%}
body{background:var(--bg);color:var(--text);font-family:Manrope,Vazirmatn,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;-webkit-font-smoothing:antialiased}
[dir="rtl"] body,[dir="rtl"] .app{font-family:Vazirmatn,Manrope,ui-sans-serif,system-ui,sans-serif}
.app{min-height:100vh;padding:28px 20px 48px;background:
  radial-gradient(900px 500px at 10% -10%, rgba(111,227,198,.12), transparent 60%),
  radial-gradient(700px 500px at 90% 0%, rgba(90,156,232,.14), transparent 60%),
  var(--bg);}
.app.compact{padding:16px 12px 32px}
.app.compact .card{padding:14px;border-radius:16px}
.app.compact .grid4,.app.compact .grid3,.app.compact .grid2{gap:10px;margin:10px 0}
.app.compact .hdr h1{font-size:19px}
.app.compact .sub{font-size:12px}
.app.compact .nav button{padding:8px 10px;font-size:12px}
.page{max-width:1280px;margin:0 auto}
.top{display:flex;align-items:center;gap:14px;justify-content:space-between;flex-wrap:wrap;margin-bottom:18px}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:16px;letter-spacing:-.01em}
.mark{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;color:#fff;background:linear-gradient(140deg,var(--blue),var(--mint));box-shadow:inset 0 1px 1px rgba(255,255,255,.6),0 8px 18px -8px var(--blue)}
.mark svg{width:16px;height:16px}
.nav{display:flex;gap:6px;padding:4px;border-radius:999px;flex-wrap:wrap}
.nav button{border:0;background:none;color:var(--muted);font:600 13px/1 Manrope,Vazirmatn,sans-serif;padding:10px 14px;border-radius:999px;cursor:pointer;transition:.2s}
.nav button.active{color:var(--text);background:linear-gradient(180deg,rgba(255,255,255,.24),rgba(255,255,255,.08));box-shadow:inset 0 0 0 1px var(--edge-hi),0 6px 18px -8px rgba(0,0,0,.5)}
[data-theme="light"] .nav button.active{background:linear-gradient(180deg,#fff,rgba(255,255,255,.7))}
.nav button:hover{color:var(--text)}
.right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.icon-btn{width:40px;height:40px;border-radius:999px;display:grid;place-items:center;cursor:pointer;color:var(--text);padding:0;border:0}
.icon-btn svg{width:18px;height:18px}
.glass{background:var(--glass);border:1px solid var(--edge);-webkit-backdrop-filter:blur(24px) saturate(170%);backdrop-filter:blur(24px) saturate(170%);
  box-shadow:var(--shadow),inset 0 1px 1px var(--edge-hi),inset 0 -1px 1px rgba(255,255,255,.08),inset 0 0 24px rgba(255,255,255,.04);position:relative}
.glass::after{content:"";position:absolute;inset:-1px;border-radius:inherit;padding:1px;pointer-events:none;background:linear-gradient(135deg,var(--rim),rgba(255,255,255,.08) 32%,rgba(255,255,255,0) 58%,rgba(255,255,255,.34));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.card{border-radius:24px;padding:22px;isolation:isolate}
.hdr{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:6px}
.hdr h1{margin:0;font-size:22px;font-weight:800;letter-spacing:-.02em}
.hdr h2{margin:0;font-size:16px;font-weight:700}
.sub{margin:4px 0 0;font-size:13px;color:var(--muted)}
.grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:18px 0 16px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:0 0 16px}
.grid2{display:grid;grid-template-columns:1.2fr 1fr;gap:16px;margin-bottom:16px}
.grid2e{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px}
@media (max-width:1100px){.grid4{grid-template-columns:repeat(2,1fr)}.grid3{grid-template-columns:1fr}.grid2,.grid2e{grid-template-columns:1fr}}
@media (max-width:640px){.grid4{grid-template-columns:1fr}.nav button{padding:10px 10px;font-size:12px}}
.tile .label{font-size:13px;color:var(--muted);font-weight:500}
.tile .value{font-size:30px;font-weight:800;letter-spacing:-.02em;margin-top:6px;font-variant-numeric:tabular-nums}
.tile .note{margin-top:8px;font-size:12px;color:var(--muted);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:var(--chip);font-size:12px;font-weight:600}
.pill.good{color:var(--good)} .pill.bad{color:var(--bad)} .pill.neutral{color:var(--muted)} .pill.warn{color:var(--amber)}
.bar{height:8px;border-radius:999px;background:var(--grid);overflow:hidden;margin-top:12px}
.bar > i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--blue),var(--mint));transition:width .6s ease}
.bar.coral > i{background:linear-gradient(90deg,#ffb39e,var(--coral))}
.bar.amber > i{background:linear-gradient(90deg,#ffd36a,var(--amber))}
.bar.green > i{background:linear-gradient(90deg,#a6f0b0,var(--green))}
.kv{display:grid;grid-template-columns:150px 1fr;gap:8px 14px;font-size:13px}
.kv .k{color:var(--muted)} .kv .v{font-weight:600;font-variant-numeric:tabular-nums;word-break:break-word}
.mono{font-variant-numeric:tabular-nums}
.chart{width:100%;height:240px;display:block;margin-top:10px}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:8px}
.legend span{display:inline-flex;align-items:center;gap:7px}
.linechip{width:16px;height:0;border-top:2px solid var(--blue);display:inline-block;border-radius:2px}
.list{display:grid;gap:10px;margin-top:10px}
.row{display:grid;grid-template-columns:minmax(90px,1.2fr) minmax(120px,2fr) 90px;gap:12px;align-items:center;font-size:13px}
.row .name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .meta{color:var(--muted);text-align:right;font-variant-numeric:tabular-nums}
.mini-bar{height:10px;border-radius:999px;background:var(--grid);overflow:hidden;position:relative}
.mini-bar > i{display:block;height:100%;border-radius:999px;min-width:2px}
.table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}
.table th,.table td{padding:10px 8px;text-align:left;border-bottom:1px solid var(--grid);vertical-align:middle}
[dir="rtl"] .table th,[dir="rtl"] .table td{text-align:right}
.table th{color:var(--muted);font-weight:600;font-size:12px}
.table td.num{text-align:right;font-variant-numeric:tabular-nums}
[dir="rtl"] .table td.num{text-align:left}
.muted{color:var(--muted)}
.footer-note{margin-top:18px;font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.err{color:#ffb39e;background:rgba(255,100,80,.08);border:1px solid rgba(255,100,80,.2);padding:10px 12px;border-radius:12px;font-size:13px;margin-top:12px}
.big-num{font-size:44px;font-weight:800;letter-spacing:-.03em;line-height:1;margin:10px 0 4px;font-variant-numeric:tabular-nums}
.ring-wrap{display:flex;gap:22px;align-items:center;flex-wrap:wrap;margin-top:10px}
.ring{width:170px;height:170px;flex:none}
.ring-stats{display:grid;gap:10px;min-width:180px;flex:1}
.statline{display:flex;justify-content:space-between;gap:10px;font-size:13px}
.statline .k{color:var(--muted)}
.statline .v{font-weight:700;font-variant-numeric:tabular-nums;text-align:right}
.controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.input, select.input{background:rgba(255,255,255,.06);color:var(--text);border:1px solid var(--edge);border-radius:12px;padding:9px 12px;font:500 13px Manrope,Vazirmatn,sans-serif;outline:none;min-width:0}
[data-theme="light"] .input,[data-theme="light"] select.input{background:rgba(255,255,255,.7)}
.input:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(90,156,232,.15)}
.btn{border:1px solid var(--edge);background:var(--chip);color:var(--text);padding:9px 12px;border-radius:12px;font:600 13px Manrope,Vazirmatn,sans-serif;cursor:pointer}
.btn:hover{filter:brightness(1.06)}
.btn.danger{color:var(--bad);border-color:rgba(255,120,100,.25);background:rgba(255,120,100,.08)}
.btn.small{padding:6px 10px;font-size:12px;border-radius:10px}
.alerts{display:grid;gap:8px;margin:8px 0 16px}
.alert{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:14px;border:1px solid var(--edge);background:var(--glass);font-size:13px}
.alert.warn{border-color:rgba(242,166,0,.25);background:rgba(242,166,0,.08)}
.alert.critical{border-color:rgba(255,120,100,.28);background:rgba(255,120,100,.08)}
.alert .dot{width:8px;height:8px;border-radius:50%;margin-top:5px;background:var(--amber);flex:none}
.alert.critical .dot{background:var(--coral)}
.settings-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:900px){.settings-grid{grid-template-columns:1fr}}
.field{display:grid;gap:6px;margin-top:10px}
.field label{font-size:12px;color:var(--muted);font-weight:600}
.field-row{display:grid;grid-template-columns:1fr 160px;gap:12px;align-items:center}
@media (max-width:600px){.field-row{grid-template-columns:1fr}}
.split{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}
` 

function Ring({ value, color, label, sub }:{value:number;color:string;label:string;sub:string}) {
  const r = 54, c = 2*Math.PI*r
  const v = Math.max(0, Math.min(100, value))
  const off = c * (1 - v/100)
  return (
    <div style={{position:'relative',width:170,height:170}}>
      <svg viewBox="0 0 140 140" className="ring">
        <defs>
          <linearGradient id={`g-${label}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="1"/>
            <stop offset="100%" stopColor={color} stopOpacity=".35"/>
          </linearGradient>
        </defs>
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--grid)" strokeWidth="14" />
        <circle cx="70" cy="70" r={r} fill="none" stroke={`url(#g-${label})`} strokeWidth="14" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={off} transform="rotate(-90 70 70)" style={{transition:'stroke-dashoffset .8s ease'}} />
      </svg>
      <div style={{position:'absolute',inset:0,display:'grid',placeContent:'center',textAlign:'center'}}>
        <div style={{fontSize:28,fontWeight:800,letterSpacing:'-.02em'}}>{fmtPct(v,0)}</div>
        <div style={{fontSize:12,color:'var(--muted)'}}>{sub}</div>
      </div>
    </div>
  )
}

function AreaChart({ series, height=240, yMax, yLabel }:{series:{name:string;color:string;data:number[];dash?:boolean}[]; height?:number; yMax?:number; yLabel?:(v:number)=>string}) {
  const w = 800, h = height, pad = {l:52,r:16,t:14,b:24}
  const all = series.flatMap(s=>s.data).filter(v=>isFinite(v))
  const hi = Math.max(yMax ?? 0, ...all, 1)
  const n = Math.max(...series.map(s=>s.data.length), 2)
  const x = (i:number) => pad.l + (w-pad.l-pad.r) * (i/(n-1))
  const y = (v:number) => pad.t + (h-pad.t-pad.b) * (1 - (Math.max(0,v)/hi))
  const ticks = 4
  const grid = Array.from({length:ticks+1}, (_,i)=> { const val = hi * (i/ticks); return { val, y: y(val) } })
  const makePath = (vals:number[]) => vals.map((v,i)=> (i===0?'M':'L')+x(i).toFixed(1)+','+y(isFinite(v)?v:0).toFixed(1)).join(' ')
  const lastLabel = (s:{data:number[]}) => s.data.length ? (yLabel?yLabel(s.data[s.data.length-1]):String(s.data[s.data.length-1])) : ''
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="chart" preserveAspectRatio="none">
      {grid.map((g,i)=>(
        <g key={i}>
          <line x1={pad.l} x2={w-pad.r} y1={g.y} y2={g.y} stroke="var(--grid)" strokeDasharray={i===0?undefined:'4 4'} />
          <text x={pad.l-8} y={g.y+4} textAnchor="end" fontSize="11" fill="var(--faint)">{yLabel?yLabel(g.val):g.val.toFixed(0)}</text>
        </g>
      ))}
      {series.map((s,idx)=>{
        const d = makePath(s.data)
        const lastX = x(s.data.length-1)
        const area = d + ` L ${lastX.toFixed(1)},${y(0).toFixed(1)} L ${x(0).toFixed(1)},${y(0).toFixed(1)} Z`
        return (
          <g key={idx}>
            {!s.dash && <path d={area} fill={s.color} fillOpacity="0.12" />}
            <path d={d} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.dash?'6 5':undefined} />
          </g>
        )
      })}
    </svg>
  )
}

function StatCard({label, value, note, pill, pillTone='neutral', bar, barTone=''}:{label:string; value:string; note?:string; pill?:string; pillTone?:'good'|'bad'|'neutral'|'warn'; bar?:number; barTone?:string}) {
  return (
    <div className="card glass tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {(note || pill) && <div className="note">{pill && <span className={`pill ${pillTone}`}>{pill}</span>}{note && <span>{note}</span>}</div>}
      {typeof bar === 'number' && <div className={`bar ${barTone}`}><i style={{width: Math.max(0,Math.min(100,bar)) + '%'}}/></div>}
    </div>
  )
}

const Icon = ({d}:{d:string}) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d}/></svg>)
const Sun = () => <Icon d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z" />
const Moon = () => <Icon d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
const Logo = () => <Icon d="M4 16l5-5 4 4 7-8M4 20h16" />

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => {
    const cached = localStorage.getItem('sm-settings')
    if (cached) { try { return JSON.parse(cached) } catch {} }
    return { refreshMs:2000, historyMinutes:30, theme:'dark', defaultPage:'overview', language:'en', alertsEnabled:true, thresholds:{cpu:85,memory:85,disk:90,temp:85,batteryLow:20}, telegram:{enabled:false,provider:'telegram',botToken:'',chatId:'',sendOnStartup:true,sendAlerts:true,sendDeviceEvents:true,sendSummary:false}, notifications:{desktop:false,onAlerts:true,onDeviceEvents:true,onRecovery:true}, pingHost:'1.1.1.1', autostart:false, compact:false, clock24:true, alertProfile:'normal' }
  })
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [page, setPage] = useState<Page>(settings.defaultPage || 'overview')
  const [sortBy, setSortBy] = useState<'cpu'|'mem'>('cpu')
  const [saveMsg, setSaveMsg] = useState('')

  useEffect(() => { (async()=>{
    try {
      const s = await apiGetSettings()
      setSettings(s)
      setPage((p) => (settingsLoaded ? p : (s.defaultPage || 'overview')))
      localStorage.setItem('sm-settings', JSON.stringify(s))
    } catch {}
    setSettingsLoaded(true)
  })() }, [])

  const theme = useTheme(settings.theme)
  const lang = settings.language
  const dir = lang === 'fa' ? 'rtl' : 'ltr'
  const { stats, err } = useStats(settings.refreshMs, sortBy)
  const history = useHistory(settings.historyMinutes, settings.refreshMs)
  const [deviceToast, setDeviceToast] = useState<{type:string; name:string; time:number} | null>(null)
  const [lastUpdate, setLastUpdate] = useState<number>(0)
  const [notifPerm, setNotifPerm] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported')
  const [sessionNet, setSessionNet] = useState({rx:0, tx:0})
  const [sessionDisk, setSessionDisk] = useState({r:0, w:0})
  const lastSampleRef = React.useRef<{t:number, rx:number, tx:number, dr:number, dw:number} | null>(null)
  const lastEventTimeRef = React.useRef(0)
  const seenAlertRef = React.useRef<Set<string>>(new Set())
  const alertsReadyRef = React.useRef(false)

  useEffect(() => { localStorage.setItem('sm-settings', JSON.stringify(settings)) }, [settings])
  useEffect(() => {
    document.documentElement.dataset.clock24 = settings.clock24 !== false ? 'true' : 'false'
    document.documentElement.dataset.alertProfile = settings.alertProfile || 'normal'
  }, [settings.clock24, settings.alertProfile])
  useEffect(() => { if (stats?.time) setLastUpdate(stats.time) }, [stats?.time])

  // session totals (approximate by integrating rates between samples)
  useEffect(() => {
    if (!stats) return
    const t = stats.time || Date.now()
    const rx = stats.network?.totalRxSec || 0
    const tx = stats.network?.totalTxSec || 0
    const dr = stats.diskIO?.readSec || 0
    const dw = stats.diskIO?.writeSec || 0
    const prev = lastSampleRef.current
    if (prev) {
      const dt = Math.max(0, Math.min(30, (t - prev.t) / 1000))
      if (dt > 0) {
        setSessionNet(s => ({ rx: s.rx + ((prev.rx + rx) / 2) * dt, tx: s.tx + ((prev.tx + tx) / 2) * dt }))
        setSessionDisk(s => ({ r: s.r + ((prev.dr + dr) / 2) * dt, w: s.w + ((prev.dw + dw) / 2) * dt }))
      }
    }
    lastSampleRef.current = { t, rx, tx, dr, dw }
  }, [stats?.time])

  const sendDesktopNotif = (title: string, body: string) => {
    try {
      if (typeof Notification === 'undefined') return
      if (Notification.permission !== 'granted') return
      const n = new Notification(title, { body })
      setTimeout(()=>{ try{ n.close() }catch{} }, 5000)
    } catch {}
  }

  useEffect(() => {
    const ev = stats?.devices?.events?.[0]
    if (ev && ev.time > lastEventTimeRef.current) {
      const isFirst = lastEventTimeRef.current === 0
      lastEventTimeRef.current = ev.time
      if (!isFirst) {
        setDeviceToast({ type: ev.type, name: ev.name, time: ev.time })
        const title = ev.type === 'connected' ? (lang==='fa' ? 'دستگاه متصل شد' : 'Device connected') : (lang==='fa' ? 'دستگاه قطع شد' : 'Device disconnected')
        const devLevel = ev.type==='connected' ? 'info':'warn'
        if (settings.notifications?.desktop && settings.notifications?.onDeviceEvents && notifAllowed('device', devLevel)) {
          sendDesktopNotif(title, ev.name)
        }
        // mirror device notification to bot too (deduped server-side)
        if (notifAllowed('device', devLevel)) {
          fetch('/api/notify', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
            type:'device',
            id: `${ev.type}:${ev.key || ev.name}:${ev.time}`,
            level: devLevel,
            message: `${title}: ${ev.name}`,
            text: `${title}\n${ev.name}`,
          })}).catch(()=>{})
        }
        const id = setTimeout(()=>setDeviceToast(null), 4500)
        return () => clearTimeout(id)
      }
    }
  }, [stats?.devices?.events, settings.notifications?.desktop, settings.notifications?.onDeviceEvents, lang])

  useEffect(() => {
    const alerts = stats?.alerts || []
    // on first load, mark existing alerts as seen to avoid spamming
    if (!alertsReadyRef.current) {
      if (stats) { alerts.forEach(a=>seenAlertRef.current.add(a.id)); alertsReadyRef.current = true }
      return
    }
    const fresh = alerts.filter(a => !seenAlertRef.current.has(a.id))
    const prevActive = new Set(seenAlertRef.current)
    alerts.forEach(a => seenAlertRef.current.add(a.id))
    // prune ids no longer active so they can notify again later
    const active = new Set(alerts.map(a=>a.id))
    const recovered = Array.from(prevActive).filter(id => !active.has(id))
    for (const id of Array.from(seenAlertRef.current)) { if (!active.has(id)) seenAlertRef.current.delete(id) }

    if (fresh.length) {
      const allowedFresh = fresh.filter(a => notifAllowed('alert', a.level || 'warn'))
      if (settings.notifications?.desktop && settings.notifications?.onAlerts && settings.alertsEnabled && allowedFresh.length) {
        const top = allowedFresh[0]
        sendDesktopNotif(lang==='fa' ? 'هشدار سیستم' : 'System alert', top.message)
      }
      // also mirror to bot (server dedupes/cooldowns)
      for (const a of allowedFresh) {
        fetch('/api/notify', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
          type:'alert', id:a.id, level:a.level || 'warn', message:a.message, text:a.message,
        })}).catch(()=>{})
      }
    }
    if (recovered.length && settings.notifications?.onRecovery !== false && notifAllowed('recovery','info')) {
      if (settings.notifications?.desktop && settings.notifications?.onAlerts && settings.alertsEnabled) {
        sendDesktopNotif(lang==='fa' ? 'مشکل رفع شد' : 'Recovered', recovered[0])
      }
      for (const id of recovered) {
        fetch('/api/notify', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
          type:'recovery', id, level:'info', message:`Recovered: ${id}`, text:`Recovered: ${id}`,
        })}).catch(()=>{})
      }
    }
  }, [stats?.alerts, settings.notifications?.desktop, settings.notifications?.onAlerts, settings.notifications?.onRecovery, settings.alertsEnabled, lang])

  const nav: {id:Page; label:string}[] = [
    {id:'overview', label:t('overview',lang)},
    {id:'cpu', label:t('cpu',lang)},
    {id:'memory', label:t('memory',lang)},
    {id:'disks', label:t('disks',lang)},
    {id:'network', label:t('network',lang)},
    {id:'gpu', label:t('gpu',lang)},
    {id:'devices', label:t('devices',lang)},
    {id:'processes', label:t('processes',lang)},
    {id:'battery', label:t('battery',lang)},
    {id:'settings', label:t('settings',lang)},
  ]

  const saveSettings = async (next: Settings) => {
    setSettings(next)
    try {
      const saved = await apiSaveSettings(next)
      setSettings(saved)
      localStorage.setItem('sm-settings', JSON.stringify(saved))
      setSaveMsg(t('saved',lang))
      setTimeout(()=>setSaveMsg(''), 1500)
    } catch (e) {
      setSaveMsg('Error')
    }
  }

  return (
    <div className={`app ${settings.compact ? 'compact' : ''}`} data-theme={theme} dir={dir}>
      <style>{css}</style>
      <div className="page">
        <header className="top">
          <div className="brand"><span className="mark"><Logo/></span>System Monitor</div>
          <nav className="nav glass" aria-label="Pages">
            {nav.map(n => (
              <button key={n.id} className={page===n.id?'active':''} onClick={()=>setPage(n.id)}>{n.label}</button>
            ))}
          </nav>
          <div className="right">
            <div className="pill neutral" title="Refresh interval">{t('live',lang)} · {(settings.refreshMs/1000)}s</div>
            {lastUpdate ? <div className="pill neutral" title={t('lastUpdate',lang)}>{t('lastUpdate',lang)}: {fmtClock(lastUpdate)}</div> : null}
            <button className="icon-btn glass" onClick={()=>saveSettings({...settings, theme: theme==='dark'?'light':'dark'})} aria-label="Toggle theme">
              {theme==='dark' ? <Sun/> : <Moon/>}
            </button>
          </div>
        </header>

        {err && <div className="err">Could not read system stats: {err}. Make sure the backend server is running (<span className="mono">node server/index.js</span>).</div>}

        {stats?.alerts && settings.alertsEnabled && stats.alerts.length > 0 && (
          <div className="alerts">
            {stats.alerts.map(a => (
              <div key={a.id} className={`alert ${a.level === 'critical' ? 'critical' : 'warn'}`}>
                <span className="dot" />
                <div><strong style={{marginInlineEnd:8}}>{t('alerts',lang)}:</strong>{a.message}</div>
              </div>
            ))}
          </div>
        )}

        {deviceToast && (
          <div className={`alert ${deviceToast.type === 'connected' ? 'warn' : 'critical'}`} style={{position:'fixed', right:20, bottom:20, zIndex:50, maxWidth:340, boxShadow:'var(--shadow)'}}>
            <span className="dot" style={{background: deviceToast.type === 'connected' ? 'var(--green)' : 'var(--amber)'}} />
            <div><strong style={{marginInlineEnd:8}}>{deviceToast.type === 'connected' ? t('connected',lang) : t('disconnected',lang)}:</strong>{deviceToast.name}</div>
          </div>
        )}

        {!stats ? (
          <div className="card glass"><div className="sub">Loading system stats…</div>
            <div className="sub" style={{marginTop:8}}>If this is the first run, make sure you started it with <span className="mono">npm run app</span> (or <span className="mono">npm run start</span>).</div>
          </div>
        ) : (
          <>
            {page === 'overview' && <Overview stats={stats} history={history} lang={lang} />}
            {page === 'cpu' && <CpuPage stats={stats} history={history} lang={lang} />}
            {page === 'memory' && <MemoryPage stats={stats} history={history} lang={lang} />}
            {page === 'disks' && <DisksPage stats={stats} history={history} lang={lang} sessionDisk={sessionDisk} />}
            {page === 'network' && <NetworkPage stats={stats} history={history} lang={lang} sessionNet={sessionNet} />}
            {page === 'gpu' && <GpuPage stats={stats} history={history} lang={lang} />}
            {page === 'devices' && <DevicesPage stats={stats} lang={lang} />}
            {page === 'processes' && <ProcessesPage stats={stats} lang={lang} sortBy={sortBy} setSortBy={setSortBy} />}
            {page === 'battery' && <BatteryPage stats={stats} lang={lang} />}
            {page === 'settings' && <SettingsPage settings={settings} onSave={saveSettings} lang={lang} saveMsg={saveMsg} alertLog={stats.alertLog || []} />}
          </>
        )}

        <div className="footer-note">
          <span>{stats ? `${stats.system.distro} · ${stats.system.hostname} · ${stats.system.user}` : '—'}</span>
          <span>{stats ? `${t('uptime',lang)} ${fmtUptime(stats.system.uptimeSec)}` : ''}</span>
        </div>
      </div>
    </div>
  )
}

function Overview({stats, history, lang}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'}) {
  const { cpu, memory: mem, battery: bat, disks, network: net, system, diskIO, gpu } = stats
  const root = disks.find(d=>d.mount==='/' || d.mount.toLowerCase()==='c:' || d.mount.toLowerCase()==='c:\\') || disks[0]
  const cpuTone = cpu.usage > 85 ? 'bad' : cpu.usage > 60 ? 'neutral' : 'good'
  const memTone = mem.usedPercent > 85 ? 'bad' : mem.usedPercent > 70 ? 'neutral' : 'good'
  const g0 = gpu.controllers[0]
  return (
    <>
      <div className="hdr">
        <div>
          <h1>{t('overview',lang)}</h1>
          <p className="sub">{lang==='fa' ? 'وضعیت لحظه‌ای منابع اصلی سیستم' : 'Real-time status of your system’s essential resources'}</p>
        </div>
        <div className="controls">
          <div className={`pill ${stats.health.score >= 90 ? 'good' : stats.health.score >= 70 ? 'warn' : 'bad'}`}>{t('health',lang)}: {stats.health.score}/100</div>
          <div className="pill neutral">{fmtClock(stats.time)}</div>
        </div>
      </div>

      <div className="grid4">
        <StatCard label={t('cpu',lang)} value={fmtPct(cpu.usage)} note={`${cpu.cores} cores · ${cpu.speedMHz ? cpu.speedMHz + ' MHz' : ''}`}
          pill={cpu.usage > 85 ? 'High' : cpu.usage > 60 ? 'Moderate' : 'Normal'} pillTone={cpuTone} bar={cpu.usage} barTone={cpu.usage>85?'coral':cpu.usage>60?'amber':''} />
        <StatCard label={t('memory',lang)} value={fmtBytes(mem.used)} note={`${lang==='fa'?'از':'of'} ${fmtBytes(mem.total)}`}
          pill={fmtPct(mem.usedPercent,0)} pillTone={memTone} bar={mem.usedPercent} barTone={mem.usedPercent>85?'coral':mem.usedPercent>70?'amber':''} />
        <StatCard label={`${t('disks',lang)} (${root?.mount || '/'})`} value={root ? fmtPct(root.usedPercent,0) : '—'} note={root ? `${fmtBytes(root.used)} / ${fmtBytes(root.size)}` : 'No disk info'}
          pill={root ? (root.usedPercent>90?'Low space':'OK') : '—'} pillTone={root ? (root.usedPercent>90?'bad':root.usedPercent>75?'neutral':'good') : 'neutral'}
          bar={root?.usedPercent ?? 0} barTone={(root?.usedPercent ?? 0)>90?'coral':(root?.usedPercent ?? 0)>75?'amber':''} />
        <StatCard label={bat.hasBattery ? t('battery',lang) : (lang==='fa'?'برق':'Power')} value={bat.hasBattery ? `${bat.capacity ?? '—'}%` : 'AC'}
          note={bat.hasBattery ? `${bat.status}${bat.timeRemainingMin!=null ? ' · ' + fmtTimeLeft(bat.timeRemainingMin) : ''}` : (lang==='fa'?'باتری شناسایی نشد':'No battery detected')}
          pill={bat.hasBattery ? (bat.status || '—') : 'Desktop'} pillTone={bat.hasBattery ? ((bat.capacity ?? 100) < 20 && !bat.acConnected ? 'bad' : 'good') : 'neutral'}
          bar={bat.hasBattery ? (bat.capacity ?? 0) : 100} barTone={bat.hasBattery ? ((bat.capacity ?? 100) < 20 ? 'coral' : 'green') : 'green'} />
      </div>

      <div className="grid2">
        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'تاریخچه CPU و حافظه':'CPU & Memory history'}</h2><p className="sub">{lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`}</p></div></div>
          <AreaChart yMax={100} yLabel={(v)=>v.toFixed(0)+'%'} series={[
            {name:'CPU', color:'#5a9ce8', data: history.map(h=>h.cpu)},
            {name:'Memory', color:'#6fe3c6', data: history.map(h=>h.mem)},
          ]} />
          <div className="legend"><span><i className="linechip" style={{borderColor:'#5a9ce8'}}/>CPU</span><span><i className="linechip" style={{borderColor:'#6fe3c6'}}/>Memory</span></div>
        </div>

        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'اطلاعات سیستم':'System info'}</h2><p className="sub">{lang==='fa'?'میزبان و مشخصات':'Host and runtime details'}</p></div></div>
          <div className="kv" style={{marginTop:10}}>
            <div className="k">{t('hostname',lang)}</div><div className="v">{system.hostname}</div>
            <div className="k">{t('user',lang)}</div><div className="v">{system.user}</div>
            <div className="k">{t('os',lang)}</div><div className="v">{system.distro}</div>
            <div className="k">{t('kernel',lang)}</div><div className="v">{system.release} ({system.arch})</div>
            <div className="k">{t('uptime',lang)}</div><div className="v">{fmtUptime(system.uptimeSec)}</div>
            <div className="k">{t('model',lang)}</div><div className="v">{cpu.model}</div>
            <div className="k">{t('load',lang)}</div><div className="v">{cpu.load1.toFixed(2)} · {cpu.load5.toFixed(2)} · {cpu.load15.toFixed(2)}</div>
            <div className="k">{lang==='fa'?'IP اصلی':'Primary IP'}</div><div className="v">{net.primaryIp || '—'} {net.primaryIface ? <span className="muted">({net.primaryIface})</span> : null}</div>
          </div>
        </div>
      </div>

      <div className="grid2e">
        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'شبکه و دیسک I/O':'Network & Disk I/O'}</h2><p className="sub">{lang==='fa'?'نرخ لحظه‌ای':'Current throughput'}</p></div>
            <div className="pill neutral">↓ {fmtBps(net.totalRxSec)} · ↑ {fmtBps(net.totalTxSec)}</div>
          </div>
          <AreaChart yLabel={(v)=>fmtBytes(v)+'/s'} series={[
            {name:'Net Down', color:'#5a9ce8', data: history.map(h=>h.rx)},
            {name:'Net Up', color:'#f2a600', data: history.map(h=>h.tx)},
            {name:'Disk Read', color:'#6fe3c6', data: history.map(h=>h.dr)},
            {name:'Disk Write', color:'#ee7fac', data: history.map(h=>h.dw)},
          ]} />
          <div className="legend">
            <span><i className="linechip" style={{borderColor:'#5a9ce8'}}/>{lang==='fa'?'دانلود':'Download'}</span>
            <span><i className="linechip" style={{borderColor:'#f2a600'}}/>{lang==='fa'?'آپلود':'Upload'}</span>
            <span><i className="linechip" style={{borderColor:'#6fe3c6'}}/>{lang==='fa'?'خواندن دیسک':'Disk Read'}</span>
            <span><i className="linechip" style={{borderColor:'#ee7fac'}}/>{lang==='fa'?'نوشتن دیسک':'Disk Write'}</span>
          </div>
          <div className="sub" style={{marginTop:10}}>Disk I/O: R {fmtBps(diskIO.readSec)} · W {fmtBps(diskIO.writeSec)}</div>
        </div>

        <div className="card glass">
          <div className="hdr"><div><h2>{t('topProcesses',lang)}</h2><p className="sub">{lang==='fa'?'بر اساس مصرف CPU':'By CPU usage'}</p></div></div>
          <table className="table">
            <thead><tr><th>Process</th><th style={{textAlign:'right'}}>CPU</th><th style={{textAlign:'right'}}>MEM</th><th style={{textAlign:'right'}}>RSS</th></tr></thead>
            <tbody>
              {stats.processes.list.slice(0,7).map(p=>(
                <tr key={p.pid}>
                  <td style={{fontWeight:600}}>{p.name} <span className="muted" style={{fontWeight:500}}>#{p.pid}</span></td>
                  <td className="num">{p.cpu.toFixed(1)}%</td>
                  <td className="num">{p.mem.toFixed(1)}%</td>
                  <td className="num">{fmtBytes(p.rss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

function CpuPage({stats, history, lang}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'}) {
  const { cpu, temps } = stats
  const perCore = cpu.perCore.length ? cpu.perCore : Array.from({length: cpu.cores}, (_,i)=>({core:i, usage: cpu.usage}))
  return (
    <>
      <div className="hdr"><div><h1>{t('cpu',lang)}</h1><p className="sub">{lang==='fa'?'بار پردازنده و مصرف هر هسته':'Processor load and per-core activity'}</p></div>
        <div className="pill neutral">{cpu.cores} cores</div>
      </div>
      <div className="grid2">
        <div className="card glass">
          <div className="ring-wrap">
            <Ring value={cpu.usage} color="var(--blue)" label="cpu" sub="usage" />
            <div className="ring-stats">
              <div className="statline"><span className="k">{t('model',lang)}</span><span className="v" style={{textAlign:'right'}}>{cpu.model}</span></div>
              <div className="statline"><span className="k">{lang==='fa'?'مصرف کل':'Overall usage'}</span><span className="v">{fmtPct(cpu.usage)}</span></div>
              <div className="statline"><span className="k">{lang==='fa'?'سرعت':'Speed'}</span><span className="v">{cpu.speedMHz ? cpu.speedMHz + ' MHz' : '—'}</span></div>
              <div className="statline"><span className="k">{t('load',lang)}</span><span className="v">{cpu.load1.toFixed(2)} · {cpu.load5.toFixed(2)} · {cpu.load15.toFixed(2)}</span></div>
              <div className="statline"><span className="k">{t('temp',lang)}</span><span className="v">{temps.main != null ? temps.main.toFixed(1) + ' °C' : '—'}</span></div>
              <div className="statline"><span className="k">{t('lastUpdate',lang)}</span><span className="v">{fmtClock(stats.time)}</span></div>
            </div>
          </div>
        </div>
        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'تاریخچه مصرف CPU':'CPU usage history'}</h2><p className="sub">{lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`}</p></div></div>
          <AreaChart yMax={100} yLabel={(v)=>v.toFixed(0)+'%'} series={[{name:'CPU', color:'#5a9ce8', data: history.map(h=>h.cpu)}]} />
        </div>
      </div>
      <div className="card glass">
        <div className="hdr"><div><h2>{t('perCore',lang)}</h2><p className="sub">{lang==='fa'?'مصرف تقریبی هر هسته منطقی':'Approximate usage per logical core'}</p></div></div>
        <div className="list">
          {perCore.map(c => (
            <div className="row" key={c.core}>
              <div className="name">Core {c.core}</div>
              <div className="mini-bar"><i style={{width: Math.max(0,Math.min(100,c.usage))+'%', background:'linear-gradient(90deg, var(--blue), var(--mint))'}}/></div>
              <div className="meta">{fmtPct(c.usage,0)}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function MemoryPage({stats, history, lang}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'}) {
  const { memory: m } = stats
  return (
    <>
      <div className="hdr"><div><h1>{t('memory',lang)}</h1><p className="sub">{lang==='fa'?'مصرف RAM و Swap':'RAM and swap usage'}</p></div>
        <div className="pill neutral">{fmtBytes(m.total)} total</div>
      </div>
      <div className="grid2">
        <div className="card glass">
          <div className="ring-wrap">
            <Ring value={m.usedPercent} color="var(--mint)" label="mem" sub="RAM used" />
            <div className="ring-stats">
              <div className="statline"><span className="k">{t('used',lang)}</span><span className="v">{fmtBytes(m.used)}</span></div>
              <div className="statline"><span className="k">{t('available',lang)}</span><span className="v">{fmtBytes(m.available)}</span></div>
              <div className="statline"><span className="k">Buffers / Cache</span><span className="v">{fmtBytes((m.buffers||0) + (m.cached||0))}</span></div>
              <div className="statline"><span className="k">{t('free',lang)}</span><span className="v">{fmtBytes(m.free)}</span></div>
            </div>
          </div>
          <div style={{marginTop:16}}>
            <div className="statline"><span className="k">Swap</span><span className="v">{m.swapTotal ? `${fmtBytes(m.swapUsed)} / ${fmtBytes(m.swapTotal)} (${fmtPct(m.swapPercent,0)})` : (lang==='fa'?'ندارد':'No swap')}</span></div>
            <div className="bar amber" style={{marginTop:8}}><i style={{width: (m.swapPercent||0)+'%'}}/></div>
          </div>
        </div>
        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'تاریخچه حافظه':'Memory history'}</h2><p className="sub">{lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`}</p></div></div>
          <AreaChart yMax={100} yLabel={(v)=>v.toFixed(0)+'%'} series={[{name:'Memory', color:'#6fe3c6', data: history.map(h=>h.mem)}]} />
        </div>
      </div>
      <div className="card glass">
        <div className="hdr"><div><h2>{lang==='fa'?'جزئیات مصرف':'Breakdown'}</h2><p className="sub">{lang==='fa'?'RAM چگونه استفاده شده':'How RAM is being used'}</p></div></div>
        <div className="list">
          {[
            {name:lang==='fa'?'برنامه‌ها/فعال':'Used by apps', value:m.used, color:'var(--mint)'},
            {name:'Buffers', value:m.buffers, color:'var(--blue)'},
            {name:'Cached / reclaimable', value:m.cached, color:'var(--amber)'},
            {name:lang==='fa'?'آزاد':'Free', value:m.free, color:'rgba(255,255,255,.25)'},
          ].map(row => (
            <div className="row" key={row.name}>
              <div className="name">{row.name}</div>
              <div className="mini-bar"><i style={{width: (m.total? (row.value/m.total*100):0)+'%', background: row.color}}/></div>
              <div className="meta">{fmtBytes(row.value)} ({fmtPct(m.total? row.value/m.total*100:0,0)})</div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function DisksPage({stats, history, lang, sessionDisk}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'; sessionDisk:{r:number;w:number}}) {
  const disks = stats.disks
  return (
    <>
      <div className="hdr"><div><h1>{t('disks',lang)}</h1><p className="sub">{lang==='fa'?'فضای ذخیره‌سازی و سرعت خواندن/نوشتن':'Storage devices and read/write throughput'}</p></div>
        <div className="pill neutral">{disks.length} volumes</div>
      </div>

      <div className="grid4">
        <StatCard label={lang==='fa'?'خواندن دیسک':'Disk read'} value={fmtBps(stats.diskIO.readSec)} note={lang==='fa'?`این نشست: ${fmtBytes(sessionDisk.r)}`:`This session: ${fmtBytes(sessionDisk.r)}`} pill={t('live',lang)} pillTone="good" />
        <StatCard label={lang==='fa'?'نوشتن دیسک':'Disk write'} value={fmtBps(stats.diskIO.writeSec)} note={lang==='fa'?`این نشست: ${fmtBytes(sessionDisk.w)}`:`This session: ${fmtBytes(sessionDisk.w)}`} pill={t('live',lang)} pillTone="good" />
        <StatCard label={lang==='fa'?'مجموع خوانده شده':'Total read'} value={stats.diskIO.totalRead!=null ? fmtBytes(stats.diskIO.totalRead) : '—'} note={lang==='fa'?'از زمان بوت (در صورت پشتیبانی)':'Since boot (if available)'} />
        <StatCard label={lang==='fa'?'مجموع نوشته شده':'Total written'} value={stats.diskIO.totalWrite!=null ? fmtBytes(stats.diskIO.totalWrite) : '—'} note={lang==='fa'?'از زمان بوت (در صورت پشتیبانی)':'Since boot (if available)'} />
      </div>

      <div className="card glass">
        <div className="hdr"><div><h2>{t('diskIO',lang)}</h2><p className="sub">{lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`}</p></div></div>
        <AreaChart yLabel={(v)=>fmtBytes(v)+'/s'} series={[
          {name:'Read', color:'#6fe3c6', data: history.map(h=>h.dr)},
          {name:'Write', color:'#ee7fac', data: history.map(h=>h.dw)},
        ]} />
        <div className="legend"><span><i className="linechip" style={{borderColor:'#6fe3c6'}}/>{t('read',lang)}</span><span><i className="linechip" style={{borderColor:'#ee7fac'}}/>{t('write',lang)}</span></div>
      </div>

      <div className="grid2e">
        {disks.map((d, i) => {
          const tone = d.usedPercent > 90 ? 'coral' : d.usedPercent > 75 ? 'amber' : ''
          const pillTone = d.usedPercent > 90 ? 'bad' : d.usedPercent > 75 ? 'neutral' : 'good'
          return (
            <div className="card glass" key={d.mount + i}>
              <div className="hdr">
                <div><h2 style={{fontSize:15}}>{d.mount}</h2><p className="sub">{d.fs}</p></div>
                <span className={`pill ${pillTone}`}>{fmtPct(d.usedPercent,0)}</span>
              </div>
              <div className="big-num">{fmtBytes(d.used)}</div>
              <div className="sub">{lang==='fa'?'استفاده از':'used of'} {fmtBytes(d.size)} · {fmtBytes(d.avail)} {lang==='fa'?'آزاد':'free'}</div>
              <div className={`bar ${tone}`} style={{marginTop:14}}><i style={{width: d.usedPercent+'%'}}/></div>
            </div>
          )
        })}
      </div>
      {disks.length === 0 && <div className="card glass"><div className="sub">No disk information available.</div></div>}
    </>
  )
}

function NetworkPage({stats, history, lang, sessionNet}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'; sessionNet:{rx:number;tx:number}}) {
  const n = stats.network
  return (
    <>
      <div className="hdr"><div><h1>{t('network',lang)}</h1><p className="sub">{lang==='fa'?'ترافیک شبکه و اطلاعات رابط‌ها':'Interface traffic and network details'}</p></div>
        <div className="pill neutral">{n.items.length} interfaces</div>
      </div>
      <div className="grid4">
        <StatCard label={t('download',lang)} value={fmtBps(n.totalRxSec)} note={lang==='fa'?`سرعت دریافت · این نشست: ${fmtBytes(sessionNet.rx)}`:`Current receive · Session: ${fmtBytes(sessionNet.rx)}`} pill="Live" pillTone="good" />
        <StatCard label={t('upload',lang)} value={fmtBps(n.totalTxSec)} note={lang==='fa'?`سرعت ارسال · این نشست: ${fmtBytes(sessionNet.tx)}`:`Current transmit · Session: ${fmtBytes(sessionNet.tx)}`} pill="Live" pillTone="good" />
        <StatCard label={lang==='fa'?'IP اصلی':'Primary IP'} value={n.primaryIp || '—'} note={n.primaryIface ? `${t('interface',lang)}: ${n.primaryIface}` : (lang==='fa'?'نامشخص':'Unknown')} />
        <StatCard label={lang==='fa'?'تاخیر شبکه (Latency)':'Latency'} value={n.latencyMs!=null ? n.latencyMs.toFixed(0)+' ms' : '—'} note={(n as any).pingHost ? `Ping: ${(n as any).pingHost}` : (lang==='fa'?'پینگ اینترنت (در صورت دسترس)':'Internet ping (when available)')} />
      </div>
      <div className="card glass">
        <div className="hdr"><div><h2>{lang==='fa'?'تاریخچه شبکه':'Throughput history'}</h2><p className="sub">{lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`}</p></div></div>
        <AreaChart yLabel={(v)=>fmtBytes(v)+'/s'} series={[
          {name:'Download', color:'#5a9ce8', data: history.map(h=>h.rx)},
          {name:'Upload', color:'#f2a600', data: history.map(h=>h.tx)},
        ]} />
        <div className="legend"><span><i className="linechip" style={{borderColor:'#5a9ce8'}}/>{t('download',lang)}</span><span><i className="linechip" style={{borderColor:'#f2a600'}}/>{t('upload',lang)}</span></div>
      </div>
      <div className="card glass">
        <div className="hdr"><div><h2>{lang==='fa'?'رابط‌های شبکه':'Interfaces'}</h2><p className="sub">{lang==='fa'?'جزئیات هر رابط':'Per-interface details'}</p></div></div>
        <table className="table">
          <thead><tr><th>{t('interface',lang)}</th><th>IP</th><th style={{textAlign:'right'}}>{t('download',lang)}</th><th style={{textAlign:'right'}}>{t('upload',lang)}</th><th style={{textAlign:'right'}}>{lang==='fa'?'دریافتی کل':'Received'}</th><th style={{textAlign:'right'}}>{lang==='fa'?'ارسالی کل':'Sent'}</th></tr></thead>
          <tbody>
            {n.items.map(it => (
              <tr key={it.iface}>
                <td style={{fontWeight:600}}>{it.iface} <span className="muted" style={{fontWeight:500}}>{it.ssid ? `· ${it.ssid}` : ''}{it.speedMbps ? ` · ${it.speedMbps} Mbps` : ''}</span></td>
                <td className="muted">{it.ip4 || '—'}</td>
                <td className="num">{fmtBps(it.rxSec)}</td>
                <td className="num">{fmtBps(it.txSec)}</td>
                <td className="num">{fmtBytes(it.rxBytes)}</td>
                <td className="num">{fmtBytes(it.txBytes)}</td>
              </tr>
            ))}
            {n.items.length===0 && <tr><td colSpan={6} className="muted">No active network interfaces detected.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

function GpuPage({stats, history, lang}:{stats:Stats; history:HistoryPoint[]; lang:'en'|'fa'}) {
  const gpus = stats.gpu.controllers || []
  const displays = stats.gpu.displays || []
  const hasUtil = gpus.some(g => g.utilizationGpu != null)
  return (
    <>
      <div className="hdr"><div><h1>{t('gpu',lang)}</h1><p className="sub">{lang==='fa'?'کارت گرافیک، VRAM و نمایشگرها':'Graphics cards, VRAM, and displays'}</p></div>
        <div className="pill neutral">{gpus.length} GPU(s)</div>
      </div>

      {gpus.length === 0 && (
        <div className="card glass"><div className="sub">{lang==='fa'?'GPU شناسایی نشد.': 'No GPU detected.'}</div></div>
      )}

      {gpus.map((g, idx) => (
        <div className="grid2" key={idx}>
          <div className="card glass">
            <div className="hdr"><div><h2 style={{fontSize:15}}>{g.model}</h2><p className="sub">{g.vendor || 'GPU'} {g.driverVersion ? `· Driver ${g.driverVersion}` : ''}</p></div>
              {g.temperatureGpu != null && <span className="pill neutral">{g.temperatureGpu} °C</span>}
            </div>
            <div className="ring-wrap">
              <Ring value={g.utilizationGpu ?? 0} color="var(--pink)" label={`gpu-${idx}`} sub={g.utilizationGpu!=null ? (lang==='fa'?'مصرف GPU':'GPU usage') : (lang==='fa'?'نامشخص':'N/A')} />
              <div className="ring-stats">
                <div className="statline"><span className="k">{lang==='fa'?'مصرف GPU':'GPU utilization'}</span><span className="v">{g.utilizationGpu!=null ? fmtPct(g.utilizationGpu,0) : '—'}</span></div>
                <div className="statline"><span className="k">{lang==='fa'?'مصرف VRAM':'Memory utilization'}</span><span className="v">{g.utilizationMemory!=null ? fmtPct(g.utilizationMemory,0) : '—'}</span></div>
                <div className="statline"><span className="k">VRAM</span><span className="v">{g.vram!=null ? `${g.vram} MB` : '—'}</span></div>
                <div className="statline"><span className="k">{t('temp',lang)}</span><span className="v">{g.temperatureGpu!=null ? `${g.temperatureGpu} °C` : '—'}</span></div>
                <div className="statline"><span className="k">{lang==='fa'?'توان':'Power'}</span><span className="v">{g.powerDraw!=null ? `${g.powerDraw} W` : '—'}</span></div>
              </div>
            </div>
            {g.utilizationGpu == null && <p className="sub" style={{marginTop:10}}>{t('noGpuUtil',lang)}</p>}
          </div>
          <div className="card glass">
            <div className="hdr"><div><h2>{lang==='fa'?'تاریخچه مصرف GPU':'GPU usage history'}</h2><p className="sub">{hasUtil ? (lang==='fa'?`آخرین ${stats.settings.historyMinutes} دقیقه`:`Last ${stats.settings.historyMinutes} minutes`) : (lang==='fa'?'داده مصرف GPU در دسترس نیست':'GPU usage data not available on this system')}</p></div></div>
            <AreaChart yMax={100} yLabel={(v)=>v.toFixed(0)+'%'} series={[{name:'GPU', color:'#ee7fac', data: history.map(h=>h.gpu ?? 0)}]} />
          </div>
        </div>
      ))}

      <div className="card glass">
        <div className="hdr"><div><h2>{lang==='fa'?'نمایشگرها':'Displays'}</h2><p className="sub">{lang==='fa'?'خروجی‌های تصویر متصل':'Connected displays'}</p></div></div>
        {displays.length === 0 ? <div className="sub">—</div> : (
          <table className="table">
            <thead><tr><th>{lang==='fa'?'نام':'Model'}</th><th>{lang==='fa'?'رزولوشن':'Resolution'}</th><th style={{textAlign:'right'}}>{lang==='fa'?'رفرش':'Refresh'}</th><th>{lang==='fa'?'اصلی':'Main'}</th></tr></thead>
            <tbody>
              {displays.map((d,i)=>(
                <tr key={i}>
                  <td style={{fontWeight:600}}>{d.model || `Display ${i+1}`}</td>
                  <td className="muted">{d.resolutionX && d.resolutionY ? `${d.resolutionX} x ${d.resolutionY}` : '—'}</td>
                  <td className="num">{d.currentRefreshRate ? `${d.currentRefreshRate} Hz` : '—'}</td>
                  <td>{d.main ? <span className="pill good">Main</span> : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

function ProcessesPage({stats, lang, sortBy, setSortBy}:{stats:Stats; lang:'en'|'fa'; sortBy:'cpu'|'mem'; setSortBy:(v:'cpu'|'mem')=>void}) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<number|null>(null)
  const [msg, setMsg] = useState('')
  const [selected, setSelected] = useState<Proc | null>(null)
  const [copied, setCopied] = useState('')
  const list = stats.processes.list
    .filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()) || String(p.pid).includes(q) || (p.user||'').toLowerCase().includes(q.toLowerCase()))
  const killProc = async (pid:number, name:string) => {
    if (!confirm(`${t('confirmKill',lang)}\n\n${name} (PID ${pid})`)) return
    setBusy(pid); setMsg('')
    try {
      const r = await fetch('/api/process/kill', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({pid, signal:'TERM'})})
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed')
      setMsg(lang==='fa' ? `سیگنال TERM به ${name} (#${pid}) ارسال شد` : `Sent TERM to ${name} (#${pid})`)
    } catch (e:any) {
      setMsg(`Error: ${e.message || e}`)
    } finally { setBusy(null) }
  }
  return (
    <>
      <div className="hdr">
        <div><h1>{t('processes',lang)}</h1><p className="sub">{lang==='fa'?'پردازش‌های در حال اجرا و مصرف منابع':'Running processes and resource usage'}</p></div>
        <div className="controls">
          <div className="pill neutral">{t('all',lang)}: {stats.processes.all}</div>
          <div className="pill neutral">Running: {stats.processes.running}</div>
        </div>
      </div>
      <div className="card glass">
        <div className="split">
          <div className="controls" style={{flex:1}}>
            <input className="input" placeholder={t('search',lang)} value={q} onChange={e=>setQ(e.target.value)} style={{minWidth:220, flex:1, maxWidth:360}} />
            <select className="input" value={sortBy} onChange={e=>setSortBy(e.target.value as any)}>
              <option value="cpu">{lang==='fa'?'مرتب‌سازی: CPU':'Sort: CPU'}</option>
              <option value="mem">{lang==='fa'?'مرتب‌سازی: حافظه':'Sort: Memory'}</option>
            </select>
          </div>
          {msg && <div className="sub">{msg}</div>}
        </div>
        <table className="table" style={{marginTop:12}}>
          <thead>
            <tr>
              <th>PID</th>
              <th>{lang==='fa'?'نام':'Name'}</th>
              <th>{t('user',lang)}</th>
              <th style={{textAlign:'right'}}>CPU %</th>
              <th style={{textAlign:'right'}}>MEM %</th>
              <th style={{textAlign:'right'}}>RSS</th>
              <th>{t('status',lang)}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map(p => (
              <tr key={p.pid}>
                <td className="muted mono">{p.pid}</td>
                <td style={{fontWeight:600, cursor:'pointer'}} title={p.command || p.name} onClick={()=>setSelected(p)}>{p.name}</td>
                <td className="muted">{p.user || '—'}</td>
                <td className="num" style={{color: p.cpu>50 ? 'var(--coral)' : undefined}}>{p.cpu.toFixed(1)}</td>
                <td className="num" style={{color: p.mem>20 ? 'var(--amber)' : undefined}}>{p.mem.toFixed(1)}</td>
                <td className="num">{fmtBytes(p.rss)}</td>
                <td className="muted">{p.state || '—'}</td>
                <td style={{textAlign:'right'}}>
                  <button className="btn danger small" disabled={busy===p.pid} onClick={()=>killProc(p.pid, p.name)}>{busy===p.pid ? '…' : t('kill',lang)}</button>
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={8} className="muted">{lang==='fa'?'پردازشی پیدا نشد.':'No processes found.'}</td></tr>}
          </tbody>
        </table>
        <p className="sub" style={{marginTop:10}}>{lang==='fa'?'پایان دادن پردازش سیگنال TERM میفرستد (با تأیید).':'Ending a process sends SIGTERM (with confirmation).'}</p>
      </div>

      {selected && (
        <div className="card glass" style={{marginTop:16}}>
          <div className="hdr"><div><h2>{lang==='fa'?'جزئیات پردازش':'Process details'}</h2><p className="sub">{selected.name} · PID {selected.pid}</p></div>
            <div className="controls">
              {copied && <span className="pill good">{copied}</span>}
              <button className="btn" type="button" onClick={()=>{ navigator.clipboard?.writeText(String(selected.pid)); setCopied(t('copied',lang)) }}>Copy PID</button>
              <button className="btn" type="button" onClick={()=>{ navigator.clipboard?.writeText(selected.command || selected.name); setCopied(t('copied',lang)) }}>Copy Command</button>
              <button className="btn" type="button" onClick={()=>setSelected(null)}>{lang==='fa'?'بستن':'Close'}</button>
            </div>
          </div>
          <div className="kv">
            <div className="k">PID</div><div className="v mono">{selected.pid}</div>
            <div className="k">{lang==='fa'?'نام':'Name'}</div><div className="v">{selected.name}</div>
            <div className="k">{lang==='fa'?'کاربر':'User'}</div><div className="v">{selected.user || '—'}</div>
            <div className="k">CPU</div><div className="v">{selected.cpu.toFixed(2)}%</div>
            <div className="k">MEM</div><div className="v">{selected.mem.toFixed(2)}%</div>
            <div className="k">RSS</div><div className="v">{fmtBytes(selected.rss)}</div>
            <div className="k">{lang==='fa'?'وضعیت':'Status'}</div><div className="v">{selected.state || '—'}</div>
            <div className="k">{lang==='fa'?'شروع':'Started'}</div><div className="v">{selected.started || '—'}</div>
            <div className="k">Command</div><div className="v" style={{fontSize:12, wordBreak:'break-all'}}>{selected.command || '—'}</div>
          </div>
        </div>
      )}
    </>
  )
}

function BatteryPage({stats, lang}:{stats:Stats; lang:'en'|'fa'}) {
  const b = stats.battery
  if (!b.hasBattery) {
    return (
      <>
        <div className="hdr"><div><h1>{t('battery',lang)}</h1><p className="sub">{lang==='fa'?'وضعیت باتری و برق':'Battery and power status'}</p></div></div>
        <div className="card glass">
          <div className="big-num">AC</div>
          <p className="sub">{t('noBattery',lang)} {lang==='fa'?'این سیستم احتمالاً دسکتاپ است.':'This system appears to be a desktop or AC-powered device.'}</p>
        </div>
      </>
    )
  }
  const cap = b.capacity ?? 0
  const tone = cap < 20 ? 'coral' : cap < 50 ? 'amber' : 'green'
  return (
    <>
      <div className="hdr"><div><h1>{t('battery',lang)}</h1><p className="sub">{lang==='fa'?'وضعیت باتری و سلامت آن':'Battery status and health'}</p></div>
        <div className={`pill ${cap < 20 && !b.acConnected ? 'bad' : 'good'}`}>{b.status}</div>
      </div>
      <div className="grid2">
        <div className="card glass">
          <div className="ring-wrap">
            <Ring value={cap} color={cap < 20 ? 'var(--coral)' : cap < 50 ? 'var(--amber)' : 'var(--green)'} label="bat" sub={t('charge',lang)} />
            <div className="ring-stats">
              <div className="statline"><span className="k">{t('status',lang)}</span><span className="v">{b.status}</span></div>
              <div className="statline"><span className="k">{t('charge',lang)}</span><span className="v">{cap}%</span></div>
              <div className="statline"><span className="k">{lang==='fa'?'زمان باقی‌مانده':'Time remaining'}</span><span className="v">{fmtTimeLeft(b.timeRemainingMin)}</span></div>
              <div className="statline"><span className="k">{t('power',lang)}</span><span className="v">{b.powerW != null ? b.powerW.toFixed(1) + ' W' : '—'}</span></div>
              <div className="statline"><span className="k">AC</span><span className="v">{b.acConnected ? (lang==='fa'?'متصل':'Connected') : (lang==='fa'?'قطع':'Disconnected')}</span></div>
            </div>
          </div>
          <div className="bar" style={{marginTop:16}}><i style={{width: cap+'%', background: tone==='coral' ? 'linear-gradient(90deg,#ffb39e,var(--coral))' : tone==='amber' ? 'linear-gradient(90deg,#ffd36a,var(--amber))' : 'linear-gradient(90deg,#a6f0b0,var(--green))'}}/></div>
        </div>
        <div className="card glass">
          <div className="hdr"><div><h2>{lang==='fa'?'جزئیات باتری':'Battery details'}</h2><p className="sub">{lang==='fa'?'سلامت و مشخصات':'Health and identification'}</p></div></div>
          <div className="kv" style={{marginTop:10}}>
            <div className="k">{lang==='fa'?'نام':'Name'}</div><div className="v">{b.name || '—'}</div>
            <div className="k">{t('healthLabel',lang)}</div><div className="v">{b.healthPercent != null ? b.healthPercent.toFixed(1) + '%' : '—'}</div>
            <div className="k">{lang==='fa'?'ظرفیت فعلی':'Current capacity'}</div><div className="v">{b.energyNowWh != null ? b.energyNowWh.toFixed(1) + ' Wh' : '—'}</div>
            <div className="k">{lang==='fa'?'ظرفیت کامل':'Full capacity'}</div><div className="v">{b.energyFullWh != null ? b.energyFullWh.toFixed(1) + ' Wh' : '—'}</div>
            <div className="k">{lang==='fa'?'ظرفیت طراحی':'Design capacity'}</div><div className="v">{b.energyFullDesignWh != null ? b.energyFullDesignWh.toFixed(1) + ' Wh' : '—'}</div>
            <div className="k">{t('cycles',lang)}</div><div className="v">{b.cycleCount ?? '—'}</div>
            <div className="k">{lang==='fa'?'فناوری':'Technology'}</div><div className="v">{b.technology || '—'}</div>
            <div className="k">{lang==='fa'?'سازنده':'Manufacturer'}</div><div className="v">{b.manufacturer || '—'}</div>
            <div className="k">{lang==='fa'?'ولتاژ':'Voltage'}</div><div className="v">{b.voltageV != null ? b.voltageV.toFixed(2) + ' V' : '—'}</div>
          </div>
        </div>
      </div>
    </>
  )
}

function SettingsPage({settings, onSave, lang, saveMsg, alertLog}:{settings:Settings; onSave:(s:Settings)=>void; lang:'en'|'fa'; saveMsg:string; alertLog:any[]}) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [botMsg, setBotMsg] = useState('')
  const [botBusy, setBotBusy] = useState(false)
  const [diag, setDiag] = useState<any>(null)
  useEffect(()=>{ setDraft(settings) }, [settings])
  const set = <K extends keyof Settings>(k:K, v:Settings[K]) => setDraft(d => ({...d, [k]: v}))
  const setTh = (k:keyof Settings['thresholds'], v:number) => setDraft(d => ({...d, thresholds:{...d.thresholds, [k]: v}}))
  const tg = draft.telegram || {enabled:false,provider:'telegram' as const,botToken:'',chatId:'',sendOnStartup:true,sendAlerts:true,sendDeviceEvents:true,sendSummary:false}
  const setTg = (patch: Partial<NonNullable<Settings['telegram']>>) => setDraft(d => ({...d, telegram: { ...(d.telegram || tg), ...patch }}))

  const exportLink = (fmt:'json'|'csv') => `/api/export?format=${fmt}&minutes=${draft.historyMinutes}`

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], {type:'application/json'})
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'system-monitor-settings.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const importSettings = async (file: File | null) => {
    if (!file) return
    try {
      const txt = await file.text()
      const j = JSON.parse(txt)
      const next = { ...draft, ...j }
      setDraft(next)
      setBotMsg(lang==='fa'?'تنظیمات وارد شد (ذخیره را بزنید)':'Settings imported (click Save)')
    } catch (e:any) {
      setBotMsg((lang==='fa'?'خطا: ':'Error: ') + (e.message || e))
    }
  }

  const resetDefaults = () => {
    const d: Settings = { refreshMs:2000, historyMinutes:30, theme:'dark', defaultPage:'overview', language:lang, alertsEnabled:true, thresholds:{cpu:85,memory:85,disk:90,temp:85,batteryLow:20}, telegram:{enabled:false,provider:'telegram',botToken:'',chatId:'',sendOnStartup:true,sendAlerts:true,sendDeviceEvents:true,sendSummary:false}, notifications:{desktop:false,onAlerts:true,onDeviceEvents:true,onRecovery:true}, pingHost:'1.1.1.1', autostart:false, compact:false, clock24:true, alertProfile:'normal' }
    setDraft(d)
    setBotMsg(lang==='fa'?'پیش‌فرض‌ها اعمال شد (ذخیره را بزنید)':'Defaults restored (click Save)')
  }

  const runSelfTest = async () => {
    setBotBusy(true); setBotMsg('')
    try {
      const r = await fetch('/api/diagnostics')
      const j = await r.json()
      if (!r.ok || j.ok === false) throw new Error(j.error || 'Diagnostics failed')
      setDiag(j)
      setBotMsg(t('selfTestOk', lang))
    } catch (e:any) {
      setBotMsg((lang==='fa'?'خطا: ':'Error: ') + (e.message || e))
    } finally { setBotBusy(false) }
  }

  const notif = draft.notifications || {desktop:false,onAlerts:true,onDeviceEvents:true,onRecovery:true}
  const setNotif = (patch: Partial<NonNullable<Settings['notifications']>>) => setDraft(d => ({...d, notifications: { ...(d.notifications || notif), ...patch }}))

  const requestNotifPermission = async () => {
    try {
      if (typeof Notification === 'undefined') { setBotMsg(lang==='fa'?'این محیط نوتیفیکیشن را پشتیبانی نمی‌کند':'Notifications are not supported in this environment'); return }
      const p = await Notification.requestPermission()
      setNotifPerm(p)
      if (p === 'granted') {
        setNotif({desktop:true})
        setBotMsg(lang==='fa'?'مجوز نوتیفیکیشن داده شد':'Notification permission granted')
      } else {
        setBotMsg(lang==='fa'?'مجوز نوتیفیکیشن داده نشد':'Notification permission not granted')
      }
    } catch (e:any) {
      setBotMsg((lang==='fa'?'خطا: ':'Error: ') + (e.message || e))
    }
  }

  const testDesktopNotif = () => {
    try {
      if (typeof Notification === 'undefined') { setBotMsg(lang==='fa'?'پشتیبانی نمی‌شود':'Not supported'); return }
      if (Notification.permission !== 'granted') { setBotMsg(lang==='fa'?'ابتدا مجوز اعلان را بدهید':'Please allow notification permission first'); return }
      new Notification(lang==='fa'?'تست نوتیفیکیشن':'Test notification', { body: lang==='fa'?'نوتیفیکیشن دسکتاپ فعال است.':'Desktop notifications are working.' })
      setBotMsg(lang==='fa'?'نوتیفیکیشن تست ارسال شد':'Test notification sent')
    } catch (e:any) { setBotMsg((lang==='fa'?'خطا: ':'Error: ') + (e.message || e)) }
  }

  const testBot = async () => {
    setBotBusy(true); setBotMsg('')
    try {
      await onSave(draft)
      const r = await fetch('/api/telegram/test', { method:'POST' })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed')
      setBotMsg((lang==='fa' ? 'اتصال برقرار شد' : 'Connected') + (j.bot ? ` (@${j.bot})` : '') + '. ' + t('testSent',lang))
    } catch (e:any) {
      setBotMsg((lang==='fa' ? 'خطا: ' : 'Error: ') + (e.message || e))
    } finally { setBotBusy(false) }
  }

  const detectChat = async () => {
    setBotBusy(true); setBotMsg('')
    try {
      await onSave(draft)
      const r = await fetch('/api/telegram/detect-chat', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ botToken: tg.botToken, provider: tg.provider || 'telegram' }) })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed')
      const chatId = j.chatId || j.chats?.[0]?.id
      if (!chatId) throw new Error('No chat found')
      const next = { ...draft, telegram: { ...(draft.telegram || tg), chatId: String(chatId) } }
      setDraft(next)
      await onSave(next)
      const name = j.chats?.[0]?.name ? ` (${j.chats[0].name})` : ''
      setBotMsg((lang==='fa' ? 'Chat ID پیدا شد' : 'Chat ID detected') + name + ': ' + chatId)
    } catch (e:any) {
      setBotMsg((lang==='fa' ? 'خطا: ' : 'Error: ') + (e.message || e))
    } finally { setBotBusy(false) }
  }

  return (
    <>
      <div className="hdr">
        <div><h1>{t('settings',lang)}</h1><p className="sub">{lang==='fa'?'شخصی‌سازی رفتار و ظاهر برنامه':'Customize how the monitor behaves and looks'}</p></div>
        <div className="controls">
          {saveMsg && <span className="pill good">{saveMsg}</span>}
          <button className="btn" onClick={()=>onSave(draft)}>{t('save',lang)}</button>
        </div>
      </div>

      <div className="settings-grid">
        <div className="card glass">
          <div className="hdr"><div><h2>{t('general',lang)}</h2><p className="sub">{lang==='fa'?'بروزرسانی و صفحه پیش‌فرض':'Refresh and defaults'}</p></div></div>
          <div className="field">
            <label>{t('refreshInterval',lang)}</label>
            <select className="input" value={draft.refreshMs} onChange={e=>set('refreshMs', Number(e.target.value))}>
              <option value={1000}>1 {t('seconds',lang)}</option>
              <option value={2000}>2 {t('seconds',lang)}</option>
              <option value={3000}>3 {t('seconds',lang)}</option>
              <option value={5000}>5 {t('seconds',lang)}</option>
              <option value={10000}>10 {t('seconds',lang)}</option>
            </select>
          </div>
          <div className="field">
            <label>{t('history',lang)}</label>
            <select className="input" value={draft.historyMinutes} onChange={e=>set('historyMinutes', Number(e.target.value))}>
              <option value={5}>5 {t('minutes',lang)}</option>
              <option value={30}>30 {t('minutes',lang)}</option>
              <option value={60}>60 {t('minutes',lang)}</option>
            </select>
          </div>
          <div className="field">
            <label>{t('defaultPage',lang)}</label>
            <select className="input" value={draft.defaultPage} onChange={e=>set('defaultPage', e.target.value as Page)}>
              {(['overview','cpu','memory','disks','network','gpu','devices','processes','battery','settings'] as Page[]).map(p=> <option key={p} value={p}>{t(p, lang)}</option>)}
            </select>
          </div>
          <div className="field" style={{marginTop:16}}>
            <label style={{display:'flex',alignItems:'center',gap:10}}>
              <input type="checkbox" checked={draft.alertsEnabled} onChange={e=>set('alertsEnabled', e.target.checked)} />
              {t('enableAlerts',lang)}
            </label>
          </div>
          <div className="field">
            <label>{t('pingTarget',lang)}</label>
            <input className="input" value={draft.pingHost || '1.1.1.1'} onChange={e=>set('pingHost', e.target.value)} placeholder="1.1.1.1" />
          </div>
          <div className="field">
            <label>{t('alertProfile',lang)}</label>
            <select className="input" value={draft.alertProfile || 'normal'} onChange={e=>set('alertProfile', e.target.value as any)}>
              <option value="silent">{t('profileSilent',lang)}</option>
              <option value="normal">{t('profileNormal',lang)}</option>
              <option value="critical">{t('profileCritical',lang)}</option>
            </select>
          </div>
          <div className="field" style={{marginTop:10,display:'flex',flexDirection:'column',gap:8}}>
            <label style={{display:'flex',alignItems:'center',gap:10}}>
              <input type="checkbox" checked={!!draft.compact} onChange={e=>set('compact', e.target.checked)} />
              {t('compactMode',lang)}
            </label>
            <label style={{display:'flex',alignItems:'center',gap:10}}>
              <input type="checkbox" checked={draft.clock24 !== false} onChange={e=>set('clock24', e.target.checked)} />
              {t('clock24',lang)}
            </label>
          </div>
          <div className="field">
            <label style={{display:'flex',alignItems:'center',gap:10}}>
              <input type="checkbox" checked={!!draft.autostart} onChange={e=>set('autostart', e.target.checked)} disabled={!settings.autostartSupported} />
              {t('autostartOn',lang)}
            </label>
            <div className="sub">{settings.autostartSupported ? (settings.autostartEnabled ? (lang==='fa'?'وضعیت: فعال':'Status: enabled') : (lang==='fa'?'وضعیت: غیرفعال':'Status: disabled')) : t('autostartUnsupported',lang)}</div>
          </div>
        </div>

        <div className="card glass">
          <div className="hdr"><div><h2>{t('appearance',lang)}</h2><p className="sub">{lang==='fa'?'زبان و تم':'Language and theme'}</p></div></div>
          <div className="field">
            <label>{t('language',lang)}</label>
            <select className="input" value={draft.language} onChange={e=>set('language', e.target.value as any)}>
              <option value="en">English</option>
              <option value="fa">فارسی</option>
            </select>
          </div>
          <div className="field">
            <label>{t('theme',lang)}</label>
            <select className="input" value={draft.theme} onChange={e=>set('theme', e.target.value as any)}>
              <option value="dark">{t('dark',lang)}</option>
              <option value="light">{t('light',lang)}</option>
              <option value="auto">{t('auto',lang)}</option>
            </select>
          </div>

          <div className="hdr" style={{marginTop:18}}><div><h2>{t('thresholds',lang)}</h2><p className="sub">{lang==='fa'?'برای هشدارها استفاده می‌شود':'Used for alerts and health score'}</p></div></div>
          {[
            {k:'cpu' as const, label:'CPU %', min:50, max:100},
            {k:'memory' as const, label:'Memory %', min:50, max:100},
            {k:'disk' as const, label:'Disk %', min:50, max:100},
            {k:'temp' as const, label:'Temp °C', min:50, max:120},
            {k:'batteryLow' as const, label:'Battery low %', min:5, max:80},
          ].map(x => (
            <div className="field" key={x.k}>
              <label>{x.label}: <span className="mono">{draft.thresholds[x.k]}</span></label>
              <input className="input" type="range" min={x.min} max={x.max} value={draft.thresholds[x.k]} onChange={e=>setTh(x.k, Number(e.target.value))} />
            </div>
          ))}
        </div>
      </div>

      <div className="card glass" style={{marginTop:16}}>
        <div className="hdr">
          <div><h2>{t('desktopNotif',lang)}</h2><p className="sub">{t('desktopNotifSub',lang)}</p></div>
          <div className="controls">
            <span className={`pill ${ (typeof Notification!=='undefined' && Notification.permission==='granted') ? 'good' : (typeof Notification!=='undefined' && Notification.permission==='denied') ? 'bad' : 'neutral'}`}>
              {t('notifPermission',lang)}: {typeof Notification==='undefined' ? 'N/A' : Notification.permission==='granted' ? t('notifGranted',lang) : Notification.permission==='denied' ? t('notifDenied',lang) : t('notifDefault',lang)}
            </span>
            <button className="btn" type="button" onClick={requestNotifPermission}>{t('requestPermission',lang)}</button>
            <button className="btn" type="button" onClick={testDesktopNotif}>{t('testNotif',lang)}</button>
          </div>
        </div>
        <div className="settings-grid">
          <div>
            <div className="field">
              <label style={{display:'flex',alignItems:'center',gap:10}}>
                <input type="checkbox" checked={!!notif.desktop} onChange={e=>setNotif({desktop:e.target.checked})} />
                {t('enableDesktopNotif',lang)}
              </label>
            </div>
            <div className="sub">{lang==='fa' ? 'برای دریافت اعلان، مجوز مرورگر/سیستم باید Allow باشد. در حالت App Window هم کار می‌کند.' : 'Browser/system permission must be allowed. Works in the app window mode too.'}</div>
          </div>
          <div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={notif.onAlerts !== false} onChange={e=>setNotif({onAlerts:e.target.checked})} />{t('notifOnAlerts',lang)}</label></div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={notif.onDeviceEvents !== false} onChange={e=>setNotif({onDeviceEvents:e.target.checked})} />{t('notifOnDevices',lang)}</label></div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={notif.onRecovery !== false} onChange={e=>setNotif({onRecovery:e.target.checked})} />{t('notifOnRecovery',lang)}</label></div>
          </div>
        </div>
      </div>

      <div className="card glass" style={{marginTop:16}}>
        <div className="hdr">
          <div><h2>{t('bot',lang)}</h2><p className="sub">{t('botSub',lang)}</p></div>
          <div className="controls">
            {botMsg && <span className={`pill ${botMsg.startsWith('Error') || botMsg.startsWith('خطا') ? 'bad' : 'good'}`}>{botMsg}</span>}
            <button className="btn" onClick={testBot} disabled={botBusy}>{botBusy ? '...' : t('testBot',lang)}</button>
          </div>
        </div>
        <p className="sub" style={{marginBottom:10}}>{t('botHelp',lang)}</p>
        <div className="settings-grid">
          <div>
            <div className="field">
              <label style={{display:'flex',alignItems:'center',gap:10}}>
                <input type="checkbox" checked={!!tg.enabled} onChange={e=>setTg({enabled:e.target.checked})} />
                {t('enableBot',lang)}
              </label>
            </div>
            <div className="field">
              <label>{t('provider',lang)}</label>
              <select className="input" value={tg.provider || 'telegram'} onChange={e=>setTg({provider: e.target.value as any})}>
                <option value="telegram">Telegram</option>
                <option value="bale">Bale (بله)</option>
              </select>
            </div>
            <div className="field">
              <label>{t('botToken',lang)}</label>
              <input className="input" type="password" placeholder="123456:ABC..." value={tg.botToken} onChange={e=>setTg({botToken:e.target.value})} />
            </div>
            <div className="field">
              <label>{t('chatId',lang)}</label>
              <div style={{display:'flex', gap:8, alignItems:'center'}}>
                <input className="input" placeholder="123456789" value={tg.chatId} onChange={e=>setTg({chatId:e.target.value})} style={{flex:1}} />
                <button className="btn" onClick={detectChat} disabled={botBusy} type="button">{lang==='fa'?'تشخیص خودکار':'Auto-detect'}</button>
              </div>
              <div className="sub">{t('detectHelp',lang)}</div>
            </div>
          </div>
          <div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={tg.sendOnStartup !== false} onChange={e=>setTg({sendOnStartup:e.target.checked})} />{t('sendOnStartup',lang)}</label></div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={tg.sendAlerts !== false} onChange={e=>setTg({sendAlerts:e.target.checked})} />{t('sendAlertsBot',lang)}</label></div>
            <div className="field"><label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={tg.sendDeviceEvents !== false} onChange={e=>setTg({sendDeviceEvents:e.target.checked})} />{t('sendDeviceEvents',lang)}</label></div>
            <div className="sub" style={{marginTop:14}}>
              {lang==='fa'
                ? 'راهنما: 1) در BotFather ربات بسازید و توکن را بگذارید. 2) به ربات یک پیام بدهید. 3) روی «تشخیص خودکار» بزنید تا Chat ID پر شود. 4) ذخیره و سپس «تست اتصال».'
                : 'Guide: 1) Create a bot in BotFather and paste the token. 2) Send any message to your bot. 3) Click Auto-detect to fill Chat ID. 4) Save, then Test connection.'}
            </div>
          </div>
        </div>

      </div>

      <div className="card glass" style={{marginTop:16}}>
        <div className="hdr">
          <div><h2>{t('export',lang)} / {lang==='fa'?'ابزارها':'Tools'}</h2><p className="sub">{lang==='fa'?'خروجی/ورود تنظیمات، ریست و خودآزمایی':'Export/import settings, reset, diagnostics and data export'}</p></div>
          <div className="controls">
            <a className="btn" href={exportLink('json')} target="_blank" rel="noreferrer">Export JSON</a>
            <a className="btn" href={exportLink('csv')} target="_blank" rel="noreferrer">Export CSV</a>
            <button className="btn" type="button" onClick={exportSettings}>{t('exportSettings',lang)}</button>
            <label className="btn" style={{cursor:'pointer'}}>
              {t('importSettings',lang)}
              <input type="file" accept="application/json" style={{display:'none'}} onChange={e=>importSettings(e.target.files?.[0] || null)} />
            </label>
            <button className="btn" type="button" onClick={resetDefaults}>{t('resetDefaults',lang)}</button>
            <button className="btn" type="button" onClick={runSelfTest} disabled={botBusy}>{t('selfTest',lang)}</button>
          </div>
        </div>
        <p className="sub">{lang==='fa'?`فایل خروجی شامل ${draft.historyMinutes} دقیقه تاریخچه اخیر است.`:`Export includes the last ${draft.historyMinutes} minutes of history.`}</p>
        {diag && (
          <div style={{marginTop:12}} className="kv">
            <div className="k">Platform</div><div className="v">{diag.platform} / Node {diag.node}</div>
            <div className="k">Data dir</div><div className="v" style={{fontSize:12}}>{diag.dataDir}</div>
            <div className="k">Autostart</div><div className="v">{diag.autostart?.supported ? (diag.autostart?.enabled ? 'enabled' : 'disabled') : 'not supported'}</div>
            <div className="k">GPU utilization support</div><div className="v">{diag.gpuUtilSupported ? 'yes' : 'no (driver/OS did not report)'}</div>
            <div className="k">Ping target</div><div className="v">{diag.pingHost} ({diag.network?.latencyMs != null ? `${diag.network.latencyMs} ms` : '—'})</div>
            <div className="k">Telegram</div><div className="v">{diag.telegram?.enabled ? `${diag.telegram.provider} (token:${diag.telegram.hasToken?'yes':'no'}, chat:${diag.telegram.hasChatId?'yes':'no'})` : 'disabled'}</div>
          </div>
        )}
      </div>

      <div className="card glass" style={{marginTop:16}}>
        <div className="hdr"><div><h2>{t('alertHistory',lang)}</h2><p className="sub">{lang==='fa'?'هشدارها و رویدادهای اخیر (همچنین برای ارسال به بات استفاده می‌شود)':'Recent alerts/events (also mirrored to bot when enabled)'}</p></div></div>
        {(!alertLog || alertLog.length===0) ? <div className="sub">{t('noAlertHistory',lang)}</div> : (
          <table className="table">
            <thead><tr><th>{lang==='fa'?'زمان':'Time'}</th><th>{lang==='fa'?'نوع':'Type'}</th><th>{lang==='fa'?'سطح':'Level'}</th><th>{lang==='fa'?'پیام':'Message'}</th></tr></thead>
            <tbody>
              {alertLog.slice(0,20).map((a:any, i:number)=>(
                <tr key={i}>
                  <td className="muted mono">{fmtClock(a.time)}</td>
                  <td>{a.type}</td>
                  <td><span className={`pill ${a.level==='critical'?'bad':a.level==='warn'?'warn':'neutral'}`}>{a.level}</span></td>
                  <td>{a.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card glass" style={{marginTop:16}}>
        <div className="hdr"><div><h2>{lang==='fa'?'درباره':'About'}</h2><p className="sub">System Monitor</p></div></div>
        <div className="kv" style={{marginTop:8}}>
          <div className="k">{lang==='fa'?'نسخه':'Version'}</div><div className="v mono">1.1.0</div>
        </div>
      </div>
    </>
  )
}

function DevicesPage({stats, lang}:{stats:Stats; lang:'en'|'fa'}) {
  const d = stats.devices
  const ext = d.removable || []
  const evs = d.events || []
  const newConnected = evs[0]?.type === 'connected'
  return (
    <>
      <div className="hdr">
        <div><h1>{t('devices',lang)}</h1><p className="sub">{t('devicesSub',lang)}</p></div>
        <div className="controls">
          <div className={`pill ${newConnected ? 'good' : 'neutral'}`}>{t('connected',lang)}: {d.counts?.removable ?? 0}</div>
          <div className="pill neutral">USB: {d.counts?.usb ?? 0}</div>
          <div className="pill neutral">{lang==='fa'?'ذخیره':'Storage'}: {d.counts?.storage ?? 0}</div>
        </div>
      </div>

      <div className="grid4">
        <StatCard label={lang==='fa'?'دستگاه‌های USB':'USB devices'} value={String(d.counts?.usb ?? 0)} note={lang==='fa'?' شناسایی‌شده توسط سیستم':'Detected by the OS'} pill="USB" pillTone="good" />
        <StatCard label={t('externalStorage',lang)} value={String(d.counts?.removable ?? 0)} note={lang==='fa'?'فلش/دیسک قابل جدا شدن':'Flash drives / removable disks'} pill={d.counts?.removable ? t('connected',lang) : (lang==='fa'?'خالی':'None')} pillTone={d.counts?.removable ? 'good' : 'neutral'} />
        <StatCard label={lang==='fa'?'همه ذخیره‌ها':'All storage'} value={String(d.counts?.storage ?? 0)} note={lang==='fa'?'دیسک و پارتیشن':'Disks and partitions'} />
        <StatCard label={t('recentActivity',lang)} value={String(evs.length)} note={evs[0] ? `${evs[0].name} · ${fmtClock(evs[0].time)}` : '—'} pill={evs[0]?.type === 'connected' ? t('connected',lang) : evs[0]?.type === 'disconnected' ? t('disconnected',lang) : '—'} pillTone={evs[0]?.type === 'connected' ? 'good' : evs[0]?.type === 'disconnected' ? 'warn' : 'neutral'} />
      </div>

      <div className="card glass">
        <div className="hdr">
          <div><h2>{t('recentActivity',lang)}</h2><p className="sub">{lang==='fa'?'اتصال/قطع دستگاه‌ها به محض شناسایی':'Connect/disconnect events are detected automatically'}</p></div>
        </div>
        {evs.length === 0 ? (
          <div className="sub">{lang==='fa'?'هیچ رویدادی ثبت نشده است.':'No events recorded yet. Plug in a USB device to see it here.'}</div>
        ) : (
          <div className="list">
            {evs.slice(0,6).map((e,i)=>(
              <div className="row" key={e.key + e.time + i}>
                <div className="name" style={{color: e.type==='connected' ? 'var(--good)' : 'var(--amber)'}}>
                  {e.type === 'connected' ? '＋' : '−'} {e.name}
                </div>
                <div className="meta" style={{textAlign:'left', color:'var(--muted)'}}>{e.kind}</div>
                <div className="meta">{fmtClock(e.time)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid2e">
        <div className="card glass">
          <div className="hdr"><div><h2>{t('externalStorage',lang)}</h2><p className="sub">{lang==='fa'?'فلش و دیسک‌های متصل':'Attached flash drives and removable disks'}</p></div></div>
          {ext.length === 0 ? (
            <div className="sub">{t('noDevices',lang)}</div>
          ) : (
            <div className="list">
              {ext.map(s => (
                <div className="card glass" key={s.key} style={{padding:16, borderRadius:16}}>
                  <div className="split">
                    <div>
                      <div style={{fontWeight:700, fontSize:14}}>{s.mount ? `${s.name} · ${s.mount}` : s.name}</div>
                      <div className="sub" style={{marginTop:4}}>{[s.device, s.fsType, s.type].filter(Boolean).join(' · ') || '—'}</div>
                    </div>
                    <span className={`pill ${s.usedPercent != null && s.usedPercent > 90 ? 'bad' : 'good'}`}>{fmtPct(s.usedPercent ?? 0,0)}</span>
                  </div>
                  <div className="sub" style={{marginTop:8}}>{fmtBytes(s.used ?? 0)} / {fmtBytes(s.size)} · {fmtBytes(s.available ?? 0)} {lang==='fa'?'آزاد':'free'}</div>
                  <div className={`bar ${(s.usedPercent ?? 0)>90 ? 'coral' : (s.usedPercent ?? 0)>75 ? 'amber' : ''}`} style={{marginTop:8}}><i style={{width: Math.max(0,Math.min(100,s.usedPercent ?? 0))+'%'}}/></div>
                </div>
              ))}
            </div>
          )}
          <p className="sub" style={{marginTop:12}}>{t('ejectNote',lang)}</p>
        </div>

        <div className="card glass">
          <div className="hdr"><div><h2>{t('usbs',lang)}</h2><p className="sub">{lang==='fa'?'دستگاه‌های_USB شناسایی‌شده':'USB devices reported by the system'}</p></div></div>
          {d.usb.length === 0 ? (
            <div className="sub">{t('noDevices',lang)}</div>
          ) : (
            <table className="table">
              <thead><tr><th>{lang==='fa'?'نام':'Name'}</th><th>{lang==='fa'?'سازنده':'Vendor'}</th><th>{lang==='fa'?'نوع':'Type'}</th><th>{lang==='fa'?'قابل جدا شدن':'Removable'}</th></tr></thead>
              <tbody>
                {d.usb.slice(0,15).map(u => (
                  <tr key={u.key}>
                    <td style={{fontWeight:600}}>{u.name}</td>
                    <td className="muted">{u.vendor || '—'}</td>
                    <td className="muted">{u.type || '—'}</td>
                    <td>{u.removable === true ? <span className="pill good">{lang==='fa'?'بله':'Yes'}</span> : u.removable === false ? <span className="muted">{lang==='fa'?'خیر':'No'}</span> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="card glass">
        <div className="hdr"><div><h2>{t('allStorage',lang)}</h2><p className="sub">{lang==='fa'?'همه دیسک‌ها و پارتیشن‌های شناسایی‌شده':'All detected disks and partitions'}</p></div></div>
        <table className="table">
          <thead><tr><th>{lang==='fa'?'دستگاه':'Device'}</th><th>{lang==='fa'?'مسیر نصب':'Mount'}</th><th style={{textAlign:'right'}}>{lang==='fa'?'اندازه':'Size'}</th><th style={{textAlign:'right'}}>{lang==='fa'?'مصرف':'Used'}</th><th>{lang==='fa'?'نوع':'Type'}</th><th>{lang==='fa'?'قابل جدا شدن':'Removable'}</th></tr></thead>
          <tbody>
            {(d.storage || []).slice(0,20).map(s => (
              <tr key={s.key}>
                <td style={{fontWeight:600}}>{s.name}</td>
                <td className="muted">{s.mount || '—'}</td>
                <td className="num">{fmtBytes(s.size)}</td>
                <td className="num">{s.usedPercent != null ? fmtPct(s.usedPercent,0) : '—'}</td>
                <td className="muted">{s.type || '—'}</td>
                <td>{s.removable || s.isUsb ? <span className="pill good">{lang==='fa'?'بله':'Yes'}</span> : <span className="muted">—</span>}</td>
              </tr>
            ))}
            {(d.storage || []).length === 0 && <tr><td colSpan={6} className="muted">—</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
