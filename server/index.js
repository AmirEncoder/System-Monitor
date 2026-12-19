import express from 'express';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync, spawn } from 'child_process';
import si from 'systeminformation';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '1mb' }));
const PORT = process.env.PORT || 3131;

const IS_WIN = process.platform === 'win32';
const DATA_DIR = IS_WIN
  ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'system-monitor')
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'system-monitor');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

const DEFAULT_SETTINGS = {
  refreshMs: 2000,
  historyMinutes: 30,
  theme: 'dark', // dark | light | auto
  defaultPage: 'overview',
  language: 'en', // en | fa
  thresholds: {
    cpu: 85,
    memory: 85,
    disk: 90,
    temp: 85,
    batteryLow: 20,
  },
  alertsEnabled: true,
  telegram: {
    enabled: false,
    provider: 'telegram', // telegram | bale
    botToken: '',
    chatId: '',
    sendOnStartup: true,
    sendAlerts: true,
    sendDeviceEvents: true,
    sendSummary: false,
  },
  notifications: {
    desktop: false,
    onAlerts: true,
    onDeviceEvents: true,
    onRecovery: true,
  },
  pingHost: '1.1.1.1',
  autostart: false,
  compact: false,
  clock24: true,
  alertProfile: 'normal', // silent | normal | critical
};

function ensureDataDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
}

function loadSettings() {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(parsed.thresholds || {}) },
      telegram: { ...DEFAULT_SETTINGS.telegram, ...(parsed.telegram || {}) },
      notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications || {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next) {
  ensureDataDir();
  const merged = {
    ...DEFAULT_SETTINGS,
    ...next,
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(next?.thresholds || {}) },
    telegram: { ...DEFAULT_SETTINGS.telegram, ...(next?.telegram || {}) },
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(next?.notifications || {}) },
  };
  // sanitize
  merged.refreshMs = Math.min(10000, Math.max(1000, Number(merged.refreshMs) || 2000));
  merged.historyMinutes = [5, 30, 60].includes(Number(merged.historyMinutes)) ? Number(merged.historyMinutes) : 30;
  if (!['dark', 'light', 'auto'].includes(merged.theme)) merged.theme = 'dark';
  if (!['en', 'fa'].includes(merged.language)) merged.language = 'en';
  merged.thresholds.cpu = clampNum(merged.thresholds.cpu, 50, 100, 85);
  merged.thresholds.memory = clampNum(merged.thresholds.memory, 50, 100, 85);
  merged.thresholds.disk = clampNum(merged.thresholds.disk, 50, 100, 90);
  merged.thresholds.temp = clampNum(merged.thresholds.temp, 50, 120, 85);
  merged.thresholds.batteryLow = clampNum(merged.thresholds.batteryLow, 5, 80, 20);
  merged.alertsEnabled = !!merged.alertsEnabled;
  // telegram sanitize
  merged.telegram.enabled = !!merged.telegram.enabled;
  merged.telegram.provider = (merged.telegram.provider === 'bale') ? 'bale' : 'telegram';
  merged.telegram.botToken = String(merged.telegram.botToken || '').trim();
  merged.telegram.chatId = String(merged.telegram.chatId || '').trim();
  merged.telegram.sendOnStartup = merged.telegram.sendOnStartup !== false;
  merged.telegram.sendAlerts = merged.telegram.sendAlerts !== false;
  merged.telegram.sendDeviceEvents = merged.telegram.sendDeviceEvents !== false;
  merged.telegram.sendSummary = !!merged.telegram.sendSummary;
  // notifications sanitize
  merged.notifications.desktop = !!merged.notifications.desktop;
  merged.notifications.onAlerts = merged.notifications.onAlerts !== false;
  merged.notifications.onDeviceEvents = merged.notifications.onDeviceEvents !== false;
  merged.notifications.onRecovery = merged.notifications.onRecovery !== false;
  merged.pingHost = String(merged.pingHost || '1.1.1.1').trim().slice(0, 128) || '1.1.1.1';
  merged.autostart = !!merged.autostart;
  merged.compact = !!merged.compact;
  merged.clock24 = merged.clock24 !== false;
  merged.alertProfile = ['silent','normal','critical'].includes(merged.alertProfile) ? merged.alertProfile : 'normal';
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2));
  return merged;
}

function clampNum(v, lo, hi, def) {
  const n = Number(v);
  if (!isFinite(n)) return def;
  return Math.max(lo, Math.min(hi, n));
}

let settings = loadSettings();

// History persistence (in-memory + persisted)
let history = [];
function loadHistory() {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(HISTORY_FILE, 'utf8');
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) history = arr.filter(x => x && typeof x.t === 'number').slice(-3600);
  } catch {
    history = [];
  }
}
function persistHistory() {
  ensureDataDir();
  try { fs.writeFileSync(HISTORY_FILE, JSON.stringify(history.slice(-3600))); } catch {}
}
function pruneHistory() {
  const maxMs = 60 * 60 * 1000; // keep max 60 min
  const cutoff = Date.now() - maxMs;
  // also keep within reasonable count (60min / 1s = 3600)
  if (history.length > 4000) history = history.slice(-4000);
  const firstValid = history.findIndex(h => h.t >= cutoff);
  if (firstValid > 0) history = history.slice(firstValid);
}
loadHistory();
pruneHistory();

let persistCounter = 0;
function pushHistory(point) {
  history.push(point);
  pruneHistory();
  persistCounter++;
  if (persistCounter % 10 === 0) persistHistory();
}

let staticInfo = null;
async function getStaticInfo() {
  if (staticInfo) return staticInfo;
  const [cpu, osInfo, system, graphics] = await Promise.all([
    si.cpu().catch(() => ({})),
    si.osInfo().catch(() => ({})),
    si.system().catch(() => ({})),
    si.graphics().catch(() => ({ controllers: [] })),
  ]);
  staticInfo = {
    cpuModel: [cpu.manufacturer, cpu.brand].filter(Boolean).join(' ').trim() || os.cpus()[0]?.model || 'Unknown CPU',
    cpuCores: cpu.physicalCores || os.cpus().length,
    cpuLogical: cpu.cores || os.cpus().length,
    cpuSpeedGHz: cpu.speed || (os.cpus()[0]?.speed ? os.cpus()[0].speed / 1000 : 0),
    distro: osInfo.distro ? `${osInfo.distro}${osInfo.release ? ' ' + osInfo.release : ''}${osInfo.build ? ' (build ' + osInfo.build + ')' : ''}` : (osInfo.platform || os.platform()),
    hostname: osInfo.hostname || os.hostname(),
    platform: osInfo.platform || os.platform(),
    release: osInfo.release || os.release(),
    arch: osInfo.arch || os.arch(),
    user: os.userInfo().username,
    modelName: system.model || '',
    manufacturer: system.manufacturer || '',
  };
  return staticInfo;
}

function clamp(n, lo, hi) {
  const v = Number(n);
  if (!isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

async function getCpu() {
  const info = await getStaticInfo();
  const [load, speed] = await Promise.all([
    si.currentLoad().catch(() => null),
    si.cpuCurrentSpeed().catch(() => null),
  ]);

  let usage = load && load.currentLoad != null ? clamp(load.currentLoad, 0, 100) : NaN;
  let perCore = (load?.cpus || []).map((c, i) => ({ core: i, usage: clamp(c.load, 0, 100) }));

  // Fallback: compute from os.cpus() tick delta if systeminformation failed
  if (!isFinite(usage)) {
    const s1 = os.cpus();
    await new Promise(r => setTimeout(r, 120));
    const s2 = os.cpus();
    let totalIdle = 0, totalTick = 0;
    perCore = s2.map((c2, i) => {
      const c1 = s1[i] || { times: { user:0,nice:0,sys:0,idle:0,irq:0 } };
      const idle = (c2.times.idle - c1.times.idle);
      const tick = Object.keys(c2.times).reduce((a,k)=>a + (c2.times[k] - (c1.times[k]||0)), 0);
      totalIdle += idle; totalTick += tick;
      return { core: i, usage: tick > 0 ? clamp((1 - idle/tick) * 100, 0, 100) : 0 };
    });
    usage = totalTick > 0 ? clamp((1 - totalIdle/totalTick) * 100, 0, 100) : 0;
  }

  if (!perCore.length) {
    perCore = os.cpus().map((_, i) => ({ core: i, usage }));
  }

  const avgSpeed = speed?.avg && speed.avg > 0
    ? speed.avg * 1000
    : (speed?.cores && speed.cores.length ? (speed.cores.reduce((a,b)=>a+b,0)/speed.cores.length) * 1000 : (info.cpuSpeedGHz * 1000));
  const loadAvg = typeof os.loadavg === 'function' ? os.loadavg() : [0,0,0];
  const load1 = isFinite(loadAvg?.[0]) ? loadAvg[0] : 0;
  const load5 = isFinite(loadAvg?.[1]) ? loadAvg[1] : 0;
  const load15 = isFinite(loadAvg?.[2]) ? loadAvg[2] : 0;
  return {
    usage: isFinite(usage) ? usage : 0,
    cores: info.cpuLogical || os.cpus().length,
    physicalCores: info.cpuCores,
    model: info.cpuModel,
    speedMHz: Math.round(avgSpeed || 0),
    load1, load5, load15,
    perCore,
  };
}

async function getMemory() {
  const m = await si.mem().catch(() => null);
  if (!m) {
    const total = os.totalmem();
    const free = os.freemem();
    const used = total - free;
    return { total, used, available: free, free, buffers: 0, cached: 0, usedPercent: total ? (used/total)*100 : 0, swapTotal:0, swapUsed:0, swapFree:0, swapPercent:0 };
  }
  const total = m.total || 0;
  const available = m.available != null ? m.available : (m.free || 0);
  let used = m.active != null ? m.active : Math.max(0, total - available);
  if (used < 0) used = Math.max(0, total - available);
  if (used > total) used = Math.max(0, total - available);
  const free = m.free || 0;
  const buffers = m.buffers || 0;
  const cached = m.cached || 0;
  const swapTotal = m.swaptotal || 0;
  const swapUsed = m.swapused || 0;
  const swapFree = m.swapfree != null ? m.swapfree : Math.max(0, swapTotal - swapUsed);
  return {
    total, used, available, free, buffers, cached,
    usedPercent: total > 0 ? (used / total) * 100 : 0,
    swapTotal, swapUsed, swapFree,
    swapPercent: swapTotal > 0 ? (swapUsed / swapTotal) * 100 : 0,
  };
}

async function getDisks() {
  const [fsSize] = await Promise.all([si.fsSize().catch(() => [])]);
  const seen = new Set();
  const disks = [];
  for (const d of (fsSize || [])) {
    const mount = d.mount || '';
    const fsName = d.fs || '';
    const size = d.size || 0;
    if (!mount || size <= 0) continue;
    const lowerMount = mount.toLowerCase();
    const lowerFs = fsName.toLowerCase();
    if (lowerFs.includes('squashfs')) continue;
    if (lowerMount.startsWith('/snap')) continue;
    if (lowerMount.startsWith('/var/lib/docker')) continue;
    if (lowerMount.startsWith('/run')) continue;
    if (lowerMount.startsWith('/sys')) continue;
    if (lowerMount.startsWith('/dev')) continue;
    const isWinDrive = /^[a-z]:\\?$/i.test(mount);
    if (!isWinDrive && size < 100 * 1024 * 1024) continue;
    const key = (fsName + '|' + mount).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const used = d.used || 0;
    const avail = d.available != null ? d.available : Math.max(0, size - used);
    const usedPercent = d.use != null ? d.use : (size > 0 ? (used / size) * 100 : 0);
    disks.push({ fs: fsName, mount, size, used, avail, usedPercent });
  }
  disks.sort((a, b) => {
    const score = (m) => {
      const ml = m.toLowerCase();
      if (ml === '/' || ml === 'c:' || ml === 'c:\\') return 0;
      if (ml.startsWith('/home')) return 1;
      return 2;
    };
    return score(a.mount) - score(b.mount) || a.mount.localeCompare(b.mount);
  });
  return disks;
}

async function getDiskIO() {
  const io = await si.disksIO().catch(() => null);
  const fsStats = await si.fsStats().catch(() => null);
  // Prefer fsStats for rates (more consistently available), fallback to disksIO
  const readSec = (fsStats && fsStats.rx_sec != null) ? fsStats.rx_sec : (io?.rIO_sec != null ? io.rIO_sec * 512 : 0);
  const writeSec = (fsStats && fsStats.wx_sec != null) ? fsStats.wx_sec : (io?.wIO_sec != null ? io.wIO_sec * 512 : 0);
  const readIO = (fsStats && fsStats.rx_sec != null) ? null : (io?.rIO_sec ?? null);
  const writeIO = (fsStats && fsStats.wx_sec != null) ? null : (io?.wIO_sec ?? null);
  return {
    readSec: Math.max(0, readSec || 0),
    writeSec: Math.max(0, writeSec || 0),
    readIOPerSec: io?.rIO_sec ?? null,
    writeIOPerSec: io?.wIO_sec ?? null,
    totalRead: io?.rIO ?? null,
    totalWrite: io?.wIO ?? null,
  };
}

async function getNetwork() {
  const pingHost = settings.pingHost || '1.1.1.1';
  const [stats, ifaces, wifi, latency] = await Promise.all([
    si.networkStats().catch(() => []),
    si.networkInterfaces().catch(() => []),
    si.wifiConnections().catch(() => []),
    si.inetLatency(pingHost).catch(() => si.inetLatency().catch(() => null)),
  ]);
  const ifaceMap = new Map();
  for (const it of (Array.isArray(ifaces) ? ifaces : [ifaces])) {
    if (it && it.iface) ifaceMap.set(it.iface, it);
  }
  const wifiMap = new Map();
  for (const w of (wifi || [])) {
    if (w && w.iface) wifiMap.set(w.iface, w);
  }

  const items = (stats || [])
    .filter(n => {
      const iface = (n.iface || '').toLowerCase();
      if (!iface || iface === 'lo' || iface === 'loopback') return false;
      return true;
    })
    .map(n => {
      const info = ifaceMap.get(n.iface) || {};
      const w = wifiMap.get(n.iface);
      return {
        iface: n.iface,
        rxBytes: n.rx_bytes || 0,
        txBytes: n.tx_bytes || 0,
        rxSec: n.rx_sec != null && n.rx_sec >= 0 ? n.rx_sec : 0,
        txSec: n.tx_sec != null && n.tx_sec >= 0 ? n.tx_sec : 0,
        ip4: info.ip4 || '',
        ip6: info.ip6 || '',
        mac: info.mac || '',
        type: info.type || '',
        speedMbps: info.speed || null,
        operstate: n.operstate || info.operstate || '',
        ssid: w?.ssid || '',
        signal: w?.signalLevel ?? w?.quality ?? null,
      };
    });
  const totalRxSec = items.reduce((a, b) => a + b.rxSec, 0);
  const totalTxSec = items.reduce((a, b) => a + b.txSec, 0);

  // pick primary interface info
  const primary = items.find(i => i.ip4 && !i.ip4.startsWith('127.')) || items[0] || null;
  return {
    items,
    totalRxSec,
    totalTxSec,
    latencyMs: latency != null && isFinite(latency) ? latency : null,
    primaryIp: primary?.ip4 || '',
    primaryIface: primary?.iface || '',
    pingHost,
  };
}

async function getBattery() {
  let raw = await si.battery().catch(() => null);
  // systeminformation may return an array (multiple batteries) or a single object
  let b = null;
  if (Array.isArray(raw)) {
    b = raw.find(x => x && (x.hasBattery === true || x.percent != null || x.model || x.currentCapacity)) || raw[0] || null;
  } else {
    b = raw;
  }
  if (!b) return { hasBattery: false };

  const hasBattery = b.hasBattery === true || (b.percent != null && b.percent >= 0 && (b.model || b.maxCapacity || b.currentCapacity || b.manufacturer));
  // explicit false with no data
  if (b.hasBattery === false && b.percent == null && !b.model && !b.currentCapacity) return { hasBattery: false };
  if (!hasBattery) return { hasBattery: false };

  const percent = b.percent != null ? Math.max(0, Math.min(100, b.percent)) : null;
  const isCharging = !!b.isCharging;
  const acConnected = !!b.acConnected;
  let status = 'Unknown';
  if (b.isCharging) status = 'Charging';
  else if (acConnected && percent === 100) status = 'Full';
  else if (acConnected) status = 'Plugged in';
  else if (percent != null) status = 'Discharging';

  const normWh = (v) => {
    if (v == null || !isFinite(v) || v <= 0) return null;
    // si may report mWh (large numbers) or Wh
    return v > 1000 ? v / 1000 : v;
  };
  const energyNowWh = normWh(b.currentCapacity);
  const energyFullWh = normWh(b.maxCapacity);
  const energyFullDesignWh = normWh(b.designedCapacity);
  let healthPercent = null;
  if (energyFullWh != null && energyFullDesignWh != null && energyFullDesignWh > 0) {
    healthPercent = (energyFullWh / energyFullDesignWh) * 100;
  }
  let timeRemainingMin = null;
  if (b.timeRemaining != null && b.timeRemaining > 0 && isFinite(b.timeRemaining)) {
    timeRemainingMin = b.timeRemaining;
  }
  let powerW = null;
  // some platforms expose current/amps; derive watts when possible
  if (b.voltage != null && b.currentNow != null && b.voltage > 0 && b.currentNow > 0) {
    const currentA = b.currentNow > 100 ? b.currentNow / 1000 : b.currentNow;
    powerW = b.voltage * currentA;
  }
  // Linux fallback: read power_now (uW) from sysfs
  if (powerW == null && process.platform === 'linux') {
    try {
      const bases = fs.readdirSync('/sys/class/power_supply').map(n => path.join('/sys/class/power_supply', n));
      for (const base of bases) {
        const type = fs.existsSync(path.join(base, 'type')) ? fs.readFileSync(path.join(base, 'type'), 'utf8').trim() : '';
        if (type.toLowerCase() !== 'battery') continue;
        const pNow = fs.existsSync(path.join(base, 'power_now')) ? Number(fs.readFileSync(path.join(base, 'power_now'), 'utf8').trim()) : NaN;
        if (isFinite(pNow) && pNow > 0) { powerW = pNow / 1000000; break; } // uW -> W
        const uNow = fs.existsSync(path.join(base, 'current_now')) ? Number(fs.readFileSync(path.join(base, 'current_now'), 'utf8').trim()) : NaN;
        const vNow = fs.existsSync(path.join(base, 'voltage_now')) ? Number(fs.readFileSync(path.join(base, 'voltage_now'), 'utf8').trim()) : NaN;
        if (isFinite(uNow) && isFinite(vNow) && uNow > 0 && vNow > 0) { powerW = (uNow / 1000000) * (vNow / 1000000); break; }
      }
    } catch {}
  }

  const cycleCount = (b.cycleCount != null && b.cycleCount > 0) ? b.cycleCount : null;

  return {
    hasBattery: true,
    name: b.model || b.manufacturer || 'Battery',
    status,
    capacity: percent,
    energyNowWh,
    energyFullWh,
    energyFullDesignWh,
    powerW: powerW != null && isFinite(powerW) ? powerW : null,
    voltageV: b.voltage || null,
    healthPercent: healthPercent != null && isFinite(healthPercent) ? Math.min(200, healthPercent) : null,
    cycleCount,
    technology: b.technology || null,
    manufacturer: b.manufacturer || null,
    modelName: b.model || null,
    timeRemainingMin,
    acConnected,
  };
}

async function getGpu() {
  const g = await si.graphics().catch(() => null);
  const controllers = (g?.controllers || []).map((c) => ({
    model: c.model || c.name || 'GPU',
    vendor: c.vendor || '',
    bus: c.bus || '',
    vram: c.vram != null ? c.vram : (c.vramDynamic != null ? c.vramDynamic : null), // MB
    vramDynamic: c.vramDynamic ?? null,
    utilizationGpu: c.utilizationGpu ?? null,
    utilizationMemory: c.utilizationMemory ?? null,
    temperatureGpu: c.temperatureGpu ?? null,
    powerDraw: c.powerDraw ?? null,
    clockCore: c.clockCore ?? null,
    clockMemory: c.clockMemory ?? null,
    driverVersion: c.driverVersion || '',
  }));
  const displays = (g?.displays || []).map(d => ({
    model: d.model || '',
    main: !!d.main,
    resolutionX: d.resolutionX || null,
    resolutionY: d.resolutionY || null,
    currentRefreshRate: d.currentRefreshRate || null,
  }));
  return { controllers, displays };
}

async function getProcesses(sortBy = 'cpu') {
  const p = await si.processes().catch(() => null);
  if (!p || !p.list) return { all: 0, running: 0, blocked: 0, sleeping: 0, list: [] };
  const list = [...p.list];
  const key = sortBy === 'mem' ? 'mem' : 'cpu';
  list.sort((a, b) => (b[key] || 0) - (a[key] || 0));
  const top = list.slice(0, 15).map(proc => ({
    pid: proc.pid,
    name: proc.name || proc.command || 'unknown',
    cpu: proc.cpu || 0,
    mem: proc.mem || 0,
    rss: (proc.memRss || 0) * 1024, // KB -> bytes
    state: proc.state || '',
    user: proc.user || '',
    started: proc.started || '',
    command: (proc.command || '').slice(0, 120),
  }));
  return {
    all: p.all ?? list.length,
    running: p.running ?? 0,
    blocked: p.blocked ?? 0,
    sleeping: p.sleeping ?? 0,
    list: top,
  };
}

async function getTemps() {
  const t = await si.cpuTemperature().catch(() => null);
  if (!t) return { main: null, max: null, items: [] };
  const main = t.main != null && t.main > 0 ? t.main : null;
  const max = t.max != null && t.max > 0 ? t.max : null;
  const items = [];
  if (main != null) items.push({ label: 'CPU', value: main });
  if (Array.isArray(t.cores) && t.cores.length) {
    t.cores.forEach((v, i) => { if (v != null && v > 0) items.push({ label: `Core ${i}`, value: v }); });
  }
  if (max != null && max !== main) items.push({ label: 'Max', value: max });
  return { main, max, items: items.slice(0, 16) };
}

async function getOsInfoExtra() {
  const users = await si.users().catch(() => []);
  const uptimeSec = os.uptime();
  const bootTime = Date.now() - uptimeSec * 1000;
  return {
    uptimeSec,
    bootTime,
    users: (users || []).map(u => ({ user: u.user, terminal: u.terminal, date: u.date, time: u.time })).slice(0, 5),
  };
}

// ---- Connected devices (USB / removable storage) ----
const prevDeviceKeys = new Set();
let devicesInitialized = false;
const deviceEvents = []; // {time, type:'connected'|'disconnected', name, kind, key}

function pushDeviceEvent(evt) {
  deviceEvents.push(evt);
  if (deviceEvents.length > 50) deviceEvents.splice(0, deviceEvents.length - 50);
}

function norm(s) { return String(s || '').trim(); }

async function getDevices() {
  const [usb, block, fsSize] = await Promise.all([
    si.usb().catch(() => []),
    si.blockDevices().catch(() => []),
    si.fsSize().catch(() => []),
  ]);

  const fsByDevice = new Map();
  for (const f of (fsSize || [])) {
    const base = String(f.fs || '').replace(/\/$/, '');
    if (!base) continue;
    const add = (k) => { const arr = fsByDevice.get(k) || []; arr.push(f); fsByDevice.set(k, arr); };
    add(base);
    const m = base.match(/^(\/dev\/[a-zA-Z]+)\d+$/);
    if (m) add(m[1]);
    const mm = base.match(/^(\/dev\/nvme\d+n\d+)p\d+$/);
    if (mm) add(mm[1]);
  }

  const usbList = (Array.isArray(usb) ? usb : []).map((u, i) => {
    const name = norm(u.name) || norm(u.type) || 'USB device';
    const vendor = norm(u.manufacturer || u.vendor);
    const id = norm(u.id) || norm(u.deviceId) || '';
    const bus = u.bus != null ? String(u.bus) : '';
    const key = `usb:${id || vendor + '|' + name + '|' + bus + '|' + i}`;
    return {
      key,
      kind: 'usb',
      name,
      vendor: vendor || null,
      type: norm(u.type) || null,
      removable: u.removable === true ? true : (u.removable === false ? false : null),
      serial: norm(u.serial) || null,
      id: id || null,
    };
  }).filter(u => (u.name || '').toLowerCase() !== '' || !!u.vendor);

  const blocks = (Array.isArray(block) ? block : []).map((b) => {
    const name = norm(b.name);
    const devPath = name.startsWith('/dev/') ? name : (name ? `/dev/${name}` : norm(b.device));
    const type = norm(b.type).toLowerCase();
    const iface = norm(b.protocol || b.interfaceType || b.interface);
    const isUsb = /usb/i.test(iface) || b.removable === true;
    const isRemovable = b.removable === true || /usb/i.test(iface);
    const fsMatches = fsByDevice.get(devPath) || fsByDevice.get(norm(b.device)) || [];
    const mount = norm(b.mount) || (fsMatches[0]?.mount || '');
    const fsType = norm(b.fsType) || (fsMatches[0]?.type || '');
    const size = b.size || (fsMatches[0]?.size || 0);
    const used = fsMatches[0]?.used ?? null;
    const avail = fsMatches[0]?.available ?? null;
    const usedPercent = fsMatches[0]?.use ?? (size && used != null ? (used/size*100) : null);
    const label = norm(b.label) || norm(b.name) || devPath || 'Storage device';
    const model = norm(b.model || b.identifier);
    const vendor = norm(b.vendor);
    const display = [vendor, model].filter(Boolean).join(' ').trim() || label;
    const key = `blk:${devPath || label}|${size}|${mount}`;
    return {
      key, kind:'storage', name: display, device: devPath || null, mount: mount || null,
      fsType: fsType || null, size: size || 0, used, available: avail, usedPercent,
      removable: !!isRemovable, isUsb: !!isUsb, type: type || null, model: model || null, vendor: vendor || null,
    };
  }).filter(b => {
    if (!b.device && !b.name) return false;
    const t = (b.type || '').toLowerCase();
    if (t === 'loop') return false;
    if (!b.removable && !b.isUsb && t === 'part' && !b.mount) return false;
    return true;
  });

  const seen = new Set();
  const storage = [];
  blocks.sort((a,b) => (Number(b.isUsb)-Number(a.isUsb)) || (Number(b.removable)-Number(a.removable)) || (Number(!!b.mount)-Number(!!a.mount)) || (b.size-a.size));
  for (const b of blocks) {
    const dedupe = b.device || b.key;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    storage.push(b);
  }

  for (const f of (fsSize || [])) {
    const mount = String(f.mount || '');
    const fsName = String(f.fs || '');
    const lowerMount = mount.toLowerCase();
    const isRemovableMount = lowerMount.startsWith('/media/') || lowerMount.startsWith('/run/media/') || lowerMount.startsWith('/mnt/') || /^[a-z]:\\?$/i.test(mount);
    const looksLikeDevice = fsName.startsWith('/dev/') || /^[a-z]:\\?$/i.test(mount);
    if (!isRemovableMount || !looksLikeDevice) continue;
    const key = `fs:${fsName}|${mount}`;
    if (storage.some(x => x.mount === mount || x.device === fsName)) continue;
    storage.push({
      key, kind:'storage', name: mount.split(/[\\/]/).filter(Boolean).pop() || fsName,
      device: fsName, mount, fsType: f.type || null, size: f.size || 0, used: f.used ?? null,
      available: f.available ?? null, usedPercent: f.use ?? null,
      removable: true, isUsb: true, type: 'volume', model: null, vendor: null,
    });
  }

  const externalCheck = (s) => (s.type !== 'rom') && (s.removable || s.isUsb || (s.mount && (
    s.mount.startsWith('/media/') || s.mount.startsWith('/run/media/') || s.mount.startsWith('/mnt/') || /^[a-z]:\\?$/i.test(s.mount)
  )));

  const currentKeys = new Set();
  const important = [];
  for (const u of usbList) { currentKeys.add(u.key); important.push({ key:u.key, name: u.vendor ? `${u.vendor} ${u.name}`.trim() : u.name, kind:'usb' }); }
  for (const s of storage.filter(externalCheck)) {
    currentKeys.add(s.key);
    important.push({ key:s.key, name: s.mount ? `${s.name} (${s.mount})` : (s.name || s.device || 'Storage'), kind:'storage' });
  }

  const now = Date.now();
  if (!devicesInitialized) {
    for (const k of currentKeys) prevDeviceKeys.add(k);
    devicesInitialized = true;
  } else {
    for (const item of important) {
      if (!prevDeviceKeys.has(item.key)) pushDeviceEvent({ time:now, type:'connected', name:item.name, kind:item.kind, key:item.key });
    }
    for (const k of Array.from(prevDeviceKeys)) {
      if (!currentKeys.has(k)) {
        const old = deviceEvents.find(e => e.key === k && e.type === 'connected');
        pushDeviceEvent({ time:now, type:'disconnected', name: old?.name || 'Device', kind: old?.kind || 'device', key:k });
      }
    }
    prevDeviceKeys.clear();
    for (const k of currentKeys) prevDeviceKeys.add(k);
  }

  return {
    usb: usbList,
    storage,
    removable: storage.filter(externalCheck),
    events: deviceEvents.slice(-10).reverse(),
    counts: { usb: usbList.length, storage: storage.length, removable: storage.filter(externalCheck).length },
  };
}


function computeHealth(snapshot) {
  const issues = [];
  let score = 100;
  const s = settings.thresholds;

  const cpu = snapshot.cpu?.usage ?? 0;
  if (cpu >= s.cpu) { score -= 20; issues.push({ level: 'warn', key: 'cpu_high', value: cpu }); }
  else if (cpu >= s.cpu * 0.8) { score -= 8; issues.push({ level: 'info', key: 'cpu_elevated', value: cpu }); }

  const mem = snapshot.memory?.usedPercent ?? 0;
  if (mem >= s.memory) { score -= 20; issues.push({ level: 'warn', key: 'mem_high', value: mem }); }
  else if (mem >= s.memory * 0.85) { score -= 8; issues.push({ level: 'info', key: 'mem_elevated', value: mem }); }

  for (const d of (snapshot.disks || [])) {
    if (d.usedPercent >= s.disk) { score -= 15; issues.push({ level: 'warn', key: 'disk_full', value: d.usedPercent, mount: d.mount }); }
    else if (d.usedPercent >= s.disk - 10) { score -= 5; issues.push({ level: 'info', key: 'disk_busy', value: d.usedPercent, mount: d.mount }); }
  }

  const temp = snapshot.temps?.main;
  if (temp != null) {
    if (temp >= s.temp) { score -= 20; issues.push({ level: 'warn', key: 'temp_high', value: temp }); }
    else if (temp >= s.temp - 10) { score -= 6; issues.push({ level: 'info', key: 'temp_elevated', value: temp }); }
  }

  const bat = snapshot.battery;
  if (bat?.hasBattery && !bat.acConnected && bat.capacity != null && bat.capacity <= s.batteryLow) {
    score -= 15; issues.push({ level: 'warn', key: 'battery_low', value: bat.capacity });
  }

  score = Math.max(0, Math.min(100, score));
  let label = 'good';
  if (score < 50) label = 'critical';
  else if (score < 75) label = 'fair';
  else if (score < 90) label = 'ok';
  return { score, label, issues };
}

function evaluateAlerts(snapshot) {
  if (!settings.alertsEnabled) return [];
  const s = settings.thresholds;
  const alerts = [];
  const cpu = snapshot.cpu?.usage ?? 0;
  if (cpu >= s.cpu) alerts.push({ id: 'cpu', level: 'warn', message: `CPU usage is high (${cpu.toFixed(0)}%)`, value: cpu, threshold: s.cpu });
  const mem = snapshot.memory?.usedPercent ?? 0;
  if (mem >= s.memory) alerts.push({ id: 'memory', level: 'warn', message: `Memory usage is high (${mem.toFixed(0)}%)`, value: mem, threshold: s.memory });
  for (const d of (snapshot.disks || [])) {
    if (d.usedPercent >= s.disk) alerts.push({ id: `disk:${d.mount}`, level: 'warn', message: `Disk ${d.mount} is almost full (${d.usedPercent.toFixed(0)}%)`, value: d.usedPercent, threshold: s.disk, mount: d.mount });
  }
  const temp = snapshot.temps?.main;
  if (temp != null && temp >= s.temp) alerts.push({ id: 'temp', level: 'warn', message: `Temperature is high (${temp.toFixed(0)}°C)`, value: temp, threshold: s.temp });
  const bat = snapshot.battery;
  if (bat?.hasBattery && !bat.acConnected && bat.capacity != null && bat.capacity <= s.batteryLow) {
    alerts.push({ id: 'battery', level: 'critical', message: `Battery is low (${bat.capacity}%)`, value: bat.capacity, threshold: s.batteryLow });
  }
  return alerts;
}

let lastSnapshot = null;

// ---- Telegram notifications ----
const tgState = { lastSent: new Map(), lastDeviceEventTime: 0, startedNotified: false, activeAlertIds: new Set() };

// ---- Alert/event log (for UI) ----
const alertLog = []; // {time, type:'alert'|'recovery'|'device'|'info', level, id, message}
function pushAlertLog(entry) {
  alertLog.push({ time: Date.now(), ...entry });
  if (alertLog.length > 200) alertLog.splice(0, alertLog.length - 200);
}
const seenNotifyKeys = new Map(); // dedupe for /api/notify
function seenNotify(key, ttlMs = 60000) {
  const now = Date.now();
  const prev = seenNotifyKeys.get(key) || 0;
  // cleanup occasionally
  if (seenNotifyKeys.size > 500) {
    for (const [k,v] of seenNotifyKeys) if (now - v > ttlMs * 10) seenNotifyKeys.delete(k);
  }
  if (now - prev < ttlMs) return true;
  seenNotifyKeys.set(key, now);
  return false;
}

function tgEnabled() {
  const t = settings.telegram || {};
  return !!(t.enabled && t.botToken && t.chatId);
}

function profileAllowsNotification(type, level) {
  const profile = settings.alertProfile || 'normal';
  if (profile === 'silent') return false;
  if (profile === 'critical') return type === 'alert' && level === 'critical';
  return true;
}

function tgApiBase() {
  const t = settings.telegram || {};
  return t.provider === 'bale' ? 'https://tapi.bale.ai' : 'https://api.telegram.org';
}

async function telegramSend(text) {
  let t = settings.telegram || {};
  if (!t.botToken) throw new Error('Bot token is not set');
  if (!t.chatId) {
    await ensureChatId();
    t = settings.telegram || {};
  }
  if (!t.chatId) throw new Error('Chat ID is not set. Send a message to the bot then use Auto-detect.');
  const url = `${tgApiBaseFor(t.provider, t)}/bot${t.botToken}/sendMessage`;
  const body = {
    chat_id: t.chatId,
    text: String(text).slice(0, 4000),
    disable_web_page_preview: true,
  };
  // Node 22 has global fetch
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) {
    const desc = j?.description || `HTTP ${r.status}`;
    throw new Error(desc);
  }
  return j;
}

async function telegramSendSafe(text) {
  if (!tgEnabled()) return { ok: false, skipped: true };
  try { await telegramSend(text); return { ok: true }; }
  catch (e) { console.error('[telegram] send failed:', e?.message || e); return { ok: false, error: String(e?.message || e) }; }
}

function tgApiBaseFor(provider, fallbackSettings) {
  const prov = provider || fallbackSettings?.provider || 'telegram';
  return prov === 'bale' ? 'https://tapi.bale.ai' : 'https://api.telegram.org';
}

async function ensureChatId() {
  const t = settings.telegram || {};
  if (t.chatId) return t.chatId;
  const detected = await telegramDetectChat(t.botToken, t.provider);
  if (detected.ok && detected.chatId) {
    settings = saveSettings({ ...settings, telegram: { ...settings.telegram, chatId: String(detected.chatId) } });
    return settings.telegram.chatId;
  }
  return '';
}

async function telegramTest() {
  const t = settings.telegram || {};
  if (!t.botToken) return { ok: false, error: 'botToken is not set' };
  // auto-detect chatId if missing (so user only needs token)
  if (!t.chatId) {
    const detected = await ensureChatId();
    if (!detected) return { ok: false, error: 'chatId is not set. Send a message to your bot, then click Auto-detect (or enter Chat ID).' };
  }
  const t2 = settings.telegram || {};
  const url = `${tgApiBaseFor(t2.provider, t2)}/bot${t2.botToken}/getMe`;
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) return { ok: false, error: j?.description || `HTTP ${r.status}` };
  await telegramSend(`✅ System Monitor connected.\nHost: ${os.hostname()}\nTime: ${new Date().toLocaleString()}`);
  return { ok: true, bot: j.result?.username || j.result?.first_name || 'ok' };
}

function fmtDur(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec/86400); sec%=86400; const h=Math.floor(sec/3600); sec%=3600; const m=Math.floor(sec/60);
  return (d?d+'d ':'') + `${String(h).padStart(2,'0')}h ${String(m).padStart(2,'0')}m`;
}

function notifyStartup(snap) {
  const t = settings.telegram;
  if (!tgEnabled() || !t.sendOnStartup || tgState.startedNotified) return;
  tgState.startedNotified = true;
  const bat = snap.battery?.hasBattery ? `Battery: ${snap.battery.capacity}% (${snap.battery.status})` : 'Battery: none';
  const msg = [
    '🟢 System Monitor started',
    `Host: ${snap.system.hostname} (${snap.system.distro})`,
    `User: ${snap.system.user}`,
    `Uptime: ${fmtDur(snap.system.uptimeSec)}`,
    `CPU: ${snap.cpu.usage.toFixed(0)}%  |  RAM: ${snap.memory.usedPercent.toFixed(0)}%`,
    bat,
    `Time: ${new Date(snap.time).toLocaleString()}`,
  ].join('\n');
  telegramSendSafe(msg);
}

function maybeNotifyAlerts(alerts, snap) {
  const t = settings.telegram;
  const now = Date.now();
  const cooldownMs = 10 * 60 * 1000; // 10 min per alert id
  const activeNow = new Set(alerts.map(a => a.id));

  // active alerts
  for (const a of alerts) {
    const last = tgState.lastSent.get(a.id) || 0;
    const firstTime = !tgState.activeAlertIds.has(a.id);
    if (firstTime) {
      pushAlertLog({ type:'alert', level: a.level === 'critical' ? 'critical' : 'warn', id: a.id, message: a.message });
    }
    if (!tgEnabled() || !t.sendAlerts || !profileAllowsNotification('alert', a.level)) continue;
    if (now - last < cooldownMs) continue;
    tgState.lastSent.set(a.id, now);
    const msg = [
      a.level === 'critical' ? '🔴 ALERT' : '⚠️ Alert',
      a.message,
      `Host: ${snap.system.hostname}`,
      `CPU: ${snap.cpu.usage.toFixed(0)}%  RAM: ${snap.memory.usedPercent.toFixed(0)}%  Temp: ${snap.temps?.main != null ? snap.temps.main + '°C' : '—'}`,
      `Time: ${new Date(snap.time).toLocaleString()}`,
    ].join('\n');
    telegramSendSafe(msg);
  }

  // recovered alerts
  for (const prevId of Array.from(tgState.activeAlertIds)) {
    if (activeNow.has(prevId)) continue;
    const msgText = `Recovered: ${prevId}`;
    pushAlertLog({ type:'recovery', level:'info', id: prevId, message: msgText });
    if (tgEnabled() && t.sendAlerts && settings.notifications?.onRecovery !== false && profileAllowsNotification('recovery', 'info')) {
      const msg = [
        '✅ Recovered',
        `Issue cleared: ${prevId}`,
        `Host: ${snap.system.hostname}`,
        `CPU: ${snap.cpu.usage.toFixed(0)}%  RAM: ${snap.memory.usedPercent.toFixed(0)}%  Temp: ${snap.temps?.main != null ? snap.temps.main + '°C' : '—'}`,
        `Time: ${new Date(snap.time).toLocaleString()}`,
      ].join('\n');
      telegramSendSafe(msg);
    }
    tgState.lastSent.delete(prevId);
  }

  tgState.activeAlertIds = activeNow;
}

function maybeNotifyDeviceEvents(snap) {
  const t = settings.telegram;
  const events = (snap.devices?.events || []).slice().reverse(); // oldest -> newest among recent
  for (const ev of events) {
    if (!ev || !ev.time) continue;
    if (ev.time <= tgState.lastDeviceEventTime) continue;
    tgState.lastDeviceEventTime = Math.max(tgState.lastDeviceEventTime, ev.time);
    // avoid notifying old events on first boot
    if (Date.now() - ev.time > 2 * 60 * 1000) continue;
    const icon = ev.type === 'connected' ? 'Device connected' : 'Device disconnected';
    pushAlertLog({ type:'device', level: ev.type === 'connected' ? 'info' : 'warn', id:`dev:${ev.type}:${ev.key || ev.name}`, message:`${icon}: ${ev.name}` });
    if (!tgEnabled() || !t.sendDeviceEvents || !profileAllowsNotification('device', ev.type === 'connected' ? 'info' : 'warn')) continue;
    const icon2 = ev.type === 'connected' ? '🔌 Device connected' : '❌ Device disconnected';
    const msg = `${icon2}\n${ev.name}\nHost: ${snap.system.hostname}\nTime: ${new Date(ev.time).toLocaleString()}`;
    telegramSendSafe(msg);
  }
}

async function snapshot(sortBy = 'cpu') {
  const info = await getStaticInfo();
  const [cpu, memory, disks, diskIO, network, battery, processes, temps, gpu, extra, devices] = await Promise.all([
    getCpu(),
    getMemory(),
    getDisks(),
    getDiskIO(),
    getNetwork(),
    getBattery(),
    getProcesses(sortBy),
    getTemps(),
    getGpu(),
    getOsInfoExtra(),
    getDevices(),
  ]);

  const snap = {
    time: Date.now(),
    system: {
      uptimeSec: extra.uptimeSec,
      bootTime: extra.bootTime,
      hostname: info.hostname,
      platform: info.platform,
      release: info.release,
      arch: info.arch,
      distro: info.distro,
      user: info.user,
      modelName: info.modelName,
      manufacturer: info.manufacturer,
    },
    cpu,
    memory,
    disks,
    diskIO,
    network,
    battery,
    processes,
    temps,
    gpu,
    devices,
  };

  snap.health = computeHealth(snap);
  snap.alerts = evaluateAlerts(snap);
  snap.alertLog = alertLog.slice(-30).reverse();
  snap.settings = { refreshMs: settings.refreshMs, historyMinutes: settings.historyMinutes, language: settings.language, theme: settings.theme, pingHost: settings.pingHost || '1.1.1.1' };

  // history point (compact)
  pushHistory({
    t: snap.time,
    cpu: snap.cpu.usage,
    mem: snap.memory.usedPercent,
    rx: snap.network.totalRxSec,
    tx: snap.network.totalTxSec,
    dr: snap.diskIO.readSec,
    dw: snap.diskIO.writeSec,
    temp: snap.temps.main,
    gpu: (snap.gpu.controllers && snap.gpu.controllers[0] && snap.gpu.controllers[0].utilizationGpu) ?? null,
  });

  lastSnapshot = snap;

  // notifications (non-blocking)
  notifyStartup(snap);
  maybeNotifyAlerts(snap.alerts || [], snap);
  maybeNotifyDeviceEvents(snap);

  return snap;
}

// ---- API ----
app.get('/api/health', (_req, res) => res.json({ ok: true }));

async function telegramDetectChat(botToken, provider) {
  const token = String(botToken || settings.telegram?.botToken || '').trim();
  const prov = provider || settings.telegram?.provider || 'telegram';
  if (!token) return { ok: false, error: 'botToken is not set' };
  const base = tgApiBaseFor(prov, settings.telegram);
  const url = `${base}/bot${token}/getUpdates?limit=20`;
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) return { ok: false, error: j?.description || `HTTP ${r.status}` };
  const updates = Array.isArray(j.result) ? j.result : [];
  const chats = [];
  const seen = new Set();
  for (const u of updates.slice().reverse()) {
    const msg = u.message || u.edited_message || u.channel_post || u.my_chat_member?.chat && { chat: u.my_chat_member.chat, from: u.my_chat_member.from } || u.callback_query?.message;
    const chat = msg?.chat || (u.my_chat_member && u.my_chat_member.chat);
    if (!chat || chat.id == null) continue;
    const id = String(chat.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const name = [chat.title, chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() || chat.username || id;
    chats.push({ id, name, type: chat.type || 'private', username: chat.username || null });
  }
  if (!chats.length) return { ok: false, error: 'No chat found. Send a message to your bot first, then try again.' };
  return { ok: true, chats, chatId: chats[0].id };
}

app.post('/api/telegram/detect-chat', async (req, res) => {
  try {
    const botToken = String(req.body?.botToken || settings.telegram?.botToken || '').trim();
    const provider = req.body?.provider || settings.telegram?.provider || 'telegram';
    const r = await telegramDetectChat(botToken, provider);
    res.status(r.ok ? 200 : 400).json(r);
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/telegram/test', async (_req, res) => {
  try {
    const r = await telegramTest();
    res.json(r);
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/telegram/send', async (req, res) => {
  try {
    const text = String(req.body?.text || 'Test message from System Monitor');
    if (!tgEnabled()) return res.status(400).json({ ok: false, error: 'Telegram is not enabled/configured' });
    await telegramSend(text);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

function getAutostartDesktopPath() {
  if (process.platform === 'linux') {
    const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
    return path.join(dir, 'system-monitor.desktop');
  }
  if (process.platform === 'win32') {
    const dir = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    return path.join(dir, 'System Monitor.bat');
  }
  return null;
}

function getAutostartStatus() {
  const p = getAutostartDesktopPath();
  if (!p) return { supported: false, enabled: false };
  return { supported: true, enabled: !!(p && fs.existsSync(p)), path: p };
}

function setAutostart(enabled) {
  const p = getAutostartDesktopPath();
  if (!p) return { supported: false, enabled: false };
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  if (!enabled) {
    try { fs.unlinkSync(p); } catch {}
    return { supported: true, enabled: false, path: p };
  }
  if (process.platform === 'linux') {
    const execPath = path.join(__dirname, '..', 'run-app-linux-autostart.sh');
    const desktop = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=System Monitor',
      'Comment=System Monitor dashboard',
      `Exec=${execPath}`,
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      'Categories=Utility;System;',
    ].join('\n') + '\n';
    fs.writeFileSync(p, desktop);
    try { fs.chmodSync(p, 0o755); } catch {}
  } else if (process.platform === 'win32') {
    const exePath = process.execPath;
    const bat = `@echo off\r\nstart "" "${exePath}"\r\n`;
    fs.writeFileSync(p, bat);
  }
  return { supported: true, enabled: true, path: p };
}

app.get('/api/settings', (_req, res) => {
  const a = getAutostartStatus();
  res.json({ ...settings, autostartSupported: a.supported, autostartEnabled: a.enabled });
});

app.post('/api/settings', (req, res) => {
  try {
    settings = saveSettings({ ...settings, ...(req.body || {}) });
    if (typeof (req.body || {}).autostart === 'boolean') {
      try { setAutostart(!!settings.autostart); } catch (e) { console.error('[autostart]', e?.message || e); }
    }
    const a = getAutostartStatus();
    res.json({ ...settings, autostartSupported: a.supported, autostartEnabled: a.enabled });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/autostart', (req, res) => {
  try {
    const enabled = !!req.body?.enabled;
    const r = setAutostart(enabled);
    settings = saveSettings({ ...settings, autostart: !!r.enabled });
    res.json({ ok:true, ...r });
  } catch (e) {
    res.status(500).json({ ok:false, error: String(e?.message || e) });
  }
});

app.get('/api/alert-log', (_req, res) => {
  res.json({ items: alertLog.slice(-100).reverse() });
});

app.post('/api/notify', async (req, res) => {
  try {
    const body = req.body || {};
    const type = String(body.type || 'info');
    const message = String(body.message || '').trim();
    if (!message) return res.status(400).json({ ok:false, error:'message is required' });
    const id = String(body.id || `${type}:${message}`).slice(0, 200);
    const level = String(body.level || 'info');
    const host = os.hostname();
    const text = String(body.text || message);
    const key = `notify:${type}:${id}`;
    // dedupe window by type
    const ttl = type === 'device' ? 5000 : type === 'alert' ? 30000 : 15000;
    if (seenNotify(key, ttl)) return res.json({ ok:true, deduped:true });

    pushAlertLog({ type, level, id, message });

    const t = settings.telegram || {};
    // Alert/recovery/device are already sent by backend snapshot loop (deduped/cooldown).
    // This endpoint logs them and can forward manual/test/summary messages to bot.
    const shouldSend =
      tgEnabled() && (
        (type === 'summary' && t.sendSummary) ||
        (type === 'test') ||
        (type === 'manual' && profileAllowsNotification('manual', level))
      );
    if (shouldSend) {
      await telegramSend([
        type === 'alert' ? (level === 'critical' ? '🔴 ALERT' : '⚠️ Alert') :
        type === 'recovery' ? '✅ Recovered' :
        type === 'device' ? '🔌 Device event' : 'ℹ️ System Monitor',
        text,
        `Host: ${host}`,
        `Time: ${new Date().toLocaleString()}`,
      ].join('\n'));
    }
    res.json({ ok:true, sent: !!shouldSend, logged:true });
  } catch (e) {
    res.status(500).json({ ok:false, error: String(e?.message || e) });
  }
});

app.get('/api/diagnostics', async (_req, res) => {
  try {
    const info = await getStaticInfo();
    const a = getAutostartStatus();
    const net = await getNetwork().catch(()=>null);
    const gpu = await getGpu().catch(()=>null);
    const gpuUtilSupported = !!(gpu?.controllers || []).some(c => c.utilizationGpu != null);
    res.json({
      ok:true,
      time: Date.now(),
      platform: process.platform,
      node: process.version,
      pid: process.pid,
      dataDir: DATA_DIR,
      settingsFile: SETTINGS_FILE,
      historyFile: HISTORY_FILE,
      autostart: a,
      telegram: { enabled: !!settings.telegram?.enabled, provider: settings.telegram?.provider, hasToken: !!settings.telegram?.botToken, hasChatId: !!settings.telegram?.chatId },
      notifications: settings.notifications,
      pingHost: settings.pingHost,
      network: net ? { primaryIp: net.primaryIp, primaryIface: net.primaryIface, latencyMs: net.latencyMs } : null,
      gpuUtilSupported,
      hostname: info.hostname,
      distro: info.distro,
    });
  } catch (e) {
    res.status(500).json({ ok:false, error: String(e?.message || e) });
  }
});

app.get('/api/history', (req, res) => {
  const minutes = Math.min(60, Math.max(1, Number(req.query.minutes) || settings.historyMinutes || 30));
  const cutoff = Date.now() - minutes * 60 * 1000;
  const points = history.filter(p => p.t >= cutoff);
  // downsample if too many points (target ~600 points max)
  const maxPoints = 600;
  let out = points;
  if (points.length > maxPoints) {
    const step = Math.ceil(points.length / maxPoints);
    out = points.filter((_, i) => i % step === 0 || i === points.length - 1);
  }
  res.json({ minutes, points: out });
});

app.get('/api/stats', async (req, res) => {
  try {
    const sortBy = req.query.sortBy === 'mem' ? 'mem' : 'cpu';
    const data = await snapshot(sortBy);
    res.json(data);
  } catch (e) {
    console.error('stats error', e);
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/process/kill', async (req, res) => {
  const pid = Number(req.body?.pid);
  const signal = String(req.body?.signal || 'TERM').toUpperCase();
  if (!Number.isInteger(pid) || pid <= 0) return res.status(400).json({ ok: false, error: 'Invalid pid' });
  if (pid === process.pid) return res.status(400).json({ ok: false, error: 'Refusing to kill the monitor itself' });
  if (pid === 1) return res.status(400).json({ ok: false, error: 'Refusing to kill PID 1' });
  const allowed = ['TERM', 'KILL'];
  const sig = allowed.includes(signal) ? signal : 'TERM';

  try {
    if (IS_WIN) {
      // /T kill child processes, /F force
      const args = ['/PID', String(pid)];
      if (sig === 'KILL') args.push('/F');
      args.push('/T');
      const r = spawn('taskkill', args, { windowsHide: true });
      let out = '';
      r.stdout.on('data', d => out += d.toString());
      r.stderr.on('data', d => out += d.toString());
      r.on('close', (code) => {
        if (code === 0) res.json({ ok: true, pid, signal: sig });
        else res.status(500).json({ ok: false, error: out.trim() || `taskkill exited ${code}` });
      });
    } else {
      process.kill(pid, sig === 'KILL' ? 'SIGKILL' : 'SIGTERM');
      res.json({ ok: true, pid, signal: sig });
    }
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.get('/api/export', async (req, res) => {
  const format = String(req.query.format || 'json').toLowerCase();
  const minutes = Math.min(60, Math.max(1, Number(req.query.minutes) || settings.historyMinutes || 30));
  const cutoff = Date.now() - minutes * 60 * 1000;
  const points = history.filter(p => p.t >= cutoff);
  const snap = lastSnapshot || await snapshot().catch(() => null);

  if (format === 'csv') {
    const header = ['time_iso','cpu_percent','memory_percent','net_rx_Bps','net_tx_Bps','disk_read_Bps','disk_write_Bps','temp_c','gpu_percent'];
    const rows = points.map(p => [
      new Date(p.t).toISOString(),
      p.cpu ?? '',
      p.mem ?? '',
      p.rx ?? '',
      p.tx ?? '',
      p.dr ?? '',
      p.dw ?? '',
      p.temp ?? '',
      p.gpu ?? '',
    ].join(','));
    const csv = header.join(',') + '\n' + rows.join('\n') + '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="system-monitor-history-${minutes}m.csv"`);
    return res.send(csv);
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="system-monitor-export-${minutes}m.json"`);
  res.send(JSON.stringify({ exportedAt: new Date().toISOString(), minutes, settings, snapshot: snap, history: points }, null, 2));
});

// Serve built frontend if present
const dist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, '127.0.0.1', async () => {
  await getStaticInfo().catch(() => {});
  console.log(`[system-monitor] server running at http://127.0.0.1:${PORT}`);
  console.log(`[system-monitor] data dir: ${DATA_DIR}`);
});
