"use strict";
/* HRM Database Viewer front end. Talks to the local server in app.py. */

const APP = document.getElementById("app");
let STATUS = null;
let RENDER_SEQ = 0;
let TABLES_CACHE = null;

// ------------------------------------------------------------------ utilities
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isNum = (v) => typeof v === "number" && isFinite(v);
const GD = () => (STATUS && STATUS.meta && STATUS.meta.game_date) || Date.now() / 1000;

const API_CACHE = new Map();
const API_INFLIGHT = new Map();
const API_CACHE_MAX = 64;
const API_NO_CACHE = /^(status|import\/progress|auto|dbs|github|image_compress|game_images|horse_pics|horse_images|card\/)(\b|\?|$)/;
let API_CACHE_GEN = 0;
let NAV_AC = null, PAGE_AC = null;
function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const v = map.get(key);
  map.delete(key);
  map.set(key, v);
  return v;
}
function lruSet(map, key, val, max) {
  map.delete(key);
  map.set(key, val);
  if (map.size > max) map.delete(map.keys().next().value);
}
function arrMin(a) { let m = Infinity; for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }
function arrMax(a) { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
function apiCacheClear() { API_CACHE_GEN++; API_CACHE.clear(); API_INFLIGHT.clear(); }
function clearDataCaches() {
  apiCacheClear();
  CARD_CACHE.clear();
  DYN_CACHE.clear();
  TABLES_CACHE = null;
  LANGS = null;
  CT = null;
}

async function api(path, opts) {
  const cacheable = !API_NO_CACHE.test(path);
  if (cacheable) {
    const hit = lruGet(API_CACHE, path);
    if (hit !== undefined) return hit;
  }
  const inflight = API_INFLIGHT.get(path);
  if (inflight && (!inflight.signal || !inflight.signal.aborted)) return inflight.p;
  const signal = opts && opts.noAbort ? undefined : (opts && opts.signal) || (NAV_AC ? NAV_AC.signal : undefined);
  const gen = API_CACHE_GEN;
  const p = (async () => {
    const r = await fetch("/api/" + path, signal ? { signal } : undefined);
    let j;
    try { j = await r.json(); } catch (e) { throw new Error("The viewer sent back something unexpected."); }
    if (!r.ok) throw new Error(j.error || r.statusText);
    if (cacheable && gen === API_CACHE_GEN) lruSet(API_CACHE, path, j, API_CACHE_MAX);
    return j;
  })();
  API_INFLIGHT.set(path, { p, signal });
  try { return await p; }
  finally {
    const cur = API_INFLIGHT.get(path);
    if (cur && cur.p === p) API_INFLIGHT.delete(path);
  }
}

const DTF_NZ_DT = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const DTF_NZ_DT12 = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const DTF_NZ_DATE_UTC = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DTF_NZ_STD = new Intl.DateTimeFormat("en-NZ", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
const DTF_GB_LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const DTF_GB_MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const DTF_DEF_DATE = new Intl.DateTimeFormat();

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// ------------------------------------------------------------------ numbers, dates & units (16.7.13)
// Settings → General → Numbers, dates & units. With "Follow the game" on, they come from the game's own settings.json
// (its Localization section); otherwise the choices here. Money in the save is in US dollars: other currencies are
// converted at the rate set for them (the game converts too, with rates of its own that the save doesn't keep).
const FMT_DEFAULT = { follow: true, number: "POINT_SHORT", fractions: true, currency: "USD", symbolPos: "LEFT", moneyDp: 2, odds: "DECIMAL",
  date: "D_MON_YYYY", sep: "/", rel: "days", time: "24", length: "METRIC", impDist: "MILES_FURLONGS_YARDS", height: "CENTIMETRES",
  margin: "SECONDS", weight: "KILOGRAM", temp: "CELSIUS", rates: {} };
// roughly how many of each currency one US dollar buys; change any of them in Settings to match the game's figures
const FX_DEFAULT = { USD: 1, NZD: 1.68, AUD: 1.52, GBP: 0.75, EUR: 0.88, JPY: 150, CAD: 1.37, HKD: 7.8, SGD: 1.32, CHF: 0.82, CNY: 7.2, ZAR: 18,
  AED: 3.67, SAR: 3.75, QAR: 3.64, KWD: 0.31, BHD: 0.38, OMR: 0.38, INR: 85, KRW: 1380, SEK: 10.3, NOK: 10.6, DKK: 6.6, PLN: 3.8, CZK: 22,
  HUF: 360, BRL: 5.5, MXN: 18.5, ARS: 1150, CLP: 950, PEN: 3.7, UYU: 40, COP: 4100, MYR: 4.4, THB: 33, PHP: 57, IDR: 16300, TRY: 38, RUB: 85,
  ILS: 3.6, EGP: 49, MAD: 9.3, NGN: 1550, KES: 129, MUR: 46, TWD: 31, VND: 26000, PKR: 280, BDT: 122, LKR: 300, ISK: 135, RON: 4.5, BGN: 1.72 };
let FMT = { ...FMT_DEFAULT }, GAMEFMT = null, CURRENCIES = [], CURRENCY_MAP = new Map();
const NUMFMT = [];
const decComma = () => FMT.number === "COMMA_SHORT" || FMT.number === "COMMA_FULL";
const numFmt = (dp) => NUMFMT[dp] || (NUMFMT[dp] = new Intl.NumberFormat(decComma() ? "de-DE" : "en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }));
let FMT_FX = 1, FMT_SYM = "$", FMT_DEC = ".", FMT_GRP = ",";
let FMT_AXIS_TRIM_RE = /\.?0+$/, FMT_CL_NUM_RE = null, FMT_CL_LIKE_RE = null, FMT_CL_DEC_END_RE = null;
let NUM_COLLATOR = new Intl.Collator(undefined, { numeric: true });
const reEsc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function rebuildFmtCaches() {
  NUMFMT.length = 0;
  FMT_FX = FMT.rates && isNum(+FMT.rates[FMT.currency]) && +FMT.rates[FMT.currency] > 0 ? +FMT.rates[FMT.currency] : FX_DEFAULT[FMT.currency] || 1;
  FMT_SYM = CURRENCY_MAP.get(FMT.currency) || (FMT.currency === "USD" ? "$" : FMT.currency);
  FMT_DEC = numFmt(1).format(1.5).replace(/\d/g, "")[0] || ".";
  FMT_GRP = numFmt(0).format(12345).replace(/\d/g, "")[0] || ",";
  const d = reEsc(FMT_DEC), g = reEsc(FMT_GRP);
  FMT_AXIS_TRIM_RE = new RegExp(d + "?0+$");
  FMT_CL_NUM_RE = new RegExp(`^([+\\-−]?)[^\\d+\\-−]{0,4}?([+\\-−]?)(\\d[\\d${g}\\s\\u00a0\\u202f]*(?:${d}\\d+)?)\\s*(?:([KMB])(?![A-Za-z]))?`);
  FMT_CL_LIKE_RE = new RegExp(`^([+\\-−]?)([^\\d+\\-−]{0,4}?)([+\\-−]?)(\\d[\\d${g}${d}\\u00a0\\u202f]*\\d|\\d)(\\s*)(?:([KMB])(?![A-Za-z]))?(.*)$`);
  FMT_CL_DEC_END_RE = new RegExp(`${d}$`);
  NUM_COLLATOR = new Intl.Collator(undefined, { numeric: true });
}
const fmtStored = () => { try { return { ...FMT_DEFAULT, ...JSON.parse(localStorage.getItem("hrm.fmt") || "{}") }; } catch (e) { return { ...FMT_DEFAULT }; } };
// the game's Localization section, in this viewer's terms (values it doesn't recognise keep the viewer's own)
function fmtFromGame(loc) {
  const o = {}, up = (v) => String(v == null ? "" : v).toUpperCase();
  const nf = up(loc.number_format);
  if (nf) o.number = nf.includes("SHORT") ? (nf.startsWith("COMMA") ? "COMMA_SHORT" : "POINT_SHORT") : (nf.includes("POINT") || nf.includes("DOT") ? "POINT_FULL" : "COMMA_FULL");
  if (typeof loc.fraction_symbols === "boolean") o.fractions = loc.fraction_symbols;
  if (loc.currency) o.currency = up(loc.currency);
  const sp = up(loc.currency_symbol_position);
  if (sp) o.symbolPos = sp.includes("NONE") || sp.includes("HIDE") ? "NONE" : (sp.includes("RIGHT") || sp.includes("AFTER") ? "RIGHT" : "LEFT") + (sp.includes("SPACE") ? "_SPACE" : "");
  if (isNum(loc.currency_decimal_precision)) o.moneyDp = Math.max(0, Math.min(2, Math.round(loc.currency_decimal_precision)));
  const od = up(loc.odds);
  if (od) o.odds = od.includes("FRAC") ? "FRACTIONAL" : od.includes("AMERIC") || od.includes("MONEY") ? "AMERICAN" : od.includes("PERC") || od.includes("IMPL") || od.includes("PROB") ? "PERCENT" : "DECIMAL";
  const df = up(loc.date_format);
  if (df) o.date = df.startsWith("MM") ? "MM-DD-YYYY" : df.startsWith("YY") ? "YYYY-MM-DD" : "DD-MM-YYYY";
  if (loc.date_separator) o.sep = String(loc.date_separator);
  const rd = String(loc.relative_date_unit || "").toLowerCase();
  if (rd) o.rel = rd.startsWith("w") ? "weeks" : rd.startsWith("d") ? "days" : "auto";
  const tf = String(loc.time_format || "");
  if (tf) o.time = /a/i.test(tf) ? "12" : "24";
  const len = up(loc.length);
  if (len) o.length = len.includes("IMP") ? "IMPERIAL" : "METRIC";
  if (loc.imperial_distance) o.impDist = up(loc.imperial_distance).includes("MILE") ? "MILES_FURLONGS_YARDS" : up(loc.imperial_distance).includes("YARD") ? "YARDS" : "FURLONGS";
  const ht = up(o.length === "IMPERIAL" ? loc.imperial_horse_height : loc.metric_horse_height);
  if (ht) o.height = ht.includes("HAND") ? "HANDS" : ht.includes("FEET") || ht.includes("INCH") ? "FEET_INCHES" : ht.includes("CENTI") ? "CENTIMETRES" : "METERS";
  const dd = up(loc.distance_difference_mode);
  if (dd) o.margin = dd.includes("LENGTH") ? "LENGTHS" : "DISTANCE";
  const wt = up(loc.weight);
  if (wt) o.weight = wt.includes("STONE") || wt === "ST" ? "STONE" : wt.includes("POUND") || wt.includes("LB") ? "POUND" : "KILOGRAM";
  const tp = up(loc.temperature);
  if (tp) o.temp = tp.includes("FAHR") ? "FAHRENHEIT" : tp.includes("RANK") ? "RANKINE" : tp.includes("KELV") ? "KELVIN" : "CELSIUS";
  return o;
}
// the settings in use: your own, or the game's when following it (exchange rates are always yours)
function applyFmt() {
  const mine = fmtStored();
  FMT = mine.follow && GAMEFMT && GAMEFMT.found ? { ...mine, ...fmtFromGame(GAMEFMT.loc || {}), follow: true, rates: mine.rates || {} } : mine;
  rebuildFmtCaches();
}
rebuildFmtCaches();
const saveFmt = (changes) => { const m = { ...fmtStored(), ...changes }; try { localStorage.setItem("hrm.fmt", JSON.stringify(m)); } catch (e) { /* this session only */ } applyFmt(); };
async function loadGameFmt() {
  try { GAMEFMT = await (await fetch("/api/game_display")).json(); CURRENCIES = GAMEFMT.currencies || []; } catch (e) { GAMEFMT = null; }
  CURRENCY_MAP = new Map(CURRENCIES.map((x) => [x.code, x.symbol]));
  applyFmt();
}
const fxRate = (code) => (code === undefined || code === FMT.currency ? FMT_FX : FMT.rates && isNum(+FMT.rates[code]) && +FMT.rates[code] > 0 ? +FMT.rates[code] : FX_DEFAULT[code] || 1);
const curSymbol = (code) => (code === undefined || code === FMT.currency ? FMT_SYM : CURRENCY_MAP.get(code) || (code === "USD" ? "$" : code));
function fDateObj(d) {
  const dd = String(d.getUTCDate()).padStart(2, "0"), mm = String(d.getUTCMonth() + 1).padStart(2, "0"), y = d.getUTCFullYear(), sp = FMT.sep;
  if (FMT.date === "DD-MM-YYYY") return `${dd}${sp}${mm}${sp}${y}`;
  if (FMT.date === "MM-DD-YYYY") return `${mm}${sp}${dd}${sp}${y}`;
  if (FMT.date === "YYYY-MM-DD") return `${y}${sp}${mm}${sp}${dd}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${y}`;
}
function fDate(ts) {
  if (!isNum(ts)) return ts == null || ts === "" ? "—" : esc(ts);
  return fDateObj(new Date(ts * 1000));
}
const fClock = (h, m) => (FMT.time === "12" ? `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}` : `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
function fDateTime(ts) {
  if (!isNum(ts)) return fDate(ts);
  const d = new Date(ts * 1000);
  return `${fDateObj(d)} ${fClock(d.getUTCHours(), d.getUTCMinutes())}`;
}
function fNum(v, dp = 0) {
  if (!isNum(v)) return v == null || v === "" ? "—" : esc(v);
  return numFmt(dp).format(v);
}
// the currency symbol around an amount, as chosen (before or after, with or without a space, or none)
function withSym(neg, body) {
  const sym = FMT_SYM, p = FMT.symbolPos, m = neg ? "-" : "";
  if (p === "NONE") return m + body;
  if (p === "RIGHT") return `${m}${body}${sym}`;
  if (p === "RIGHT_SPACE") return `${m}${body} ${sym}`;
  if (p === "LEFT_SPACE") return `${m}${sym} ${body}`;
  return `${m}${sym}${body}`;
}
function fMoney(v) {
  if (!isNum(v)) return "—";
  const c = v * FMT_FX;
  return withSym(c < 0, numFmt(0).format(Math.round(Math.abs(c))));
}
// money with pence or cents (share prices)
function fMoneyDp(v, dp = 2) {
  if (!isNum(v)) return "—";
  const c = v * FMT_FX;
  return withSym(c < 0, numFmt(dp).format(Math.abs(c)));
}
function fMoneyShort(v) {
  if (!isNum(v)) return "—";
  if (FMT.number === "POINT_FULL" || FMT.number === "COMMA_FULL") return fMoney(v);
  const c = v * FMT_FX, a = Math.abs(c), dp = FMT.moneyDp;
  if (a >= 1e9) return withSym(c < 0, numFmt(dp).format(a / 1e9) + "B");
  if (a >= 1e6) return withSym(c < 0, numFmt(dp).format(a / 1e6) + "M");
  if (a >= 1e4) return withSym(c < 0, numFmt(0).format(a / 1e3) + "K");
  return withSym(c < 0, numFmt(0).format(Math.round(a)));
}
// money on a chart axis (16.8.3): $1B, $750M, $12.5M, $250K, $0, with only the decimals the gridline gap needs
function axisMoney(v, step) {
  if (!isNum(v)) return "";
  const c = v * FMT_FX, a = Math.abs(c);
  if (a < 0.5) return withSym(false, "0");
  const u = a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "K"] : [1, ""];
  // the fewest decimals (up to 2) that show this gridline's value exactly: $1.25B stays $1.25B, $1.00B becomes $1B
  const x = a / u[0];
  let dp = [0, 1, 2].find((d) => Math.abs(Math.round(x * 10 ** d) - x * 10 ** d) < 1e-6 * 10 ** d);
  if (dp === undefined) dp = 2;
  let t = numFmt(dp).format(x);
  if (dp) t = t.replace(FMT_AXIS_TRIM_RE, "");
  return withSym(c < 0, t + u[1]);
}
// (16.22.1) a length of time worked out from two race times (like a runner's last 50%), as m:ss.sss like the finish time;
// rounded, not cut, since the difference of two times has nothing left to match the game's display
function fDur(sec) {
  if (!isNum(sec) || sec <= 0) return "—";
  const ms = Math.round(sec * 1000), m = Math.floor(ms / 60000), s = (ms - m * 60000) / 1000;
  return m ? `${m}:${s.toFixed(3).padStart(6, "0")}` : s.toFixed(3);
}
function fTime(sec) {
  if (!isNum(sec) || sec <= 0) return "—";
  // Match the game's display: it keeps times at single precision and cuts (not rounds) to 3 decimals.
  sec = Math.floor(Math.fround(sec) * 1000) / 1000;
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return m ? `${m}:${s.toFixed(3).padStart(6, "0")}` : s.toFixed(3);
}
const imperial = () => FMT.length === "IMPERIAL";
// a race distance: metres, or miles, furlongs and yards (or furlongs, or yards)
function fDist(m) {
  if (!(isNum(m) && m > 0)) return "—";
  if (!imperial()) return `${numFmt(0).format(Math.round(m))} m`;
  const yd = m / 0.9144;
  if (FMT.impDist === "YARDS") return `${numFmt(0).format(Math.round(yd))} yd`;
  if (FMT.impDist === "FURLONGS") return `${numFmt(1).format(yd / 220)}f`;
  let y = Math.round(yd);
  const mi = Math.floor(y / 1760); y -= mi * 1760;
  const f = Math.floor(y / 220); y -= f * 220;
  return [mi ? `${mi}m` : "", f ? `${f}f` : "", y ? `${y}y` : ""].filter(Boolean).join(" ") || "0y";
}
// a short stretch of track (section bounds, distance behind): metres or yards
const fLen = (m, dp = 0) => (isNum(m) ? (imperial() ? `${numFmt(dp).format(m / 0.9144)} yd` : `${numFmt(dp).format(m)} m`) : "—");
const fLenRange = (a, b) => (imperial() ? `${numFmt(0).format(a / 0.9144)}–${numFmt(0).format(b / 0.9144)} yd` : `${numFmt(0).format(a)}–${numFmt(0).format(b)} m`);
// a speed given in km/h: km/h, or mph
const fSpeed = (kmh, dp = 1) => (isNum(kmh) && isFinite(kmh) ? (imperial() ? `${numFmt(dp).format(kmh / 1.609344)} mph` : `${numFmt(dp).format(kmh)} km/h`) : "—");
// a horse's height (the save keeps centimetres)
function fHeight(cm) {
  if (!isNum(cm)) return "—";
  if (FMT.height === "METERS") return `${numFmt(2).format(cm / 100)} m`;
  if (FMT.height === "HANDS") { const inch = Math.round(cm / 2.54), h = Math.floor(inch / 4); return `${h}.${inch - h * 4} hh`; }
  if (FMT.height === "FEET_INCHES") { const inch = Math.round(cm / 2.54); return `${Math.floor(inch / 12)}′ ${inch % 12}″`; }
  return `${numFmt(1).format(cm)} cm`;
}
function fWeight(kg) {
  if (!isNum(kg)) return "—";
  if (FMT.weight === "POUND") return `${numFmt(0).format(kg * 2.20462)} lb`;
  if (FMT.weight === "STONE") { const lb = Math.round(kg * 2.20462), st = Math.floor(lb / 14); return `${st} st ${lb - st * 14} lb`; }
  return `${numFmt(0).format(kg)} kg`;
}
function fTemp(c) {
  if (!isNum(c)) return "—";
  if (FMT.temp === "FAHRENHEIT") return `${numFmt(1).format(c * 9 / 5 + 32)}°F`;
  if (FMT.temp === "KELVIN") return `${numFmt(1).format(c + 273.15)} K`;
  if (FMT.temp === "RANKINE") return `${numFmt(1).format((c + 273.15) * 9 / 5)}°Ra`;
  return `${numFmt(1).format(c)}°C`;
}
// a fraction to the nearest quarter (or eighth), as 1¾ or 1 3/4
const FRAC_SYM = { "1/8": "⅛", "1/4": "¼", "3/8": "⅜", "1/2": "½", "5/8": "⅝", "3/4": "¾", "7/8": "⅞" };
function fFrac(x, den = 4) {
  const n = Math.round(x * den), w = Math.floor(n / den), r = n - w * den;
  if (!r) return String(w);
  const g = (a, b) => (b ? g(b, a % b) : a), k = g(r, den), fr = `${r / k}/${den / k}`;
  return FMT.fractions ? `${w || ""}${FRAC_SYM[fr] || fr}` : `${w ? w + " " : ""}${fr}`;
}
// betting odds, given as decimal odds: decimal, fractional, American or implied chance
const ODDS_FRACS = [[1, 5], [2, 9], [1, 4], [2, 7], [1, 3], [2, 5], [4, 9], [1, 2], [4, 7], [8, 13], [4, 6], [8, 11], [4, 5], [5, 6], [10, 11], [1, 1], [11, 10], [6, 5], [5, 4], [11, 8], [6, 4], [13, 8], [7, 4], [15, 8], [2, 1], [9, 4], [5, 2], [11, 4], [3, 1], [10, 3], [7, 2], [4, 1], [9, 2], [5, 1], [11, 2], [6, 1], [13, 2], [7, 1], [15, 2], [8, 1], [17, 2], [9, 1], [10, 1], [11, 1], [12, 1], [14, 1], [16, 1], [18, 1], [20, 1], [25, 1], [33, 1], [40, 1], [50, 1], [66, 1], [80, 1], [100, 1], [150, 1], [200, 1], [250, 1], [500, 1], [1000, 1]];
function fOdds(dec, dp = 2) {
  if (!isNum(dec) || dec <= 1) return isNum(dec) ? numFmt(dp).format(dec) : "—";
  if (FMT.odds === "FRACTIONAL") { const v = dec - 1; let best = ODDS_FRACS[0]; ODDS_FRACS.forEach((f) => { if (Math.abs(f[0] / f[1] - v) < Math.abs(best[0] / best[1] - v)) best = f; }); return `${best[0]}/${best[1]}`; }
  if (FMT.odds === "AMERICAN") return dec >= 2 ? `+${Math.round((dec - 1) * 100)}` : `-${Math.round(100 / (dec - 1))}`;
  if (FMT.odds === "PERCENT") return `${numFmt(0).format(100 / dec)}%`;
  return numFmt(dp).format(dec);
}
// how far behind the winner: in lengths (about 2.4 m each, worked out from the time behind and the winner's speed),
// as a distance, or in seconds
function fMargin(secBehind, distance, winnerTime) {
  if (!isNum(secBehind) || secBehind <= 0) return "";
  const speed = isNum(distance) && isNum(winnerTime) && winnerTime > 0 ? distance / winnerTime : null;
  if (FMT.margin === "SECONDS" || !speed) return `+${numFmt(2).format(secBehind)}s`;
  const m = secBehind * speed;
  if (FMT.margin === "DISTANCE") return `+${fLen(m, 1)}`;
  const L = m / 2.4;
  if (L < 0.05) return "nose";
  if (L < 0.1) return "short head";
  if (L < 0.2) return "head";
  if (L < 0.3) return "neck";
  return `${fFrac(L, L < 10 ? 4 : 1)} L`;
}
// a number of days, as days, weeks, or whichever reads best
function fDays(n) {
  if (!isNum(n)) return "—";
  const d = Math.round(n), plural = (x, w) => `${numFmt(0).format(x)} ${w}${x === 1 ? "" : "s"}`;
  if (FMT.rel === "weeks") return plural(Math.round(d / 7), "week");
  if (FMT.rel === "auto") {
    if (d < 14) return plural(d, "day");
    if (d < 70) return plural(Math.round(d / 7), "week");
    if (d < 730) return plural(Math.round(d / 30.44), "month");
    return `${numFmt(1).format(d / 365.25)} years`;
  }
  return plural(d, "day");
}
function age(birth, died) {
  if (!isNum(birth)) return null;
  const end = isNum(died) ? died : GD();
  return Math.floor((end - birth) / (365.2425 * 86400));
}
// age of a foal: "3yo", or "died aged 12"
function ageCell(birth, died) {
  const a = age(birth, died);
  if (a === null) return "—";
  return isNum(died) ? `<span class="muted" title="Died ${fDate(died)}">died at ${a}</span>` : `${a}yo`;
}
function ord(n) {
  if (!isNum(n)) return "—";
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function pos(rank, runners) {
  if (!isNum(rank)) return "—";
  const cls = rank <= 3 ? ` p${rank}` : "";
  return `<span class="posw" title="Finished ${ord(rank)}${isNum(runners) && runners > 0 ? ` of ${runners} runners` : ""}"><span class="pos${cls || " px"}">${rank}</span>${isNum(runners) && runners > 0 ? `<span class="of">of ${runners}</span>` : ""}</span>`;
}
function grade(t) {
  if (!t) return "";
  if (["G1", "G2", "G3"].includes(t)) return `<span class="badge ${t}" title="Group ${t[1]} race">${t}</span>`;
  if (t === "listed") return `<span class="badge listed" title="Listed race (black-type, below Group 3)">Listed</span>`;
  return `<span class="badge">${esc(String(t).replace("_2yo", " 2yo").replace("_", " "))}</span>`;
}
// 16.13: racing codes. Flat is the usual, so only harness and steeplechase races get a tag next to their name
const CODE_NAMES = { flat: "Flat", harness: "Harness", steeplechase: "Steeplechase" };
const codeTag = (c) => (c === "harness" ? ' <span class="badge code-harness" title="Harness race">Harness</span>' : c === "steeplechase" ? ' <span class="badge code-steeple" title="Steeplechase">Steeplechase</span>' : "");
// the codes a horse has run in (["flat"], ["flat", "steeplechase"]...): "Flat", "Flat & Steeplechase"; unraced is "—"
const horseCodes = (cs) => ((cs || []).length ? cs.map((c) => CODE_NAMES[c] || c).join(" &amp; ") : '<span class="muted">—</span>');
const CODE_OPTS = (any) => [["", any], ["flat", "Flat"], ["harness", "Harness"], ["steeplechase", "Steeplechase"]];
const realId = (id) => id !== null && id !== undefined && id !== 0 && id !== -1 && id !== "";
const link = (type) => (id, name, fallback = "—") =>
  realId(id) ? `<a href="#/${type}/${id}">${esc(name || `#${id}`)}</a>` : name ? esc(name) : fallback;
const L = { horse: link("horse"), person: link("person"), stable: link("stable"), course: link("course"), race: link("race") };
const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "—");
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ------------------------------------------------------------------ menu bar, sidebar, icons
const ICON_PATHS = {
  update: '<circle cx="8" cy="8" r="6.2"/><path d="M8 11V5.2M5.6 7.4 8 5l2.4 2.4"/>',
  home: '<path d="M2.5 7.5 8 3l5.5 4.5V13a1 1 0 0 1-1 1h-3v-4h-3v4h-3a1 1 0 0 1-1-1z"/>',
  horse: '<path d="M4.6 13.2 4 9.5a4 4 0 0 1 8 0l-.6 3.7" stroke-width="1.9"/>',
  flag: '<path d="M3.5 14V2.5"/><path d="M3.5 3h8l-1.6 2.5L11.5 8h-8"/>',
  barn: '<path d="M2.5 7 8 3l5.5 4v7h-11z"/><path d="M6 14v-4h4v4"/>',
  user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 14a5 5 0 0 1 10 0"/>',
  pin: '<path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14z"/><circle cx="8" cy="6.5" r="1.6"/>',
  foal: '<circle cx="3.5" cy="3.5" r="1.6"/><circle cx="12.5" cy="3.5" r="1.6"/><path d="M3.5 5.1V7.5h9V5.1M8 7.5v3"/><circle cx="8" cy="12.4" r="1.9"/>',
  tree: '<circle cx="4" cy="8" r="1.6"/><circle cx="12" cy="4" r="1.6"/><circle cx="12" cy="12" r="1.6"/><path d="M5.5 8H8V4h2.4M8 8v4h2.4"/>',
  table: '<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 6.5h11M2.5 10h11M6.5 6.5V13"/>',
  grid: '<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 6.5h11M6.5 3v10M10 3v10"/>',
  db: '<ellipse cx="8" cy="4" rx="5" ry="1.8"/><path d="M3 4v8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V4M3 8c0 1 2.2 1.8 5 1.8S13 9 13 8"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2V11M8 5v.2"/>',
  cog: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>',
  trophy: '<path d="M5 2.5h6v3a3 3 0 0 1-6 0zM5 3.5H3a2 2 0 0 0 2 2.5M11 3.5h2a2 2 0 0 1-2 2.5M8 8.5V11M5.5 13.5h5"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  list: '<path d="M5.5 4.5h8M5.5 8h8M5.5 11.5h8M2.5 4.5h.5M2.5 8h.5M2.5 11.5h.5"/>',
  upload: '<path d="M8 10.5V3M5 6l3-3 3 3M3 10.5v2.5h10v-2.5"/>',
  star: '<path d="m8 2.5 1.7 3.6 3.8.4-2.9 2.6.8 3.8L8 11l-3.4 1.9.8-3.8-2.9-2.6 3.8-.4z"/>',
  back: '<path d="M10 3 5 8l5 5"/>',
  fwd: '<path d="M6 3l5 5-5 5"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5"/>',
  picture: '<rect x="1.8" y="3" width="12.4" height="10" rx="1.6"/><circle cx="5.5" cy="6.4" r="1.2"/><path d="M2.4 12l3.4-3.4 2.4 2.4 2-2 3.2 3.2"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
  side: '<rect x="2" y="3" width="12" height="10" rx="1.2"/><path d="M6 3v10"/>',
  moon: '<path d="M12.5 10A5.2 5.2 0 0 1 6 3.5a5.2 5.2 0 1 0 6.5 6.5z"/>',
  tag: '<path d="M2.5 2.5h5l6 6-5 5-6-6z"/><circle cx="5.3" cy="5.3" r=".9"/>',
  key: '<rect x="1.5" y="4" width="13" height="8.5" rx="1.5"/><path d="M4 6.8h.5M6.6 6.8h.5M9.2 6.8h.5M11.8 6.8h.2M4.5 9.8h7"/>',
  gavel: '<path d="m6.2 2.6 4.2 4.2M4.6 4.2l4.2 4.2M5.4 3.4 9.6 7.6"/><path d="m7.5 6.3-5 5 1.2 1.2 5-5"/><path d="M9.5 13.5h5"/>',
  news: '<path d="M2.5 3.5h9v9.5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13z"/><path d="M11.5 6h2v7a1.5 1.5 0 0 1-3 0M4.5 6h5M4.5 8.5h5M4.5 11h3"/>',
  gem: '<path d="M4 2.5h8l2.5 3.2L8 13.5 1.5 5.7z"/><path d="M1.5 5.7h13M6 2.5 5 5.7l3 7.8 3-7.8-1-3.2"/>',
};
const icon = (k) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[k] || ""}</svg>`;
// Navigation: the top menu holds the main sections (what you're looking at); the side menu shows "You" shortcuts
// and the pages inside the current section, grouped by what you want to do (results, coming up, breeding…).
const SECTIONS = [
  { k: "home", label: "Home", ic: "home", href: "#/", routes: [""] },
  { k: "news", label: "News", ic: "news", href: "#/news", routes: ["news"] },
  { k: "racing", label: "Racing", ic: "flag", href: "#/meetings", routes: ["meetings", "meeting", "races", "race", "courses", "course", "concepts", "concept", "qualifying"] },
  { k: "horses", label: "Horses", ic: "horse", href: "#/horse-table", routes: ["horses", "horse", "horse-table", "pedigrees", "pedigree", "foal-sim", "notes"] },
  { k: "stables", label: "Stables", ic: "barn", href: "#/stables", routes: ["stables", "stable", "stable-table", "stable-rankings"] },
  { k: "auctions", label: "Auctions", ic: "gavel", href: "#/auctions", routes: ["auctions", "auction", "auction-houses", "auction-house"] },
  { k: "people", label: "People", ic: "user", href: "#/people-overview", routes: ["people-overview", "people", "person", "jockeys", "assets"] },
  { k: "awards", label: "Awards", ic: "trophy", href: "#/awards", routes: ["awards"] },
  { k: "settings", label: "Settings", ic: "cog", href: "#/settings", routes: ["settings", "databases", "tables", "versions", "shortcuts", "tags", "custom-tables"], right: true },
];
const SIDE = {
  home: null,   // filled in below: every other area's pages
  news: [["The Racing Gazette", [["#/news", "news", "Front page"], ["#/news/lists", "news", "Results & lists"], ["#/news/stats", "news", "Stats"], ["#/news/following", "star", "Following"], ["#/news/sires", "news", "Stallions"], ["#/news?span=day", "news", "Today's paper"], ["#/news?span=month", "news", "This month's paper"]]]],
  racing: [["Results", [["#/meetings", "list", "Meetings"], ["#/races", "flag", "All races"], ["#/races?type=G1", "trophy", "Group 1 results"]]],
    ["Coming up", [["#/meetings?when=upcoming", "clock", "Upcoming meetings"], ["#/races?when=upcoming", "flag", "Upcoming races"], ["#/races?when=upcoming&type=G1", "star", "Upcoming Group 1s"]]],
    ["Series & qualifying", [["#/concepts", "trophy", "Concepts"], ["#/qualifying", "star", "Qualifying"]]],
    ["Places", [["#/courses", "pin", "Racecourses"]]]],
  horses: [["Horses", [["#/horse-table", "table", "Horse table"], ["#/notes", "tag", "Notes & tags"]]],
    ["Breeding", [["#/foal-sim", "foal", "Foal Simulation"], ["#/pedigrees", "tree", "Top sires"], ["#/pedigrees?kind=dams", "tree", "Top dams"], ["#/pedigrees?kind=damsires", "tree", "Broodmare sires"]]]],
  stables: [["Stables", [["#/stables", "barn", "All stables"], ["#/stable-table", "grid", "Stable table"], ["#/stable-rankings", "trophy", "Rankings"]]]],
  auctions: [["Auctions", [["#/auctions", "gavel", "Upcoming sales"], ["#/auctions?when=past", "clock", "Past sales"], ["#/auction-houses", "barn", "Auction houses"]]]],
  people: [["People", [["#/people-overview", "home", "Overview"], ["#/people", "user", "All people"], ["#/jockeys", "trophy", "Jockey stats"], ["#/people?role=Jockey&sort=jockey_wins", "trophy", "Top jockeys"], ["#/people?role=Jockey", "user", "Jockeys"],
    ["#/people?role=Trainer", "user", "Trainers"], ["#/people?role=Head%20trainer", "user", "Head trainers"], ["#/people?role=Manager", "user", "Managers"]]],
    ["Lifestyle", [["#/assets", "gem", "Lifestyle assets"]]]],
  awards: [["Awards", [["#/awards", "trophy", "Awards by year"], ["#/awards?view=winners", "star", "Most awards"], ["#/awards?group=hof", "star", "Hall of Fame"]]],
    ["By award", [["#/awards?group=year", "trophy", "Horse of the Year"], ["#/awards?group=age", "horse", "Age divisions"], ["#/awards?group=distance", "flag", "Distance champions"],
      ["#/awards?group=breeding", "tree", "Breeding"], ["#/awards?group=people", "user", "People"], ["#/awards?group=stables", "barn", "Stables"], ["#/awards?group=special", "star", "Special awards"]]]],
  settings: [["Settings", [["#/settings", "cog", "General"], ["#/databases", "db", "Database"], ["#/versions", "info", "Versions & changes"], ["#/tags", "tag", "Tags"], ["#/shortcuts", "key", "Shortcuts"], ["#/tables", "table", "All tables"], ["#/custom-tables", "grid", "Custom tables"]]]],
};
// on Home the side menu lists every area, each under its own heading
SIDE.home = [["Home", [["#/", "home", "Overview"]]]].concat(
  ["news", "racing", "horses", "stables", "auctions", "people", "awards", "settings"].map((k) => [SECTIONS.find((x) => x.k === k).label, SIDE[k].flatMap((g) => g[1])]));
function sectionOf(key) { return (SECTIONS.find((x) => x.routes.includes(key)) || SECTIONS[0]).k; }
const STAR_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m8 1.9 1.8 3.8 4.1.5-3 2.8.8 4.1L8 11.1l-3.7 2 .8-4.1-3-2.8 4.1-.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
function renderNav() {
  const item = (x) => `<a href="${x.href}" data-k="${x.k}">${icon(x.ic)}<span>${x.label}</span></a>`;
  const chev = (d) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  $("#nav").innerHTML = `<button class="sb-toggle" id="sb-toggle" title="Hide or show the side menu" aria-label="Hide or show the side menu">☰</button>` +
    `<button class="sb-toggle nav-hist" id="nav-back" data-tip="Back (Alt + ←)" aria-label="Back">${chev("M10 3 5 8l5 5")}</button>` +
    `<button class="sb-toggle nav-hist" id="nav-fwd" data-tip="Forward (Alt + →)" aria-label="Forward">${chev("M6 3l5 5-5 5")}</button>` +
    `<button class="sb-toggle nav-hist" id="nav-reload" data-tip="Refresh this page (F5)" aria-label="Refresh this page">${chev("M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5")}</button>` +
    `<button class="sb-toggle nav-fav" id="nav-fav" data-tip="Add this page to your favourites" aria-label="Add this page to your favourites" aria-pressed="false">${STAR_SVG}</button>` +
    SECTIONS.filter((x) => !x.right).map(item).join("") + `<span class="grow"></span>` + SECTIONS.filter((x) => x.right).map(item).join("");
}
renderNav();
// back / forward: each page visit is numbered in the browser history, so the buttons know when there's somewhere to go
const HIST = { i: 0, max: 0 };
function histSync() {
  const st = history.state;
  let max = 0;
  try { max = +sessionStorage.getItem("hrm.histMax") || 0; } catch (e) { /* this page only */ }
  if (st && Number.isInteger(st.hi)) { HIST.i = st.hi; HIST.max = Math.max(max, st.hi); }
  else {   // a page visited for the first time: it goes after the current one, and anything "forward" of it is gone
    HIST.i = HIST.i + (HIST.seen ? 1 : 0); HIST.max = HIST.i;
    history.replaceState({ ...(st || {}), hi: HIST.i }, "");
  }
  HIST.seen = true;
  try { sessionStorage.setItem("hrm.histMax", String(HIST.max)); } catch (e) { /* this page only */ }
  const b = $("#nav-back"), f = $("#nav-fwd");
  if (b) b.disabled = HIST.i <= 0;
  if (f) f.disabled = HIST.i >= HIST.max;
}
histSync();
window.addEventListener("hashchange", histSync);
window.addEventListener("popstate", histSync);
document.addEventListener("click", (e) => {
  if (e.target.closest("#nav-back")) history.back();
  else if (e.target.closest("#nav-fwd")) history.forward();
  else if (e.target.closest("#nav-reload")) refreshPage();
  else if (e.target.closest("#nav-fav")) toggleFav();
});
// refresh: fetch the page's data again and redraw it, keeping your place
let REFRESHING = false;
async function refreshPage() {
  if (REFRESHING) return;
  REFRESHING = true;
  const b = $("#nav-reload"), y = window.scrollY;
  if (b) b.classList.add("spinning");
  try {
    clearDataCaches();
    const picsP = loadHorsePics(true);
    await refreshStatus();
    await render();
    const picsVerRendered = HORSE_PICS_VER;
    window.scrollTo(0, y);
    picsP.then(() => {
      if (HORSE_PICS_VER !== picsVerRendered) {
        APP.dataset.keep = "1";
        render().then(() => window.scrollTo(0, window.scrollY));
      }
    }).catch(() => {});
  } finally {
    REFRESHING = false;
    if (b) b.classList.remove("spinning");
  }
}
// F5 does the same (Ctrl + F5 still reloads the whole viewer)
document.addEventListener("keydown", (e) => {
  if (e.key === "F5" && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); refreshPage(); }
});
// (Alt + ← / → and the mouse's back / forward buttons are handled by the window itself, as in a web browser)
// side menu: full, or a narrow strip of icons
function sideMenuMode() { try { return localStorage.getItem("hrm.sideMenu") || "full"; } catch (e) { return "full"; } }
function setSideMenu(mode) {
  try { localStorage.setItem("hrm.sideMenu", mode); } catch (e) { /* this session only */ }
  document.body.classList.toggle("sb-mini", mode === "mini");
  document.body.classList.toggle("sb-hidden", mode === "hidden");
  const t = $("#sb-toggle"); if (t) t.title = mode === "full" ? "Shrink the side menu" : mode === "mini" ? "Hide the side menu" : "Show the side menu";
}
// on narrow windows the side menu slides in over the page instead of taking room from it
const NARROW = 1150;
const isNarrow = () => window.innerWidth <= NARROW;
function sideDrawer(open) { document.body.classList.toggle("sb-open", open); }
document.addEventListener("click", (e) => {
  if (e.target.closest("#sb-toggle")) {
    if (isNarrow()) sideDrawer(!document.body.classList.contains("sb-open"));
    else setSideMenu({ full: "mini", mini: "hidden", hidden: "full" }[sideMenuMode()] || "full");
    return;
  }
  if (e.target.closest("#sb-collapse")) { if (isNarrow()) sideDrawer(false); else setSideMenu(sideMenuMode() === "full" ? "mini" : "full"); return; }
  if (e.target.closest("#sb-backdrop")) { sideDrawer(false); return; }
  if (isNarrow() && e.target.closest("#sidebar a[href], #sidebar a[onclick]")) sideDrawer(false);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") sideDrawer(false); });
window.addEventListener("resize", () => { if (!isNarrow()) sideDrawer(false); });
window.addEventListener("hashchange", () => sideDrawer(false));
document.body.insertAdjacentHTML("beforeend", '<div id="sb-backdrop" class="sb-backdrop"></div>');
setSideMenu(sideMenuMode());
// ------------------------------------------------------------------ your stables (owned or shared in)
function myStableId() {
  const ms = (STATUS && STATUS.my_stables) || [], m = (STATUS && STATUS.meta) || {};
  let v = null;
  try { v = localStorage.getItem("hrm.myStable:" + ((STATUS.db || {}).id || "")); } catch (e) { /* none */ }
  if (v && ms.some((x) => String(x.id) === v)) return v;
  return m.player_stable_id ? String(m.player_stable_id) : ms[0] ? String(ms[0].id) : null;
}
function setMyStable(id) {
  try { localStorage.setItem("hrm.myStable:" + ((STATUS.db || {}).id || ""), String(id)); } catch (e) { /* not remembered */ }
}
// switcher shown on the stable pages of your own stables: ◀ dropdown ▶ plus a summary of all of them
function myStableBar(id, sub = "") {
  const ms = (STATUS && STATUS.my_stables) || [];
  const i = ms.findIndex((x) => String(x.id) === String(id));
  if (i < 0 || ms.length < 2) return "";
  setMyStable(id);
  const prev = ms[(i - 1 + ms.length) % ms.length], next = ms[(i + 1) % ms.length];
  const href = (x) => `#/stable/${x.id}${sub}`;
  const label = (x) => `${x.name} — ${x.role}${x.role === "Shareholder" && x.share_pct != null ? " " + fNum(x.share_pct, 1) + "%" : ""}${x.closed ? " (closed)" : ""}`;
  return `<div class="mystables"><span class="lbl">Your stables <b>${i + 1} of ${ms.length}</b></span>
    <a class="btn" href="${href(prev)}" title="${esc(prev.name)}">◀</a>
    <select data-mystable="${sub}">${ms.map((x) => `<option value="${x.id}" ${x === ms[i] ? "selected" : ""}>${esc(label(x))}</option>`).join("")}</select>
    <a class="btn" href="${href(next)}" title="${esc(next.name)}">▶</a>
    <span class="grow"></span><a class="small" href="#" data-mystable-all>See all ${ms.length}</a></div>
    <div class="mystables-all" hidden>${table([
      { h: "Stable", f: (x) => `${L.stable(x.id, x.name)}${x.closed ? ' <span class="badge dead">Closed</span>' : ""}` },
      { h: "You are", f: (x) => esc(x.role) + (x.via && x.via.length ? ` <span class="muted small">via ${x.via.map((v) => esc(v.name)).join(", ")}</span>` : "") },
      { h: "Your shares", cls: "num", f: (x) => (x.shares ? `${fNum(x.shares)}${x.share_pct != null ? ` (${fNum(x.share_pct, 1)}%)` : ""}` : "—") },
      { h: "Horses", cls: "num", f: (x) => fNum(x.horses) },
      { h: "Starts", cls: "num", f: (x) => fNum(x.starts) }, { h: "Wins", cls: "num", f: (x) => fNum(x.wins) },
      { h: "Prize money", cls: "num", f: (x) => fMoneyShort(x.prize) }, { h: "Net worth", cls: "num", f: (x) => fMoneyShort(x.net_worth) },
    ], ms)}</div>`;
}
document.addEventListener("change", (e) => {
  const s = e.target.closest("select[data-mystable]");
  if (s) { setMyStable(s.value); location.hash = `#/stable/${s.value}${s.dataset.mystable}`; }
});
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-mystable-all]");
  if (!a) return;
  e.preventDefault();
  const box = a.closest(".mystables").nextElementSibling;
  box.hidden = !box.hidden;
  a.textContent = box.hidden ? `See all ${((STATUS && STATUS.my_stables) || []).length}` : "Hide list";
});

let SIDE_SECTION = null;
function renderSidebar() {
  const m = (STATUS && STATUS.meta) || {};
  const sec = sectionOf(parseHash().parts[0] || "");
  SIDE_SECTION = sec;
  const link = (href, ic, label) => `<a href="${href}" data-href="${href}" data-tip="${esc(label)}">${icon(ic)}<span>${label}</span></a>`;
  let h = `<button class="sb-collapse" id="sb-collapse" title="Shrink or expand the side menu">«</button>`;
  h += favSideHtml();
  // You: always here, whatever section you're in
  const ms = (STATUS && STATUS.my_stables) || [];
  const cur = myStableId();
  let you = "";
  if (m.player_id) you += link(`#/person/${m.player_id}`, "user", "Your profile");
  if (cur) {
    you += link(`#/stable/${cur}`, "barn", ms.length > 1 ? "Your stables" : "Your stable");
    if (ms.length > 1) you += `<div class="sb-pick"><select id="sb-stable" title="${esc((ms.find((x) => String(x.id) === String(cur)) || {}).name || "")} — choose which of your stables to open">${ms.map((x) =>
      `<option value="${x.id}" ${String(x.id) === String(cur) ? "selected" : ""}>${esc(x.name)}${x.role === "Shareholder" ? ` · ${x.share_pct != null ? fNum(x.share_pct, 1) + "%" : "shares"}` : ""}${x.closed ? " (closed)" : ""}</option>`).join("")}</select></div>`;
    you += link(`#/horse-table?stable=${cur}`, "horse", "Your horses") + link(`#/stable/${cur}/races`, "flag", "Your stable's races");
  }
  if (you) h += '<div class="sb-sec">You</div>' + you;
  const label = (SECTIONS.find((x) => x.k === sec) || {}).label || "";
  for (const [title, links] of SIDE[sec] || []) {
    h += `<div class="sb-sec">${esc(title === label || title === "Settings" ? title : title)}</div>` + links.map(([href, ic, lab]) => link(href, ic, lab)).join("");
  }
  if (sec === "settings") h += `<a onclick="openLoad()" data-tip="Load new database">${icon("upload")}<span>Load new database</span></a>`;
  $("#sidebar").innerHTML = h;
  favSideWire();
  const sel = $("#sb-stable");
  if (sel) sel.addEventListener("change", () => { setMyStable(sel.value); location.hash = `#/stable/${sel.value}`; });
  markSidebar();
}
function markSidebar() {
  const cur = location.hash || "#/";
  const links = $$("#sidebar a[data-href]");
  links.forEach((a) => a.classList.remove("on"));
  let best = links.find((a) => a.dataset.href === cur), bestScore = 0;
  if (!best) {
    const [p, qs] = cur.split("?"), q = new URLSearchParams(qs || "");
    for (const a of links) {
      const [ap, aqs] = a.dataset.href.split("?");
      if (ap !== p) continue;
      const aq = [...new URLSearchParams(aqs || "")];
      if (!aq.every(([k, v]) => q.get(k) === v)) continue;
      const score = aq.length + 1;
      if (score > bestScore) { best = a; bestScore = score; }
    }
  }
  if (best) best.classList.add("on");
}

// ------------------------------------------------------------------ favourites and shortcut keys (15.2)
// Favourites: the ☆ in the menu bar adds the page you're on to the top of the side menu. They belong to the
// database (a horse or stable number means something different in another save), and are kept in this browser.
// Shortcut keys: any page, favourite or menu-bar action can have a key. None are set until you choose them.
const dbKeyId = () => ((STATUS && STATUS.db) || {}).id || "";
function normHash(h) {
  h = String(h || "").replace(/^#/, "") || "/";
  const [p, qs] = h.split("?");
  const q = [...new URLSearchParams(qs || "")].filter(([, v]) => v !== "").sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return "#" + (p || "/") + (q.length ? "?" + new URLSearchParams(q).toString() : "");
}
let FAVS_CACHE = null;
function getFavs() {
  const db = dbKeyId();
  if (FAVS_CACHE && FAVS_CACHE.db === db) return FAVS_CACHE.list;
  let list;
  try { const v = JSON.parse(localStorage.getItem("hrm.favs:" + db) || "[]"); list = Array.isArray(v) ? v.filter((f) => f && f.h) : []; } catch (e) { list = []; }
  FAVS_CACHE = { db, list };
  return list;
}
function writeFavs(list) {
  const db = dbKeyId();
  FAVS_CACHE = { db, list };
  try { localStorage.setItem("hrm.favs:" + db, JSON.stringify(list)); } catch (e) { /* this session only */ }
}
function setFavs(list) {
  writeFavs(list);
  renderSidebar(); favSync();
  if ((parseHash().parts[0] || "") === "shortcuts") drawShortcutLists();
}
const findFav = (h) => getFavs().find((f) => normHash(f.h) === normHash(h));
// the name a new favourite gets: its side-menu name if it's in the menu, otherwise the page's heading (+ the tab you're on)
const FAV_NAMES = { "#/": "Home", "#/people-overview": "People overview", "#/settings": "Settings", "#/stable-rankings": "Stable rankings", "#/horse-table": "Horse table", "#/stable-table": "Stable table" };
function sideLinks() { return SIDE.home.flatMap((g) => g[1]); }
function favIcon(h) {
  const k = (normHash(h).slice(2).split(/[/?]/)[0]) || "";
  const side = sideLinks().find((x) => normHash(x[0]) === normHash(h));
  if (side) return side[1];
  return ({ "": "home", horse: "horse", horses: "horse", "horse-table": "horse", person: "user", people: "user", jockeys: "trophy", "people-overview": "user", stable: "barn", stables: "barn",
    "stable-table": "grid", "stable-rankings": "trophy", race: "flag", races: "flag", meeting: "list", meetings: "list", course: "pin", courses: "pin", pedigree: "tree", pedigrees: "tree",
    awards: "trophy", notes: "tag", tags: "tag", settings: "cog", databases: "db", tables: "table", "custom-tables": "grid", versions: "info", shortcuts: "key",
    auctions: "gavel", auction: "gavel", "auction-houses": "barn", "auction-house": "barn", assets: "gem" })[k] || "star";
}
function pageTitle() {
  const cur = normHash(location.hash);
  if (FAV_NAMES[cur]) return FAV_NAMES[cur];
  const side = sideLinks().find((x) => normHash(x[0]) === cur);
  if (side) return side[2];
  let t = "";
  const h1 = APP.querySelector("h1");
  if (h1) {
    const c = h1.cloneNode(true);
    c.querySelectorAll(".badge, .tab-n, .hn-head").forEach((x) => x.remove());
    t = c.textContent.replace(/\s+/g, " ").trim();
  }
  const tabs = [...APP.querySelectorAll(".subtabs a")], on = tabs.find((a) => a.classList.contains("on"));
  if (on && tabs.indexOf(on) > 0) {
    const c = on.cloneNode(true); c.querySelectorAll(".tab-n").forEach((x) => x.remove());
    const lab = c.textContent.trim();
    if (lab && !t.toLowerCase().includes(lab.toLowerCase())) t = t ? `${t} · ${lab}` : lab;
  }
  return (t || (SECTIONS.find((x) => x.k === sectionOf(parseHash().parts[0] || "")) || {}).label || "Page").slice(0, 80);
}
function toggleFav() {
  const h = normHash(location.hash), list = getFavs(), i = list.findIndex((f) => normHash(f.h) === h);
  if (i >= 0) {
    const [gone] = list.splice(i, 1);
    setFavs(list);
    toast(`Removed <b>${esc(gone.t)}</b> from your favourites`, ["Undo", () => { const l = getFavs(); l.splice(i, 0, gone); setFavs(l); }], 4500);
  } else {
    const f = { h, t: pageTitle(), ic: favIcon(h) };
    list.push(f); setFavs(list);
    toast(`<span class="fav-star-t">★</span> Added <b>${esc(f.t)}</b> to your favourites`, ["Rename", () => favRename(h)], 4500);
  }
}
function favSync() {
  const b = $("#nav-fav");
  if (!b) return;
  const on = !!findFav(location.hash);
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", on ? "true" : "false");
  const k = keyFor("act:fav"), tip = (on ? "Remove this page from your favourites" : "Add this page to your favourites") + (k ? ` (${keyText(k)})` : "");
  b.dataset.tip = tip; b.setAttribute("aria-label", tip);
  $$("#sidebar a[data-fav]").forEach((a) => a.classList.toggle("on", normHash(a.dataset.fav) === normHash(location.hash)));
}
window.addEventListener("hashchange", favSync);
function favSideHtml() {
  const favs = getFavs();
  let h = `<div class="sb-sec sb-fav-h">Favourites</div>`;
  if (!favs.length) return h + `<div class="sb-hint">Click <span class="fav-star-t">☆</span> in the menu bar to add the page you're on.</div>`;
  return h + `<div class="sb-favs">` + favs.map((f, i) => `<div class="sb-fav" data-i="${i}" draggable="true"><a href="${esc(f.h)}" data-fav="${esc(f.h)}" class="${normHash(f.h) === normHash(location.hash) ? "on" : ""}" draggable="false" data-tip="${esc(f.t)}${f.k ? ` (${esc(keyText(f.k))})` : ""}">${icon(f.ic || favIcon(f.h))}<span>${esc(f.t)}</span></a>` +
    `<span class="sb-fav-acts"><button class="sb-fav-b" data-fav-ren="${i}" data-tip="Rename" aria-label="Rename ${esc(f.t)}">✎</button><button class="sb-fav-b" data-fav-del="${i}" data-tip="Remove from favourites" aria-label="Remove ${esc(f.t)} from favourites">✕</button></span></div>`).join("") + `</div>`;
}
function favRename(h) {
  const list = getFavs(), i = list.findIndex((f) => normHash(f.h) === normHash(h));
  if (i < 0) return;
  if (isNarrow()) sideDrawer(true); else if (sideMenuMode() !== "full") setSideMenu("full");
  const a = $(`#sidebar .sb-fav[data-i="${i}"]`);
  if (!a) return;
  const inp = document.createElement("input");
  inp.type = "text"; inp.className = "sb-fav-in"; inp.value = list[i].t; inp.maxLength = 80; inp.setAttribute("aria-label", "Favourite's name");
  a.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    const v = inp.value.trim(), l = getFavs();
    if (keep && v && l[i]) { l[i].t = v; setFavs(l); } else renderSidebar();
  };
  inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
  inp.addEventListener("blur", () => finish(true));
}
function favSideWire() {
  const box = $("#sidebar .sb-favs");
  if (!box) return;
  box.addEventListener("click", (e) => {
    const r = e.target.closest("[data-fav-ren]"), d = e.target.closest("[data-fav-del]");
    if (!r && !d) return;
    e.preventDefault(); e.stopPropagation();
    const l = getFavs();
    if (r) return favRename(l[+r.dataset.favRen].h);
    const i = +d.dataset.favDel, [gone] = l.splice(i, 1);
    setFavs(l);
    toast(`Removed <b>${esc(gone.t)}</b> from your favourites`, ["Undo", () => { const x = getFavs(); x.splice(i, 0, gone); setFavs(x); }]);
  });
  // drag a favourite up or down to change the order
  let from = null;
  box.addEventListener("dragstart", (e) => { const a = e.target.closest(".sb-fav[data-i]"); if (!a) return; from = +a.dataset.i; a.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", a.dataset.fav); } catch (er) { /* fine */ } });
  box.addEventListener("dragover", (e) => {
    if (from == null) return;
    e.preventDefault();
    const a = e.target.closest(".sb-fav[data-i]");
    $$(".drop-above, .drop-below", box).forEach((x) => x.classList.remove("drop-above", "drop-below"));
    if (a) { const r = a.getBoundingClientRect(); a.classList.add(e.clientY < r.top + r.height / 2 ? "drop-above" : "drop-below"); }
  });
  box.addEventListener("drop", (e) => {
    if (from == null) return;
    e.preventDefault();
    const a = e.target.closest(".sb-fav[data-i]");
    if (a) {
      let to = +a.dataset.i + (a.classList.contains("drop-below") ? 1 : 0);
      const l = getFavs(), [m] = l.splice(from, 1);
      if (to > from) to--;
      l.splice(to, 0, m);
      from = null; setFavs(l);
    }
  });
  box.addEventListener("dragend", () => { from = null; renderSidebar(); });
}
// --- shortcut keys
const IS_MAC = () => (STATUS && STATUS.platform === "mac") || /Mac/.test(navigator.platform || "");
const KEY_NAMES = { Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\", Comma: ",", Period: ".", Slash: "/",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert", Delete: "Delete",
  Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Escape: "Esc", Tab: "Tab", Backspace: "Backspace", NumpadAdd: "NumPlus", NumpadSubtract: "NumMinus", NumpadMultiply: "NumTimes", NumpadDivide: "NumSlash", NumpadDecimal: "NumDot" };
function comboOf(e) {
  const c = e.code || "";
  const k = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? "Num" + c.slice(6) : /^F\d{1,2}$/.test(c) ? c : KEY_NAMES[c];
  if (!k) return null;   // a modifier on its own, or a key the viewer doesn't know
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta", k].filter(Boolean).join("+");
}
function keyParts(combo) {
  const mac = IS_MAC(), names = mac ? { Ctrl: "⌃ Control", Alt: "⌥ Option", Shift: "⇧ Shift", Meta: "⌘ Cmd" } : { Meta: "Win" };
  const arrows = { Up: "↑", Down: "↓", Left: "←", Right: "→", NumPlus: "Num +", NumMinus: "Num −", NumTimes: "Num ×", NumSlash: "Num /", NumDot: "Num ." };
  return String(combo).split("+").map((p) => names[p] || arrows[p] || (/^Num\d$/.test(p) ? "Num " + p.slice(3) : p));
}
const keyText = (combo) => keyParts(combo).join(" + ");
const keyChips = (combo) => keyParts(combo).map((p) => `<kbd>${esc(p)}</kbd>`).join('<span class="kplus">+</span>');
// keys the viewer, the window or the browser already use
function reservedWhy(combo) {
  const plain = { F5: "Refresh this page", F11: "Full screen", F12: "Developer tools", Esc: "Closing things", Tab: "Moving between buttons", "Shift+Tab": "Moving between buttons", Enter: "Pressing the button you're on",
    Space: "Scrolling", Backspace: "Deleting text", Up: "Scrolling", Down: "Scrolling", Left: "Scrolling", Right: "Scrolling", PageUp: "Scrolling", PageDown: "Scrolling", Home: "Scrolling", End: "Scrolling",
    "Shift+Space": "Scrolling", "Alt+Left": "Back", "Alt+Right": "Forward", "Alt+F4": "Closing the window", "Ctrl+F5": "Reloading the viewer", "Shift+F5": "Reloading the viewer", "Ctrl+Shift+F5": "Reloading the viewer",
    "Ctrl+Tab": "Switching tabs", "Ctrl+Shift+Tab": "Switching tabs", "Meta+Tab": "Switching apps", "Alt+Tab": "Switching apps", "Ctrl+Alt+Delete": "Windows" };
  if (plain[combo]) return plain[combo];
  const mods = { C: "Copy", V: "Paste", X: "Cut", A: "Select all", Z: "Undo", Y: "Redo", "Shift+Z": "Redo", F: "Find", G: "Find next", P: "Print", R: "Reload", "Shift+R": "Reload", W: "Close", "Shift+W": "Close the window",
    Q: "Quit", N: "New window", "Shift+N": "New window", T: "New tab", "Shift+T": "Reopen tab", L: "The address bar", S: "Save", O: "Open", H: "Hide (Mac)", M: "Minimise (Mac)", "Shift+I": "Developer tools", "Shift+J": "Developer tools",
    "=": "Zoom in", "Shift+=": "Zoom in", "-": "Zoom out", "0": "Reset zoom", NumPlus: "Zoom in", NumMinus: "Zoom out", Num0: "Reset zoom", ",": "Preferences (Mac)", "[": "Back (Mac)", "]": "Forward (Mac)", Left: "Back (Mac)", Right: "Forward (Mac)" };
  // Ctrl (or Cmd on a Mac) with a letter: copy, paste, zoom and the rest, with or without Shift
  const parts = combo.split("+"), key = parts.pop(), has = (x) => parts.includes(x);
  if ((has("Ctrl") || has("Meta")) && !has("Alt") && !(has("Ctrl") && has("Meta"))) { const w = mods[(has("Shift") ? "Shift+" : "") + key]; if (w && (has("Meta") || !/Mac/.test(w))) return w; }
  if (has("Alt") && has("Meta") && key === "H") return "Hide others (Mac)";
  return "";
}
let KEYS_CACHE = null;
function getKeys() {
  if (KEYS_CACHE !== null) return KEYS_CACHE;
  try { const v = JSON.parse(localStorage.getItem("hrm.keys") || "{}"); KEYS_CACHE = v && typeof v === "object" ? v : {}; } catch (e) { KEYS_CACHE = {}; }
  return KEYS_CACHE;
}
function setKeys(k) {
  KEYS_CACHE = k;
  try { localStorage.setItem("hrm.keys", JSON.stringify(k)); } catch (e) { /* this session only */ }
}
const keyFor = (id) => (id.startsWith("fav:") ? (findFav(id.slice(4)) || {}).k : getKeys()[id]) || "";
function setKeyFor(id, combo) {
  if (id.startsWith("fav:")) {
    const l = getFavs(), f = l.find((x) => normHash(x.h) === normHash(id.slice(4)));
    if (!f) return;
    if (combo) f.k = combo; else delete f.k;
    writeFavs(l);
    renderSidebar();
  } else {
    const k = { ...getKeys() };
    if (combo) k[id] = combo; else delete k[id];
    setKeys(k);
  }
  favSync();
}
// everything that can have a key, in the order the Shortcuts tab lists it
const KEY_ACTIONS = [["act:back", "Back", "back"], ["act:fwd", "Forward", "fwd"], ["act:refresh", "Refresh this page", "refresh"], ["act:fav", "Add or remove this page from favourites", "star"],
  ["act:search", "Search box", "search"], ["act:side", "Show or hide the side menu", "side"], ["act:theme", "Switch between light and dark", "moon"], ["act:load", "Load new database", "upload"]];
const KEY_YOU = [["you:profile", "Your profile", "user"], ["you:stable", "Your stable", "barn"], ["you:horses", "Your horses", "horse"], ["you:races", "Your stable's races", "flag"]];
function keyTargets() {
  const groups = [["Favourites", getFavs().map((f) => ["fav:" + f.h, f.t, f.ic || favIcon(f.h), f.h])], ["Menu bar", KEY_ACTIONS], ["You", KEY_YOU], ["Home", [["#/", "Home", "home", "#/"]]]];
  for (const s of SECTIONS.filter((x) => x.k !== "home")) {
    const seen = new Set(), rows = [];
    for (const [title, links] of SIDE[s.k]) for (const [href, ic, lab] of links) {
      if (seen.has(href)) continue; seen.add(href);
      rows.push([href, SIDE[s.k].length > 1 && title !== s.label ? `${lab}` : lab, ic, href, title]);
    }
    groups.push([s.label, rows]);
  }
  return groups;
}
function keyLabel(id) {
  for (const [g, rows] of keyTargets()) { const r = rows.find((x) => x[0] === id); if (r) return g === "Favourites" ? `${r[1]} (favourite)` : r[1]; }
  return id;
}
function keyOwner(combo) {
  if (!combo) return null;
  for (const [id, c] of Object.entries(getKeys())) if (c === combo) return id;
  const f = getFavs().find((x) => x.k === combo);
  return f ? "fav:" + f.h : null;
}
function runShortcut(id) {
  const m = (STATUS && STATUS.meta) || {}, st = myStableId();
  const need = (v, what) => { if (!v) toast(`There's no ${what} in this database.`); return v; };
  if (id.startsWith("fav:")) { location.hash = id.slice(4); return; }
  if (id.startsWith("#")) { if (normHash(location.hash) !== normHash(id)) location.hash = id; return; }
  switch (id) {
    case "act:back": history.back(); break;
    case "act:fwd": history.forward(); break;
    case "act:refresh": refreshPage(); break;
    case "act:fav": toggleFav(); break;
    case "act:search": window.scrollTo(0, 0); searchInput.focus(); searchInput.select(); break;
    case "act:side": $("#sb-toggle").click(); break;
    case "act:theme": setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark"); if ((parseHash().parts[0] || "") === "settings") render(); break;
    case "act:load": openLoad(); break;
    case "you:profile": if (need(m.player_id, "player profile")) location.hash = `#/person/${m.player_id}`; break;
    case "you:stable": if (need(st, "stable of yours")) location.hash = `#/stable/${st}`; break;
    case "you:horses": if (need(st, "stable of yours")) location.hash = `#/horse-table?stable=${st}`; break;
    case "you:races": if (need(st, "stable of yours")) location.hash = `#/stable/${st}/races`; break;
  }
}
let KEY_REC = null;   // the shortcut being set on the Shortcuts tab: { id, btn }
document.addEventListener("keydown", (e) => {
  if (KEY_REC || e.repeat || e.defaultPrevented) return;
  if (document.querySelector(".overlay")) return;   // a picture, chart or form is open on top
  const t = e.target;
  const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""));
  // while you type, only keys held with Ctrl / Alt / Cmd (or F1–F12) count, and never AltGr (Ctrl + Alt), which types characters
  if (typing && (!(e.ctrlKey || e.altKey || e.metaKey) && !/^F\d/.test(e.code || "") || (e.ctrlKey && e.altKey))) return;
  const c = comboOf(e), id = c && keyOwner(c);
  if (!id) return;
  e.preventDefault();
  runShortcut(id);
});
// recording a key on the Shortcuts tab: this runs before anything else so the key you press isn't acted on
window.addEventListener("keydown", (e) => {
  if (!KEY_REC) return;
  e.preventDefault(); e.stopPropagation();
  const { id, btn } = KEY_REC, mods = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey;
  const msg = (h, cls) => { const m = btn.closest(".kb-row").querySelector(".kb-msg"); if (m) { m.className = "kb-msg " + (cls || ""); m.innerHTML = h; } };
  if (e.code === "Escape" && !mods) return stopKeyRec();
  if ((e.code === "Backspace" || e.code === "Delete") && !mods) { setKeyFor(id, ""); stopKeyRec(); msg("Shortcut removed."); return; }
  const c = comboOf(e);
  if (!c) { btn.innerHTML = `<span class="kb-live">${[e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean).map((p) => keyChips(p)).join('<span class="kplus">+</span>')} + …</span>`; return; }
  const why = reservedWhy(c);
  if (why) { msg(`${esc(keyText(c))} is already used for <b>${esc(why)}</b>. Try another key, or press Esc to stop.`, "bad-t"); return; }
  const owner = keyOwner(c);
  if (owner === id) return stopKeyRec();
  if (owner) setKeyFor(owner, "");
  setKeyFor(id, c);
  stopKeyRec();
  if (owner) drawShortcutLists(`${esc(keyText(c))} was on <b>${esc(keyLabel(owner))}</b>, so it's been moved here.`, id);
  else drawShortcutLists("", id);
}, true);
function startKeyRec(btn) {
  stopKeyRec(true);
  KEY_REC = { id: btn.dataset.kid, btn };
  btn.classList.add("rec");
  btn.innerHTML = '<span class="kb-live">Press a key…</span>';
  const m = btn.closest(".kb-row").querySelector(".kb-msg");
  if (m) { m.className = "kb-msg"; m.innerHTML = `Hold ${IS_MAC() ? "⌘ Cmd, ⌥ Option or ⇧ Shift" : "Ctrl, Alt or Shift"} with a letter or number, or use F1–F12. Esc stops, Backspace removes it.`; }
}
function stopKeyRec(quiet) {
  if (!KEY_REC) return;
  const { btn, id } = KEY_REC;
  KEY_REC = null;
  if (!quiet && btn.isConnected) { btn.classList.remove("rec"); btn.innerHTML = keyBtnInner(keyFor(id)); const m = btn.closest(".kb-row").querySelector(".kb-msg"); if (m && !m.classList.contains("bad-t")) m.innerHTML = ""; }
  else if (btn.isConnected) { btn.classList.remove("rec"); btn.innerHTML = keyBtnInner(keyFor(id)); }
}
document.addEventListener("mousedown", (e) => { if (KEY_REC && !e.target.closest(".kb-set.rec")) stopKeyRec(); });
window.addEventListener("hashchange", () => { KEY_REC = null; });
const keyBtnInner = (combo) => (combo ? keyChips(combo) : '<span class="kb-none">Set a key</span>');
function shortcutsPage() {
  return settingsTabs("shortcuts") + `<div class="page-head"><div><h1>Shortcuts</h1><div class="sub">Give any page, favourite or menu-bar button its own key, then press it from anywhere in the viewer to go straight there. None are set to start with.</div></div>
    <div class="kb-tools fd-tools"><input type="search" id="kb-find" placeholder="Search pages" aria-label="Search pages"><button class="btn" id="kb-clear-all">Remove all shortcuts</button></div></div>
    <div class="kb-note" id="kb-note"></div><div id="kb-lists"></div>
    <div class="set-h" style="margin-top:14px">Shortcuts are kept in this browser on this computer. Favourites and their keys belong to the database that's open, so each save has its own. Keys don't do anything while you're typing in a box unless they use Ctrl, Alt or ${IS_MAC() ? "⌘ Cmd" : "the Windows key"}.</div>`;
}
function drawShortcutLists(note, flashId) {
  const box = $("#kb-lists");
  if (!box) return;
  const q = (($("#kb-find") || {}).value || "").trim().toLowerCase();
  const rowHtml = (g, [id, label, ic, href, sub]) => {
    const k = keyFor(id), fav = g === "Favourites", i = fav ? getFavs().findIndex((f) => "fav:" + f.h === id) : -1;
    const name = href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label);
    return `<div class="kb-row${flashId === id ? " flash" : ""}" data-row="${esc(id)}"><span class="kb-ic">${icon(ic)}</span><div class="kb-name">${name}${sub && sub !== g ? ` <span class="muted small">${esc(sub)}</span>` : ""}<div class="kb-msg"></div></div>
      ${fav ? `<span class="kb-fav-acts"><button class="btn sm" data-fav-up="${i}" title="Move up" ${i === 0 ? "disabled" : ""}>▲</button><button class="btn sm" data-fav-down="${i}" title="Move down" ${i === getFavs().length - 1 ? "disabled" : ""}>▼</button><button class="btn sm" data-fav-rn="${i}" title="Rename">Rename</button><button class="btn sm" data-fav-rm="${i}" title="Remove from favourites">Remove</button></span>` : ""}
      <button class="kb-set" data-kid="${esc(id)}" title="Click, then press the key you want">${keyBtnInner(k)}</button>
      <button class="kb-x" data-kclear="${esc(id)}" title="Remove this shortcut" aria-label="Remove this shortcut" ${k ? "" : "hidden"}>✕</button></div>`;
  };
  let h = "", any = false;
  for (const [g, rows] of keyTargets()) {
    const show = rows.filter((r) => !q || (r[1] + " " + g + " " + (r[4] || "")).toLowerCase().includes(q) || (keyFor(r[0]) && keyText(keyFor(r[0])).toLowerCase().includes(q)));
    if (g === "Favourites" && !q) {
      h += panel(`Favourites <span class="muted small" style="font-weight:400">· this database</span>`, rows.length ? show.map((r) => rowHtml(g, r)).join("")
        : `<div class="empty">No favourites yet. Click <span class="fav-star-t">☆</span> in the menu bar on any page to add it to the side menu, then give it a key here.</div>`);
      continue;
    }
    if (!show.length) continue;
    any = true;
    h += panel(g, show.map((r) => rowHtml(g, r)).join(""));
  }
  if (q && !any && !h) h = `<div class="empty">No pages match “${esc(q)}”.</div>`;
  box.innerHTML = `<div class="kb-grid">${h}</div>`;
  const n = $("#kb-note");
  if (n) { n.innerHTML = note || ""; n.hidden = !note; }
  const used = Object.keys(getKeys()).length + getFavs().filter((f) => f.k).length, ca = $("#kb-clear-all");
  if (ca) { ca.disabled = !used; ca.textContent = used ? `Remove all shortcuts (${used})` : "Remove all shortcuts"; delete ca.dataset.sure; }
}
shortcutsPage.after = () => {
  drawShortcutLists();
  const box = $("#kb-lists");
  $("#kb-find").addEventListener("input", () => drawShortcutLists());
  box.addEventListener("click", (e) => {
    const set = e.target.closest(".kb-set"), clr = e.target.closest("[data-kclear]");
    if (set) { if (set.classList.contains("rec")) stopKeyRec(); else startKeyRec(set); return; }
    if (clr) { setKeyFor(clr.dataset.kclear, ""); drawShortcutLists(); return; }
    const l = getFavs(), up = e.target.closest("[data-fav-up]"), dn = e.target.closest("[data-fav-down]"), rn = e.target.closest("[data-fav-rn]"), rm = e.target.closest("[data-fav-rm]");
    if (up || dn) { const i = +(up ? up.dataset.favUp : dn.dataset.favDown), j = up ? i - 1 : i + 1; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; setFavs(l); return; }
    if (rm) { const i = +rm.dataset.favRm, [gone] = l.splice(i, 1); setFavs(l); toast(`Removed <b>${esc(gone.t)}</b> from your favourites`, ["Undo", () => { const x = getFavs(); x.splice(i, 0, gone); setFavs(x); }]); return; }
    if (rn) {
      const i = +rn.dataset.favRn, row = rn.closest(".kb-row"), nm = row.querySelector(".kb-name a");
      const inp = document.createElement("input"); inp.type = "text"; inp.value = l[i].t; inp.maxLength = 80; inp.className = "kb-rename"; inp.setAttribute("aria-label", "Favourite's name");
      nm.replaceWith(inp); inp.focus(); inp.select();
      let done = false;
      const fin = (keep) => { if (done) return; done = true; const v = inp.value.trim(), x = getFavs(); if (keep && v && x[i]) { x[i].t = v; setFavs(x); } else drawShortcutLists(); };
      inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") fin(true); if (ev.key === "Escape") fin(false); });
      inp.addEventListener("blur", () => fin(true));
    }
  });
  const ca = $("#kb-clear-all");
  ca.onclick = () => {
    if (!ca.dataset.sure) { ca.dataset.sure = "1"; ca.textContent = "Click again to remove them all"; ca.classList.add("danger"); return; }
    setKeys({});
    const l = getFavs(); l.forEach((f) => delete f.k);
    writeFavs(l);
    ca.classList.remove("danger"); renderSidebar(); favSync(); drawShortcutLists("All shortcuts removed.");
  };
};

// ------------------------------------------------------------------ routing
function parseHash() {
  const h = location.hash.replace(/^#/, "") || "/";
  const [p, qs] = h.split("?");
  return { parts: p.split("/").filter(Boolean).map(decodeURIComponent), q: Object.fromEntries(new URLSearchParams(qs || "")) };
}
function hashFor(parts, q = {}) {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v != null)).toString();
  return "#/" + parts.map(encodeURIComponent).join("/") + (qs ? "?" + qs : "");
}
function go(parts, q) { location.hash = hashFor(parts, q); }

const PAGES = {
  "": homePage, horses: horsesPage, notes: notesPage, tags: Object.assign(() => tagsPage(), { after: () => tagsPage.after() }), horse: Object.assign((r) => (r.parts[2] === "awards" ? entityAwardsPage("horse", r) : r.parts[2] === "fans" ? horseFansPage(r.parts[1]) : r.parts[2] === "training" ? horseTrainingPage(r.parts[1]) : r.parts[2] === "races" ? horseRacesPage(r.parts[1])
    : r.parts[2] === "pedigree" ? horsePedigreePage(r) : r.parts[2] === "health" ? horseHealthPage(r.parts[1]) : r.parts[2] === "news" ? horseNewsPage(r.parts[1]) : horsePage(r.parts[1])),
    { after: (r) => (r.parts[2] === "pedigree" ? horsePedigreePage.after(r) : null) }), races: racesPage, race: Object.assign((r) => racePage(r.parts[1]), { after: () => {
    $$("[data-openall]", APP).forEach((b) => b.addEventListener("click", () => {
      const open = b.textContent.startsWith("Open");
      $$(".rtoggle", APP).forEach((t) => { if (t.classList.contains("open") !== open) t.click(); });
      b.textContent = open ? "Close all form" : "Open all form";
    }));
  } }),
  auctions: auctionsPage, auction: (r) => auctionPage(r.parts[1]), "auction-houses": auctionHousesPage, "auction-house": (r) => (r.parts[2] === "finances" ? auctionHouseFinancePage(r.parts[1]) : auctionHousePage(r.parts[1])), assets: assetsPage,
  stables: stablesPage, stable: (r) => (r.parts[2] === "races" ? stableRacesPage(r) : r.parts[2] === "auctions" ? stableAuctionsPage(r) : r.parts[2] === "shares" ? stableSharesPage(r) : r.parts[2] === "financials" ? stableFinancePage(r) : r.parts[2] === "horse-money" ? stableHorseMoneyPage(r) : r.parts[2] === "awards" ? stableAwardsPage(r) : r.parts[2] === "racecourses" ? stableCoursesPage(r) : r.parts[2] === "breeding" ? stableBreedingPage(r) : r.parts[2] === "horses" ? stableHorsesPage(r) : stablePage(r.parts[1], r.q || {})), people: peoplePage, "people-overview": peopleOverviewPage, jockeys: careersPage, person: Object.assign((r) => (r.parts[2] === "awards" ? entityAwardsPage("person", r) : r.parts[2] === "finances" ? personFinancePage(r) : r.parts[2] === "family" ? personFamilyPage(r) : r.parts[2] === "tree" ? personTreePage(r)
    : r.parts[2] === "dynasty" ? personDynastyPage(r) : r.parts[2] === "lifespans" ? personLifespansPage(r) : r.parts[2] === "season" ? jockeySeasonPage(r) : personPage(r.parts[1])),
    { after: (r) => (r.parts[2] === "tree" ? tcInit() : r.parts[2] === "dynasty" ? dtInit() : null) }),
  "custom-tables": Object.assign((r) => customTablesPage(r), { after: (r) => customTablesPage.after(r) }),
  courses: coursesPage, course: Object.assign((r) => courseTabPage(r), { after: (r) => r.parts[2] === "records" && coursePage.after && coursePage.after(r) }), tables: tablesPage,
  compare: Object.assign((r) => comparePage(r), { after: (r) => comparePage.after(r) }),
  concepts: conceptsPage, concept: conceptPage, qualifying: qualifyingPage,
  pedigrees: pedigreesPage, "foal-sim": foalSimPage, pedigree: Object.assign((r) => pedigreePage(r.parts[1], r.q), { after: (r) => pedigreePage.after && pedigreePage.after(r) }), "horse-table": horseTablePage, "stable-table": stableTablePage, "stable-rankings": stableRankingsPage,
  news: newsPage, versions: versionsPage, meetings: meetingsPage, awards: (r) => awardsPage(r.q || {}), settings: Object.assign(() => settingsPage(), { after: (r) => settingsPage.after(r) }), databases: Object.assign(() => databasesPage(), { after: () => databasesPage.after() }),
  shortcuts: Object.assign(() => shortcutsPage(), { after: () => shortcutsPage.after() }),
  meeting: Object.assign((r) => meetingPage(r.parts[1]), { after: (r) => meetingPage.after && meetingPage.after(r) }),
};

async function render() {
  const seq = ++RENDER_SEQ;
  if (NAV_AC) NAV_AC.abort();
  NAV_AC = new AbortController();
  if (PAGE_AC) PAGE_AC.abort();
  PAGE_AC = new AbortController();
  for (const k in CHARTS) if (!CHARTS[k].opts || !CHARTS[k].opts.big) delete CHARTS[k];
  VZ.clear(); vzHide();
  hideChartHover(); CHART_TIP._geo = null; CHART_RECT = null; CHART_RECT_SVG = null;
  const route = parseHash();
  const key = route.parts[0] || "";
  const sec = sectionOf(key);
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.k === sec));
  if (sec !== SIDE_SECTION) renderSidebar(); else markSidebar();
  closeSearch();
  favSync();
  if ((!STATUS || !STATUS.loaded) && !["databases", "versions", "settings", "shortcuts"].includes(key)) { APP.classList.remove("busy"); return welcome(); }
  const fn = PAGES[key];
  if (!fn) { APP.classList.remove("busy"); APP.innerHTML = `<div class="err-box">Page not found. <a href="#/">Go home</a></div>`; return; }
  if (!APP.dataset.keep) APP.innerHTML = `<div class="loading">Loading…</div>`;
  delete APP.dataset.keep;
  try {
    const db = (STATUS && STATUS.db && STATUS.db.id) || "";
    const picsP = !HORSE_PICS || HORSE_PICS_DB !== db ? loadHorsePics() : null;
    const html = await fn(route);
    if (seq !== RENDER_SEQ) return;
    const renderedWithoutPics = !HORSE_PICS || HORSE_PICS_DB !== db;
    if (typeof html === "string") {
      const tabKey = { courses: "racing", horses: "horses", "horse-table": "horses", pedigrees: "horses", "foal-sim": "horses", stables: "stables", "stable-table": "stables", "stable-rankings": "stables",
        auctions: "auctions", "auction-houses": "auctions" }[key];
      APP.innerHTML = (tabKey && !route.parts[1] ? sectionTabs(tabKey, key) : "") + html;
    }
    if (fn.after) fn.after(route);
    afterRender(route);
    if (renderedWithoutPics && picsP) {
      picsP.then(() => {
        if (seq === RENDER_SEQ && HORSE_PICS && Object.keys(HORSE_PICS).length) {
          APP.dataset.keep = "1";
          render();
        }
      }).catch(() => {});
    }
  } catch (e) {
    if (seq !== RENDER_SEQ || (e && e.name === "AbortError")) return;
    APP.innerHTML = `<div class="err-box">${esc(e.message)}</div>`;
  } finally {
    if (seq === RENDER_SEQ) APP.classList.remove("busy");
  }
}

// ------------------------------------------------------------------ shared rendering
// rows for horses (and people) in stables you own are highlighted in every table, except on the stable pages themselves
let OWN_MEMO = { st: undefined, set: new Set() };
function ownedSet() {
  if (OWN_MEMO.st !== STATUS) OWN_MEMO = { st: STATUS, set: new Set(((STATUS && STATUS.my_stables) || []).filter((s) => s.mine && !/^(Manager|Assistant manager)$/.test(s.role)).map((s) => s.id)) };
  return OWN_MEMO.set;
}
const OWN_OFF_ROUTES = ["stable", "stables", "stable-table", "stable-rankings"];
const ownHlOn = () => !OWN_OFF_ROUTES.includes(parseHash().parts[0] || "");
const isOwnRow = (r) => { const sid = r && (r.stable_id ?? r.horse_stable_id); return sid != null && ownedSet().has(+sid); };
const OWN_KEY = `<div class="own-foot"><span class="own-key"><i></i>In a stable you own</span></div>`;
function table(cols, rows, opts = {}) {
  if (!rows || !rows.length) return `<div class="empty">${opts.empty || "Nothing to show."}</div>`;
  // (not when every row is yours, e.g. your own horse's race record: then there's nothing to pick out)
  let ownOn = !opts.noOwn && ownHlOn();
  if (ownOn && rows.length > 1 && rows.every(isOwnRow)) ownOn = false;
  let owns = 0;
  const rowCls = (r) => { const c = opts.rowClass ? opts.rowClass(r) : ""; if (ownOn && isOwnRow(r)) { owns++; return (c + " own").trim(); } return c; };
  const head = cols.map((c) => {
    const cls = [c.cls || "", c.sort ? "sortable" : "", c.sort && opts.sort === c.sort ? "sorted" : ""].join(" ");
    const arrow = c.sort && opts.sort === c.sort ? (opts.dir === "asc" ? " ▲" : " ▼") : "";
    const asc = c.sort && opts.ascCols && opts.ascCols.includes(c.sort) ? ' data-asc="1"' : "";
    return `<th class="${cls}" ${c.sort ? `data-sort="${c.sort}"` : ""}${asc}>${c.h}${arrow}</th>`;
  }).join("");
  // optional row of group headings above the column headings: [[label, columns spanned, class], ...]
  const groups = opts.groups ? `<tr class="grp-row">${opts.groups.map(([t, n, c]) => `<th colspan="${n}" class="grp ${c || ""}">${t}</th>`).join("")}</tr>` : "";
  const body = rows.map((r) => `<tr class="${rowCls(r)}">${cols.map((c) => `<td class="${c.cls || ""}">${c.f(r)}</td>`).join("")}</tr>`).join("");
  const tcls = opts.tcls ? " " + opts.tcls : "";
  const key = owns ? OWN_KEY : "";
  const hide = opts.hideCols && opts.hideCols.length ? ` data-cl-hide="${esc(opts.hideCols.join("|"))}"` : "";     // columns hidden until you show them (16.9.6)
  return opts.wide ? `<div class="wide-wrap"><table class="data wide${tcls}"${hide}><thead>${groups}<tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${key}`
    : `<div class="tbl-wrap"><table class="data${tcls}"${hide}><thead>${groups}<tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${key}`;
}
const PAGE_SIZES = [25, 50, 100, 250, 500, 1000, 2500, 5000];
function prefPageSize() { try { const v = parseInt(localStorage.getItem("hrm.pageSize"), 10); return PAGE_SIZES.includes(v) ? v : null; } catch (e) { return null; } }
// adds the preferred rows per page to a list request when the page hasn't chosen one
function withSize(q) { const p = prefPageSize(); return q.size || !p ? q : { ...q, size: String(p) }; }
function pager(d) {
  const pages = Math.max(1, Math.ceil(d.total / d.page_size));
  const from = d.total ? (d.page - 1) * d.page_size + 1 : 0, to = Math.min(d.total, d.page * d.page_size);
  const sizeSel = `<label class="small muted" title="How many rows to show on each page (up to 5,000)">Rows per page <select data-q="size" data-size-pref>${PAGE_SIZES.map((n) =>
    `<option value="${n}" ${n === d.page_size ? "selected" : ""}>${fNum(n)}</option>`).join("")}${PAGE_SIZES.includes(d.page_size) ? "" : `<option selected value="${d.page_size}">${fNum(d.page_size)}</option>`}</select></label>`;
  return `<div class="pager"><span>${fNum(from)}–${fNum(to)} of ${fNum(d.total)}</span>${sizeSel}<span class="grow"></span>
    <button class="btn" data-page="1" ${d.page <= 1 ? "disabled" : ""}>First</button>
    <button class="btn" data-page="${d.page - 1}" ${d.page <= 1 ? "disabled" : ""}>Previous</button>
    <span>Page ${fNum(d.page)} of ${fNum(pages)}</span>
    <button class="btn" data-page="${d.page + 1}" ${d.page >= pages ? "disabled" : ""}>Next</button>
    <button class="btn" data-page="${pages}" ${d.page >= pages ? "disabled" : ""}>Last</button></div>`;
}
// (16.20.1) a box title with a plain-words explanation on hover, marked with a small ⓘ
const tipT = (title, tip) => `<span class="tip-t" data-tip="${esc(tip)}">${title}<span class="tip-i" aria-hidden="true">ⓘ</span></span>`;
const TIPS = {
  coi: "How closely related the sire and dam are. 0% means they share no ancestors in the generations shown; the higher the number, the more inbred the foal. As a guide, half-brother × half-sister is 12.5%.",
  four: "Parents, grandparents, great-grandparents and great-great-grandparents. A horse that appears more than once has the same colour each time.",
  deep: "Every ancestor, generation by generation, going further back. Open a generation to see its horses.",
  infl: "Which ancestors make up the biggest share of the pedigree. A parent counts as 50%, a grandparent 25%, and so on, added up for every time the horse appears.",
  bygen: "How many of the places in each generation are known, and how many ancestors repeat there.",
  sireline: "The sire, his sire, his sire's sire and so on: the top line of the pedigree.",
  damline: "The dam, her dam, her dam's dam and so on: the bottom line of the pedigree.",
  sirefoals: "How the sire's foals have done so far: how many raced, won, and won stakes (Group or Listed) races, and their prize money.",
  damfoals: "How the dam's foals have done so far: how many raced, won, and won stakes (Group or Listed) races, and their prize money.",
  ownfoals: "How this horse's own foals have done so far.",
  full: "Horses with the same sire and the same dam.",
  halfdam: "Horses with the same dam but a different sire.",
  halfsire: "Horses with the same sire but a different dam.",
  bl: "The mother's side of the family: the dam's father (the broodmare sire) and the line of mares the dam comes from, and what they tend to produce compared with all horses.",
  bms: "The dam's father. Good broodmare sires pass quality on through their daughters. The rank is by how much his daughters' foals have earned.",
  bmsfoals: "Foals of his daughters: how many have raced, won, and won stakes (Group or Listed) races.",
  nick: "Has this sire had foals out of this broodmare sire's daughters before, and how did they do? When a cross keeps working, breeders call it a \"nick\".",
  taproot: "The oldest mare that can be traced on the bottom line of the pedigree (dam, her dam, her dam…). Everything descended from her through mares is one female family.",
  famsw: "Stakes (Group or Listed) winners descended through mares from the mare named below.",
  bmspanel: "His record as a broodmare sire: how his daughters' foals have done, compared with all horses, and how this sire has done with his daughters before.",
  tend: "What each side of the family tends to produce compared with all horses: preferred distances, coat colours and traits. Green means more common than usual, red less common (or a negative trait that's more common).",
  fam: "The bottom line of the pedigree: the dam, her dam and so on. For each mare: her own foals, and her whole family (everything descended from her through her daughters).",
  bmslist: "The broodmare sire (dam's father) of every horse in the first four generations. The same broodmare sire turning up more than once can point to a pattern.",
  reps: "Ancestors that appear more than once, on which side, and which of their sons or daughters they come through. A mare repeated through different offspring is a pattern breeders look for.",
  fsSire: "Choose the father. Tick one horse in the table; tick another to swap, or tick it again to clear.",
  fsDam: "Choose the mother. Tick one horse in the table; tick another to swap, or tick it again to clear.",
  fsMode: "Top lists only horses that already have foals, ranked by how their foals have done. All candidates lists every stallion (or mare), including ones with no foals yet.",
  fsPair: "The foal these two would have, worked out from its family tree. The sire and dam are generation 1. Nothing is added to your save.",
};
function panel(title, body, note = "", cls = "") {
  return `<section class="panel ${cls}"><div class="panel-head"><h2>${title}</h2>${note ? `<span class="note">${note}</span>` : ""}</div>${body}</section>`;
}
function tiles(list, cls = "") {
  // (16.21.2) a fourth item is a description shown when you point anywhere on the box
  return `<div class="tiles${cls ? " " + cls : ""}">${list.filter(Boolean).map(([label, value, hint, tip]) =>
    `<div class="tile${tip ? " has-tip" : ""}"${tip ? ` data-tip="${esc(tip)}"` : ""}><div class="label">${label}${tip ? '<span class="tip-i" aria-hidden="true">ⓘ</span>' : ""}</div><div class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</div>`).join("")}</div>`;
}
function kv(pairs) {
  return `<div class="kv">${pairs.filter((p) => p && p[1] !== undefined).map(([k, v]) => `<div class="k">${k}</div><div class="v">${v === null || v === "" ? "—" : v}</div>`).join("")}</div>`;
}
function bars(items, max = 100) {
  return `<div class="bars">${items.map((it) => {
    const w = (v) => (isNum(v) ? Math.max(0, Math.min(100, (100 * v) / max)) : 0);
    return `<div class="bar-row" title="${esc(String(it.label).replace(/<[^>]+>/g, ""))}: ${fNum(it.cur, 1)}${isNum(it.peak) ? ` · best ${fNum(it.peak, 1)}` : ""}"><div class="lbl">${it.label}</div><div class="bar">
      ${isNum(it.max) ? `<div class="max" style="width:${w(it.max)}%"></div>` : ""}
      ${isNum(it.peak) ? `<div class="peak" style="width:${w(it.peak)}%"></div>` : ""}
      <div class="cur" style="width:${w(it.cur)}%"></div></div>
      <div class="val"><b>${fNum(it.cur, 1)}</b>${isNum(it.max) ? ` <span title="${it.maxLabel || "Potential"}">/ ${fNum(it.max, 1)}</span>` : ""}</div></div>`;
  }).join("")}</div>`;
}
function chips(traits) {
  if (!traits || !traits.length) return `<div class="empty">No traits.</div>`;
  return `<div class="chips">${traits.map((t) => `<span class="chip ${t.positive > 0 ? "pos-1" : t.positive < 0 ? "neg" : ""}" title="${esc(t.description)}">${esc(t.name)}</span>`).join("")}</div>`;
}
function events(list, shown = 0) {
  if (!list || !list.length) return `<div class="empty">No news.</div>`;
  const inner = `<div class="events">${list.map((e, i) => `<div class="ev ${shown && i >= shown ? "more-row" : ""}"><div class="d">${fDate(e.date)}</div><div>${esc(e.text || e.type)}</div></div>`).join("")}</div>`;
  return shown ? expandable(inner, list.length, shown) : inner;
}

// guess which page an id column points to
function colLink(col) {
  if (/(^|_)horse_id$|^horse_horse_id$|_mare_id$|_stallion_id$/.test(col)) return "horse";
  if (/person_id$|jockey_id$|(^|_)(manager|head_trainer|trainer|caretaker)_id$|^stable_owner_id$|_spouse_id$|_partner_id$/.test(col)) return "person";
  if (/stable_id$/.test(col)) return "stable";
  if (/racecourse_id$/.test(col)) return "course";
  if (/(^|_)race_id$/.test(col)) return "race";
  return null;
}
const isDateCol = (col) => /date|timestamp|_until$|_since$|_at$|race_time$/.test(col);
function fieldValue(col, v, datesOn = true) {
  if (v === null || v === undefined) return `<span class="muted">null</span>`;
  const t = colLink(col);
  if (t && realId(v) && isNum(v)) return `<a href="#/${t}/${v}">${v}</a>`;
  if (datesOn && isDateCol(col) && isNum(v) && Math.abs(v) >= 1e7) return `<span title="${v}">${fDateTime(v)}</span>`;
  if (isNum(v) && !Number.isInteger(v)) return fNum(v, 3);
  return esc(v);
}
function allFields(obj) {
  return `<details class="panel"><summary>All ${Object.keys(obj).length} fields</summary><div class="allfields">${Object.entries(obj)
    .map(([k, v]) => `<div><span class="k">${esc(k)}</span><span class="v">${fieldValue(k, v)}</span></div>`).join("")}</div></details>`;
}

// SVG line chart: series = [{name, color, points:[[t, v, tip?], ...], dots, dash}]
const PALETTE = ["#1f5240", "#b5872c", "#3e6e9e", "#a8714a", "#7a4f9a", "#c0504d"];
// the same colours lightened for dark mode, so lines stand out against the dark background
const DARK_COLS = { "#1f5240": "#4cb98a", "#b5872c": "#e0b453", "#3e6e9e": "#6fa8e6", "#a8714a": "#d9a077", "#7a4f9a": "#b38ae0", "#c0504d": "#ef7a76", "#18202f": "#e2e7ef" };
const isDark = () => document.documentElement.classList.contains("dark");
const chCol = (c) => (isDark() && DARK_COLS[String(c).toLowerCase()]) || c;
const seriesCol = (s, i) => chCol(s.color || PALETTE[i % PALETTE.length]);
const yearOf = (ts) => new Date(ts * 1000).getUTCFullYear();
const yearStart = (y) => Date.UTC(y, 0, 1) / 1000;
// Logarithmic y-axis (opt-in with { scale: "symlog" }). A plain log scale can't show zero or negative values, and stable
// money goes to $0 in quiet months and below zero with loans, so this is a symmetric log: f(v) = sign(v)·log10(1 + |v|/c).
// It's linear within ±c of zero (c = opts.logC, $1,000 for money) and logarithmic beyond, so 0 sits on the axis, negatives
// mirror the positives, and one huge month doesn't flatten the rest. Only the drawing uses f: data and tooltips stay as-is.
const symlog = (v, c = 1) => Math.sign(v) * Math.log10(1 + Math.abs(v) / c);
// gridlines for a symlog axis: 0 (when the data spans it) and ±powers of ten from c upwards, at most 7 lines;
// when thinning, the largest power on each side is always kept
function symlogTicks(lo, hi, c = 1) {
  if (!isNum(lo) || !isNum(hi)) return [];
  const first = Math.max(0, Math.ceil(Math.log10(c)));
  const powers = (lim) => { const a = []; for (let k = first; 10 ** k <= lim * 1.0001; k++) a.push(10 ** k); return a; };
  const pos = hi > 0 ? powers(hi) : [], neg = lo < 0 ? powers(-lo) : [];
  const zero = lo <= 0 && hi >= 0 ? 1 : 0;
  let step = 1;
  while (Math.ceil(pos.length / step) + Math.ceil(neg.length / step) + zero > 7) step++;
  const thin = (a) => a.filter((_, i) => (a.length - 1 - i) % step === 0);
  const out = [...thin(neg).map((v) => -v).reverse(), ...(zero ? [0] : []), ...thin(pos)];
  // values too small for a power of ten (all within ±c): label the actual low and high ends instead
  return out.length >= 2 ? out : [...new Set([lo, ...(zero ? [0] : []), hi])].sort((a, b) => a - b);
}
// round-number gridlines (steps of 1, 2, 2.5 or 5 × a power of ten) covering lo..hi
function niceTicks(lo, hi, want = 5) {
  if (!isNum(lo) || !isNum(hi) || hi <= lo) return [lo];
  const raw = (hi - lo) / Math.max(1, want - 1), mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}
// Charts: hover for exact values, click legend entries to hide/show a line, pick a time range.
const CHARTS = {};
let CHART_SEQ = 0;
const YEAR_S = 365.25 * 86400;
function lineChart(series, opts = {}) {
  const id = "ch" + ++CHART_SEQ;
  CHARTS[id] = { series, opts: Object.assign({ yFmt: (v) => fNum(v), height: 220, invert: false, yInt: false, yMin: null, yMax: null, width: 680 }, opts), hidden: new Set(), range: opts.ranges === false ? "all" : chartDefaultRange() };      // no range buttons: show all it's given (16.8.3)
  if (opts.scale === "auto") CHARTS[id].opts.scale = autoScale(series);
  const ok = series.some((s) => s.points.filter((p) => isNum(p[1])).length) && series.flatMap((s) => s.points.filter((p) => isNum(p[1]))).length >= 2;
  if (!ok) { delete CHARTS[id]; return `<div class="empty">Not enough history to chart.</div>`; }
  return `<div class="chartbox" id="${id}">${chartInner(id)}</div>`;
}
// "auto": a log scale only when a few values dwarf the rest (the biggest is over 20 times the typical size),
// otherwise a plain linear scale; the Linear / Log switch still changes it
function autoScale(series) {
  const v = series.flatMap((s) => s.points.map((p) => Math.abs(p[1]))).filter((x) => isNum(x) && x > 0).sort((a, b) => a - b);
  if (v.length < 3) return "linear";
  return v[v.length - 1] / v[v.length >> 1] > 20 ? "symlog" : "linear";
}
// smoothing: each point averaged with its neighbours (one each side), so the trend shows through month-to-month swings
const smooth3 = (pts) => pts.map((p, i) => { const w = pts.slice(Math.max(0, i - 1), i + 2); const q = p.slice(); q[1] = w.reduce((a, x) => a + x[1], 0) / w.length; return q; });
// your racing season (Settings → Display): the day it starts, and whether race series keep their own season
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
let SEASON_CACHE = null, SEASON_SERIES_CACHE = null, CHART_RANGE_CACHE = null;
function seasonStart() {
  if (SEASON_CACHE !== null) return SEASON_CACHE;
  try { const v = localStorage.getItem("hrm.season"); SEASON_CACHE = /^\d{2}-\d{2}$/.test(v || "") ? v : "08-01"; } catch (e) { SEASON_CACHE = "08-01"; }
  return SEASON_CACHE;
}
function seriesOwnSeason() {
  if (SEASON_SERIES_CACHE !== null) return SEASON_SERIES_CACHE;
  try { SEASON_SERIES_CACHE = localStorage.getItem("hrm.seasonSeries") === "1"; } catch (e) { SEASON_SERIES_CACHE = false; }
  return SEASON_SERIES_CACHE;
}
const seasonQS = (series) => "ss=" + (series && seriesOwnSeason() ? "auto" : seasonStart());
function seasonText() { const [m, d] = seasonStart().split("-").map(Number); return m === 1 && d === 1 ? "calendar years" : `seasons starting ${d} ${MONTHS_LONG[m - 1]}`; }
function chartDefaultRange() {
  if (CHART_RANGE_CACHE !== null) return CHART_RANGE_CACHE;
  try { CHART_RANGE_CACHE = localStorage.getItem("hrm.chartRange") || "all"; } catch (e) { CHART_RANGE_CACHE = "all"; }
  return CHART_RANGE_CACHE;
}
const RANGES = [["all", "All", 0], ["10y", "10 years", 3652], ["5y", "5 years", 1826], ["3y", "3 years", 1096], ["2y", "2 years", 730], ["1y", "1 year", 365],
  ["9m", "9 months", 274], ["6m", "6 months", 183], ["3m", "3 months", 91], ["1m", "1 month", 30]];
function chartInner(id) {
  const C = CHARTS[id], o = C.opts;
  let tMin = Infinity, tMax = -Infinity;
  for (let i = 0; i < C.series.length; i++) {
    const pts = C.series[i].points;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      if (!isNum(p[1])) continue;
      if (p[0] < tMin) tMin = p[0];
      if (p[0] > tMax) tMax = p[0];
    }
  }
  let rg = RANGES.find((r) => r[0] === C.range) || RANGES[0];
  if (rg[2] && rg[2] * 86400 >= tMax - tMin) rg = RANGES[0];
  const from = rg[2] ? tMax - rg[2] * 86400 : -Infinity;
  // smoothing is offered on charts with plenty of points (not positions or counts)
  const canSmooth = o.smooth !== false && !o.invert && !o.yInt && C.series.some((s) => !s.dots && s.points.filter((p) => isNum(p[1])).length >= 24);
  const sm = canSmooth && C.smooth;
  const series = C.series.map((s, i) => { const pts = s.points.filter((p) => isNum(p[1]) && p[0] >= from).sort((a, b) => a[0] - b[0]);
    return { ...s, i, color: seriesCol(s, i), pts: sm && !s.dots && pts.length >= 3 ? smooth3(pts) : pts }; })
    .filter((s) => !C.hidden.has(s.i) && s.pts.length);
  const all = series.flatMap((s) => s.pts);
  let rawX0 = Infinity, rawX1 = -Infinity, rawY0 = Infinity, rawY1 = -Infinity, allNonNeg = true;
  for (let i = 0; i < all.length; i++) {
    const p = all[i], px = p[0], py = p[1];
    if (px < rawX0) rawX0 = px;
    if (px > rawX1) rawX1 = px;
    if (py < rawY0) rawY0 = py;
    if (py > rawY1) rawY1 = py;
    if (py < 0) allNonNeg = false;
  }
  const W = o.width, H = o.height, l = 64, r = 12, t = 10, b = 30;
  // only ranges that leave at least 4 points on the busiest line (1M is no use on a monthly chart)
  const inRange = (days) => {
    const cut = tMax - days * 86400;
    let best = 0;
    for (let i = 0; i < C.series.length; i++) {
      let c = 0;
      const pts = C.series[i].points;
      for (let j = 0; j < pts.length; j++) if (isNum(pts[j][1]) && pts[j][0] >= cut) c++;
      if (c > best) best = c;
    }
    return best;
  };
  const ranges = o.ranges !== false && (tMax - tMin) / 86400 > 31 ? `<div class="ch-ranges">${RANGES.filter((x) => !x[2] || (x[2] * 86400 < tMax - tMin && (x[0] === rg[0] || inRange(x[2]) >= 4))).map((x) =>
    `<button class="${x[0] === rg[0] ? "on" : ""}" data-chrange="${x[0]}" title="Show ${x[2] ? "the last " + x[1] : "everything"}">${x[2] ? x[0].toUpperCase() : "All"}</button>`).join("")}</div>` : "";
  // the chart's tool row: linear/log switch (not for positions), time range, enlarge, picture and data downloads
  const canLog = !o.invert && !o.yInt;
  const scaleSw = canLog ? `<div class="ch-sw" role="group" aria-label="Scale"><button class="${o.scale === "symlog" ? "" : "on"}" data-chscale="linear" data-tip="Linear scale: equal steps for equal amounts">Linear</button><button class="${o.scale === "symlog" ? "on" : ""}" data-chscale="symlog" data-tip="Logarithmic scale: each gridline is 10 times the one below, so a few very big values don't squash the rest. Zero and negative values still show; hover for exact amounts.">Log</button></div>` : "";
  const smBtn = canSmooth ? `<button class="${sm ? "on" : ""}" data-chsmooth data-tip="${sm ? "Show the actual values again" : "Smooth the lines: each point is averaged with the ones either side, so the trend shows through the ups and downs. Hover values are smoothed too."}">Smooth</button>` : "";
  const tools = `<div class="ch-tools">${smBtn}${o.big ? "" : `<button data-chexp data-tip="Open this chart large">⤢</button>`}<button data-chpng data-tip="Download this chart as a picture (PNG)">PNG</button><button data-chcsv data-tip="Download the numbers behind this chart (CSV)">CSV</button></div>`;
  const rangeBtns = `<div class="ch-bar">${scaleSw}<span class="grow"></span>${ranges}${tools}</div>`;
  // legend: click to hide/show a line, double-click to show only that line; each entry shows the latest value in view
  const fmtOf = (s) => s.fmt || o.tipFmt || o.yFmt;
  const latestOf = (i) => { const sv = series.find((x) => x.i === i); return sv && sv.pts.length ? sv.pts[sv.pts.length - 1] : null; };
  const lastYr = o.years && all.length ? yearOf(rawX1) : null;
  const lead = lastYr ? `<span class="lg-lead">${lastYr}${(o.partialYears || {})[lastYr] ? ` <span class="muted">(${o.partialYears[lastYr]} of 12 months)</span>` : ""}</span>` : "";
  const legend = C.series.length > 1 ? `<div class="legend ch-legend">${lead}${C.series.map((s, i) => { const lp = latestOf(i);
    return `<span class="lg ${C.hidden.has(i) ? "off" : ""}" data-lg="${i}" title="Click to ${C.hidden.has(i) ? "show" : "hide"} this line · double-click to show only this line">
      <i style="background:${seriesCol(s, i)}"></i>${esc(s.name)}${lp && !C.hidden.has(i) ? ` <b class="lg-v">${(o.years ? s.fmt || o.yFmt : fmtOf(s))(lp[1])}</b>` : ""}</span>`; }).join("")}</div>`
    : (() => { const sv = series[0]; if (!sv || sv.pts.length < 2) return "";
      let hi = sv.pts[0], lo = sv.pts[0];
      for (let i = 1; i < sv.pts.length; i++) { const p = sv.pts[i]; if (p[1] > hi[1]) hi = p; if (p[1] < lo[1]) lo = p; }
      const f = fmtOf(sv), first = sv.pts[0][1], last = sv.pts[sv.pts.length - 1][1], ch = first ? ((last - first) / Math.abs(first)) * 100 : null;
      const when = o.years ? (ts) => yearOf(ts) : fDate;
      return `<div class="ch-stats"><span>Latest <b>${f(last)}</b></span><span>High <b>${f(hi[1])}</b> <span class="muted">${when(hi[0])}</span></span><span>Low <b>${f(lo[1])}</b> <span class="muted">${when(lo[0])}</span></span>${
        isNum(ch) && !o.invert ? `<span>Change in view <b class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "+" : ""}${fNum(ch, 0)}%</b></span>` : ""}</div>`; })();
  // same size as the chart, so the legend doesn't jump while lines are switched off and on
  if (all.length < 1) return rangeBtns + `<div class="empty ch-empty" style="aspect-ratio:${W}/${H}">Nothing to show — all lines are hidden. Click a name below to show it.</div>` + legend;
  let x0 = rawX0, x1 = rawX1, y0 = rawY0, y1 = rawY1;
  if (o.years) { x0 -= YEAR_S / 2; x1 += YEAR_S / 2; }
  else if (x0 === x1) { x0 -= 86400 * 15; x1 += 86400 * 15; }
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  if (o.yMin === null && o.yMax === null) {
    const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad;
    if (allNonNeg && y0 < 0) y0 = 0;
  }
  if (o.yMin !== null) y0 = o.yMin;
  if (o.yMax !== null) y1 = Math.max(o.yMax, y0 + 1);
  const X = (v) => l + ((v - x0) / (x1 - x0)) * (W - l - r);
  const LOG = o.scale === "symlog", lc = o.logC || (o.yFmt === fMoneyShort ? 1000 : 1);
  // on a log axis the y range is worked out on the transformed values, with the same 8% headroom
  const f = LOG ? (v) => symlog(v, lc) : (v) => v;
  let f0 = f(y0), f1 = f(y1);
  if (LOG) {
    f0 = symlog(rawY0, lc); f1 = symlog(rawY1, lc);
    if (f0 === f1) { f0 -= 1; f1 += 1; }
    const pad = (f1 - f0) * 0.08; f0 -= pad; f1 += pad;
    if (rawY0 >= 0 && f0 < 0) f0 = 0;
  }
  const Y = o.invert ? (v) => t + ((f(v) - f0) / (f1 - f0)) * (H - t - b) : (v) => t + (1 - (f(v) - f0) / (f1 - f0)) * (H - t - b);
  C.geo = { x0, x1, l, r, W, H, t, b, X, Y, series, sm, maxY: lastYr };
  let g = "";
  let yt = niceTicks(y0, y1, 6);
  if (o.yInt) { const step = Math.max(1, Math.ceil((y1 - y0) / 5)); yt = []; for (let v = Math.ceil(y0); v <= y1; v += step) yt.push(v); if (!yt.includes(1) && y0 <= 1) yt.unshift(1); }
  if (LOG) {
    // drop a gridline that would sit within 13px of one already kept (0 and the biggest values are kept first) so labels never overlap
    const lo_ = rawY0, hi_ = rawY1;
    let cand = symlogTicks(lo_, hi_, lc).filter((v) => v >= lo_ - Math.abs(lo_) * 0.1 && v <= hi_ * 1.1 || v === 0);
    // a narrow range has few powers of ten in it: use round numbers between instead
    if (cand.filter((v) => v !== 0).length < 3) cand = niceTicks(lo_, hi_, 5);
    const order = cand.slice().sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : Math.abs(b) - Math.abs(a)));
    const kept = [];
    for (const v of order) if (kept.every((k) => Math.abs(Y(k) - Y(v)) >= 13)) kept.push(v);
    yt = kept.sort((a, b) => a - b);
  }
  // 16.8.3: cleaner axis numbers: only as many decimals as the gap between gridlines needs ($250M, $500M… not $250.00M)
  const ystep = yt.length > 1 ? Math.min(...yt.slice(1).map((v, i) => Math.abs(v - yt[i])).filter((d) => d > 0)) : 0;
  const yLab = (v) => (o.yFmt === fMoneyShort ? axisMoney(v, LOG ? 0 : ystep) : o.yFmt(v));
  for (const v of yt) g += `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${LOG && v === 0 ? "#b9bfca" : "#ece9e2"}"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${yLab(v)}</text>`;
  const ya = yearOf(x0), yb = yearOf(x1), span = (x1 - x0) / 86400;
  const ticks = [];
  const PM = (o.years && o.partialYears) || {};   // { year: months } for years with fewer than 12 months on record
  if (o.years) {
    // one column per year: the year's name under its dot, a faint line between years, no months or dates
    const ys = [...new Set(all.map((p) => yearOf(p[0])))].sort((a, b) => a - b);
    const every = Math.max(1, Math.ceil(ys.length / Math.max(4, Math.min(14, Math.floor((W - l - r) / 46)))));
    ys.forEach((y, i) => {
      if (i) { const xb = X(yearStart(y)); g += `<line x1="${xb}" x2="${xb}" y1="${t}" y2="${H - b}" stroke="#f1efe9"/>`; }
      if (i % every && i !== ys.length - 1) return;
      const xm = X(yearStart(y) + YEAR_S / 2);
      g += `<text x="${xm}" y="${H - b + 15}" text-anchor="middle" font-weight="700">${y}</text>`;
      if (PM[y]) g += `<text x="${xm}" y="${H - b + 27}" text-anchor="middle" fill-opacity="0.6">${PM[y]} mo</text>`;
    });
  } else if (yb - ya >= 1) {
    const every = Math.max(1, Math.ceil((yb - ya + 1) / 10));
    for (let y = ya + 1; y <= yb; y++) if ((y - ya - 1) % every === 0) ticks.push([yearStart(y), String(y), true]);
    if (span < 1100) for (let y = ya; y <= yb; y++) for (const m of [3, 6, 9]) { const ts = Date.UTC(y, m, 1) / 1000; if (ts > x0 && ts < x1) ticks.push([ts, MONTHS[m], false]); }
  } else {
    for (let m = 0; m < 12; m++) { const ts = Date.UTC(ya, m, 1) / 1000; if (ts >= x0 && ts <= x1) ticks.push([ts, `${MONTHS[m]}`, false]); }
  }
  for (const [ts, lab, major] of ticks) {
    const x = X(ts);
    g += `<line x1="${x}" x2="${x}" y1="${t}" y2="${H - b}" stroke="${major ? "#cfd5df" : "#f1efe9"}" ${major ? "" : 'stroke-dasharray="2 3"'}/>`;
    g += `<text x="${x}" y="${H - b + 13}" text-anchor="middle" ${major ? 'font-weight="700"' : 'fill-opacity="0.6"'}>${lab}</text>`;
  }
  if (!o.years) g += `<text x="${l}" y="${H - 3}" text-anchor="start" fill-opacity="0.7">${fDate(x0)}</text><text x="${W - r}" y="${H - 3}" text-anchor="end" fill-opacity="0.7">${fDate(x1)}</text>`;
  if (yb === ya && !o.years) g += `<text x="${(l + W - r) / 2}" y="${H - 3}" text-anchor="middle" font-weight="700">${ya}</text>`;
  const lines = series.map((s) => {
    const xy = (p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`;
    const sw = s.dash ? 1.5 : 2, dash = s.dash ? 'stroke-dasharray="4 3"' : "";
    // a part year (the one in progress, or the first one on record): the stretch to it is faint and dotted, and its dot
    // hollow, so a few months don't read as a rise or a fall
    const part = (p) => !!PM[yearOf(p[0])];
    let line = "", run = [s.pts[0]];
    const flush = () => { if (run.length >= 2) line += `<polyline fill="none" stroke="${s.color}" stroke-width="${sw}" ${dash} points="${run.map(xy).join(" ")}"/>`; };
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], c = s.pts[i];
      if (part(a) || part(c)) {
        flush(); run = [c];
        line += `<polyline fill="none" stroke="${s.color}" stroke-width="${sw}" stroke-opacity=".55" stroke-dasharray="2 4" points="${xy(a)} ${xy(c)}"/>`;
      } else run.push(c);
    }
    flush();
    const dots = s.dots || (o.years && s.pts.length <= 30) ? s.pts.map((p) => {
      const hollow = part(p);
      return `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="${p[3] ? 4.5 : hollow ? 3.5 : 3}" fill="${hollow ? "#fff" : p[3] || s.color}" stroke="${hollow ? s.color : "#fff"}" stroke-width="${hollow ? 1.5 : 1}"/>`;
    }).join("") : "";
    return line + dots;
  }).join("");
  // charts that are on a log scale say so on the picture itself too
  const tags = [LOG && "log scale", sm && "smoothed"].filter(Boolean).join(" · ");
  const logTag = tags ? `<text class="ch-logmark" x="${W - r - 4}" y="${t + 11}" text-anchor="end">${tags}</text>` : "";
  return rangeBtns + `<svg class="chart${LOG ? " is-log" : ""}" viewBox="0 0 ${W} ${H}" role="img">${g}${logTag}${lines}<g class="ch-hover"></g>
    <rect class="ch-hit" x="${l}" y="${t}" width="${W - l - r}" height="${H - t - b}" fill="transparent"/></svg>` + legend;
}
function nearestPt(pts, target) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (pts[m][0] < target) lo = m; else hi = m;
  }
  return Math.abs(pts[lo][0] - target) <= Math.abs(pts[hi][0] - target) ? pts[lo] : pts[hi];
}
function chartNearest(id, clientX, svg, cachedRect) {
  const C = CHARTS[id], G = C && C.geo;
  if (!G) return null;
  const rect = cachedRect || svg.getBoundingClientRect();
  const xs = ((clientX - rect.left) * G.W) / rect.width;
  const tx = G.x0 + ((xs - G.l) / (G.W - G.l - G.r)) * (G.x1 - G.x0);
  let best = null;
  for (const s of G.series) {
    const p = nearestPt(s.pts, tx);
    if (!best || Math.abs(p[0] - tx) < Math.abs(best[0] - tx)) best = p;
  }
  if (!best) return null;
  const at = best[0];
  const rows = G.series.map((s) => {
    const q = nearestPt(s.pts, at);
    return { s, p: q, exact: q && Math.abs(q[0] - at) < 86400 * 2 };
  }).filter((x) => x.p);
  return { at, rows, best };
}
const CHART_TIP = document.createElement("div");
CHART_TIP.className = "ch-tip"; CHART_TIP.hidden = true; document.body.appendChild(CHART_TIP);
let CHART_RECT_SVG = null, CHART_RECT = null, CHART_RAF = 0, CHART_EV = null, CHART_ACTIVE_HOVER = null;
function hideChartHover() {
  if (!CHART_TIP.hidden) CHART_TIP.hidden = true;
  if (CHART_ACTIVE_HOVER) {
    if (CHART_ACTIVE_HOVER._line) CHART_ACTIVE_HOVER._line.style.display = "none";
    if (CHART_ACTIVE_HOVER._dots) for (const d of CHART_ACTIVE_HOVER._dots) d.style.display = "none";
    CHART_ACTIVE_HOVER = null;
  }
}
function chartHoverDraw() {
  CHART_RAF = 0;
  const ev = CHART_EV;
  if (!ev) return;
  const { svg, clientX, clientY } = ev;
  if (!svg || !svg.isConnected) { hideChartHover(); return; }
  const box = svg.closest(".chartbox");
  if (!box) { hideChartHover(); return; }
  const id = box.id, C = CHARTS[id], G = C && C.geo;
  if (!G) { hideChartHover(); return; }
  if (CHART_RECT_SVG !== svg || !CHART_RECT) {
    CHART_RECT = svg.getBoundingClientRect();
    CHART_RECT_SVG = svg;
  }
  const n = chartNearest(id, clientX, svg, CHART_RECT);
  if (!n) return;
  const tipFmt = C.opts.tipFmt || C.opts.yFmt;
  const hx = G.X(n.at);
  const hover = svg.querySelector(".ch-hover");
  if (CHART_ACTIVE_HOVER && CHART_ACTIVE_HOVER !== hover) {
    if (CHART_ACTIVE_HOVER._line) CHART_ACTIVE_HOVER._line.style.display = "none";
    if (CHART_ACTIVE_HOVER._dots) for (const d of CHART_ACTIVE_HOVER._dots) d.style.display = "none";
  }
  CHART_ACTIVE_HOVER = hover;
  const exactRows = n.rows.filter((r) => r.exact);
  if (hover) {
    const NS = "http://www.w3.org/2000/svg";
    let ln = hover._line;
    if (!ln) {
      ln = document.createElementNS(NS, "line");
      ln.setAttribute("stroke", "#18202f");
      ln.setAttribute("stroke-opacity", ".35");
      ln.setAttribute("stroke-dasharray", "3 3");
      hover.appendChild(ln);
      hover._line = ln;
      hover._dots = [];
    }
    ln.setAttribute("x1", hx); ln.setAttribute("x2", hx);
    ln.setAttribute("y1", G.t); ln.setAttribute("y2", G.H - G.b);
    ln.style.display = "";
    const dots = hover._dots;
    while (dots.length < exactRows.length) {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", "5"); c.setAttribute("stroke", "#fff"); c.setAttribute("stroke-width", "2");
      hover.appendChild(c);
      dots.push(c);
    }
    for (let k = 0; k < dots.length; k++) {
      const c = dots[k];
      if (k < exactRows.length) {
        const r = exactRows[k];
        c.setAttribute("cx", G.X(r.p[0]));
        c.setAttribute("cy", G.Y(r.p[1]));
        c.setAttribute("fill", r.p[3] || r.s.color);
        c.style.display = "";
      } else c.style.display = "none";
    }
  }
  if (CHART_TIP._geo !== G || CHART_TIP._at !== n.at) {
    CHART_TIP._geo = G; CHART_TIP._at = n.at;
    const yo = C.opts.years, ty = yo && yearOf(n.at), pm = yo && (C.opts.partialYears || {})[ty];
    const isLast = yo && ty === G.maxY;
    const head = yo ? `${ty}${pm ? ` <span class="muted">· ${pm} of 12 months${isLast ? " so far" : " on record"}</span>` : ""}` : fDate(n.at);
    CHART_TIP.innerHTML = `<div class="d">${head}${G.sm ? ' <span class="muted">· smoothed</span>' : ""}</div>` + exactRows.map((r) =>
      `<div class="r"><i style="background:${r.p[3] || r.s.color}"></i><span>${esc(r.s.name)}</span><b>${(r.s.fmt || tipFmt)(r.p[1])}</b></div>${r.p[2] ? `<div class="x">${esc(r.p[2])}</div>` : ""}`).join("") +
      (n.best[4] ? `<div class="h">Click to open the race</div>` : "");
    CHART_TIP.hidden = false;
    CHART_TIP._w = CHART_TIP.offsetWidth;
    CHART_TIP._h = CHART_TIP.offsetHeight;
  } else if (CHART_TIP.hidden) {
    CHART_TIP.hidden = false;
    CHART_TIP._w = CHART_TIP.offsetWidth;
    CHART_TIP._h = CHART_TIP.offsetHeight;
  }
  const w = CHART_TIP._w || 0, h = CHART_TIP._h || 0;
  let x = clientX + 16, y = clientY + 14;
  if (x + w > window.innerWidth - 8) x = clientX - w - 16;
  if (y + h > window.innerHeight - 8) y = clientY - h - 14;
  CHART_TIP.style.left = x + "px"; CHART_TIP.style.top = y + "px";
  svg.style.cursor = n.best[4] ? "pointer" : "crosshair";
}
document.addEventListener("mousemove", (e) => {
  const svg = e.target.closest && e.target.closest(".chartbox svg");
  if (!svg) {
    CHART_EV = null;
    if (CHART_RAF) { cancelAnimationFrame(CHART_RAF); CHART_RAF = 0; }
    hideChartHover();
    return;
  }
  CHART_EV = { svg, clientX: e.clientX, clientY: e.clientY };
  if (!CHART_RAF) CHART_RAF = requestAnimationFrame(chartHoverDraw);
});
window.addEventListener("resize", () => { CHART_RECT = null; CHART_RECT_SVG = null; });
document.addEventListener("click", (e) => {
  const lg = e.target.closest(".chartbox [data-lg]"), rg = e.target.closest(".chartbox [data-chrange]");
  const box = e.target.closest(".chartbox");
  if (!box || !CHARTS[box.id]) return;
  const C = CHARTS[box.id];
  if (lg) {
    const i = +lg.dataset.lg, now = Date.now();
    // a second click on the same entry straight away (a double-click): undo the first click and show only that line,
    // or everything again if it was already the only one (the legend is redrawn between clicks, so the browser's own dblclick never comes)
    if (LAST_LG && LAST_LG.id === box.id && LAST_LG.i === i && now - LAST_LG.t < 450) {
      if (C.hidden.has(i)) C.hidden.delete(i); else C.hidden.add(i);
      const only = C.series.every((_, j) => j === i || C.hidden.has(j));
      C.hidden = new Set(only ? [] : C.series.map((_, j) => j).filter((j) => j !== i));
      LAST_LG = null;
    } else {
      LAST_LG = { id: box.id, i, t: now };
      if (C.hidden.has(i)) C.hidden.delete(i); else C.hidden.add(i);
    }
    box.innerHTML = chartInner(box.id);
    return;
  }
  if (rg) { C.range = rg.dataset.chrange; box.innerHTML = chartInner(box.id); return; }
  const sc = e.target.closest("[data-chscale]");
  if (sc) { C.opts.scale = sc.dataset.chscale; box.innerHTML = chartInner(box.id); return; }
  if (e.target.closest("[data-chsmooth]")) { C.smooth = !C.smooth; box.innerHTML = chartInner(box.id); return; }
  if (e.target.closest("[data-chexp]")) { chartBig(box); return; }
  if (e.target.closest("[data-chpng]")) { chartPng(box); return; }
  if (e.target.closest("[data-chcsv]")) { chartCsv(box); return; }
  const svg = e.target.closest("svg");
  if (svg) { const n = chartNearest(box.id, e.clientX, svg); if (n && n.best[4]) { CHART_TIP.hidden = true; location.hash = n.best[4]; } }
});

// double-click on a legend entry (handled in the click handler above): show only that line, again to show them all
let LAST_LG = null;
function chartTitle(box) {
  const p = box.closest(".panel"), h = p && p.querySelector(".panel-head h2"), h1 = document.querySelector("#app h1");
  return ([h1 && h1.innerText, h && h.innerText].filter(Boolean).join(" - ") || "chart").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 90);
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// the chart large, in a pop-up, with the same lines, range and scale
function chartBig(box) {
  const C = CHARTS[box.id], id = "ch" + ++CHART_SEQ;
  CHARTS[id] = { series: C.series, opts: { ...C.opts, width: 1200, height: 480, big: true }, hidden: new Set(C.hidden), range: C.range, smooth: C.smooth };
  const ov = document.createElement("div");
  ov.className = "overlay ch-overlay";
  ov.innerHTML = `<div class="modal ch-modal"><div class="ch-mhead"><h2>${esc(chartTitle(box))}</h2><button class="btn" data-chclose>Close</button></div><div class="chartbox" id="${id}">${chartInner(id)}</div></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); delete CHARTS[id]; document.removeEventListener("keydown", esc_); };
  const esc_ = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc_);
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-chclose]")) close(); });
}
// a picture of the chart: the SVG with its colours and fonts written in, drawn at twice the size
function chartPng(box) {
  const svg = box.querySelector("svg.chart");
  if (!svg) return;
  const vb = svg.viewBox.baseVal, scale = 2, cs = getComputedStyle(svg.querySelector("text") || svg);
  const dark = document.documentElement.classList.contains("dark");
  const copy = svg.cloneNode(true);
  copy.querySelector(".ch-hover") && (copy.querySelector(".ch-hover").innerHTML = "");
  if (dark) copy.querySelectorAll('circle[fill="#fff"]').forEach((c) => c.setAttribute("fill", "#151b26"));
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", vb.width); copy.setAttribute("height", vb.height);
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `text{font:${cs.fontSize} ${cs.fontFamily};fill:${cs.fill}}`;
  copy.insertBefore(style, copy.firstChild);
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", dark ? "#151b26" : "#ffffff");
  copy.insertBefore(bg, style.nextSibling);
  // the legend underneath, as text, so the picture explains itself
  const C = CHARTS[box.id], names = C.series.map((s, i) => ({ n: s.name, c: seriesCol(s, i), off: C.hidden.has(i) })).filter((x) => !x.off);
  const H = vb.height + (names.length > 1 ? 22 : 0);
  copy.setAttribute("height", H); copy.setAttribute("viewBox", `0 0 ${vb.width} ${H}`);
  if (names.length > 1) {
    let x = 64;
    for (const nm of names) {
      copy.insertAdjacentHTML("beforeend", `<rect x="${x}" y="${vb.height + 8}" width="10" height="10" rx="2" fill="${nm.c}"/><text x="${x + 14}" y="${vb.height + 17}">${esc(nm.n)}</text>`);
      x += 30 + nm.n.length * 7;
    }
  }
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement("canvas");
    cv.width = vb.width * scale; cv.height = H * scale;
    const ctx = cv.getContext("2d");
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    cv.toBlob((b) => b && saveBlob(b, chartTitle(box) + ".png"), "image/png");
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}
// the numbers behind the chart: one row per date, one column per line (all lines, whatever's hidden or in range)
function chartCsv(box) {
  const C = CHARTS[box.id], dates = new Map();
  C.series.forEach((s, i) => s.points.forEach((p) => { if (isNum(p[1])) { if (!dates.has(p[0])) dates.set(p[0], {}); dates.get(p[0])[i] = p[1]; } }));
  const day = C.opts.years ? (ts) => String(yearOf(ts)) : (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const q = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [[C.opts.years ? "Year" : "Date", ...C.series.map((s) => s.name)].map(q).join(",")];
  [...dates.keys()].sort((a, b) => a - b).forEach((ts) => lines.push([day(ts), ...C.series.map((_, i) => (dates.get(ts)[i] ?? ""))].join(",")));
  saveBlob(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), chartTitle(box) + ".csv");
}

// ------------------------------------------------------------------ pop-ups: styled tooltips for anything with a title, and hover cards for links
const TIP = document.createElement("div");
TIP.className = "tip"; TIP.hidden = true; document.body.appendChild(TIP);
const CARD = document.createElement("div");
CARD.className = "hcard"; CARD.hidden = true; document.body.appendChild(CARD);
const CARD_CACHE = new Map();
let TIP_TIMER = null, CARD_TIMER = null, CARD_FOR = null, TIP_FOR = null;
let HOVER_CARDS = true;
try { HOVER_CARDS = localStorage.getItem("hrm.hoverCards") !== "0"; } catch (e) { /* default on */ }
function placePop(el, x, y) {
  const w = el.offsetWidth, h = el.offsetHeight;
  let px = x + 14, py = y + 16;
  if (px + w > window.innerWidth - 8) px = Math.max(8, x - w - 10);
  if (py + h > window.innerHeight - 8) py = Math.max(8, y - h - 12);
  el.style.left = px + "px"; el.style.top = py + "px";
}
const CARD_KINDS = /^#\/(horse|person|stable|race|course)\/(-?\d+)$/;
function cardHtml(kind, d) {
  if (kind === "horse" && d && horseBanner(d.id)) return bannerHtml(horseBanner(d.id), (horsePicRec(d.id) || {}).banner_view || {}) + cardHtml0(kind, d);
  return cardHtml0(kind, d);
}
function cardHtml0(kind, d) {
  if (!d) return "";
  const line = (t) => (t ? `<div class="l">${t}</div>` : "");
  if (kind === "horse") {
    const a = age(d.birth, d.died);
    return `<div class="t">${esc(d.name)}${isNum(d.died) ? ' <span class="badge dead">Dead</span>' : ""}${d.g1 ? ` <span class="badge G1">${d.g1}× G1</span>` : ""}</div>
      ${line(`${a !== null ? a + "yo " : ""}${esc(d.color || "")} ${esc((d.gender || "").toLowerCase())}${d.stable ? " · " + esc(d.stable) : ""}`)}
      ${line(d.sire || d.dam ? `By <b>${esc(d.sire || "?")}</b> out of <b>${esc(d.dam || "?")}</b>` : "")}
      <div class="g"><span>Record</span><b>${d.starts ? `${d.starts}: ${d.wins}-${d.seconds}-${d.thirds}` : "Unraced"}</b><span>Earnings</span><b>${fMoneyShort(d.earnings)}</b>
      <span>Rating</span><b>${fNum(d.rating)} <span class="muted">peak ${fNum(d.peak)}</span></b><span>Form</span><b class="mono">${esc(d.form || "—")}</b>
      ${d.last_run ? `<span>Last run</span><b>${fDate(d.last_run)}</b>` : ""}</div>`;
  }
  if (kind === "person") {
    const js = d.person_jockey_starts, tw = d.person_trainer_starts, ht = d.person_head_trainer_starts;
    return `<div class="t">${esc(d.name)}</div>${line(isNum(d.person_birth_date) ? `Age ${age(d.person_birth_date, d.person_deceased_date)}` : "")}
      <div class="g">${js ? `<span>As jockey</span><b>${fNum(js)} rides · ${fNum(d.person_jockey_wins)} wins (${pct(d.person_jockey_wins, js)})</b>` : ""}
      ${d.person_jockey_winnings ? `<span>Jockey prize</span><b>${fMoneyShort(d.person_jockey_winnings)}</b>` : ""}
      ${tw ? `<span>As trainer</span><b>${fNum(tw)} starts · ${fNum(d.person_trainer_wins)} wins (${pct(d.person_trainer_wins, tw)})</b>` : ""}
      ${ht ? `<span>Head trainer</span><b>${fNum(ht)} starts · ${fNum(d.person_head_trainer_wins)} wins</b>` : ""}
      ${d.owns ? `<span>Owns</span><b>${esc(d.owns)}</b>` : ""}${isNum(d.person_fame_calculated) ? `<span>Fame</span><b>${fNum(d.person_fame_calculated, 1)}</b>` : ""}</div>`;
  }
  if (kind === "stable") {
    return `<div class="t">${esc(d.name)}${d.closed ? ' <span class="badge dead">Closed</span>' : ""}</div>${line(d.owner ? "Owner " + esc(d.owner) : "")}
      <div class="g"><span>Horses</span><b>${fNum(d.horses)}</b><span>Record</span><b>${fNum(d.starts)} starts · ${fNum(d.wins)} wins (${pct(d.wins, d.starts)})</b>
      <span>Prize money</span><b>${fMoneyShort(d.prize)}</b><span>Group wins</span><b>${fNum(d.group_wins)}${d.g1 ? ` <span class="muted">(${d.g1} G1)</span>` : ""}</b>
      <span>Net worth</span><b>${fMoneyShort(d.net_worth)}</b><span>Prestige</span><b>${fNum(d.prestige, 1)}</b></div>`;
  }
  if (kind === "race") {
    return `<div class="t">${esc(d.name || "Race")} ${grade(d.race_type)}</div>${line(`${fDateTime(d.date)} · ${esc(d.course || "")}`)}
      ${line(`${fDist(d.distance)} ${esc(d.track || "")}${d.weather ? " · " + esc(d.weather) : ""} · ${fMoney(d.purse)}`)}
      ${(d.top3 || []).length ? `<div class="g">${d.top3.map((x) => `<span>${ord(x.rank)}</span><b>${esc(x.horse || "")} <span class="muted">${fTime(x.time)}</span></b>`).join("")}</div>`
        : line(d.entries ? `${d.entries} entries · not run yet` : "Not run yet")}`;
  }
  if (kind === "course") {
    return `<div class="t">${esc(d.name)}</div>${line(`${esc(d.city || "")}${d.country ? ", " + esc(d.country) : ""}`)}
      <div class="g"><span>Main track</span><b>${esc(d.surface || "—")} · ${fDist(d.track_length)}</b><span>Direction</span><b>${esc(d.direction || "—")}</b>
      <span>Capacity</span><b>${fNum(d.capacity)}</b></div>`;
  }
  return "";
}
function hideCard() { clearTimeout(CARD_TIMER); CARD.hidden = true; CARD_FOR = null; }
document.addEventListener("mouseover", (e) => {
  // styled tooltip for title attributes
  const tEl = e.target.closest && e.target.closest("[title], [data-tip]");
  if (tEl && !tEl.closest(".hcard")) {
    if (tEl.hasAttribute("title")) { const t = tEl.getAttribute("title"); if (t) tEl.dataset.tip = t; tEl.removeAttribute("title"); }
    // moving between the parts of one element (like the gear letters) mustn't restart or move its tooltip
    if (tEl === TIP_FOR) return;
    TIP_FOR = tEl;
    clearTimeout(TIP_TIMER);
    if (tEl.dataset.tip) {
      const x = e.clientX, y = e.clientY;
      TIP_TIMER = setTimeout(() => { TIP.textContent = tEl.dataset.tip; TIP.classList.toggle("wide", tEl.dataset.tip.length > 260); TIP.hidden = false; placePop(TIP, x, y); }, 280);
    }
  }
  // hover cards for links to horses, people, stables, races and racecourses
  const a = e.target.closest && e.target.closest("a[href^='#/']");
  if (!HOVER_CARDS || !a || a.closest(".hcard, nav, .sidebar, .crumb, .subtabs")) return;
  const m = (a.getAttribute("href") || "").match(CARD_KINDS);
  if (!m || CARD_FOR === a) return;
  hideCard();
  CARD_FOR = a;
  const key = m[1] + "/" + m[2], x = e.clientX, y = e.clientY;
  CARD_TIMER = setTimeout(async () => {
    try {
      let d = lruGet(CARD_CACHE, key);
      if (d === undefined) { d = await api("card/" + key); lruSet(CARD_CACHE, key, d, 200); }
      if (CARD_FOR !== a || !d) return;
      CARD.innerHTML = cardHtml(m[1], d) + `<div class="hint">Click to open · <a href="#" data-cards-off>turn off hover cards</a></div>`;
      CARD.hidden = false; placePop(CARD, x, y);
    } catch (err) { /* no card */ }
  }, 500);
});
// a tooltip mustn't stay behind when its button goes away with the page
window.addEventListener("hashchange", () => { clearTimeout(TIP_TIMER); TIP.hidden = true; TIP_FOR = null; });
document.addEventListener("mouseout", (e) => {
  const tEl = e.target.closest && e.target.closest("[data-tip]");
  if (tEl && !tEl.contains(e.relatedTarget)) { clearTimeout(TIP_TIMER); TIP.hidden = true; if (TIP_FOR === tEl) TIP_FOR = null; }
  const a = e.target.closest && e.target.closest("a[href^='#/']");
  if (a && a === CARD_FOR && !(e.relatedTarget && (a.contains(e.relatedTarget) || CARD.contains(e.relatedTarget)))) {
    clearTimeout(CARD_TIMER);
    setTimeout(() => { if (!CARD.matches(":hover") && CARD_FOR === a) hideCard(); }, 200);
  }
});
CARD.addEventListener("mouseleave", hideCard);
CARD.addEventListener("click", (e) => {
  if (e.target.closest("[data-cards-off]")) {
    e.preventDefault(); HOVER_CARDS = false;
    try { localStorage.setItem("hrm.hoverCards", "0"); } catch (er) { /* session only */ }
    hideCard(); if ((parseHash().parts[0] || "") === "settings") render();
  }
});
window.addEventListener("scroll", () => { TIP.hidden = true; TIP_FOR = null; hideCard(); CHART_RECT = null; CHART_RECT_SVG = null; }, { capture: true, passive: true });
window.addEventListener("hashchange", () => { TIP.hidden = true; hideCard(); hideChartHover(); vzHide(); });
document.addEventListener("mousedown", () => { TIP.hidden = true; TIP_FOR = null; clearTimeout(TIP_TIMER); });

// ------------------------------------------------------------------ horse photos: a gallery per horse; the main one shows at the top of its page and small in lists
const ICON_PHOTO = `<svg class="ic-ph" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.5" y="3" width="13" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="5.5" cy="6.5" r="1.3" fill="currentColor"/><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
let HORSE_PICS = null, HORSE_PICS_DB = null, HORSE_PICS_PROM = null, HORSE_PICS_VER = 0, HORSE_PICS_SIG = "", STATUS_VER = 0;
function loadHorsePics(force, pendingDb) {
  const db = (STATUS && STATUS.db && STATUS.db.id) || "";
  if (!force && HORSE_PICS && HORSE_PICS_DB === db) return Promise.resolve(HORSE_PICS);
  if (!force && HORSE_PICS_PROM) return HORSE_PICS_PROM;
  const verAtStart = STATUS_VER;
  const p = fetch("/api/horse_pics")
    .then((r) => r.json())
    .catch(() => ({}))
    .then((data) => {
      const next = data || {};
      const sig = JSON.stringify(next);
      if (sig !== HORSE_PICS_SIG) { HORSE_PICS_SIG = sig; HORSE_PICS_VER++; }
      HORSE_PICS = next;
      HORSE_PICS_DB = pendingDb && STATUS_VER === verAtStart ? null : ((STATUS && STATUS.db && STATUS.db.id) || "");
      if (HORSE_PICS_PROM === p) HORSE_PICS_PROM = null;
      return HORSE_PICS;
    });
  HORSE_PICS_PROM = p;
  return p;
}
// (16.18) every minute: pictures the game has exported since come in (the viewer brings them in when asked for the list)
setInterval(() => { if (document.hidden) return; if (HORSE_PICS) loadHorsePics(true).catch(() => {}); }, 60000);
// {main, banner} per horse (older versions stored just the profile photo's address)
const horsePicRec = (id) => { const v = HORSE_PICS && HORSE_PICS[String(id)]; return !v ? null : typeof v === "string" ? { main: v, banner: null } : v; };
const horsePic = (id) => (horsePicRec(id) || {}).main || null;
// the hover card shows a banner only when one has been chosen in the gallery (no fallback to the profile photo)
const horseBanner = (id) => (horsePicRec(id) || {}).banner || null;
// the banner as it appears on the hover card, framed the way it was set up in the gallery
const BANNER_H = { short: 90, medium: 120, tall: 160 };
function bannerHtml(url, v = {}, cls = "hc-ban") {
  const fit = v.fit === "contain" ? "contain" : "cover", x = isNum(v.x) ? v.x : 50, y = isNum(v.y) ? v.y : 50, z = isNum(v.zoom) ? v.zoom : 1;
  return `<div class="${cls}" style="height:${BANNER_H[v.height] || 120}px;background:${fit === "contain" ? esc(v.bg || "#1b2130") : "var(--panel)"}">` +
    `<img src="${url}" alt="" draggable="false" style="object-fit:${fit};object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%;${v.crisp ? "image-rendering:pixelated;" : ""}"></div>`;
}
// 16.15: the profile photo is framed the way it was set up in the gallery (which part shows, zoom, fill or whole picture,
// sharp pixels, background), wherever it shows: the horse page, the small round pictures in lists, the paper
const PROFILE_VIEW = { fit: "cover", x: 50, y: 50, zoom: 1, crisp: false, bg: "#1b2130" };
const horsePicView = (id) => (horsePicRec(id) || {}).main_view || {};
function picStyle(v = {}) {
  const fit = v.fit === "contain" ? "contain" : "cover", x = isNum(v.x) ? v.x : 50, y = isNum(v.y) ? v.y : 50, z = isNum(v.zoom) ? v.zoom : 1;
  return `object-fit:${fit};object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%;${v.crisp ? "image-rendering:pixelated;" : ""}`;
}
// the picture in a frame of its own (class cls gives the frame its size and shape); attrs go on the frame
function picBox(url, v = {}, cls = "", attrs = "", alt = "") {
  return `<span class="pv ${cls}" ${attrs}${v.fit === "contain" ? ` style="background:${esc(v.bg || PROFILE_VIEW.bg)}"` : ""}>` +
    `<img src="${url}" alt="${alt}" draggable="false" loading="lazy" style="${picStyle(v)}"></span>`;
}
const horsePicBox = (id, cls = "", attrs = "", alt = "") => (horsePic(id) ? picBox(horsePic(id), horsePicView(id), cls, attrs, alt) : "");
const horseThumb = (id) => horsePicBox(id, "h-thumb");
async function galleryOpen(hid, name) {
  $("#gal-ov") && $("#gal-ov").remove();
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.id = "gal-ov";
  ov.innerHTML = `<div class="modal gal-modal"><div class="ch-mhead"><h2>${esc(name || "Gallery")} · photos</h2><button class="btn" data-gal-close>Close</button></div><div class="gal-body"><div class="loading">Loading…</div></div></div>`;
  document.body.appendChild(ov);
  ov.dataset.hid = hid;
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") { if ($(".gal-view", ov)) $(".gal-view", ov).remove(); else close(); } };
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-gal-close]")) close(); });
  await galleryDraw(ov);
}
async function galleryDraw(ov, g) {
  const hid = ov.dataset.hid;
  if (!g) g = await (await fetch(`/api/horse_images/${hid}`)).json();
  const body = $(".gal-body", ov);
  body.innerHTML = `<label class="gal-drop"><input type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden>
      <b>${ICON_PHOTO} Add photos</b><span class="muted small">Click to choose, or drop pictures here · JPG, PNG, GIF or WebP, up to 25 MB each</span></label>
    <div class="gal-msg"></div>
    ${g.images.length ? `<div class="gal-head"><b>${fNum(g.images.length)} photo${g.images.length === 1 ? "" : "s"}</b><span class="grow"></span>
        <button class="gal-nav" data-gal-scroll="-1" aria-label="Scroll left">‹</button><button class="gal-nav" data-gal-scroll="1" aria-label="Scroll right">›</button></div>
      <div class="gal-strip">${g.images.slice().reverse().map((im) => `<figure class="${im.main ? "is-main" : ""} ${im.banner ? "is-banner" : ""}">
        <div class="gal-tags">${im.main ? '<span class="badge good">Profile</span>' : ""}${im.banner ? '<span class="badge gal-b">Banner</span>' : ""}</div>
        <img src="${im.url}" alt="" data-gal-view="${im.url}" loading="lazy">
        <figcaption>
          ${im.main ? "" : `<button class="btn sm" data-gal-main="${im.file}" data-tip="Show this next to the horse's name, and small in lists">★ Profile</button>`}
          ${im.banner ? `<button class="btn sm" data-gal-banner="" data-tip="Stop using this as the banner (the hover card then has no picture)">✕ Banner</button>`
            : `<button class="btn sm" data-gal-banner="${im.file}" data-tip="Show this wide across the top of the horse's hover card">▭ Banner</button>`}
</figcaption>
        <button class="gal-del" data-gal-del="${im.file}" data-tip="Delete this photo (click twice)" aria-label="Delete this photo">✕</button></figure>`).join("")}</div>
      ${g.main ? profileEditor(g) : ""}
      ${g.banner ? bannerEditor(g) : ""}
      <p class="muted small"><b>Profile</b> shows next to the horse's name on its page, small in the horse lists and in the paper. <b>Banner</b> shows across the top of its hover card (without one, the hover card has no picture). Use <b>Profile view</b> and <b>Banner view</b> to choose how each is framed. Add as many photos as you like; they're kept with this database, on this computer.</p>`
    : '<div class="empty">No photos yet.</div>'}
    ${g.folder ? `<div class="gal-folder muted small">Stored in <code>${esc(g.folder)}</code> <button class="btn sm" data-gal-folder data-tip="Open this folder on your computer">Open folder</button> <button class="btn sm" data-gal-copy="${esc(g.folder)}">Copy</button></div>` : ""}`;
  // the row of photos slides sideways; the arrows show when there are more than fit
  const strip = $(".gal-strip", body);
  if (strip) {
    const navs = $$(".gal-nav", body);
    const sync = () => { const over = strip.scrollWidth > strip.clientWidth + 2;
      navs.forEach((n) => { n.hidden = !over; }); if (over) { navs[0].disabled = strip.scrollLeft <= 2; navs[1].disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2; } };
    strip.addEventListener("scroll", sync, { passive: true });
    strip.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) { e.preventDefault(); strip.scrollLeft += e.deltaY; } }, { passive: false });
    requestAnimationFrame(sync);
    $$("img", strip).forEach((im) => im.addEventListener("load", sync));
  }
  const input = $("input[type=file]", body), drop = $(".gal-drop", body);
  const upload = async (files) => {
    const msg = $(".gal-msg", body);
    let last = null, n = 0;
    for (const f of files) {
      msg.innerHTML = `<div class="muted">Adding ${esc(f.name)}…</div>`;
      try {
        const r = await fetch(`/api/horse_images/${hid}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't add that picture.");
        last = j; n++;
      } catch (e) {
        if (n) await galleryChanged(ov, last);
        $(".gal-msg", ov).innerHTML = `<div class="err">${esc(f.name)}: ${esc(e.message)}</div>`;
        return;
      }
    }
    await galleryChanged(ov, last);
    if (n) $(".gal-msg", ov).innerHTML = `<div class="ok-msg">Added ${n} photo${n === 1 ? "" : "s"}.</div>`;
  };
  input.onchange = () => upload([...input.files]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); upload([...e.dataTransfer.files].filter((f) => /^image\//.test(f.type))); };
}
// how the profile photo and the banner look: drag the preview to choose the part that shows, zoom, fill or whole picture,
// height (banner only), sharp pixels, background. The profile view (16.15) is used wherever the profile photo shows.
const BV_DEFAULT = { banner: { ...PROFILE_VIEW, height: "medium" }, main: { ...PROFILE_VIEW } };
function bvPreview(kind, url, v) {
  if (kind === "banner") return `${bannerHtml(url, v, "hc-ban bv-ban bv-drag")}<div class="bv-card-l"></div><div class="bv-card-s"></div>`;
  return `<div class="pvp"><figure>${picBox(url, v, "pvp-page bv-drag")}<figcaption>Horse page</figcaption></figure>
    <div class="pvp-side"><figure>${picBox(url, v, "pvp-ad")}<figcaption>The paper</figcaption></figure>
      <figure><div class="pvp-list">${picBox(url, v, "h-thumb")}<span class="bv-card-l"></span></div><figcaption>Lists</figcaption></figure></div></div>`;
}
function viewEditor(g, kind) {
  const file = kind === "main" ? g.main : g.banner;
  const v = { ...BV_DEFAULT[kind], ...((kind === "main" ? g.main_view : g.banner_view) || {}) };
  const im = g.images.find((i) => i.file === file);
  const seg2 = (k, opts) => `<div class="seg">${opts.map(([val, t]) => `<button data-bv="${k}" data-v="${val}" class="${String(v[k]) === String(val) ? "on" : ""}">${t}</button>`).join("")}</div>`;
  const title = kind === "main" ? "Profile view" : "Banner view";
  const hint = kind === "main" ? "how the profile photo looks on the horse's page, in lists and in the paper · drag the big picture to choose which part shows"
    : "how the banner looks on the hover card · drag the picture to choose which part shows";
  return `<div class="bv bv-${kind}" data-bv-kind="${kind}" data-bv-state='${esc(JSON.stringify(v))}'>
    <div class="bv-h"><b>${title}</b> <span class="muted small">${hint}</span></div>
    <div class="bv-body">
      <div class="bv-prev" data-bv-url="${im.url}">${bvPreview(kind, im.url, v)}</div>
      <div class="bv-ctl">
        <div class="bv-row"><span>Show</span>${seg2("fit", [["cover", kind === "main" ? "Fill the frame" : "Fill the banner"], ["contain", "Whole picture"]])}</div>
        <div class="bv-row"><span>Zoom</span><input type="range" min="1" max="4" step="0.05" value="${v.zoom}" data-bv-zoom><b class="bv-zv">${Math.round(v.zoom * 100)}%</b></div>
        ${kind === "banner" ? `<div class="bv-row"><span>Height</span>${seg2("height", [["short", "Short"], ["medium", "Medium"], ["tall", "Tall"]])}</div>` : ""}
        <div class="bv-row"><span>Pixel art</span>${seg2("crisp", [["false", "Smooth"], ["true", "Sharp pixels"]])}</div>
        <div class="bv-row bv-bg" ${v.fit === "contain" ? "" : "hidden"}><span>Background</span><input type="color" value="${v.bg}" data-bv-bg></div>
        <div class="bv-row"><span></span><button class="btn sm" data-bv-reset>Reset view</button><span class="bv-saved muted small"></span></div>
      </div>
    </div></div>`;
}
const bannerEditor = (g) => viewEditor(g, "banner");
const profileEditor = (g) => viewEditor(g, "main");
function bvState(box) { try { return JSON.parse(box.dataset.bvState); } catch (e) { return {}; } }
function bvApply(box, v, save = true) {
  box.dataset.bvState = JSON.stringify(v);
  const prev = $(".bv-prev", box);
  prev.innerHTML = bvPreview(box.dataset.bvKind, prev.dataset.bvUrl, v);
  $$("[data-bv]", box).forEach((b) => b.classList.toggle("on", String(v[b.dataset.bv]) === b.dataset.v));
  $(".bv-zv", box).textContent = Math.round(v.zoom * 100) + "%";
  $("[data-bv-zoom]", box).value = v.zoom;
  $("[data-bv-bg]", box).value = v.bg;
  $(".bv-bg", box).hidden = v.fit !== "contain";
  if (save) bvSave(box, v);
}
function bvSave(box, v) {
  clearTimeout(box._bvTimer);
  $(".bv-saved", box).textContent = "";
  box._bvTimer = setTimeout(async () => {
    const ov = box.closest("#gal-ov"), kind = box.dataset.bvKind;
    const r = await fetch(`/api/horse_images/${ov.dataset.hid}/${kind === "main" ? "mainview" : "bannerview"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ view: v }) });
    if (!r.ok) { $(".bv-saved", box).textContent = "Couldn't save"; return; }
    $(".bv-saved", box).textContent = "✓ Saved";
    await loadHorsePics(true);
    apiCacheClear(); CARD_CACHE.clear();
    if (kind === "main") {      // the profile photo shows on the page behind: redraw it where it is
      APP.dataset.keep = "1";
      const y = window.scrollY;
      await render();
      window.scrollTo(0, y);
    }
  }, 350);
}
document.addEventListener("click", (e) => {
  const box = e.target.closest(".bv");
  if (!box) return;
  const b = e.target.closest("[data-bv]"), reset = e.target.closest("[data-bv-reset]");
  if (b) { const v = bvState(box); v[b.dataset.bv] = b.dataset.bv === "crisp" ? b.dataset.v === "true" : b.dataset.v; bvApply(box, v); }
  if (reset) bvApply(box, { ...BV_DEFAULT[box.dataset.bvKind] });
});
document.addEventListener("input", (e) => {
  const box = e.target.closest(".bv");
  if (!box) return;
  const v = bvState(box);
  if (e.target.matches("[data-bv-zoom]")) v.zoom = +e.target.value;
  else if (e.target.matches("[data-bv-bg]")) v.bg = e.target.value;
  else return;
  bvApply(box, v);
});
// drag the preview to move the picture (the part you drag towards comes into view)
document.addEventListener("pointerdown", (e) => {
  const prev = e.target.closest(".bv-prev");
  if (!prev) return;
  e.preventDefault();
  const box = prev.closest(".bv"), start = bvState(box), frame = prev.querySelector(".bv-drag");
  const w = frame.clientWidth || prev.clientWidth, h = frame.clientHeight || prev.clientHeight;
  const sx = e.clientX, sy = e.clientY;
  prev.classList.add("dragging");
  const move = (ev) => {
    const z = start.zoom || 1;
    const v = { ...start, x: Math.max(0, Math.min(100, start.x - ((ev.clientX - sx) / w) * 100 / z)), y: Math.max(0, Math.min(100, start.y - ((ev.clientY - sy) / h) * 100 / z)) };
    bvApply(box, v, false);
  };
  const up = () => { prev.classList.remove("dragging"); document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); const v = bvState(box); v.x = Math.round(v.x * 10) / 10; v.y = Math.round(v.y * 10) / 10; bvApply(box, v); };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
});

// after any change: redraw the gallery, refresh the list of main photos, and redraw the page behind
async function galleryChanged(ov, g) {
  await galleryDraw(ov, g || undefined);
  await loadHorsePics(true);
  apiCacheClear(); CARD_CACHE.clear();
  APP.dataset.keep = "1";
  const y = window.scrollY;
  await render();
  window.scrollTo(0, y);
}
document.addEventListener("click", async (e) => {
  const open = e.target.closest("[data-gallery]");
  if (open) { e.preventDefault(); return galleryOpen(open.dataset.gallery, open.dataset.gname || ($("#app h1") || {}).innerText); }
  const ov = e.target.closest("#gal-ov");
  if (!ov) return;
  const fold = e.target.closest("[data-gal-folder]"), cp = e.target.closest("[data-gal-copy]");
  if (fold) {
    const r = await fetch(`/api/horse_images/${ov.dataset.hid}/folder`, { method: "POST" }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) $(".gal-msg", ov).innerHTML = `<div class="err">${esc(j.error || "Couldn't open the folder.")}</div>`;
    return;
  }
  if (cp) {
    try { await navigator.clipboard.writeText(cp.dataset.galCopy); cp.textContent = "✓ Copied"; }
    catch (err) { cp.textContent = "Select and copy the path"; }
    setTimeout(() => { cp.textContent = "Copy"; }, 1800);
    return;
  }
  const main = e.target.closest("[data-gal-main]"), del = e.target.closest("[data-gal-del]"), view = e.target.closest("[data-gal-view]");
  const ban = e.target.closest("[data-gal-banner]"), nav = e.target.closest("[data-gal-scroll]");
  if (nav) { const st = $(".gal-strip", ov); st.scrollBy({ left: +nav.dataset.galScroll * st.clientWidth * 0.85, behavior: "smooth" }); return; }
  const post = async (act, file) => {
    const r = await fetch(`/api/horse_images/${ov.dataset.hid}/${act}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file }) });
    const j = await r.json();
    if (!r.ok) { $(".gal-msg", ov).innerHTML = `<div class="err">${esc(j.error || "That didn't work.")}</div>`; return; }
    await galleryChanged(ov, j);
  };
  if (main) return post("main", main.dataset.galMain);
  if (ban) return post("banner", ban.dataset.galBanner);
  if (del) { if (del.dataset.sure) return post("delete", del.dataset.galDel); del.dataset.sure = "1"; del.classList.add("sure"); del.textContent = "Delete?"; return; }
  if (view) {
    const v = document.createElement("div");
    v.className = "gal-view"; v.innerHTML = `<img src="${view.dataset.galView}" alt=""><div class="muted small">Click or press Esc to go back</div>`;
    v.onclick = () => v.remove();
    $(".gal-modal", ov).appendChild(v);
  }
});

// ------------------------------------------------------------------ updates from GitHub: a prompt and a bar when a newer version is out,
// the Settings row, and a list of every version (to update or go back)
let GH = null;
const ghSkipped = () => { try { return localStorage.getItem("hrm.ghLater") || ""; } catch (e) { return ""; } };
const ghSkip = (v) => { try { localStorage.setItem("hrm.ghLater", v); } catch (e) { /* this session only */ } };
let GH_HIDE = false;      // bar closed for this session
let GH_PROMPTED = false;  // the pop-up is shown once each time the viewer opens
async function githubCheck(force) {
  try { GH = await (await fetch("/api/github" + (force ? "?force=1" : ""), { cache: "no-store" })).json(); } catch (e) { GH = null; }
  githubBanner(); if (typeof updButtons === "function") updButtons();
  if (GH && GH.auto !== false && GH.newer && ghSkipped() !== GH.latest && !GH_PROMPTED && !document.querySelector(".overlay")) { GH_PROMPTED = true; githubPrompt(); }
  return GH;
}
function githubBanner() {
  const box = $("#gh-banner");
  if (!box) return;
  box.innerHTML = GH && GH.auto !== false && GH.newer && !GH_HIDE && ghSkipped() !== GH.latest ? `<div class="banner gh-ban"><span>⬆ <b>HRM Viewer ${esc(GH.latest)}</b> is available (you have ${esc(GH.current)}).</span>
    <span><button class="btn primary" data-gh-install>Install now</button> <button class="btn" data-gh-notes>What's new</button> <button class="btn" data-gh-hide title="Hide until the viewer is opened again">Later</button></span></div>` : "";
}
// release notes are short Markdown: headings, "- " lists and **bold**
function ghNotes(md) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<i>$1</i>");
  let html = "", list = false;
  for (const line of String(md || "").split(/\r?\n/)) {
    const li = line.match(/^\s*[-*] (.*)/);
    if (li) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    const h = line.match(/^#+ (.*)/);
    if (h) html += `<h4>${inline(h[1])}</h4>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  return (list ? html + "</ul>" : html) || '<p class="muted">No notes.</p>';
}
function ghModal(title, body, wide) {
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="modal${wide ? " gh-wide" : ""}"><h2>${title}</h2>${body}</div>`;
  document.body.appendChild(ov);
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-gh-close]")) ov.remove(); });
  return ov;
}
// the pop-up when the viewer opens and a newer version is out
function githubPrompt() {
  const ov = ghModal(`A new version is available`, `<p>HRM Viewer <b>${esc(GH.latest)}</b> is out — you have ${esc(GH.current)}. Installing takes a few seconds and your data isn't touched.
    If you don't like it, you can go back at any time from <span class="ui">Settings → All versions</span>.</p>
    <div class="gh-notes">${ghNotes(GH.notes)}</div>
    <div class="gh-acts"><button class="btn" data-gh-skip>Skip this version</button><span></span><button class="btn" data-gh-close>Remind me later</button> <button class="btn primary" data-gh-install>Install now</button></div>`);
  ov.addEventListener("click", (e) => {
    if (e.target.closest("[data-gh-skip]")) { ghSkip(GH.latest); githubBanner(); ov.remove(); }
    if (e.target.closest("[data-gh-install]")) ov.remove();
  });
}
async function drawGithubBox() {
  const box = $("#gh-box");
  if (!box) return;
  const g = GH || (await githubCheck(false)) || {};
  if (!box.isConnected) return;   // you've moved on to another page meanwhile
  const auto = g.auto !== false;
  box.innerHTML = `<label class="gh-auto"><input type="checkbox" data-gh-auto ${auto ? "checked" : ""}> Check for updates automatically</label>
    <div class="gh-status">${g.error ? `<span class="err-inline">${esc(g.error)}</span>`
      : g.newer ? `<b>Version ${esc(g.latest)} is available.</b> <button class="btn primary sm" data-gh-install>Install now</button>`
      : g.latest ? `✓ You have the latest version (${esc(g.current || "")}).`
      : !auto ? `<span class="muted">Automatic checks are off. Press Check now to look for a new version.</span>`
      : `✓ You have the latest version (${esc(g.current || "")}).`}</div>
    <div class="gh-links"><button class="btn sm" data-gh-check>Check now</button> <button class="btn sm" data-gh-versions>All versions</button></div>
    <div class="gh-links small">From <a href="https://github.com/${esc(g.repo || "")}" target="_blank" rel="noopener">github.com/${esc(g.repo || "")}</a></div>`;
}
// every version on GitHub: install a newer one, or go back to an older one
async function githubVersions() {
  const ov = ghModal("All versions", `<p class="muted small">Every version published on GitHub. Your data, photos and settings are kept whichever one you choose,
    and you can come back here to change again.</p><div class="gh-vlist"><span class="muted">Loading…</span></div>`, true);
  const list = $(".gh-vlist", ov);
  let j;
  try { j = await (await fetch("/api/github/releases?force=1", { cache: "no-store" })).json(); } catch (e) { j = { error: e.message }; }
  if (j.error) { list.innerHTML = `<div class="err">${esc(j.error)}</div>`; return; }
  if (!j.releases.length) { list.innerHTML = `<p class="muted">No versions published yet.</p>`; return; }
  list.innerHTML = j.releases.map((r) => `<div class="gh-v${r.current ? " is-cur" : ""}">
      <div class="gh-vh"><div><b>${esc(r.version)}</b> <span class="muted small">${r.published ? esc(DTF_DEF_DATE.format(new Date(r.published))) : ""}</span>
        <div class="small">${esc(String(r.name || "").replace(/^HRM Viewer [\d.]+ — /, ""))}</div></div>
        <div>${r.current ? '<span class="gh-cur">You have this</span>' : `<button class="btn sm${r.newer ? " primary" : ""}" data-gh-pick="${esc(r.version)}" data-older="${r.newer ? "" : "1"}">${r.newer ? "Update to this" : "Go back to this"}</button>`}
        <button class="btn sm" data-gh-fold>Changes</button></div></div>
      <div class="gh-notes" hidden>${ghNotes(r.notes)}</div></div>`).join("");
  list.addEventListener("click", (e) => {
    const f = e.target.closest("[data-gh-fold]");
    if (f) { const n = f.closest(".gh-v").querySelector(".gh-notes"); n.hidden = !n.hidden; return; }
    const b = e.target.closest("[data-gh-pick]");
    if (!b) return;
    const v = b.getAttribute("data-gh-pick");
    if (b.dataset.older) {
      if (!b.classList.contains("confirm")) { b.classList.add("confirm"); b.textContent = `Go back to ${v}? Click again`; return; }
      // don't keep offering the newest version after choosing to go back from it
      const newest = j.releases[0] && j.releases[0].version;
      if (newest && newest !== v) ghSkip(newest);
    }
    ov.remove();
    githubInstall(v);
  });
}
async function githubInstall(version) {
  const target = version || (GH && GH.latest) || "the update";
  const ov = ghModal(`Installing ${esc(target)}`, `<div class="gh-work"><div class="progress"><div style="width:100%"></div></div><div class="muted">Downloading from GitHub…</div></div>`);
  const say = (m, err) => { $(".gh-work", ov).innerHTML = err ? `<div class="err">${esc(m)}</div><div style="text-align:right;margin-top:12px"><button class="btn" data-gh-close>Close</button></div>` : `<div class="progress"><div style="width:100%"></div></div><div class="muted">${esc(m)}</div>`; };
  try {
    const r = await fetch("/api/github/install", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(version ? { version } : {}) });
    const j = await r.json();
    if (!r.ok) return say(j.error || "The update couldn't be installed.", true);
    if (j.restarting) { say(`Installed ${j.version}. Restarting the viewer…`); waitForVersion(j.version, (m) => say(m)); }
    else say("Installed. Close HRM Viewer and open it again to finish.");
  } catch (e) { say("The update couldn't be installed: " + e.message, true); }
}
function githubNotesModal() {
  ghModal(`What's new in ${esc(GH.latest)}`, `<div class="gh-notes">${ghNotes(GH.notes)}</div>
    <div class="gh-acts"><a class="btn" href="${esc(GH.release_page || GH.page)}" target="_blank" rel="noopener">Open on GitHub</a><span></span><button class="btn" data-gh-close>Close</button> <button class="btn primary" data-gh-install>Install now</button></div>`)
    .addEventListener("click", (e) => { if (e.target.closest("[data-gh-install]")) e.currentTarget.remove(); });
}
document.addEventListener("change", async (e) => {
  const cb = e.target.closest("[data-gh-auto]");
  if (!cb) return;
  try {
    GH = await (await fetch("/api/github/auto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: cb.checked }) })).json();
  } catch (er) { cb.checked = !cb.checked; return; }
  githubBanner(); drawGithubBox();
});
document.addEventListener("click", async (e) => {
  const inst = e.target.closest("[data-gh-install]");
  if (inst) { e.preventDefault(); return githubInstall(inst.dataset.ver || ""); }
  if (e.target.closest("[data-gh-notes]")) { e.preventDefault(); return githubNotesModal(); }
  if (e.target.closest("[data-gh-hide]")) { GH_HIDE = true; return githubBanner(); }
  if (e.target.closest("[data-gh-versions]")) { e.preventDefault(); return githubVersions(); }
  if (e.target.closest("[data-gh-check]")) { $("#gh-box").innerHTML = '<span class="muted small">Checking…</span>'; await githubCheck(true); return drawGithubBox(); }
});
// check when the viewer opens, then every 6 hours while it's open
setTimeout(() => githubCheck(false), 2500);
setInterval(() => { if (!document.hidden) githubCheck(false); }, 6 * 3600 * 1000);

// the Quick Guide (PDF) in a large pop-up inside the viewer
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-guide]")) return;
  e.preventDefault();
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="modal guide-modal"><div class="ch-mhead"><h2>Quick Guide</h2><span style="display:inline-flex;gap:8px">
      <a class="btn" href="/quick-guide.pdf" download="HRM Viewer - Quick Guide.pdf">Download PDF</a><button class="btn" data-guide-close>Close</button></span></div>
    <iframe class="guide-frame" src="/quick-guide.pdf#view=FitH" title="Quick Guide"></iframe></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (ev) => { if (ev.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", (ev) => { if (ev.target === ov || ev.target.closest("[data-guide-close]")) close(); });
});

// ------------------------------------------------------------------ sort any table by clicking its heading
// (list pages with server-side sorting keep their own [data-sort] headings)
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
function sortKey(txt) {
  // (16.21.5) markers in front of a value don't count: † (died), ~ (about), and emoji icons
  const t = txt.replace(/\s+/g, " ").trim().replace(/^(?:[†‡~*]|\p{Extended_Pictographic}|\uFE0F|\s)+/u, "");
  if (!t || /^[—–-]$/.test(t) || t === "unraced" || t === "Unknown") return { k: null };
  let m = t.match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})(?: (\d{1,2}):(\d{2}))?/);
  if (m && m[2] in MON) return { k: Date.UTC(+m[3], MON[m[2]], +m[1], +(m[4] || 0), +(m[5] || 0)), num: true };
  m = t.match(/^(\d+):(\d{2}(?:\.\d+)?)$/);
  if (m) return { k: +m[1] * 60 + +m[2], num: true };
  m = t.replace(/,/g, "").match(/^([+\-−]?)\$?(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (m) {
    const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[3] || "").toUpperCase()] || 1;
    return { k: (m[1] === "-" || m[1] === "−" ? -1 : 1) * parseFloat(m[2]) * mult, num: true };
  }
  m = t.match(/(\d+(?:\.\d+)?)/);   // "died at 12", "W 80%"...
  return { k: t.toLowerCase(), n2: m ? parseFloat(m[1]) : null };
}
document.addEventListener("click", (e) => {
  const th = e.target.closest("table.data > thead th");
  if (!th || th.hasAttribute("data-sort") || e.target.closest("a, button, input, select, .cl-rs")) return;
  const table = th.closest("table");
  // group headings (spanning several columns) don't sort: only the column headings below them do
  if (table.classList.contains("nosort") || !clLabel(th) || th.colSpan > 1 || th.parentNode.classList.contains("grp-row")) return;
  // 16.9: a table the viewer lays out sorts by one column, or Shift-click to sort by more than one
  if (table.dataset.clk && th.dataset.cid && !clPaged(table)) {
    const id = th.dataset.cid, s = clSorts(clGet(table)), cur = s.find((x) => x.id === id);
    let next;
    if (e.shiftKey && s.length) next = cur ? s.map((x) => (x.id === id ? { id, dir: x.dir === "asc" ? "desc" : "asc" } : x)) : s.concat([{ id, dir: clDefaultDir(table, id) }]);
    else next = [{ id, dir: cur && s.length === 1 ? (cur.dir === "asc" ? "desc" : "asc") : clDefaultDir(table, id) }];
    clSet(table, { s: next });
    return;
  }
  const dir = clientSort(th);
  clRemember(table, { s: th.dataset.cid ? { id: th.dataset.cid, dir } : undefined });      // 16.8: the table opens sorted this way next time
});
// the way a column sorts first: numbers biggest first (times fastest first, dates newest first), words A to Z
function clDefaultDir(tbl, id) {
  const i = clIds(tbl).indexOf(id), rows = [...tbl.tBodies[0].rows].filter((r) => !clIsFold(r) && !r.classList.contains("cl-gen")).slice(0, 80);
  const info = clColValues(tbl, i, rows);
  return !info.numeric ? "asc" : info.isTime ? "asc" : "desc";
}
// sort a table's rows by one column in the browser; dir "asc"/"desc", or leave it out to flip (numbers start biggest first)
function clientSort(th, force) {
  const table = th.closest("table");
  const col = [...th.parentNode.children].indexOf(th), tbody = table.tBodies[0];
  if (!tbody) return;
  // keep fold-out rows (form panels, record history) with the row above them
  const groups = [];
  for (const tr of [...tbody.rows]) {
    const first = tr.cells[0];
    if (groups.length && (tr.cells.length === 1 && first && first.colSpan > 1)) groups[groups.length - 1].push(tr);
    else groups.push([tr]);
  }
  const cellKey = (td) => (!td ? sortKey("") : td.dataset.sv !== undefined ? (td.dataset.sv === "" ? { k: null } : { k: +td.dataset.sv, num: true }) : sortKey(td.textContent || ""));
  const keyed = groups.map((g, i) => ({ g, i, key: cellKey(g[0].cells[col]) }));
  const nonEmpty = keyed.filter((x) => x.key.k !== null), numeric = nonEmpty.length && nonEmpty.filter((x) => x.key.num).length >= nonEmpty.length * 0.6;
  const prev = th.dataset.cdir;
  const dir = force || (prev ? (prev === "asc" ? "desc" : "asc") : numeric ? "desc" : "asc");
  [...th.parentNode.children].forEach((x) => { delete x.dataset.cdir; const a = x.querySelector(".sarr"); if (a) a.remove(); });
  [...th.parentNode.children].forEach((x) => x.removeAttribute("aria-sort"));
  th.dataset.cdir = dir;
  th.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending");
  th.insertAdjacentHTML("beforeend", `<span class="sarr"> ${dir === "asc" ? "▲" : "▼"}</span>`);
  const val = (x) => (numeric ? (x.key.num ? x.key.k : x.key.n2 !== null && x.key.n2 !== undefined ? x.key.n2 : null) : x.key.k === null ? null : String(x.key.k));
  keyed.sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null && vb === null) return a.i - b.i;
    if (va === null) return 1;
    if (vb === null) return -1;
    const c = numeric ? va - vb : NUM_COLLATOR.compare(va, vb);
    return (dir === "asc" ? c : -c) || a.i - b.i;
  });
  const frag = document.createDocumentFragment();
  for (const x of keyed) for (const tr of x.g) frag.appendChild(tr);
  tbody.appendChild(frag);
  // "show latest" lists: the first few rows stay visible after sorting
  const box = table.closest(".expand");
  if (box) { const shown = [...tbody.rows].filter((r) => !r.classList.contains("more-row")).length; [...tbody.rows].forEach((r, i) => r.classList.toggle("more-row", i >= shown)); }
  const moreRuns = [...tbody.rows].filter((r) => r.classList.contains("more-run"));
  if (moreRuns.length && table.closest(".rpanel") && table.closest(".rpanel").querySelector("[data-morerun]")) {
    [...tbody.rows].forEach((r, i) => { r.classList.toggle("more-run", i >= 6); r.hidden = i >= 6; });
  }
  return dir;
}

// a table or list that shows the latest few and expands to show the rest
function expandable(inner, total, shown) {
  if (total <= shown) return inner;
  return `<div class="expand collapsed">${inner}<div class="rp-more"><button class="btn" data-expand data-total="${total}">Show all ${fNum(total)}</button></div></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-expand]");
  if (!b) return;
  const box = b.closest(".expand"), open = box.classList.toggle("collapsed") === false;
  b.textContent = open ? "Show latest only" : `Show all ${fNum(+b.dataset.total)}`;
});

// ------------------------------------------------------------------ list pages (shared)
async function listPage(cfg, route) {
  const q = route.q;
  const data = cfg.data || await api(cfg.endpoint + "?" + new URLSearchParams(withSize(q)));
  const sort = q.sort || cfg.defaultSort, dir = q.dir || (cfg.ascDefault && cfg.ascDefault.includes(sort) ? "asc" : "desc");
  const expUrl = cfg.exportName ? `/api/export/${cfg.exportName}` : ["horses", "races", "stables", "people", "courses", "meetings"].includes(cfg.endpoint) ? `/api/export/list/${cfg.endpoint}` : null;
  const exp = expUrl ? `<a class="btn btn-csv" href="${expUrl}?${new URLSearchParams(q)}" download data-tip="Download every matching row (all pages, with your filters and sort) as a spreadsheet (CSV) file">${ICON_DL}Export CSV</a>` : "";
  const count = `${fNum(data.total)} ${data.total === 1 ? singular(cfg.noun) : cfg.noun}`;
  const headBtns = cfg.headBtns ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${cfg.headBtns}${exp}</div>` : exp;
  return (cfg.noHead ? (cfg.head || "") : `<div class="page-head"><div><h1>${cfg.title}</h1><div class="sub">${count}</div></div>${headBtns}</div>${savedViewsBar()}`) + `
    <section class="panel">${cfg.noHead ? `<div class="panel-head"><h2>${cfg.title}</h2><span class="note">${count}</span>${exp ? `<span style="margin-left:auto">${exp}</span>` : ""}</div>` : ""}<div class="filters">${cfg.filters(q, data)}</div>${cfg.intro ? `<div class="note-line">${cfg.intro}</div>` : ""}
    ${table(cfg.rankCol ? [rankCol(sort)].concat(cfg.cols) : cfg.cols, cfg.rankCol ? numberRows(data) : data.rows, { sort, dir, rowClass: cfg.rowClass, wide: cfg.wide, ascCols: cfg.ascDefault, empty: "No matches. Try a different search or filter.", ...(cfg.rankCol ? { tcls: "ranked" } : {}), hideCols: cfg.hideCols, ...(cfg.tableOpts || {}) })}
    ${pager(data)}</section>`;
}
// a "#" column (16.7.11): each row's rank in the sorted column. The server works it out (_rank) over everything the filters
// keep, so the best is #1 whichever way it's sorted and on any page, and equal figures share a rank. Without one from the
// server it's the row's place in the list. A row with nothing in the sorted column gets no number.
const numberRows = (data) => (data.rows || []).map((r, i) => ({ ...r, _n: "_rank" in r ? r._rank : ((data.page || 1) - 1) * (data.page_size || 0) + i + 1 }));
const rankCol = (sort) => ({ h: `<span data-tip="Rank in the column you've sorted by: the best is #1, and equal figures share a rank. Click any column heading to rank by it.">#</span>`, cls: "num muted rank-col",
  f: (r) => (r._n === null || r._n === undefined || (sort in r && (r[sort] === null || r[sort] === undefined)) ? "" : fNum(r._n)) });
// the Role and Sires & mares filters on the horse lists (16.7.14): worked out from the save (see horse_role_where in app.py)
const roleFilters = (q) => select("role", q, [["", "Any role"], ["racing", "Racing"], ["breeding", "Breeding"], ["retired", "Retired"], ["unraced", "Not raced yet"]],
  "Racing: ran in the last 12 months · Breeding: at stud, leased, in foal or had a foal in the last two years · Retired: neither · Not raced yet: no starts, under 5. Horses you've pinned to a list in the game go there.") +
  select("parent", q, [["", "Sires & mares"], ["sires", "Sires"], ["dams", "Mares (broodmares)"]], "Sires: stallions that have sired foals or stand at stud · Mares: mares that have had foals or are in foal");
// "1 stable", "1 person": the singular of the nouns the lists use
const singular = (noun) => ({ people: "person", races: "race", horses: "horse", stables: "stable", meetings: "meeting", courses: "course", sires: "sire", dams: "dam",
  "broodmare sires": "broodmare sire", results: "result" }[noun] || noun.replace(/s$/, ""));
function searchBox(q, placeholder, name = "q") {
  return `<input type="search" data-q="${name}" value="${esc(q[name] || "")}" placeholder="${placeholder}" aria-label="${placeholder}">`;
}
function select(name, q, options, label) {
  return `<select data-q="${name}" title="${label || ""}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(q[name] || "") === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
}
function seg(name, q, options, def) {
  const cur = q[name] || def;
  return `<div class="seg" data-def="${esc(def || "")}">${options.map(([v, t]) => `<button data-seg="${name}" data-v="${v}" class="${cur === v ? "on" : ""}">${t}</button>`).join("")}</div>`;
}
// ---- the standard filter bar. Every table's filters are built from these, in this order:
// what the table lists (viewSeg) · search (searchBox) · status (statusSeg) · dropdowns (select) · ranges (rangeBox),
// and a "Clear filters" button appears at the end whenever a filter is set (see markFilterBars).
// Wording: status is always Alive · Deceased · All (horses, people) or Active · Closed · All (stables), narrowest first;
// a dropdown with no filter says "Any …" ("All years" for years); search boxes say "Search …".
const STATUS_OPTS = {
  horse: [["alive", "Alive"], ["dead", "Deceased"], ["all", "All"]],
  person: [["alive", "Alive"], ["dead", "Deceased"], ["all", "All"]],
  stable: [["active", "Active"], ["closed", "Closed"], ["all", "All"]],
};
const statusSeg = (kind, q, def, name = "status") => seg(name, q, STATUS_OPTS[kind], def);
// a switch between what the table lists (Sires · Dams, Jockeys · Trainers, Expenses · Income): not a filter, so Clear leaves it
const viewSeg = (name, q, options, def) => seg(name, q, options, def).replace('<div class="seg"', '<div class="seg seg-view" data-view="1"');
const rangeBox = (label, from, to) => `<span class="frange"><span class="frange-l">${label}</span>${from}<span class="frange-to">to</span>${to}</span>`;
const yearOptions = (years, allValue = "") => [[allValue, "All years"]].concat((years || []).map((y) => [String(y), String(y)]));
let LAST_FOCUS = null;
function afterRender(route) {
  // (16.17.2) a slider that remembers where it was (the stable's horses): back on the same horse after a filter change
  document.querySelectorAll(".gz-car[data-start]").forEach((car) => {
    const tr = car.querySelector(".gz-car-track");
    if (tr && +car.dataset.start > 0) tr.scrollLeft = +car.dataset.start * tr.clientWidth;
  });
  const update = (changes) => {
    const q = { ...route.q, ...changes };
    if (!("page" in changes)) delete q.page;
    APP.dataset.keep = "1";
    APP.classList.add("busy");      // 16.9.6: the table dims at once while the new sort, filter or page loads
    const before = location.hash;
    go(route.parts, q);
    if (location.hash === before) { APP.classList.remove("busy"); delete APP.dataset.keep; }     // nothing changed: no reload
  };
  $$("[data-q]", APP).forEach((el) => {
    if (el.type === "search") {
      el.addEventListener("input", debounce(() => { LAST_FOCUS = el.dataset.q; update({ [el.dataset.q]: el.value.trim() }); }, 250));
    } else el.addEventListener("change", () => {
      if (el.hasAttribute("data-size-pref")) { try { localStorage.setItem("hrm.pageSize", el.value); } catch (e) { /* this page only */ } }
      update({ [el.dataset.q]: el.value });
    });
  });
  $$("[data-seg]", APP).forEach((b) => b.addEventListener("click", () => update({ [b.dataset.seg]: b.dataset.v })));
  $$("th[data-sort]", APP).forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.sort, cur = route.q.sort;
    const curDir = route.q.dir || (th.dataset.asc ? "asc" : "desc");
    const dir = cur === k ? (curDir === "asc" ? "desc" : "asc") : (th.dataset.asc ? "asc" : "desc");
    update({ sort: k, dir });
  }));
  $$("[data-page]", APP).forEach((b) => b.addEventListener("click", () => { update({ page: b.dataset.page }); window.scrollTo(0, 0); }));
  // "Clear filters" on every filter bar where a filter is set: puts that bar's filters back to their defaults
  // (the switch for what the table lists, like Sires · Dams, stays as it is)
  $$(".filters", APP).forEach((bar) => {
    const set = new Map();
    $$("[data-q]", bar).forEach((el) => {
      const k = el.dataset.q, v = route.q[k];
      const def = el.tagName === "SELECT" && el.options.length ? el.options[0].value : "";
      if (v !== undefined && v !== "" && v !== def) set.set(k, "");
    });
    $$(".seg:not([data-view])", bar).forEach((g) => {
      const b = g.querySelector("[data-seg]");
      if (!b) return;
      const k = b.dataset.seg, v = route.q[k];
      if (v !== undefined && v !== "" && v !== (g.dataset.def || "")) set.set(k, "");
    });
    if (!set.size) return;
    const btn = document.createElement("button");
    btn.className = "btn fb-clear";
    btn.type = "button";
    btn.textContent = "Clear filters";
    btn.title = "Put the filters back to how they start";
    btn.addEventListener("click", () => { const q = { ...route.q }; for (const k of set.keys()) delete q[k]; delete q.page; delete q.alive; APP.dataset.keep = "1"; go(route.parts, q); });
    bar.appendChild(btn);
  });
  if (LAST_FOCUS) {
    const el = $(`[data-q="${LAST_FOCUS}"]`, APP);
    if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* ignore */ } }
    LAST_FOCUS = null;
  }
}

const removedNote = (d) => (d && d.removed ? `<div class="warn-line">The game has since removed this record. It's kept from an earlier load (last seen in the save dated ${fDate(d.removed.last_seen)}).</div>` : "");
const removedBadge = (d) => (d && d.removed ? ' <span class="badge">Removed from game</span>' : "");
// ------------------------------------------------------------------ home
function welcome() {
  APP.innerHTML = `<div class="welcome"><h1>Welcome to the HRM Viewer</h1>
    <p>${STATUS && STATUS.db && STATUS.db_count > 1 ? `The database <b>${esc(STATUS.db.name)}</b> is empty.` : "No database is stored yet."} Load your Horse Racing Manager <code>database.db</code> to browse every horse, race, stable and person in your save.</p>
    <p><button class="btn primary" onclick="openLoad()">Load database</button>${STATUS && STATUS.db_count > 1 ? ` <a class="btn" href="#/databases">Open another database</a>` : ""}</p></div>`;
}

// home page horse tables: each one switches between all horses, those alive and those that have died
const HOME_HZ = {};
const HZ_LABELS = [["alive", "Alive"], ["dead", "Deceased"], ["all", "All"]];
const hzPick = (key, def) => { try { return localStorage.getItem("hrm.hz." + key) || def; } catch (e) { return def; } };
function hzPanel(key, title, cols, lists, opts = {}) {
  lists = lists && !Array.isArray(lists) ? lists : { all: lists || [], alive: lists || [], dead: [] };
  const cur = hzPick(key, opts.def || "all");
  HOME_HZ[key] = { cols, lists, opts };
  const seg = `<div class="seg hz-seg" role="group" aria-label="Which horses">${HZ_LABELS.map(([v, t]) =>
    `<button data-hz="${key}" data-v="${v}" class="${cur === v ? "on" : ""}">${t}</button>`).join("")}</div>`;
  return `<section class="panel ${opts.cls || ""}" data-hz-panel="${key}"><div class="panel-head"><h2>${title}</h2><span class="note hz-note">${seg}${opts.link ? `<span>${opts.link}</span>` : ""}</span></div>
    <div class="hz-body">${hzTable(key, cur)}</div></section>`;
}
function hzTable(key, which) {
  const { cols, lists, opts } = HOME_HZ[key];
  const list = (lists[which] || []).map((r, i) => ({ ...r, _i: i + 1 }));
  const empty = { all: "No horses.", alive: "No horses alive.", dead: "No horses have died." }[which];
  return table(cols, list, { empty, rowClass: opts.rowClass });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-hz]");
  if (!b || !HOME_HZ[b.dataset.hz]) return;
  const key = b.dataset.hz, v = b.dataset.v;
  try { localStorage.setItem("hrm.hz." + key, v); } catch (er) { /* this visit only */ }
  const p = b.closest("[data-hz-panel]");
  p.querySelectorAll("[data-hz]").forEach((x) => x.classList.toggle("on", x === b));
  // the CSV button belongs to the old table: take it away so a fresh one is made for the new table
  p.querySelectorAll(":scope > .panel-head .tbl-tools, :scope > .panel-head .btn-csv").forEach((x) => x.remove());
  p.querySelector(".hz-body").innerHTML = hzTable(key, v);
});

async function homePage() {
  const [d, alerts] = await Promise.all([api("home"), api("alerts").catch(() => null)]);
  const m = STATUS.meta || {};
  const me = d.me, st = STATUS.player_stable;
  let html = updateBanner() + `<div class="page-head"><div><div class="crumb">Game date ${fDate(m.game_date)}</div>
    <h1>${me ? esc(me.name) : "Your save"}</h1>
    <div class="sub">${me ? `${L.person(me.id, "Your profile")}` : ""}${st ? ` · ${L.stable(st.id, st.name)}` : ""}${me ? ` · <a href="#/person/${me.id}/season">Your season</a>` : ""}</div></div></div>`;
  html += alertsPanel(alerts);
  if (me) {
    html += tiles([
      ["Rides", fNum(me.jockey_starts)],
      ["Wins", fNum(me.jockey_wins), `Strike rate ${pct(me.jockey_wins, me.jockey_starts)}`],
      ["Jockey prize money", fMoneyShort(me.jockey_winnings)],
      ["Reputation", fNum(me.reputation, 1)],
      d.my_horses ? ["Horses in your stable", fNum((d.my_horses.alive || []).length)] : null,
    ]);
  }
  const rideCols = [
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
    { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name, "Unnamed race")} ${grade(r.race_type)}` },
    { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
    { h: "Course", f: (r) => L.course(r.course_id, r.course) },
    { h: "Pos", f: (r) => pos(r.rank, r.runners) },
    { h: "Prize", cls: "num", f: (r) => fMoney(r.prize) },
  ];
  if (me) {
    html += `<div class="grid cols-2">` + panel("Your recent rides", table(rideCols, d.my_rides, { rowClass: (r) => (r.rank === 1 ? "win" : ""), empty: "No rides yet." }), `<a href="#/person/${me.id}">All rides</a>`);
    html += panel("Your upcoming rides", table([
      { h: "Date", cls: "nowrap", f: (r) => fDateTime(r.race_time) },
      { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
      { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
      { h: "Course", f: (r) => L.course(r.course_id, r.course) },
    ], d.my_upcoming, { empty: "No upcoming rides booked." })) + `</div><div style="height:16px"></div>`;
  }
  html += `<div class="grid cols-2">`;
  if (d.my_horses && st) {
    html += hzPanel("mine", `${esc(st.name)} horses`, [
      { h: "Horse", f: (r) => `${L.horse(r.id, r.name)}${isNum(r.died) ? ' <span class="badge dead">Dead</span>' : ""}` },
      { h: "Age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) },
      { h: "Sex", f: (r) => esc(r.gender) },
      { h: "Rating", cls: "num", f: (r) => fNum(r.rating) },
      { h: "Form", f: (r) => esc(r.form || "") },
      { h: "Earnings", cls: "num", f: (r) => fMoney(r.earnings) },
    ], d.my_horses, { def: "alive", cls: "span-2" });
  }
  html += panel("Latest Group 1 & 2 results", table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.race_time) },
    { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
    { h: "Course", f: (r) => L.course(r.course_id, r.course) },
    { h: "Winner", f: (r) => L.horse(r.winner_id, r.winner_name) },
  ], d.recent_big), `<a href="#/races?type=G1">All G1s</a>`);
  html += panel("Upcoming Group 1s", table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.race_time) },
    { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
    { h: "Course", f: (r) => L.course(r.course_id, r.course) },
    { h: "Purse", cls: "num", f: (r) => fMoneyShort(r.purse) },
    { h: "Entries", cls: "num", f: (r) => fNum(r.entries) },
  ], d.upcoming_big), `<a href="#/races?when=upcoming&type=G1">More</a>`);
  html += hzPanel("top", "Top earners", [
    { h: "Horse", f: (r) => `${L.horse(r.id, r.name)}${isNum(r.died) ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) },
    { h: "Sex", f: (r) => esc(r.gender) },
    { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable_name) },
    { h: "Earnings", cls: "num", f: (r) => fMoneyShort(r.earnings) },
  ], d.top_horses, { def: "alive", cls: "span-2", link: `<a href="#/horse-table">Horse table</a>` });
  html += `</div>`;
  // leader boards for the whole save
  const ld = d.leaders || {};
  const num = (list) => list.map((r, i) => ({ ...r, _i: i + 1 }));
  const nCol = { h: "#", cls: "num muted", f: (r) => r._i };
  const hName = { h: "Horse", f: (r) => `${L.horse(r.id, r.name)}${isNum(r.died) ? ' <span class="badge dead">Dead</span>' : ""}` };
  const hStable = { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) };
  const board = (title, cols, list, link) => panel(title, table([nCol].concat(cols), num(list || []), { empty: "Nothing yet." }), link || "");
  const hboard = (key, title, cols, lists, link, def) => hzPanel(key, title, [nCol].concat(cols), lists, { link, def });
  html += `<div class="panel-head" style="margin-top:20px"><h2>Leaders across the whole save</h2><span class="note">Every horse, person and stable in this database</span></div>`;
  html += `<div class="grid cols-2 leaders">`;
  html += hboard("rated", "Highest rated horses", [hName, { h: "Age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) }, hStable,
    { h: "Rating", cls: "num", f: (r) => `<b>${fNum(r.rating)}</b>` }, { h: "Peak", cls: "num", f: (r) => fNum(r.peak) }], ld.rated, `<a href="#/horse-table?sort=rating">Horse table</a>`, "alive");
  html += hboard("wins", "Most wins (horses)", [hName, hStable, { h: "Starts", cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => `<b>${fNum(r.wins)}</b>` }, { h: "Strike", cls: "num", f: (r) => pct(r.wins, r.starts) }], ld.wins, `<a href="#/horse-table?sort=wins&status=all">More</a>`);
  html += board("Most jockey wins", [{ h: "Jockey", f: (r) => L.person(r.id, r.name) }, { h: "Rides", cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => `<b>${fNum(r.wins)}</b>` }, { h: "Strike", cls: "num", f: (r) => pct(r.wins, r.starts) },
    { h: "Prize money", cls: "num", f: (r) => fMoneyShort(r.prize) }], ld.jockeys, `<a href="#/people?role=Jockey&sort=jockey_wins">Top jockeys</a>`);
  html += board("Most trainer wins", [{ h: "Trainer", f: (r) => L.person(r.id, r.name) }, { h: "Starts", cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => `<b>${fNum(r.wins)}</b>` }, { h: "Strike", cls: "num", f: (r) => pct(r.wins, r.starts) },
    { h: "Prize money", cls: "num", f: (r) => fMoneyShort(r.prize) }], ld.trainers);
  html += hboard("earners", "Top earners of all time", [hName, hStable, { h: "Record", cls: "num", f: (r) => `${fNum(r.starts)}: ${fNum(r.wins)} wins` },
    { h: "Earnings", cls: "num", f: (r) => `<b>${fMoneyShort(r.earnings)}</b>` }], ld.earners, `<a href="#/horse-table?sort=earnings&status=all">More</a>`);
  html += hboard("g1", "Most Group 1 wins", [hName, hStable, { h: "G1 wins", cls: "num", f: (r) => `<b>${fNum(r.g1)}</b>` },
    { h: "Earnings", cls: "num", f: (r) => fMoneyShort(r.earnings) }], ld.g1, `<a href="#/horse-table?sort=g1&status=all">More</a>`);
  html += board("Most successful stables", [{ h: "Stable", f: (r) => L.stable(r.id, r.name) }, { h: "Starts", cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => `<b>${fNum(r.wins)}</b>` }, { h: "G1", cls: "num", f: (r) => fNum(r.g1) },
    { h: "Prize money", cls: "num", f: (r) => fMoneyShort(r.prize) }], ld.stables, `<a href="#/stable-table">Stable table</a>`);
  html += hboard("sires", "Leading sires (progeny earnings)", [{ h: "Sire", f: (r) => `${L.horse(r.id, r.name)}${isNum(r.died) ? ' <span class="badge dead">Dead</span>' : ""} <a class="small" href="#/pedigree/${r.id}">tree</a>` },
    { h: "Foals", cls: "num", f: (r) => fNum(r.foals) }, { h: "Winners", cls: "num", f: (r) => fNum(r.winners) },
    { h: "Progeny earnings", cls: "num", f: (r) => `<b>${fMoneyShort(r.earnings)}</b>` }], ld.sires, `<a href="#/pedigrees">Top sires</a>`);
  html += `</div>`;
  const counts = m.counts || {};
  const totalRows = Object.values(counts).reduce((a, b) => a + (b || 0), 0);
  const rem = m.removed || {};
  const remText = [["horses", "horse", "horses"], ["persons", "person", "people"], ["stables", "stable", "stables"], ["racecourses", "racecourse", "racecourses"]]
    .filter(([k]) => rem[k]).map(([k, one, many]) => `${fNum(rem[k])} ${rem[k] === 1 ? one : many}`).join(", ");
  const hist = (m.history || []).slice().reverse();
  const modeLabel = { fresh: "Fresh start", merge_new: "Updated (newer save)", merge_old: "Added missing records (older save)" };
  html += `<section class="panel" style="margin-top:16px"><div class="panel-head"><h2>Stored database</h2></div><div class="grid cols-2"><div>${kv([
    ["Save", esc(m.player_name || "—")],
    ["Last loaded from", esc(m.source_path || m.source || "—")],
    ["Last loaded on", m.loaded_at ? DTF_NZ_STD.format(new Date(m.loaded_at * 1000)) : "—"],
    ["Size", isNum(m.file_size) ? (m.file_size / 1048576).toFixed(0) + " MB" : "—"],
    ["Contents", `${fNum(Object.keys(counts).length)} tables, ${fNum(totalRows)} rows · <a href="#/tables">browse all tables</a>`],
    remText ? ["Kept after the game removed them", remText] : null,
  ])}</div><div>${hist.length ? table([
    { h: "Loaded on", cls: "nowrap", f: (r) => DTF_NZ_DT.format(new Date(r.loaded_at * 1000)) },
    { h: "Game date of file", cls: "nowrap", f: (r) => fDate(r.file_game_date) },
    { h: "How", f: (r) => esc(modeLabel[r.mode] || r.mode) },
    { h: "Older records kept", cls: "num", f: (r) => (r.mode === "fresh" ? "—" : fNum(r.kept)) },
  ], hist.slice(0, 10)) : '<div class="empty">Load history starts with your next load.</div>'}</div></div></section>`;
  return html;
}

// ------------------------------------------------------------------ horses
// ------------------------------------------------------------------ your own notes and tags on horses (15.7)
// Kept with each database by the viewer (not in the game), so they survive loading a newer save into it.
let NOTES = { tags: [], items: {} };
async function loadNotes() {
  try { const d = await api("notes", { noAbort: true }); NOTES = { tags: d.tags || [], items: d.items || {} }; } catch (e) { NOTES = { tags: [], items: {} }; }
  return NOTES;
}
const noteOf = (id) => NOTES.items["horse:" + id] || null;
const tagById = (t) => NOTES.tags.find((x) => x.id === t);
const TAG_COLOURS = [["blue", "Blue"], ["rose", "Pink"], ["amber", "Amber"], ["green", "Green"], ["purple", "Purple"], ["teal", "Teal"], ["red", "Red"], ["orange", "Orange"], ["navy", "Navy"], ["grey", "Grey"]];
const TAG_ICONS = {
  globe: '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c2.2 2.2 2.2 8.8 0 11M8 2.5c-2.2 2.2-2.2 8.8 0 11"/>',
  users: '<circle cx="6" cy="5.5" r="2.2"/><path d="M2 13a4 4 0 0 1 8 0"/><circle cx="11.2" cy="6" r="1.8"/><path d="M10.6 9.4A3.6 3.6 0 0 1 14 13"/>',
  bag: '<path d="M3 5.5h10l-.8 8H3.8z"/><path d="M5.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5"/>',
  tag: '<path d="M2.5 2.5h5l6 6-5 5-6-6z"/><circle cx="5.3" cy="5.3" r=".9"/>',
  note: '<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M9.5 2.5v3h3M5.5 8.5h5M5.5 11h3.5"/>',
  trophy: '<path d="M5 2.5h6v3.5a3 3 0 0 1-6 0z"/><path d="M5 3.5H2.8a2.2 2.2 0 0 0 2.4 2.9M11 3.5h2.2a2.2 2.2 0 0 1-2.4 2.9M8 9v2.5M5.5 13.5h5l-.6-2h-3.8z"/>',
  heart: '<path d="M8 13.2S2.5 10 2.5 6.2A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.2C13.5 10 8 13.2 8 13.2z"/>',
  bus: '<rect x="2.5" y="3" width="11" height="8.5" rx="1.5"/><path d="M2.5 7.5h11M5 11.5v1.5M11 11.5v1.5"/><circle cx="5" cy="9.5" r=".5"/><circle cx="11" cy="9.5" r=".5"/>',
  badge: '<circle cx="8" cy="6" r="3.5"/><path d="M5.8 8.8 5 14l3-1.5 3 1.5-.8-5.2"/>',
  mail: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="m2.5 4.5 5.5 4 5.5-4"/>',
  flag: '<path d="M3.5 14V2.5"/><path d="M3.5 3h8l-1.6 2.5L11.5 8h-8"/>',
  home: '<path d="M2.5 7.5 8 3l5.5 4.5"/><path d="M4 6.5v7h8v-7"/><path d="M6.8 13.5v-3.5h2.4v3.5"/>',
};
const tagIc = (k) => `<svg class="fic" viewBox="0 0 16 16" aria-hidden="true">${TAG_ICONS[k] || TAG_ICONS.tag}</svg>`;
// a tag's colour is one of the viewer's own (16.9.5: anything else in a notes file shows grey)
const tagCol = (t) => (TAG_COLOURS.some(([c]) => c === t.color) ? t.color : "grey");
const tagChip = (t) => `<span class="tg ${tagCol(t)}">${tagIc(t.icon || "tag")}${esc(t.name)}</span>`;
// a horse's tags (and a note icon you can point at) for lists and its page heading
function horseTagsHtml(id, withNote = true, auto = null) {
  const it = noteOf(id), extra = autoTagsInner(auto);
  if (!it) return extra ? `<span class="tgs">${extra}</span>` : "";
  const chips = (it.tags || []).map(tagById).filter(Boolean).map(tagChip).join("");
  const ln = latestNote(it), nn = (it.log || []).length, txt = ln ? ln.text + (nn > 1 ? `\n(+${nn - 1} more note${nn > 2 ? "s" : ""})` : "") : "";
  const note = withNote && txt ? `<a class="tg-note" href="#/horse/${id}/fans" data-tip="${esc(txt.slice(0, 240))}${txt.length > 240 ? "…" : ""}" aria-label="Your note">${tagIc("note")}</a>` : "";
  return chips || note || extra ? `<span class="tgs">${chips}${note}${extra}</span>` : "";
}
async function notesPost(path, body) {
  const r = await fetch("/api/notes/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let j = {};
  try { j = await r.json(); } catch (e) { /* below */ }
  if (!r.ok) throw new Error(j.error || "Couldn't save it.");
  apiCacheClear();
  return j;
}
async function saveHorseNote(id, patch) {
  const j = await notesPost("item", { kind: "horse", id, ...patch });
  if (j.item) NOTES.items[j.key] = j.item; else delete NOTES.items["horse:" + id];
  return j;
}
async function saveTagList(tags) {
  const j = await notesPost("tags", { tags });
  await loadNotes();
  return j;
}
const tagFilterOpts = () => [["", "Any tags"], ["_any", "Tagged by you"], ["_notes", "With your notes"]].concat(NOTES.tags.map((t) => [t.id, t.name]), AUTO_TAG_OPTS);
// automatic tags, from what the save itself records about a horse's fans and sponsor
const AUTO_TAG_OPTS = [["auto:sponsored", "Auto: Sponsored now"], ["auto:website", "Auto: Fan website (top 100)"], ["auto:club", "Auto: Supporters' club (top 50)"],
  ["auto:trips", "Auto: Fan club trips (top 20)"], ["auto:superfans", "Auto: Superfans (top 10)"], ["auto:merch", "Auto: Merchandise deal"]];
const FAN_STEPS = [[1, "No. 1 by fans", "trophy", "superfans"], [10, "Superfans", "heart", "superfans"], [20, "Fan club trips", "bus", "trips"], [50, "Supporters' club", "users", "club"], [100, "Fan website", "globe", "website"]];
const fanStep = (band) => (band > 0 ? FAN_STEPS.find(([b]) => band <= b) || null : null);
// a step it reached but isn't at any more: its rank now (living horses), or why it has none
const fanWas = (top, rank, died) => (died ? "died" : !isNum(rank) ? "now unranked" : rank > top ? "now #" + fNum(rank) : "");
function fShortN(n) {
  if (!isNum(n)) return "—";
  const a = Math.abs(n);
  return a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M" : a >= 1e4 ? Math.round(n / 1e3) + "k" : fNum(n, 0);
}
// the automatic chips (outlined, so they read differently from your own tags)
function autoTagsInner(a) {
  if (!a) return "";
  const st = fanStep(a.band), out = [];
  if (st) {
    const was = fanWas(st[0], a.rank, a.died);
    const tip = `Best fan ranking reached: top ${st[0]} in the world · ${was ? (a.died ? "it has since died" : `not any more: ${isNum(a.rank) ? "#" + fNum(a.rank) + " now" : "no longer ranked"}`) : `still there: #${fNum(a.rank)} now`} · ${fShortN(a.fans)} fans`;
    out.push(`<span class="tg auto fan${was ? " was" : ""}" data-tip="${tip}">${tagIc(st[2])}${esc(st[1])}${was ? `<span class="tg-was">· ${was}</span>` : ""}</span>`);
  }
  if (a.sponsor) out.push(`<span class="tg auto spon" data-tip="Sponsored by ${esc(a.sponsor)}${isNum(a.pay) ? " · " + fMoneyShort(a.pay) + " a month" : ""}">${tagIc("badge")}Sponsored</span>`);
  if (a.merch) out.push(`<span class="tg auto merch" data-tip="Offered a merchandise deal (from your inbox)">${tagIc("bag")}Merch</span>`);
  return out.join("");
}
// colour swatches for a new tag
let NT_COLOUR = "";
const nextColour = () => { const used = NOTES.tags.map((t) => t.color); return (TAG_COLOURS.find(([c]) => !used.includes(c)) || TAG_COLOURS[NOTES.tags.length % TAG_COLOURS.length])[0]; };
function tagColourPick(kind, cur) {
  const c0 = cur || nextColour();
  return `<span class="nt-cols tc-pick" role="radiogroup" aria-label="Colour for the new tag">${TAG_COLOURS.map(([c, n]) =>
    `<button type="button" class="nt-c ${c}${c === c0 ? " on" : ""}" data-tc="${kind}" data-c="${c}" role="radio" aria-checked="${c === c0}" aria-label="${n}" title="${n}"></button>`).join("")}</span>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tc]");
  if (!b) return;
  e.preventDefault();
  $$(".nt-c", b.parentNode).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
  NT_COLOUR = b.dataset.c;
});
const pickedColour = (root) => { const on = root && $(".tc-pick .nt-c.on", root); return on ? on.dataset.c : nextColour(); };
// ------------------------------------------------------------------ a horse's tags and notes log (right-hand side of its Fans, sponsors & notes tab)
const noteLog = (it) => ((it && it.log) || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
const latestNote = (it) => noteLog(it)[0] || null;
const fWhen = (t) => (isNum(t) ? DTF_NZ_DT12.format(new Date(t * 1000)) : "");
function horseTagsPanel(id) {
  const it = noteOf(id) || {}, on = new Set(it.tags || []);
  const chips = NOTES.tags.map((t) => `<button class="tg-tog ${tagCol(t)}${on.has(t.id) ? " on" : ""}" data-hn-tag="${esc(t.id)}" aria-pressed="${on.has(t.id)}">${tagIc(t.icon || "tag")}${esc(t.name)}</button>`).join("");
  return `<section class="panel hn-panel" data-hn="${id}"><div class="panel-head"><h2>Your tags</h2><span class="note"><a href="#/tags">Create or edit tags in Settings</a></span></div>
    <div class="hn-tags">${chips || '<span class="muted small">No tags yet. Create them in <a href="#/tags">Settings → Tags</a>.</span>'}</div>
    <div class="small muted hn-state" style="margin-top:8px">Click a tag to put it on this horse or take it off.</div></section>`;
}
function noteEntry(n) {
  return `<li class="hl-item" data-nid="${esc(n.id)}"><div class="hl-meta"><span>${fWhen(n.at)}</span>${isNum(n.gd) ? `<span class="hl-gd">Game date ${fDate(n.gd)}</span>` : ""}${n.edited ? `<span class="hl-ed" data-tip="Edited ${fWhen(n.edited)}">edited</span>` : ""}
    <span class="hl-acts"><button class="lnk" data-hl-edit>Edit</button><button class="lnk danger-t" data-hl-del>Delete</button></span></div>
    <div class="hl-text">${esc(n.text)}</div></li>`;
}
function horseNotesPanel(id) {
  const log = noteLog(noteOf(id));
  return `<section class="panel hlog-panel" data-hl="${id}"><div class="panel-head"><h2>Your notes <span class="muted small" id="hl-n">${log.length ? fNum(log.length) : ""}</span></h2><span class="note">Only you see these · <a href="#/notes">All notes</a></span></div>
    <textarea class="hl-new" rows="3" maxlength="20000" placeholder="Write a note and press Enter to save it (Shift+Enter for a new line)" aria-label="New note"></textarea>
    <div class="hl-bar"><span class="small muted hl-state"></span><button class="btn sm primary" data-hl-add>Save note</button></div>
    <ol class="hl-log">${log.map(noteEntry).join("") || '<li class="hl-empty muted small">No notes yet. Anything goes: its website, fan club, plans, reminders…</li>'}</ol></section>`;
}
function hnRefreshHead(id) {
  const h = $("#hn-head");
  if (h) h.innerHTML = horseTagsHtml(id, false);
}
function hlRedraw(box, id, msg) {
  const log = noteLog(noteOf(id));
  $(".hl-log", box).innerHTML = log.map(noteEntry).join("") || '<li class="hl-empty muted small">No notes yet.</li>';
  $("#hl-n").textContent = log.length ? fNum(log.length) : "";
  if (msg) $(".hl-state", box).textContent = msg;
}
async function hlAdd(box) {
  const id = +box.dataset.hl, ta = $(".hl-new", box), text = ta.value.trim();
  if (!text) { ta.focus(); return; }
  const st = $(".hl-state", box);
  st.textContent = "Saving…";
  try { await saveHorseNote(id, { add: text }); ta.value = ""; hlRedraw(box, id, "Saved"); hnRefreshHead(id); ta.focus(); } catch (er) { st.textContent = er.message; }
}
async function hlSaveEdit(li) {
  const box = li.closest("[data-hl]"), id = +box.dataset.hl, ta = $(".hl-edit", li);
  try { await saveHorseNote(id, { edit: { id: li.dataset.nid, text: ta.value } }); hlRedraw(box, id, ta.value.trim() ? "Changed" : "Deleted"); hnRefreshHead(id); }
  catch (er) { $(".hl-state", box).textContent = er.message; }
}
document.addEventListener("click", async (e) => {
  const tbox = e.target.closest("[data-hn]");
  const tg = tbox && e.target.closest("[data-hn-tag]");
  if (tg) {
    const id = +tbox.dataset.hn, st = $(".hn-state", tbox), it = noteOf(id) || {}, tags = new Set(it.tags || []);
    tags.has(tg.dataset.hnTag) ? tags.delete(tg.dataset.hnTag) : tags.add(tg.dataset.hnTag);
    try {
      await saveHorseNote(id, { tags: [...tags] });
      tg.classList.toggle("on", tags.has(tg.dataset.hnTag)); tg.setAttribute("aria-pressed", tags.has(tg.dataset.hnTag));
      st.textContent = "Saved"; hnRefreshHead(id);
    } catch (er) { st.textContent = er.message; }
    return;
  }
  const box = e.target.closest("[data-hl]");
  if (!box) return;
  const id = +box.dataset.hl, li = e.target.closest(".hl-item");
  if (e.target.closest("[data-hl-add]")) return hlAdd(box);
  if (li && e.target.closest("[data-hl-edit]")) {
    const n = noteLog(noteOf(id)).find((x) => x.id === li.dataset.nid);
    if (!n) return;
    $(".hl-text", li).outerHTML = `<div class="hl-editbox"><textarea class="hl-edit" rows="3" maxlength="20000" aria-label="Edit note">${esc(n.text)}</textarea>
      <div class="hl-bar"><span class="small muted">Enter saves · Esc cancels</span><span><button class="btn sm" data-hl-cancel>Cancel</button> <button class="btn sm primary" data-hl-save>Save</button></span></div></div>`;
    $(".hl-acts", li).hidden = true;
    const ta = $(".hl-edit", li); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    return;
  }
  if (li && e.target.closest("[data-hl-save]")) return hlSaveEdit(li);
  if (li && e.target.closest("[data-hl-cancel]")) return hlRedraw(box, id);
  const del = li && e.target.closest("[data-hl-del]");
  if (del) {
    if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Delete this note?"; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = "Delete"; } }, 4000); return; }
    try { await saveHorseNote(id, { delete: li.dataset.nid }); hlRedraw(box, id, "Deleted"); hnRefreshHead(id); } catch (er) { $(".hl-state", box).textContent = er.message; }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    const ta = e.target.closest && e.target.closest(".hl-new, .hl-edit");
    if (!ta) return;
    e.preventDefault();
    if (ta.classList.contains("hl-new")) hlAdd(ta.closest("[data-hl]")); else hlSaveEdit(ta.closest(".hl-item"));
  } else if (e.key === "Escape" && e.target.closest && e.target.closest(".hl-edit")) {
    const box = e.target.closest("[data-hl]");
    e.preventDefault(); e.stopPropagation(); hlRedraw(box, +box.dataset.hl);
  }
}, true);

// the Notes & tags page: every horse you've tagged or written about
async function notesPage(route) {
  const q = route.q || {};
  const d = await api("notes?detail=1");
  NOTES = { tags: d.tags || [], items: d.items || {} };
  const horses = d.horses || {};
  const count = {};
  Object.values(NOTES.items).forEach((it) => (it.tags || []).forEach((t) => (count[t] = (count[t] || 0) + 1)));
  let html = `<div class="page-head"><div><div class="crumb"><a href="#/horses">Horses</a></div><h1>Notes &amp; tags</h1>
    <div class="sub">Your own notes and tags on horses: websites, fan clubs, merchandise, plans, anything. Only you see them; they're kept with this database, so they stay when you load a newer save into it.</div></div></div>`;
  html += sectionTabs("horses", "notes");
  html += `<div class="nt-sum">${NOTES.tags.map((t) => `<a class="tg ${tagCol(t)}" href="${hashFor(["notes"], { ...q, tag: t.id })}">${tagIc(t.icon || "tag")}${esc(t.name)} <b>${fNum(count[t.id] || 0)}</b></a>`).join("")}
    <a class="btn sm" href="#/tags">Create or edit tags</a></div>`;
  const text = (q.q || "").trim().toLowerCase(), tag = q.tag || "";
  const list = Object.entries(NOTES.items).filter(([k]) => k.startsWith("horse:")).map(([k, it]) => ({ id: +k.slice(6), ...it, ...(horses[+k.slice(6)] || {}) }))
    .filter((r) => (!tag || (tag === "_notes" ? (r.log || []).length : tag === "_any" ? (r.tags || []).length : (r.tags || []).includes(tag))))
    .filter((r) => !text || `${r.name || ""} ${(r.log || []).map((n) => n.text).join(" ")} ${r.stable || ""}`.toLowerCase().includes(text))
    .sort((a, b) => (b.updated || 0) - (a.updated || 0));
  html += `<div style="margin-top:16px">${panel(`Horses <span class="muted small">${fNum(list.length)}</span>`, `<div class="filters">${searchBox(q, "Search names and notes")}${select("tag", q, tagFilterOpts().filter(([k]) => !k.startsWith("auto:")))}</div>` + table([
    { h: "Horse", cls: "nowrap", f: (r) => `${horseThumb(r.id)}${r.name ? `<a href="#/horse/${r.id}/fans">${esc(r.name)}</a>` : `<span class="muted">Horse #${r.id} (not in this save)</span>`}${r.died ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Tags", f: (r) => (r.tags || []).map(tagById).filter(Boolean).map(tagChip).join(" ") || '<span class="muted">—</span>' },
    { h: "Latest note", cls: "nt-note", f: (r) => { const n = latestNote(r); return n ? esc(n.text.slice(0, 220)) + (n.text.length > 220 ? "…" : "") : '<span class="muted">—</span>'; } },
    { h: "Notes", cls: "num", f: (r) => fNum((r.log || []).length) },
    { h: "Stable", f: (r) => (r.stable_id ? L.stable(r.stable_id, r.stable) : '<span class="muted">—</span>') },
    { h: "Changed", cls: "num nowrap", f: (r) => (r.updated ? fDate(r.updated) : "—") },
  ], list, { empty: Object.keys(NOTES.items).length ? "No horses match." : "No notes or tags yet. Open any horse's Fans, sponsors & notes tab to add them." }))}</div>`;
  return html;
}

// Settings → Tags: create, rename, recolour and delete your tags
async function tagsPage() {
  await loadNotes();
  const count = {};
  Object.values(NOTES.items).forEach((it) => (it.tags || []).forEach((t) => (count[t] = (count[t] || 0) + 1)));
  let html = settingsTabs("tags") + `<div class="page-head"><div><h1>Tags</h1><div class="sub">Your own tags for horses. Make them here, then tick them on a horse's <b>Fans, sponsors &amp; notes</b> tab. They're kept with this database.</div></div></div>`;
  const tagRows = NOTES.tags.map((t, i) => `<div class="nt-row" data-nt="${i}"><span class="tg ${tagCol(t)}">${tagIc(t.icon || "tag")}</span>
      <input type="text" class="nt-name" value="${esc(t.name)}" maxlength="40" aria-label="Tag name">
      <span class="nt-cols" role="group" aria-label="Colour">${TAG_COLOURS.map(([c, n]) => `<button class="nt-c ${c}${(t.color || "grey") === c ? " on" : ""}" data-nt-c="${c}" aria-label="${n}" aria-pressed="${(t.color || "grey") === c}" title="${n}"></button>`).join("")}</span>
      <a class="small nt-cnt" href="${hashFor(["notes"], { tag: t.id })}">${fNum(count[t.id] || 0)} horse${count[t.id] === 1 ? "" : "s"}</a>
      <button class="btn sm" data-nt-del="${i}">Delete</button></div>`).join("");
  html += panel("New tag", `<div class="nt-add"><input type="text" id="nt-new" maxlength="40" placeholder="Tag name, e.g. Social media" aria-label="New tag name">${tagColourPick("nt", NT_COLOUR)}<button class="btn primary" id="nt-add">Create tag</button><span class="small muted" id="nt-state"></span></div>`);
  html += `<div style="margin-top:16px">${panel(`Your tags <span class="muted small">${fNum(NOTES.tags.length)}</span>`, `<div class="nt-list">${tagRows || '<div class="empty">No tags yet.</div>'}</div>`, "Rename one by typing over it · click a colour to change it")}</div>`;
  html += notesBackupPanel();
  return html;
}
tagsPage.after = () => {
  const say = (m) => { const st = $("#nt-state"); if (st) st.textContent = m; };
  const save = async (tags, msg) => { try { await saveTagList(tags); await render(); say(msg); } catch (e) { say(e.message); } };
  const copy = () => NOTES.tags.map((t) => ({ ...t }));
  $$(".nt-name").forEach((inp) => {
    const go = () => { const i = +inp.closest("[data-nt]").dataset.nt, v = inp.value.trim(); if (!v || v === NOTES.tags[i].name) { inp.value = NOTES.tags[i].name; return; } const t = copy(); t[i].name = v; save(t, "Renamed."); };
    inp.addEventListener("change", go);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
  });
  $$("[data-nt-c]").forEach((b) => b.addEventListener("click", () => { const i = +b.closest("[data-nt]").dataset.nt, t = copy(); t[i].color = b.dataset.ntC; save(t, "Colour changed."); }));
  $$("[data-nt-del]").forEach((b) => b.addEventListener("click", () => {
    const i = +b.dataset.ntDel, n = Object.values(NOTES.items).filter((it) => (it.tags || []).includes(NOTES.tags[i].id)).length;
    if (!b.dataset.sure) { b.dataset.sure = "1"; b.classList.add("danger"); b.textContent = n ? `Remove from ${n} horse${n === 1 ? "" : "s"}?` : "Click again to delete"; return; }
    const t = copy(); t.splice(i, 1); save(t, "Deleted.");
  }));
  const add = () => {
    const inp = $("#nt-new"), v = inp.value.trim();
    if (!v) return inp.focus();
    if (NOTES.tags.some((t) => t.name.toLowerCase() === v.toLowerCase())) return say("You already have that tag.");
    const color = pickedColour($(".nt-add")); NT_COLOUR = "";
    save(copy().concat([{ name: v, color }]), `Created “${v}”.`);
  };
  const ab = $("#nt-add");
  if (ab) ab.addEventListener("click", add);
  const ni = $("#nt-new");
  if (ni) { ni.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); }); }
};

// 16.13.3: All horses is gone: the Horse table does everything it did (same filters and sorts), so its address opens that
async function horsesPage(route) {
  location.replace(hashFor(["horse-table"], route.q || {}));
  return "";
}

// 16.13: its starts by code, under its Starts tile, when it has run anything but flat races
const codeSplit = (c) => (c && (c.harness || c.steeplechase) ? `<br>${["flat", "harness", "steeplechase"].filter((x) => c[x]).map((x) => `${CODE_NAMES[x]} ${fNum(c[x])}`).join(" · ")}` : "");
// 16.13: what it races (from its starts): "Flat", "Harness", "Steeplechase", or a mix with the starts in each
function horseCodeLine(c) {
  if (!c) return "";
  const k = ["flat", "harness", "steeplechase"].filter((x) => c[x] > 0);
  if (!k.length) return "";
  const tip = k.map((x) => `${CODE_NAMES[x]}: ${fNum(c[x])} start${c[x] === 1 ? "" : "s"}`).join(" · ");
  return ` · <span data-tip="${tip}">${k.length === 1 ? CODE_NAMES[k[0]] + " racer" : k.map((x) => CODE_NAMES[x]).join(" &amp; ")}</span>`;
}
// a horse's page heading and its tabs (Overview · Awards)
function horseHead(d, on) {
  const h = d.horse, id = h.horse_horse_id;
  const a = age(h.horse_birth_date, h.horse_deceased_date);
  const dead = isNum(h.horse_deceased_date);
  const pic = horsePic(h.horse_horse_id);
  // the main photo is the horse's profile picture, next to its name
  return `<div class="page-head"><div class="hp-head">${pic ? horsePicBox(h.horse_horse_id, "hp-avatar", `data-gallery="${h.horse_horse_id}" data-gname="${esc(h.horse_name)}" data-tip="Open the gallery"`, esc(h.horse_name)) : ""}<div><div class="crumb"><a href="#/horses">Horses</a></div>
    <h1>${esc(h.horse_name)} ${dead ? '<span class="badge dead">Deceased</span>' : ""}${removedBadge(d)}<span class="hn-head" id="hn-head">${horseTagsHtml(id, false)}</span></h1>
    <div class="sub">${a !== null ? a + "yo " : ""}${esc(h.horse_color || "")} ${esc((h.horse_gender || "").toLowerCase())} · ${esc(h.horse_breed || "")}${horseCodeLine(d.codes)}
    · Foaled ${fDate(h.horse_birth_date)}${dead ? ` · Died ${fDate(h.horse_deceased_date)} ${esc(h.horse_death_cause || "")}` : ""}
    ${d.stable ? ` · ${L.stable(d.stable.id, d.stable.name)}` : ""}</div>${(d.traits || []).length ? `<div class="hp-traits">${chips(d.traits)}</div>` : ""}${removedNote(d)}</div></div>
    <div style="display:flex;gap:8px"><button class="btn" data-gallery="${h.horse_horse_id}" data-gname="${esc(h.horse_name)}">${ICON_PHOTO}${pic ? "Gallery" : "Add photos"}</button></div></div>
    <div class="subtabs"><a href="#/horse/${id}" class="${on === "overview" ? "on" : ""}">Overview</a><a href="#/horse/${id}/races" class="${on === "races" ? "on" : ""}">Races &amp; trials${(d.results || []).length ? ` <span class="tab-n">${fNum(d.results.length)}</span>` : ""}</a><a href="#/horse/${id}/pedigree" class="${on === "pedigree" ? "on" : ""}">Pedigree</a><a href="#/horse/${id}/health" class="${on === "health" ? "on" : ""}">Health${(d.health || []).length ? ` <span class="tab-n">${fNum(d.health.length)}</span>` : ""}</a><a href="#/horse/${id}/news" class="${on === "news" ? "on" : ""}">News${(d.events || []).length ? ` <span class="tab-n">${fNum(d.events.length)}</span>` : ""}</a><a href="#/horse/${id}/awards" class="${on === "awards" ? "on" : ""}">Awards${(d.awards || []).length ? ` <span class="tab-n">${fNum(d.awards.length)}</span>` : ""}</a><a href="#/horse/${id}/fans" class="${on === "fans" ? "on" : ""}">Fans, sponsors &amp; notes</a><a href="#/horse/${id}/training" class="${on === "training" ? "on" : ""}">Training &amp; plans</a><a href="#/compare?kind=horse&a=${id}" class="st-cmp">Compare…</a></div>`;
}
// ------------------------------------------------------------------ 16.5: training, shoes, plans, rankings and syndicates on a horse
const nice = (s) => String(s || "").replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());
const pctTop = (v) => (isNum(v) ? (v <= 0.005 ? "Top 0.01%" : `Top ${v < 1 ? fNum(v, 2) : v < 10 ? fNum(v, 1) : fNum(v, 0)}%`) : "—");      // the game's "top x%" (lower is better)
const pctBetter = (v) => (isNum(v) ? pctTop((1 - v) * 100) : "—");      // a 0–1 share of horses beaten, shown as "top x%"
function effBar(v) {      // a training multiplier: 1.00 is neutral
  if (!isNum(v)) return '<span class="muted">—</span>';
  const d = v - 1, w = Math.min(50, Math.abs(d) * 250);
  return `<span class="eff"><span class="eff-t"><i class="${d >= 0 ? "up" : "down"}" style="width:${w}%;${d >= 0 ? "left:50%" : `left:${50 - w}%`}"></i></span><b class="${d > 0.004 ? "up" : d < -0.004 ? "dn" : ""}">${d >= 0 ? "+" : "−"}${fNum(Math.abs(d) * 100, 1)}%</b></span>`;
}
function horseRankPanels(m, h) {
  const rk = m.rankings || {}, sy = m.syndicates || [];
  let out = "";
  if (Object.keys(rk).length) {
    out += panel("Rankings", tiles([
      ["Career earnings", pctTop(rk.career), `of all horses · ${fMoneyShort(h.horse_career_earnings)}`],
      isNum(rk.age_rank) ? ["Earnings for its age", pctBetter(rk.age_rank), "of horses the same age"] : null,
      isNum(rk.offspring) ? ["Offspring earnings", pctTop(rk.offspring), fMoneyShort(rk.offspring_earnings)] : null,
      isNum(rk.pedigree) ? ["Pedigree", pctBetter(rk.pedigree), `family earnings ${fMoneyShort(rk.pedigree_earnings)}`] : null,
    ]), "Worked out by the game");
  }
  if (sy.length) {
    const s = sy[0], owned = s.shares - (s.available || 0);
    out += panel(`Syndicate${sy.length > 1 ? ` <span class="muted small">${sy.length} in all</span>` : ""}`, `<div class="small" style="margin-bottom:8px">
      <span class="badge ${s.status === "active" ? "good" : s.status === "open" ? "warn" : ""}">${esc(nice(s.status))}</span> Managed by ${L.stable(s.stable_id, s.stable)} ·
      ${fNum(s.shares)} shares at ${fMoney(s.price)} · ${fNum(owned)} sold, ${fNum(s.available)} left · ${fNum(s.fee, 1)}% management fee · since ${fDate(s.created)}
      ${s.distributed ? ` · ${fMoney(s.distributed)} paid out` : ""}</div>` + table([
      { h: "Shareholder", f: (r) => L.person(r.person_id, r.person) },
      { h: "Shares", cls: "num", f: (r) => `${fNum(r.shares)} <span class="muted small">${fNum(100 * r.shares / s.shares, 1)}%</span>` },
      { h: "Paid", cls: "num", f: (r) => fMoney(r.paid) }, { h: "Bought", cls: "num nowrap", f: (r) => fDate(r.date) },
    ], s.holders || [], { empty: "No shareholders yet." }), "Shares in this horse sold to people");
  }
  return out ? `<div class="grid cols-2" style="margin-top:16px">${out}</div>` : "";
}
const HQP_TYPE = { qualifier: "Qualifier", points: "Points" };
async function horseTrainingPage(id) {
  const [d, m] = await Promise.all([api("horse/" + id), api("horse_more/" + id)]);
  let html = horseHead(d, "training");
  const t = m.training, sh = m.shoes, p = m.plan, sc = m.schedule;
  // 16.7.16: grouped into sections, with a menu at the top to jump between them
  const SECT = [["tp-train", "Training"], ["tp-plan", "Season & race plan"], ["tp-camp", "Campaigns & qualifying"], ["tp-rank", "Rankings & syndicate"]];
  const head = (k, title, sub) => `<div class="panel-head tp-sect" id="${k}"><h2>${title}</h2>${sub ? `<span class="muted small">${sub}</span>` : ""}</div>`;
  html += `<div class="tp-jump">${SECT.map(([k, n]) => `<a href="javascript:void 0" data-jump="${k}">${n}</a>`).join("")}</div>`;

  // Training: what it does each day, and how well that works
  html += head("tp-train", "Training", "How this horse is trained, fed, cared for and shod");
  html += `<div class="grid cols-3">`;
  html += panel("Daily routine", t ? kvList([["Programme", esc(t.type || "—")], ["Food", esc(t.food || "—")], ["Care", esc(t.care || "—")]]) : '<div class="empty">No training set up.</div>');
  html += panel("Effect on training", t ? `<table class="data eff-tbl"><tbody>
    ${[["Speed", t.speed], ["Stamina", t.stamina], ["Strength", t.strength], ["Acceleration", t.acceleration]].map(([k, v]) => `<tr><td>${k}</td><td>${effBar(v)}</td></tr>`).join("")}
    <tr><td colspan="2" class="muted small" style="padding-top:10px">From the staff</td></tr>
    ${[["Trainer", t.trainer], ["Head trainer", t.head_trainer], ["Stablehand", t.stablehand]].map(([k, v]) => `<tr><td>${k}</td><td>${effBar(v)}</td></tr>`).join("")}</tbody></table>`
    : '<div class="empty">No training set up.</div>', "1.00 is neutral");
  html += panel("Shoes", sh ? kvList([["Material", esc(nice(sh.material))], ["Fitted", sh.position === "all" ? "All four" : esc(nice(sh.position))],
      ["Quality", fNum(sh.quality)], ["Durability left", fNum(sh.durability)], ["Fitted on", fDate(sh.applied)]]) : '<div class="empty">No shoes recorded.</div>');
  html += `</div>`;

  // Season & race plan: the yearly rhythm, then the races it is aimed at
  html += head("tp-plan", "Season & race plan", "The yearly rhythm and the races the game aims it at");
  html += `<div class="grid tp-plan">`;
  html += panel("Yearly schedule", sc ? `<b>${esc(sc.name)}</b><div class="small muted" style="margin-top:4px">${esc(sc.about || "")}</div>
      ${tiles([["Preparation", `${fNum(sc.pre)} days`, "before a race"], ["Recovery", `${fNum(sc.recovery)} days`, "after a race"]])}` : '<div class="empty">No yearly schedule.</div>');
  html += panel("Race plan", p ? `<div style="margin-bottom:8px"><b>${esc(p.name)}</b>${p.since ? ` <span class="muted small">since ${fDate(p.since)}</span>` : ""}</div>` + table([
      { h: "#", cls: "num", f: (r) => fNum(r.n) }, { h: "Month", f: (r) => (r.month ? MONTHS_LONG[r.month - 1] || "—" : "—") },
      { h: "Races", f: (r) => [r.grades ? esc(r.grades) : "", r.surface ? esc(r.surface) : "", r.dmin || r.dmax ? `${r.dmin ? fDist(r.dmin) : ""}–${r.dmax ? fDist(r.dmax) : ""}` : "", r.purse ? `purse ${fMoneyShort(r.purse)}+` : "", r.countries ? esc(r.countries) : ""].filter(Boolean).join(" · ") || "Any" },
      { h: "How", f: (r) => esc(nice(r.kind)) },
    ], p.legs || [], { empty: "No steps." }) : '<div class="empty">This horse has no race plan.</div>', p && p.legs ? `${p.legs.length} step${p.legs.length === 1 ? "" : "s"}` : "");
  html += `</div>`;

  // Campaigns & qualifying
  html += head("tp-camp", "Campaigns & qualifying", "Big-race campaigns and the places it has earned in feeder races");
  html += `<div class="grid cols-2">${panel("Campaigns suggested", table([
      { h: "Season", cls: "num", f: (r) => esc(r.year) }, { h: "Campaign", f: (r) => esc(r.concept || "—") },
      { h: "Stage", f: (r) => esc(nice(r.stage)) }, { h: "Status", f: (r) => `<span class="badge ${r.status === "accepted" ? "good" : ""}">${esc(nice(r.status))}</span>` }, { h: "Date", cls: "num nowrap", f: (r) => fDate(r.date) },
    ], m.campaigns, { empty: "No campaign suggestions." }), "Triple Crowns and the like")}
    ${panel("Qualifying", table([
      { h: "For", f: (r) => esc(r.target) }, { h: "Type", f: (r) => esc(HQP_TYPE[r.type] || nice(r.type)) }, { h: "Points", cls: "num", f: (r) => fNum(r.points) },
      { h: "Earned in", f: (r) => (r.race_id ? L.race(r.race_id, r.source) : esc(r.source || "")) }, { h: "Date", cls: "num nowrap", f: (r) => fDate(r.date) },
      { h: "", f: (r) => (r.closed ? '<span class="muted small">closed</span>' : '<span class="badge good">open</span>') },
    ], m.qualifying, { empty: "Not qualified for anything yet." }), "Places earned in races that lead to bigger ones")}</div>`;

  // Rankings & syndicate (moved off the Overview in 16.7.16)
  const rk = horseRankPanels(m, d.horse);
  html += head("tp-rank", "Rankings & syndicate", "Where it stands against other horses, and who holds shares");
  html += rk ? rk.replace('style="margin-top:16px"', "") : '<div class="empty">No rankings or syndicate for this horse.</div>';
  return html;
}
function kvList(kv) {
  return `<dl class="kvl">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
}

// ------------------------------------------------------------------ 16.5: a stable's facilities and farm sponsors; a course's sponsors
function sponsorTable(list, extra) {
  return table([
    { h: "Sponsor", f: (r) => `<b>${esc(r.brand)}</b>${r.current ? ' <span class="badge good">Now</span>' : ""}` }, { h: "Industry", f: (r) => esc(r.industry || "—") },
    ...(extra || []),
    { h: "A month", cls: "num", f: (r) => fMoney(r.monthly) }, { h: "From", cls: "num nowrap", f: (r) => fDate(r.start) }, { h: "To", cls: "num nowrap", f: (r) => fDate(r.end) },
    { h: "Paid", cls: "num", f: (r) => fMoney(r.paid) },
  ], list, { empty: "No sponsors." });
}
// 16.8.2: Staff beside Facilities on the Overview (farm sponsors are on the Financials tab)
function stableMorePanels(m, d) {
  const f = m.facilities || [];
  const daily = f.reduce((a, x) => a + (x.daily || 0) * (x.n || 0), 0);
  const staff = panel(`Staff <span class="muted small">${fNum((d.staff || []).length)}</span>`, table([
    { h: "Role", f: (r) => esc(r.role) }, { h: "Name", f: (r) => L.person(r.id, r.name) }, { h: "Since", cls: "nowrap", f: (r) => fDate(r.start) },
    { h: "Salary", cls: "num", f: (r) => fMoney(r.salary) },
  ], d.staff, { empty: "No staff." }));
  return `<div class="grid cols-2" style="margin-top:16px">${staff}${panel(`Facilities <span class="muted small">${fNum(f.reduce((a, x) => a + x.n, 0))}</span>`, table([
      { h: "Facility", f: (r) => `<span data-tip="${esc(r.about || "")}">${esc(nice(r.type))}</span>${r.n > 1 ? ` <span class="muted small">×${fNum(r.n)}</span>` : ""}${r.working < r.n ? ' <span class="badge warn">not working</span>' : ""}` },
      { h: "Built", cls: "num nowrap", f: (r) => fDate(r.first) + (r.n > 1 && r.last !== r.first ? `<div class="muted small">latest ${fDate(r.last)}</div>` : "") },
      { h: "Cost to build", cls: "num", f: (r) => fMoneyShort(r.cost) }, { h: "A day", cls: "num", f: (r) => fMoney((r.daily || 0) * (r.n || 1)) },
    ], f, { empty: "None built." }), f.length ? `Running costs ${fMoney(daily)} a day · point at one for what it does` : "")}</div>`;
}

// ------------------------------------------------------------------ 16.21: a person's Finances tab
const FIN_TIPS = {
  years: "Money in and out each year. Older years the game keeps only as one yearly total, so those show as Older years.",
  cash_chart: "Cash at the end of each month, worked back from today's balance using their payments.",
  payers: "Who has paid them the most (stables, the bank, sponsors and others).",
  payees: "Who they've paid the most.",
  jobs: "Their jobs now and what each pays: yearly salary, the most bonus they can earn, healthcare, and their share of prize money (win share) or of the stable (equity).",
  sponsors: "Personal sponsorship deals: what the sponsor pays each month, the bonus share for wins, and what's been paid so far.",
  shares: "Shares they hold in stables: how many, their part of the stable, what they paid, what they're worth today and at the last monthly share price, their part of what the stable owns, and the dividends those stables have paid them.",
  trades: "Every time they bought or sold stable shares.",
  synd: "Shares in horse syndicates (several owners sharing one horse).",
  assets: "Houses, yachts, cars, planes and other things they own, what they paid, and what each costs to keep each year.",
  taxT: "Their tax for each year: income, deductions, what was owed and paid, any late penalty, and any tax they've tried to avoid.",
  loans: "Money they've borrowed and still owe.",
  crimes: "Money they've taken from a stable (fraud or embezzlement) and whether they've been caught.",
  gains: "Profit or loss when they sold shares.",
};
const finWho = (t, id, name) => (t === "stable" ? L.stable(id, name) : t === "person" ? L.person(id, name) : t === "racecourse" ? L.course(id, name)
  : `${esc(name || nice(t || ""))}${t && t !== "bank" && t !== "sponsor" ? ` <span class="muted small">${esc(nice(t))}</span>` : ""}`);
const pfType = (t) => (t === "Yearly Summary" ? "Yearly summary (older payments)" : t || "Other");
// 16.21.2: the boxes at the top of a person's Finances, each with what it counts and what it leaves out (shown on hover),
// with their own amounts where that helps
function pfTiles(f, T, R) {
  const M = (v) => fMoney(v || 0), nShares = (f.shares || []).length, nJobs = (f.jobs || []).length;
  const list = (o) => Object.entries(o || {}).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  • ${pfType(k)}: ${M(v)}`);
  const lastYear = (rows) => list(Object.fromEntries((rows || []).map((r) => [r.type, r.last_year])));
  const lines = (...xs) => xs.flat().filter((x) => x !== null && x !== undefined && x !== false).join("\n");
  const synd = T.syndicates ? `  • Horse syndicate shares, at what they paid: ${M(T.syndicates)}` : null;
  const loans = T.loans ? `  • Less loans still owed: −${M(T.loans)}` : null;
  const tips = {
    cash: lines("The money in their own bank account right now.", "",
      "Includes:", "  • Their personal bank balance", "",
      "Leaves out:", "  • Cash held by stables they own (that's the stable's money)", "  • Shares, houses and anything else they own"),
    market: lines("Everything they own at today's market prices, less what they owe. The game's bank calls this Market value.", "",
      "Includes:", `  • Cash: ${M(T.cash)}`,
      nShares ? `  • Stable shares, at each stable's market value today: ${M(T.shares)}` : "  • Stable shares (none)",
      `  • Houses, yachts and other assets, at what they paid: ${M(T.assets)}`, synd, loans, "",
      "Leaves out:", "  • Stables held only through another stable (they sit inside that stable)",
      "  • Money they're owed but haven't been paid yet", "",
      "A stable's share price only changes on the 1st of each month; between those, its value here moves with its cash and horse values today, as the game's does."),
    book: lines("The same as Market value, but each stable is counted at what it actually owns rather than its share price.", "",
      "Includes:", `  • Cash: ${M(T.cash)}`,
      nShares ? `  • Their part of each stable's cash, horses (today's value), racecourses and auction houses, less the stable's loans: ${M(T.shares_book)}` : "  • Stables (none)",
      `  • Houses, yachts and other assets, at what they paid: ${M(T.assets)}`, synd, loans, "",
      "Leaves out:", "  • The extra a stable's share price puts on top of what it owns", "  • Stables held only through another stable", "",
      "The game's bank shows a Cash & assets figure that it works out its own way, so it may not match this exactly."),
    fcf: lines("Money that comes in and goes out every year, over the last 12 months (game time). The game's bank uses something like this (Free cash flow) to judge whether they can pay a loan back.", "",
      "Includes, money in (pay, freelance fees, win shares, sponsorship and win bonuses, dividends):", list(R.in).length ? list(R.in) : ["  • (none in the last 12 months)"], "",
      "Includes, money out (living costs and upkeep):", list(R.out).length ? list(R.out).map((x) => x.replace("Expense:", "Living costs and upkeep:")) : ["  • (none in the last 12 months)"], "",
      "Leaves out:", "  • Money moved into or out of their stables", "  • Buying or selling houses, shares and syndicate shares",
      "  • Prizes and awards", "  • Tax", "  • Social and civic spending, legal costs and one-off events"),
    inY: lines("Every payment made to them in the last 12 months (game time), one-offs included.", "",
      "Includes:", lastYear(f.income).length ? lastYear(f.income) : ["  • (nothing in the last 12 months)"], "",
      "Leaves out:", "  • Money paid to stables they own (that's the stable's income)", "  • Payments more than 12 months ago (see Year by year below)"),
    outY: lines("Every payment they made in the last 12 months (game time), one-offs included.", "",
      "Includes:", lastYear(f.expenses).length ? lastYear(f.expenses).map((x) => x.replace("Expense:", "Living costs and upkeep:")) : ["  • (nothing in the last 12 months)"], "",
      "Leaves out:", "  • Spending by stables they own (that's the stable's)", "  • Payments more than 12 months ago (see Year by year below)"),
    pay: lines("What their jobs pay each year now.", "",
      "Includes:", nJobs ? (f.jobs || []).map((j) => `  • ${j.role || "Job"} at ${j.stable || "a stable"}: ${M(j.salary)} a year`) : ["  • (no job now)"], "",
      "Leaves out:", "  • Bonuses, sign-on bonuses and healthcare", "  • Win shares and sponsorship", "  • Jobs that have ended"),
    tax: lines("Tax they've paid, from the game's tax records.", "",
      "Includes:", (f.tax || []).filter((t) => t.paid).map((t) => `  • ${t.year}: ${M(t.paid)}${t.penalty ? ` (with a ${M(t.penalty)} late penalty)` : ""}`).concat((f.tax || []).some((t) => t.paid) ? [] : ["  • (no tax paid yet)"]), "",
      "Leaves out:", "  • Prepayments for a year that hasn't been settled yet", "  • Tax paid by their stables"),
  };
  return [
    ["Cash", fMoneyShort(f.cash), "in the bank now", tips.cash],
    ["Market value", fMoneyShort(T.net_worth), nShares ? `${fMoneyShort(T.shares)} of it in stable shares` : "cash and assets", tips.market],
    ["At book value", fMoneyShort(T.book_worth), nShares ? "stables at what they own" : "cash and assets", tips.book],
    ["Free cash flow", isNum(T.fcf) ? `<span class="${T.fcf >= 0 ? "up" : "down"}">${fMoneyShort(T.fcf)}</span>` : "—", "a year, regular money only", tips.fcf],
    ["Money in", fMoneyShort(T.income_year), "last 12 months, everything", tips.inY],
    ["Money out", fMoneyShort(T.expenses_year), "last 12 months, everything", tips.outY],
    ["Pay", fMoneyShort(T.pay_year), nJobs ? `a year, from ${fNum(nJobs)} job${nJobs === 1 ? "" : "s"}` : "no job now", tips.pay],
    ["Tax paid", fMoneyShort(T.tax_paid), `${fNum((f.tax || []).filter((t) => t.paid).length)} tax years`, tips.tax],
  ];
}
async function personFinancePage(route) {
  const id = route.parts[1], q = route.q || {};
  const fq = new URLSearchParams({ ...(q.year ? { year: q.year } : {}), ...(q.month ? { month: q.month } : {}), ...(q.dir === "in" ? { dir: "in" } : {}) });
  const [d, f] = await Promise.all([api("person/" + id), api(`person_finance/${id}?` + fq)]);
  let html = personHead(d, "finances");
  const T = f.totals || {}, R = f.regular || {};
  html += tiles(pfTiles(f, T, R), "tiles-sm");
  const yearsAll = (f.fin_years || []).map((y) => ({ ...y, net: (y.income_total || 0) - (y.expense_total || 0) }));
  const monthsAll = f.fin_months || [];
  if (!yearsAll.length) return html + `<div class="empty" style="margin-top:16px">No payments recorded for this person.</div>` + pfMorePanels(f, T);
  const last = yearsAll[yearsAll.length - 1], lastY = last.year, spanYears = lastY - yearsAll[0].year + 1;
  const amt = finAmt, pill = finPill;
  // ---- yearly: as on a stable's Financials
  const yearlyHtml = (yrsQ) => {
    const nY = yrsQ === "all" ? 0 : +yrsQ || 0, fromY = nY ? lastY - nY + 1 : -Infinity;
    const years = yearsAll.filter((y) => y.year >= fromY);
    const bar = finRangeBar("yrs", yrsQ, [["all", "All years"]].concat([10, 5, 3, 2, 1].filter((n) => n < spanYears || String(n) === yrsQ).map((n) => [String(n), n === 1 ? "Last year" : `Last ${n} years`])));
    const yrRows = years.slice().reverse().map((y) => {
      const pv0 = finPrev(yearsAll, y), pv = pv0 && { income: pv0.income_total, expenses: pv0.expense_total, label: pv0.label };
      const margin = y.income_total ? (100 * y.net) / y.income_total : null;
      return `<tr class="${y === last ? "fy-latest" : ""}">
        <td class="fy-year">${y.year}${y.months < 12 ? ` <span class="fy-part" data-tip="Only ${y.months} of 12 months so far${pv ? ` · changes compare with ${esc(pv.label)}` : ""}">${y.months} mo</span>` : ""}</td>
        <td class="num">${amt(y.income_total)}${pv ? pill(y.income_total, pv.income, false, pv.label) : ""}</td>
        <td class="num">${amt(y.expense_total)}${pv ? pill(y.expense_total, pv.expenses, true, pv.label) : ""}</td>
        <td class="num">${amt(y.net, y.net >= 0 ? "pos" : "neg")}${isNum(margin) ? `<span class="fy-margin" data-tip="Net as a share of money in">${fNum(margin, 0)}% kept</span>` : ""}</td></tr>`;
    }).join("");
    const yearTable = `<div class="tbl-wrap fin-scroll"><table class="data fy"><thead><tr><th>Year</th><th class="num">Money in</th><th class="num">Money out</th><th class="num">Net</th></tr></thead><tbody>${yrRows}</tbody></table></div>`;
    return finSect("Yearly", "Each year's totals, and both broken down by category", bar) + `<div class="grid cols-2">${panel(tipT("Year by year", FIN_TIPS.years), yearTable, "▲▼ vs the year before · hover for exact amounts")}
      ${years.length >= 2 ? panel("Money in vs out by year", lineChart([
        { name: "Money in", color: "#1f5240", dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.income_total]) },
        { name: "Money out", color: "#c0504d", dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.expense_total]) },
        { name: "Net", color: "#3e6e9e", dash: true, dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.net]) }],
        { ...STABLE_LOG, ranges: false, years: true, height: 240, partialYears: Object.fromEntries(years.filter((y) => y.months < 12).map((y) => [y.year, y.months])) }),
        years.some((y) => y.months < 12) ? "One dot per year · hollow dots are part years" : "One dot per year") : ""}</div>
      <div style="margin-top:16px">${panel("Money in by category", finYearTable(years, f.income_cats || [], "income", "income_total"), "Pay, win shares, sponsorship and dividends come in every year; the rest are one-offs")}</div>
      <div style="margin-top:16px">${panel("Money out by category", finYearTable(years, f.expense_cats || [], "expenses", "expense_total", true), "The detail below breaks each one down")}</div>`;
  };
  // ---- monthly: cash, and money in vs out
  const cashM = (f.months || []).filter((m) => isNum(m.cash_end)).map((m) => [Date.UTC(+m.month.slice(0, 4), +m.month.slice(5, 7) - 1, 28) / 1000, m.cash_end]);
  const lastM = monthsAll.length ? monthsAll[monthsAll.length - 1].date : 0, spanDays = monthsAll.length ? (lastM - monthsAll[0].date) / 86400 : 0;
  const monthlyHtml = (mrsQ) => {
    const mR = RANGES.find((r) => r[0] === mrsQ) || RANGES[0];
    const cut = mR[2] ? lastM - mR[2] * 86400 : -Infinity;
    const m = monthsAll.filter((x) => x.date > cut), c = cashM.filter((x) => x[0] > cut);
    const bar = finRangeBar("mrs", mR[0], RANGES.filter((r) => !r[2] || r[2] < spanDays + 31 || r[0] === mR[0]).filter((r) => ["all", "10y", "5y", "3y", "2y", "1y", "6m", "3m"].includes(r[0]) || r[0] === mR[0])
      .map((r) => [r[0], r[2] ? `Last ${r[1]}` : "All"]));
    const MO = { ...STABLE_LOG, ranges: false };
    return finSect("Monthly", "Cash, and money in and out, month by month", bar) + `<div class="grid cols-2">${panel(tipT("Cash", FIN_TIPS.cash_chart), lineChart([{ name: "Cash", points: c }], MO))}
      ${panel("Money in vs out", lineChart([
        { name: "Money in", color: "#1f5240", points: m.map((x) => [x.date, x.income_total]) }, { name: "Money out", color: "#c0504d", points: m.map((x) => [x.date, x.expense_total]) }], MO),
        "Monthly · older years the game only keeps as yearly totals aren't in here" + rollupNote(f.monthly_from))}</div>`;
  };
  FIN_VIEW = { yrs: (v) => yearlyHtml(v), mrs: (v) => monthlyHtml(v) };
  html += `<div id="fin-yrs">${yearlyHtml(q.yrs || finYearsDefault())}</div><div id="fin-mrs">${monthlyHtml(q.mrs || chartDefaultRange())}</div>`;
  html += finDetailSection({ ...f, months: monthsAll }, q, id);
  html += pfMorePanels(f, T);
  return html;
}
// the rest of a person's money: who pays them, jobs, sponsors, shares, assets, tax, loans
function pfMorePanels(f, T) {
  let html = finSect("Where it comes from", "Who pays them, their pay, shares, houses and tax", "");
  const whoCols = [
    { h: "Who", f: (r) => finWho(r.etype, r.eid, r.name) }, { h: "Payments", cls: "num", f: (r) => fNum(r.n) },
    { h: "In all", cls: "num", f: (r) => finAmt(r.total) }, { h: "For", f: (r) => { const t = (r.types || "").split(",").map(pfType);
      return `<span class="small"${t.length > 3 ? ` data-tip="${esc(t.join(", "))}"` : ""}>${esc(t.slice(0, 3).join(", "))}${t.length > 3 ? ` and ${t.length - 3} more` : ""}</span>`; } },
    { h: "Latest", cls: "num nowrap", f: (r) => fDate(r.last) },
  ];
  html += `<div class="grid cols-2">${panel(tipT("Who pays them", FIN_TIPS.payers), table(whoCols, f.payers, { empty: "Nobody yet." }), "Top 15", "tall")}
    ${panel(tipT("Who they pay", FIN_TIPS.payees), table(whoCols, f.payees, { empty: "Nobody yet." }), "Top 15", "tall")}</div>`;
  const jobs = f.jobs || [];
  const jobsT = table([
    { h: "Job", f: (j) => esc(j.role || "") }, { h: "Stable", f: (j) => L.stable(j.stable_id, j.stable) }, { h: "Since", cls: "num nowrap", f: (j) => fDate(j.start) },
    { h: "Salary a year", cls: "num", f: (j) => fMoney(j.salary) }, { h: "Bonus up to", cls: "num", f: (j) => (j.max_bonus ? fMoney(j.max_bonus) : "—") },
    { h: "Win share", cls: "num", f: (j) => (j.win_pct ? fNum(j.win_pct, 1) + "%" : j.win_pct_stable ? fNum(j.win_pct_stable, 1) + "% of stable wins" : "—") },
    { h: "Contract", f: (j) => esc(nice(j.contract || "")) },
  ], jobs, { empty: "No job now." });
  const spT = (f.sponsors || []).length ? table([
    { h: "Sponsor", f: (r) => `${esc(r.brand)} <span class="muted small">${esc(r.industry || "")}</span>` }, { h: "A month", cls: "num", f: (r) => fMoney(r.monthly) },
    { h: "Win bonus", cls: "num", f: (r) => (r.win_bonus ? fNum(100 * r.win_bonus, 1) + "%" : "—") }, { h: "To", cls: "num nowrap", f: (r) => fDate(r.end) },
    { h: "Paid so far", cls: "num", f: (r) => fMoney(r.paid) }, { h: "Status", f: (r) => esc(nice(r.status || "")) },
  ], f.sponsors) : '<div class="empty">No personal sponsors.</div>';
  html += `<div class="grid cols-2" style="margin-top:16px">${panel(tipT("Pay and contracts", FIN_TIPS.jobs), jobsT, f.person && f.person.acceptable_salary ? `Would take a job for ${fMoneyShort(f.person.acceptable_salary)} a year` : "")}
    ${panel(tipT("Sponsors", FIN_TIPS.sponsors), spT)}</div>`;
  html += `<div style="margin-top:16px">${panel(tipT("Stable shares", FIN_TIPS.shares), table([
    { h: "Stable", f: (r) => `${L.stable(r.id, r.name)}${r.closed && r.closed !== "false" && r.closed !== 0 ? ' <span class="badge dead">Closed</span>' : ""}` },
    { h: "Shares", cls: "num", f: (r) => fNum(r.shares) }, { h: "Of the stable", cls: "num", f: (r) => (isNum(r.pct) ? fNum(r.pct, r.pct < 1 ? 2 : 1) + "%" : "—") },
    { h: "Since", cls: "num nowrap", f: (r) => fDate(r.since) }, { h: "Paid", cls: "num", f: (r) => finAmt(r.paid) },
    { h: "Worth today", cls: "num", f: (r) => (isNum(r.value) ? `${finAmt(r.value)}${isNum(r.value_month) && r.price_date ? `<div class="muted small" data-tip="At the share price of ${fDate(r.price_date)}: ${fMoneyDp(r.price, 2)} a share">${fMoneyShort(r.value_month)} at ${fDate(r.price_date)}</div>` : ""}` : "—") },
    { h: "At book value", cls: "num", f: (r) => (isNum(r.book) ? finAmt(r.book) : "—") },
    { h: "Gain", cls: "num", f: (r) => (isNum(r.value) && r.paid ? finAmt(r.value - r.paid, r.value >= r.paid ? "pos" : "neg") : "—") },
    { h: "Dividends", cls: "num", f: (r) => (r.dividends ? `${finAmt(r.dividends)} <span class="muted small">${fNum(r.dividend_n)}×</span>` : "—") },
    { h: "Held through", f: (r) => (r.holder ? L.stable(r.holder_id, r.holder) : '<span class="muted">Themselves</span>') },
  ], f.shares, { empty: "No stable shares." }), `${fMoneyShort(T.shares)} today · ${fMoneyShort(T.shares_book)} at book value`)}</div>`;
  const assetsT = table([
    { h: "Asset", f: (r) => `${esc(r.name)}${r.home ? ' <span class="badge good">Home</span>' : ""}${r.for_sale ? ' <span class="badge">For sale</span>' : ""}` },
    { h: "Kind", f: (r) => esc(nice(r.category || "")) }, { h: "Bought", cls: "num nowrap", f: (r) => fDate(r.bought) },
    { h: "Paid", cls: "num", f: (r) => fMoney(r.price) }, { h: "Upkeep a year", cls: "num", f: (r) => fMoney(r.upkeep) },
  ], f.assets, { empty: "No houses or other assets." });
  const syndT = (f.syndicates || []).length ? table([
    { h: "Horse", f: (r) => `${L.horse(r.horse_id, r.horse)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Shares", cls: "num", f: (r) => `${fNum(r.shares)} <span class="muted small">of ${fNum(r.of)}</span>` }, { h: "Paid", cls: "num", f: (r) => fMoney(r.paid) },
    { h: "Managed by", f: (r) => L.stable(r.stable_id, r.stable) },
  ], f.syndicates) : '<div class="empty">No horse syndicate shares.</div>';
  html += `<div class="grid cols-2" style="margin-top:16px">${panel(tipT("Houses, yachts and other assets", FIN_TIPS.assets), assetsT, `${fMoneyShort(T.assets)} paid · ${fMoneyShort(T.upkeep_year)} a year to keep`)}
    ${panel(tipT("Horse syndicate shares", FIN_TIPS.synd), syndT)}</div>`;
  if ((f.tax || []).length) html += `<div style="margin-top:16px">${panel(tipT("Tax", FIN_TIPS.taxT), table([
    { h: "Year", f: (r) => r.year }, { h: "Income", cls: "num", f: (r) => fMoney(r.gross) }, { h: "Deductions", cls: "num", f: (r) => fMoney(r.deductions) },
    { h: "Owed", cls: "num", f: (r) => fMoney(r.owed) }, { h: "Paid", cls: "num", f: (r) => fMoney(r.paid) }, { h: "Paid ahead", cls: "num", f: (r) => fMoney(r.prepaid) },
    { h: "Late penalty", cls: "num", f: (r) => (r.penalty ? fMoney(r.penalty) : "—") },
    { h: "Avoided", cls: "num", f: (r) => (r.evaded ? `${fMoney(r.evaded)} <span class="muted small">${esc(nice(r.evasion || ""))}</span>` : "—") },
    { h: "Status", f: (r) => esc(nice(r.status || "")) },
  ], f.tax), f.person && f.person.accountant ? `Accountant level ${fNum(f.person.accountant)}` : "")}</div>`;
  if ((f.share_trades || []).length) html += `<div style="margin-top:16px">${panel(tipT("Share trades", FIN_TIPS.trades), table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) },
    { h: "", f: (r) => `<span class="badge ${r.side === "Bought" ? "good" : ""}">${r.side}</span>` }, { h: "Shares", cls: "num", f: (r) => fNum(r.shares) },
    { h: "Price", cls: "num", f: (r) => fMoney(r.price) }, { h: "Total", cls: "num", f: (r) => fMoney(r.total) },
    { h: "With", f: (r) => (r.other_id && String(r.other_id) !== String(f.id) ? L.person(r.other_id, r.other) : `<span class="muted">${esc(nice(r.type || "new shares"))}</span>`) },
  ], f.share_trades), `${fNum(f.share_trades.length)}${f.share_trades.length >= 300 ? " (latest 300)" : ""}`, "tall")}</div>`;
  if ((f.loans || []).length) html += `<div style="margin-top:16px">${panel(tipT("Loans", FIN_TIPS.loans), table([
    { h: "Borrowed", cls: "num", f: (r) => fMoney(r.amount) }, { h: "Still owed", cls: "num", f: (r) => (isNum(r.owed) ? fMoney(Math.max(0, r.owed)) : "—") },
    { h: "Rate", cls: "num", f: (r) => (isNum(r.rate) ? fNum(100 * r.rate, 2) + "%" : "—") }, { h: "From", cls: "num nowrap", f: (r) => fDate(r.start) },
    { h: "To", cls: "num nowrap", f: (r) => fDate(r.end) },
  ], f.loans))}</div>`;
  if ((f.crimes || []).length) html += `<div style="margin-top:16px">${panel(tipT("Financial crimes", FIN_TIPS.crimes), table([
    { h: "What", f: (r) => `${esc(nice(r.type || ""))}${r.role ? ` <span class="muted small">${esc(nice(r.role))}</span>` : ""}` },
    { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) }, { h: "From", cls: "num nowrap", f: (r) => fDate(r.start) }, { h: "To", cls: "num nowrap", f: (r) => fDate(r.end) },
    { h: "A month", cls: "num", f: (r) => fMoney(r.per_month) }, { h: "Taken in all", cls: "num", f: (r) => fMoney(r.total) },
    { h: "Caught", cls: "num nowrap", f: (r) => (r.caught ? fDate(r.caught) : "—") }, { h: "Status", f: (r) => esc(nice(r.status || "")) },
  ], f.crimes))}</div>`;
  if ((f.gains || []).length) html += `<div style="margin-top:16px">${panel(tipT("Capital gains", FIN_TIPS.gains), table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Sold for", cls: "num", f: (r) => fMoney(r.proceeds) }, { h: "Cost", cls: "num", f: (r) => fMoney(r.cost) },
    { h: "Gain", cls: "num", f: (r) => finAmt((r.proceeds || 0) - (r.cost || 0), (r.proceeds || 0) >= (r.cost || 0) ? "pos" : "neg") },
  ], f.gains))}</div>`;
  return html;
}

// ------------------------------------------------------------------ 16.5: languages and syndicate shares on a person
function personMorePanels(d) {
  const sh = d.syndicate_shares || [];
  return sh.length ? `<div style="margin-top:16px">${panel(`Syndicate shares <span class="muted small">${fNum(sh.length)}</span>`, table([
    { h: "Horse", f: (r) => `${L.horse(r.horse_id, r.horse)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Shares", cls: "num", f: (r) => `${fNum(r.shares)} <span class="muted small">of ${fNum(r.of)}</span>` }, { h: "Paid", cls: "num", f: (r) => fMoney(r.paid) },
    { h: "Bought", cls: "num nowrap", f: (r) => fDate(r.date) }, { h: "Managed by", f: (r) => L.stable(r.stable_id, r.stable) },
    { h: "Syndicate", f: (r) => `<span class="badge ${r.status === "active" ? "good" : ""}">${esc(nice(r.status))}</span>` },
  ], sh), "Horses they hold syndicate shares in")}</div>` : "";
}
const langChips = (l) => (l || []).map((x) => `<span class="lang" data-tip="${esc(x.language)} · skill ${fNum(x.skill, 0)}"><i style="width:${Math.max(4, Math.min(100, x.skill || 0))}%"></i>${esc(x.language)}</span>`).join("");

// ------------------------------------------------------------------ 16.5: a jockey's season
const SEASON_DELTA = (a, b, fmt, pctPts) => {
  if (!isNum(a) || !isNum(b)) return "";
  const d = a - b;
  if (Math.abs(d) < 1e-9) return '<span class="muted">same as then</span>';
  return `<span class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${pctPts ? fNum(Math.abs(d) * 100, 1) + " pts" : fmt(Math.abs(d))}</span>`;
};
async function jockeySeasonPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, s] = await Promise.all([api("person/" + id), api(`jockey_season/${id}?${seasonQS(false)}` + (q.year ? "&year=" + q.year : ""))]);
  let html = personHead(d, "season");
  const n = s.now, pv = s.prev, ps = s.prev_same;
  const cmp = ps || pv, cmpLab = ps ? `this time last season` : `last season`;
  html += `<div class="filters" style="margin:4px 0 12px">${select("year", { year: String(s.year) }, (s.years || []).map((y) => [String(y.key), `Season ${y.label}`]))}
    <span class="small muted">${seasonText().replace(/^./, (x) => x.toUpperCase())} (<a href="#/settings?s=season">change in Settings</a>) · compared with ${ps ? "the same point of " : ""}${esc(s.prev_label)}</span></div>`;
  html += tiles([
    ["Rides", fNum(n.rides), SEASON_DELTA(n.rides, cmp.rides, fNum) + ` <span class="muted small">vs ${fNum(cmp.rides)} ${cmpLab}</span>`],
    ["Wins", fNum(n.wins), SEASON_DELTA(n.wins, cmp.wins, fNum) + ` <span class="muted small">vs ${fNum(cmp.wins)}</span>`],
    ["Strike rate", isNum(n.strike) ? fNum(n.strike * 100, 1) + "%" : "—", SEASON_DELTA(n.strike, cmp.strike, null, true) + (isNum(cmp.strike) ? ` <span class="muted small">vs ${fNum(cmp.strike * 100, 1)}%</span>` : "")],
    ["Placed (top 3)", isNum(n.place_rate) ? fNum(n.place_rate * 100, 1) + "%" : "—", `${fNum(n.places)} rides` + (isNum(cmp.place_rate) ? ` · <span class="muted small">vs ${fNum(cmp.place_rate * 100, 1)}%</span>` : "")],
    ["Prize money", fMoneyShort(n.prize), SEASON_DELTA(n.prize, cmp.prize, fMoneyShort) + ` <span class="muted small">vs ${fMoneyShort(cmp.prize)}</span>`],
    ["Group & Listed wins", fNum(n.stakes), `vs ${fNum(cmp.stakes)} ${cmpLab}`],
  ]);
  const grp = (title, list, first, note) => panel(title, table([
    { h: first, f: (r) => r.label_html || esc(r.label || "—") },
    { h: "Rides", cls: "num", f: (r) => fNum(r.rides) }, { h: "Wins", cls: "num", f: (r) => fNum(r.wins) },
    { h: "Strike", cls: "num", f: (r) => `<span class="${r.strike >= (n.strike || 0) + 0.05 ? "up" : r.strike <= (n.strike || 0) - 0.05 ? "dn" : ""}">${fNum((r.strike || 0) * 100, 0)}%</span>` },
    { h: "Placed", cls: "num", f: (r) => `${fNum(100 * r.places / r.rides, 0)}%` }, { h: "Prize", cls: "num", f: (r) => fMoneyShort(r.prize) },
  ], list, { empty: "No rides." }), note || "");
  (s.by_course || []).forEach((r) => (r.label_html = L.course(r.key, r.label)));
  (s.trainers || []).forEach((r) => (r.label_html = L.person(r.key, r.label)));
  (s.horses || []).forEach((r) => (r.label_html = L.horse(r.key, r.label)));
  (s.stables || []).forEach((r) => (r.label_html = L.stable(r.key, r.label)));
  html += `<div class="grid cols-2" style="margin-top:16px">${grp("By course", s.by_course, "Course", "Green: well above your strike rate · red: well below")}
    <div>${grp("By distance", s.by_distance, "Distance")}<div style="margin-top:16px">${grp("By track", s.by_track, "Track")}</div></div></div>`;
  html += `<div class="grid cols-3" style="margin-top:16px">${grp("Best partnerships: trainers", s.trainers, "Trainer")}${grp("Horses", s.horses, "Horse")}${grp("Stables", s.stables, "Stable")}</div>`;
  if ((s.months || []).length) {
    const mx = Math.max(...s.months.map((m) => m.rides), 1);
    html += `<div style="margin-top:16px">${panel("Month by month", `<div class="ms-bars">${s.months.map((m) => `<div class="ms-m" data-tip="${fNum(m.rides)} rides · ${fNum(m.wins)} wins">
      <div class="ms-col"><i class="r" style="height:${100 * m.rides / mx}%"></i><i class="w" style="height:${100 * m.wins / mx}%"></i></div>
      <span>${MONTHS[m.month - 1] || ""}</span></div>`).join("")}</div>
      <div class="small muted" style="margin-top:6px"><span class="ms-key r"></span> rides <span class="ms-key w"></span> wins</div>`)}</div>`;
  }
  html += `<div class="grid cols-2" style="margin-top:16px">${panel(`Booked rides <span class="muted small">${fNum((s.upcoming || []).length)}</span>`, table([
      { h: "Date", cls: "nowrap", f: (r) => fDate(r.race_time) }, { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
      { h: "Course", f: (r) => L.course(r.course_id, r.course) }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "For", f: (r) => L.stable(r.stable_id, r.stable) },
    ], s.upcoming || [], { empty: "No rides booked." }), "Races they're down to ride in")}
    ${panel(`Ride offers <span class="muted small">${fNum((s.offers || []).length)}</span>`, table([
      { h: "Offered", cls: "nowrap", f: (r) => fDate(r.offered) }, { h: "Race", f: (r) => (r.race_id ? L.race(r.race_id, r.race) : "—") }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
      { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) }, { h: "Fee", cls: "num", f: (r) => fMoney(r.fee) },
      { h: "Win chance", cls: "num", f: (r) => (isNum(r.win_pct) ? fNum(r.win_pct, 1) + "%" : "—") },
      { h: "Status", f: (r) => `<span class="badge ${/accept/.test(r.status) ? "good" : /pend|open|offer/.test(r.status) ? "warn" : ""}">${esc(nice(r.status))}</span>` },
    ], s.offers || [], { empty: "No ride offers." }), "Offers from stables to ride their horses")}</div>`;
  return html;
}

// ------------------------------------------------------------------ 16.5: compare two horses or two people side by side
async function comparePage(route) {
  const q = route.q || {}, kind = q.kind === "person" ? "person" : "horse";
  const ids = [q.a, q.b].map((x) => (x && /^-?\d+$/.test(x) ? x : ""));
  const load = (id) => (id ? (kind === "horse" ? Promise.all([api("horse/" + id), api("horse_more/" + id).catch(() => ({})), api("horse_fans/" + id).catch(() => ({}))]) : api("person/" + id)) : Promise.resolve(null));
  const [A, B] = await Promise.all(ids.map(load));
  let html = `<div class="page-head"><div><h1>Compare ${kind === "horse" ? "horses" : "people"}</h1><div class="sub">Pick two to see them side by side · ${seg("kind", q, [["horse", "Horses"], ["person", "People"]], "horse")}</div></div></div>`;
  const pick = (slot, data) => {
    const name = data ? (kind === "horse" ? data[0].horse.horse_name : data.person.person_full_name) : "";
    return `<div class="cmp-pick" data-slot="${slot}"><input type="text" class="cmp-in" placeholder="Search ${kind === "horse" ? "horses" : "people"}…" value="${esc(name)}" aria-label="Choose ${slot === "a" ? "the first" : "the second"}"><div class="cmp-res"></div></div>`;
  };
  const rowsH = (d) => {
    if (!d) return null;
    const [x, m, f] = d, h = x.horse, res = x.results || [], w = res.filter((r) => r.rank === 1).length, pl = res.filter((r) => r.rank && r.rank <= 3).length;
    const rk = (m || {}).rankings || {};
    return {
      head: L.horse(h.horse_horse_id, h.horse_name),
      v: [["Sex", esc(h.horse_gender || "")], ["Age", fNum(age(h.horse_birth_date, h.horse_deceased_date))], ["Stable", x.stable ? L.stable(x.stable.id, x.stable.name) : "—"],
        ["Sire", x.sire ? L.horse(x.sire.id, x.sire.name) : "—"], ["Dam", x.dam ? L.horse(x.dam.id, x.dam.name) : "—"],
        ["Rating", h.horse_international_rating, fNum], ["Peak rating", h.horse_peak_rating, fNum], ["Starts", res.length, fNum], ["Wins", w, fNum],
        ["Strike rate", res.length ? w / res.length : null, (v) => fNum(v * 100, 1) + "%"], ["Placed", res.length ? pl / res.length : null, (v) => fNum(v * 100, 1) + "%"],
        ["G1 wins", h.horse_g1_wins, fNum], ["Earnings", h.horse_career_earnings, fMoneyShort], ["Value", h.horse_value_calculated, fMoneyShort],
        ["Speed", h.horse_speed, (v) => fNum(v, 1)], ["Stamina", h.horse_stamina, (v) => fNum(v, 1)], ["Acceleration", h.horse_acceleration, (v) => fNum(v, 1)], ["Strength", h.horse_strength, (v) => fNum(v, 1)],
        ["Intelligence", h.horse_intelligence, (v) => fNum(v, 1)], ["Temperament", h.horse_temperament, (v) => fNum(v, 1)],
        ["Fans", (f || {}).fans, fShortN], ["World rank by fans", (f || {}).rank, (v) => "#" + fNum(v), true],
        ["Earnings rank", rk.career, pctTop, true], ["Pedigree", rk.pedigree, pctBetter], ["Foals", x.offspring_total, fNum]],
    };
  };
  const rowsP = (d) => {
    if (!d) return null;
    const p = d.person, j = (d.jobs || []).find((x) => !x.end);
    const st = p.person_jockey_starts, wn = p.person_jockey_wins;
    return {
      head: L.person(p.person_person_id, p.person_full_name),
      v: [["Age", fNum(age(p.person_birth_date, p.person_deceased_date))], ["Job now", j ? `${esc(j.role)} at ${L.stable(j.stable_id, j.stable)}` : "—"],
        ["Fame", p.person_fame_calculated, (v) => fNum(v, 0)], ["Reputation", p.person_reputation, (v) => fNum(v, 1)],
        ["Rides", st, fNum], ["Wins as jockey", wn, fNum], ["Strike rate", st ? wn / st : null, (v) => fNum(v * 100, 1) + "%"], ["Jockey prize money", p.person_jockey_winnings, fMoneyShort],
        ["Jockey skill", p.person_jockey_skill, (v) => fNum(v, 1)], ["Trainer wins", p.person_trainer_wins, fNum], ["Trainer skill", p.person_trainer_skill, (v) => fNum(v, 1)],
        ["Head trainer wins", p.person_head_trainer_wins, fNum], ["Manager skill", p.person_manager_skill, (v) => fNum(v, 1)],
        ["Awards", (d.awards || []).length, fNum], ["Languages", (d.languages || []).map((l) => esc(l.language)).join(", ") || "—"],
        ["Owns", (d.owns || []).map((s) => L.stable(s.id, s.name)).join(", ") || "—"]],
    };
  };
  const R = [A, B].map(kind === "horse" ? rowsH : rowsP);
  let body = `<div class="cmp-grid"><div></div><div>${pick("a", A)}</div><div>${pick("b", B)}</div>`;
  if (R[0] || R[1]) {
    const base = (R[0] || R[1]).v;
    body += `<div></div><div class="cmp-h">${R[0] ? R[0].head : ""}</div><div class="cmp-h">${R[1] ? R[1].head : ""}</div>`;
    base.forEach((row, i) => {
      const [lab, , fmt, lowBetter] = row;
      const va = R[0] ? R[0].v[i][1] : null, vb = R[1] ? R[1].v[i][1] : null;
      const cell = (v, o) => {
        if (!fmt) return v ?? "—";
        if (!isNum(v)) return '<span class="muted">—</span>';
        const better = isNum(o) && v !== o && (lowBetter ? v < o : v > o);
        return `<span class="${better ? "cmp-best" : ""}">${fmt(v)}</span>`;
      };
      body += `<div class="cmp-l">${lab}</div><div>${cell(va, vb)}</div><div>${cell(vb, va)}</div>`;
    });
  }
  body += `</div>`;
  html += panel("Side by side", body, "The better figure of the two is in bold green");
  return html;
}
comparePage.after = (route) => {
  const q = route.q || {}, kind = q.kind === "person" ? "person" : "horse";
  $$(".cmp-pick").forEach((box) => {
    const inp = $(".cmp-in", box), res = $(".cmp-res", box);
    let t = null;
    inp.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const v = inp.value.trim();
        if (v.length < 2) { res.innerHTML = ""; return; }
        const r = ((await api("search?q=" + encodeURIComponent(v))).results || []).filter((x) => x.type === kind);
        res.innerHTML = r.slice(0, 8).map((x) => `<button type="button" data-id="${x.id}">${esc(x.name)} <span class="muted small">${esc(x.extra || "")}</span></button>`).join("") || '<div class="muted small">No matches.</div>';
      }, 200);
    });
    res.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-id]");
      if (b) go(["compare"], { ...q, kind, [box.dataset.slot]: b.dataset.id });
    });
  });
};

// ------------------------------------------------------------------ 16.5: saved views on lists (kept as favourites)
function savedViewsBar() {
  const path = (location.hash.replace(/^#/, "").split("?")[0] || "/");
  const mine = getFavs().filter((f) => normHash(f.h).replace(/^#/, "").split("?")[0] === path && normHash(f.h).includes("?"));
  return `<div class="sv-bar">${mine.map((f) => `<a class="sv-chip${normHash(f.h) === normHash(location.hash) ? " on" : ""}" href="${esc(f.h)}">${esc(f.t)}</a>`).join("")}
    <button type="button" class="btn sm" data-save-view data-tip="Keep these filters and this sort as a saved view in your favourites">☆ Save this view</button></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-save-view]");
  if (!b) return;
  const bar = b.closest(".sv-bar");
  if ($(".sv-new", bar)) return;
  const wrap = document.createElement("span");
  wrap.className = "sv-new";
  wrap.innerHTML = `<input type="text" maxlength="80" placeholder="Name this view, e.g. My stallions" aria-label="Name for this view"><button type="button" class="btn sm primary">Save</button>`;
  b.replaceWith(wrap);
  const inp = $("input", wrap);
  inp.focus();
  const save = () => {
    const name = inp.value.trim() || pageTitle();
    const h = normHash(location.hash), list = getFavs().filter((f) => normHash(f.h) !== h);
    list.push({ h, t: name, ic: favIcon(h) });
    setFavs(list);
    toast(`<span class="fav-star-t">★</span> Saved <b>${esc(name)}</b>: it's in your favourites`, null, 4000);
    render();
  };
  $("button", wrap).addEventListener("click", save);
  inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") save(); else if (ev.key === "Escape") render(); });
});

// ------------------------------------------------------------------ 16.5: alerts on Home
const ALERT_META = {
  offer: ["Ride offer to answer", "mail"], ride: ["Riding soon", "flag"], sponsor_end: ["Sponsor deal ending", "badge"], farm_sponsor_end: ["Farm sponsor ending", "badge"],
  fan: ["Fan milestone", "users"], qualified: ["Qualified", "trophy"],
};
function alertsPanel(a) {
  const list = (a && a.alerts) || [];
  if (!list.length) return "";
  const now = a.now;
  const when = (t) => { const d = Math.floor(t / 86400) - Math.floor(now / 86400); return d === 0 ? "today" : d > 0 ? `in ${d} day${d === 1 ? "" : "s"}` : `${-d} day${d === -1 ? "" : "s"} ago`; };
  const line = (x) => {
    switch (x.kind) {
      case "offer": return `${L.horse(x.horse_id, x.horse)} in ${x.race_id ? L.race(x.race_id, x.race) : "a race"} · ${fMoney(x.fee)} fee · answer ${when(x.date)}`;
      case "ride": return `${L.horse(x.horse_id, x.horse)} in ${L.race(x.race_id, x.race)} ${grade(x.grade)} · ${when(x.date)} (${fDate(x.date)})`;
      case "sponsor_end": return `${L.horse(x.horse_id, x.horse)}'s deal with <b>${esc(x.brand)}</b> (${fMoneyShort(x.monthly)}/mo) ends ${when(x.date)}`;
      case "farm_sponsor_end": return `${L.stable(x.stable_id, x.stable)}'s deal with <b>${esc(x.brand)}</b> (${fMoneyShort(x.monthly)}/mo) ends ${when(x.date)}`;
      case "fan": return `${L.horse(x.horse_id, x.horse)}: ${esc(x.subject || "")} · ${when(x.date)} · <a href="#/horse/${x.horse_id}/fans">fans</a>`;
      case "qualified": return `${L.horse(x.horse_id, x.horse)} ${x.type === "qualifier" ? "qualified for" : "earned points towards"} <b>${esc(x.target)}</b> in ${esc(x.source || "")} · ${when(x.date)}`;
      default: return "";
    }
  };
  return `<section class="panel alerts"><div class="panel-head"><h2>For you <span class="muted small">${fNum(list.length)}</span></h2><span class="note">Rides, offers, sponsor deals ending in the next 60 days, fan milestones and qualifying in the last month or two</span></div>
    <ul class="al-list">${list.slice(0, 14).map((x) => `<li class="al-${x.kind}"><span class="al-ic">${tagIc((ALERT_META[x.kind] || ["", "tag"])[1])}</span><b class="al-k">${(ALERT_META[x.kind] || [x.kind])[0]}</b><span class="al-t">${line(x)}</span></li>`).join("")}</ul>
    ${list.length > 14 ? `<div class="small muted">and ${fNum(list.length - 14)} more</div>` : ""}</section>`;
}

// ------------------------------------------------------------------ 16.5: back up and bring back your notes and tags (Settings → Tags)
function notesBackupPanel() {
  return `<div style="margin-top:16px">${panel("Back up your notes and tags", `<div class="nb">
    <a class="btn" href="/api/notes/export" download>Download a backup</a>
    <label class="btn">Bring back a backup…<input type="file" id="nb-file" accept=".json,application/json" hidden></label>
    <label class="small"><input type="checkbox" id="nb-replace"> Replace what's here (otherwise the backup is added to your notes)</label>
    <span class="small muted" id="nb-state"></span></div>
    <p class="small muted" style="margin:8px 0 0">The backup is one file with every tag, note and date. Bringing one back never doubles up a note you already have.</p>`)}</div>`;
}
document.addEventListener("change", async (e) => {
  if (e.target.id !== "nb-file" || !e.target.files.length) return;
  const st = $("#nb-state"), f = e.target.files[0];
  st.textContent = "Reading…";
  try {
    const data = JSON.parse(await f.text());
    const r = await fetch("/api/notes/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data, mode: $("#nb-replace").checked ? "replace" : "merge" }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't bring that back.");
    apiCacheClear();
    await loadNotes();
    st.textContent = `Done: ${fNum(j.notes_added)} note${j.notes_added === 1 ? "" : "s"} added from ${fNum(j.horses)} horse${j.horses === 1 ? "" : "s"}.`;
  } catch (er) { st.textContent = er instanceof SyntaxError ? "That isn't an HRM Viewer notes backup." : er.message; }
  e.target.value = "";
});

// a horse's Fans, sponsors & notes tab: what the save records about its fans and sponsors, and your own notes and tags
const FAN_KIND = { website: ["Fan website", "globe"], club: ["Supporters' club", "users"], trips: ["Fan club trip", "bus"], superfans: ["Superfans", "heart"], fans: ["Fans", "users"], merch: ["Merchandise deal", "bag"] };
async function horseFansPage(id) {
  const [d, f] = await Promise.all([api("horse/" + id), api("horse_fans/" + id)]);
  let html = horseHead(d, "fans");
  const sp = f.sponsors || [], now = sp.find((x) => x.current), inbox = f.inbox || [];
  const merch = inbox.filter((m) => m.kind === "merch"), merchSum = merch.reduce((a, m) => a + (+m.payout || 0), 0);
  const paid = sp.reduce((a, x) => a + (x.paid || 0), 0);
  const st = fanStep(f.band), stWas = st ? fanWas(st[0], f.rank, f.died) : "";
  html += tiles([
    ["Fans", fShortN(f.fans), f.died ? "When it died" : "Now"],
    ["World rank by fans", f.died ? "—" : isNum(f.rank) ? "#" + fNum(f.rank) : "—", f.died ? "Living horses only" : `of ${fNum(f.of)} living horses with fans`],
    ["Fan level", st ? esc(st[1]) : "—", st ? (stWas ? `Best reached: top ${st[0]} · <b class="fl-not">not any more</b> (${stWas})` : `Best reached: top ${st[0]} · still there`) : "Not yet in the top 100"],
    ["Sponsor now", now ? esc(now.brand) : "None", now ? `${fMoneyShort(now.monthly)} a month · ${esc(now.industry || "")}` : sp.length ? `${fNum(sp.length)} in the past` : ""],
    ["Sponsorship paid", fMoneyShort(paid), `${fNum(sp.length)} sponsor${sp.length === 1 ? "" : "s"} in all`],
    merch.length ? ["Merchandise offers", fNum(merch.length), merchSum ? fMoneyShort(merchSum) + " offered in all" : ""] : null,
  ]);
  // the fan steps, as a ladder
  const ladder = (f.levels || []).slice().map((l) => {
    const ic = (FAN_STEPS.find((x) => x[0] === l.top) || [])[2];
    const msg = inbox.find((m) => ({ 100: "website", 50: "club", 20: "trips", 10: "superfans" })[l.top] === m.kind);
    const was = l.reached ? fanWas(l.top, f.rank, f.died) : "";
    return `<li class="fl-step${l.reached ? " on" : ""}${was ? " was" : ""}"><span class="fl-dot">${tagIc(ic)}</span><div><b>${esc(l.label)}</b> <span class="muted small">top ${l.top}</span>${was ? ` <span class="fl-not">Not any more · ${was}</span>` : ""}
      <div class="small muted">${esc(l.about.replace(/ \(top \d+ by fans\)$/, ""))}${msg ? ` · <span class="fl-when">${fDate(msg.date)}</span>` : ""}</div></div></li>`;
  }).join("");
  const ladderPanel = panel("Fan milestones", `<ol class="fl">${ladder}</ol>
    <p class="small muted fl-foot">The save keeps the best world fan ranking each horse has reached, so this works for every horse; steps marked <i>Not any more</i> are ones it has since dropped out of. For your own horses, the dates come from your inbox.</p>`,
    st ? `Reached top ${st[0]}${f.died ? "" : isNum(f.rank) ? ` · #${fNum(f.rank)} now` : " · unranked now"}` : "Not reached yet");
  html += `<div class="hf-layout"><div class="hf-main">${ladderPanel}`;
  // sponsors
  html += `<div style="margin-top:16px">${panel(`Sponsors <span class="muted small">${fNum(sp.length)}</span>`, table([
    { h: "Sponsor", f: (r) => `<b>${esc(r.brand)}</b>${r.current ? ' <span class="badge good">Now</span>' : ""}` },
    { h: "Industry", f: (r) => esc(r.industry || "—") },
    { h: "A month", cls: "num", f: (r) => fMoney(r.monthly) },
    { h: "Win bonus", cls: "num", f: (r) => (isNum(r.bonus) ? fNum(r.bonus * 100, 0) + "%" : "—") },
    { h: "From", cls: "num nowrap", f: (r) => fDate(r.start) },
    { h: "To", cls: "num nowrap", f: (r) => (r.current ? `<span class="muted">${fDate(r.end)}</span>` : fDate(r.end)) },
    { h: "Wins in contract", cls: "num", f: (r) => fNum(r.wins) },
    { h: "Paid", cls: "num", f: (r) => `<b>${fMoney(r.paid)}</b>` },
  ], sp, { empty: "No sponsors yet." }), "Brand deals: a monthly payment, plus a bonus for wins")}</div>`;
  // the player's inbox
  if (inbox.length || d.stable && d.stable.id === ((STATUS && STATUS.meta) || {}).player_stable_id) {
    html += `<div style="margin-top:16px">${panel("From your inbox", table([
      { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
      { h: "What", f: (r) => { const k = FAN_KIND[r.kind] || [r.kind, "tag"]; return `<span class="tg auto">${tagIc(k[1])}${esc(k[0])}</span>`; } },
      { h: "Message", f: (r) => esc(r.subject || "") },
      { h: "Fans then", cls: "num", f: (r) => esc(r.fans || "—") },
      { h: "Rank then", cls: "num", f: (r) => (isNum(r.rank) ? "#" + fNum(r.rank) : "—") },
      { h: "Money", cls: "num", f: (r) => (isNum(+r.payout) && r.payout ? `${fMoney(+r.payout)} <span class="muted small">offered</span>` : isNum(r.cost) && r.cost ? `${fMoney(r.cost)} <span class="muted small">asked</span>` : "—") },
      { h: "Replied", f: (r) => (r.replied ? "Yes" : '<span class="muted">No</span>') },
    ], inbox.slice().reverse(), { empty: "No fan or merchandise messages about this horse." }), "Fan and merchandise messages about this horse")}</div>`;
  }
  html += `</div><aside class="hf-side">${horseTagsPanel(f.id)}${horseNotesPanel(f.id)}</aside></div>`;
  return html;
}
// 16.7.16: three generations of pedigree on a horse's Overview, with a few facts about the family beside it
function horsePed3(d) {
  const P = d.ped3 || {}, t = P.tree || {}, h = d.horse;
  const rec = (x) => (x ? `${fNum(x.starts)}: ${fNum(x.wins)} win${x.wins === 1 ? "" : "s"}${x.earnings ? ` · ${fMoneyShort(x.earnings)}` : ""}${x.g1 ? ` · ${fNum(x.g1)} G1` : ""}` : "");
  const ROLE = { s: "Sire", d: "Dam", ss: "Sire's sire", sd: "Sire's dam", ds: "Dam's sire", dd: "Dam's dam" };
  const box = (path) => {
    const x = t[path], g = path.length;
    const row = path.split("").reduce((r, c, i) => r + (c === "d" ? 2 ** (3 - i - 1) : 0), 0) + 1;      // which of the 8 rows it starts on
    return `<div class="p g${g} ${path.slice(-1) === "s" ? "m" : "f"}" style="grid-column:${g};grid-row:${row} / span ${2 ** (3 - g)}">
      ${ROLE[path] ? `<div class="r">${ROLE[path]}</div>` : ""}${x ? L.horse(x.id, x.name) : '<span class="muted">Unknown</span>'}
      ${x && g < 3 && x.starts ? `<div class="sub">${rec(x)}</div>` : ""}${x && g === 3 && x.g1 ? `<div class="sub">${fNum(x.g1)} G1</div>` : ""}</div>`;
  };
  const paths = ["s", "d", "ss", "sd", "ds", "dd", "sss", "ssd", "sds", "sdd", "dss", "dsd", "dds", "ddd"];
  const chart = `<div class="ped3">${paths.map(box).join("")}</div>`;
  return panel("Pedigree", chart, `<a href="#/horse/${h.horse_horse_id}/pedigree">Full pedigree</a>`, "compact");
}
// 16.21.2: when an in-foal mare's foal is due, how long to go (game time), and who covered her
function dueIn(ts) {
  if (!isNum(ts)) return "";
  const days = Math.round((ts - GD()) / 86400);
  if (days < 0) return `${fNum(-days)} day${days === -1 ? "" : "s"} overdue`;
  if (days === 0) return "due today";
  if (days < 120) return `in ${fNum(days)} day${days === 1 ? "" : "s"}`;
  return `in about ${fNum(Math.round(days / 30.44))} months`;
}
const dueText = (p) => `Yes${p.twins ? " (twins)" : ""}${isNum(p.due) ? `, due <b>${fDate(p.due)}</b> <span class="muted small">${dueIn(p.due)}</span>` : ""}${p.sire_id ? `<br><span class="small">by ${L.horse(p.sire_id, p.sire)}${p.foal_name ? ` · foal to be named ${esc(p.foal_name)}` : ""}</span>` : ""}`;
async function horsePage(id) {
  const runnerBaseP = api(`runner?horse=${id}`).catch((err) => ({ _err: err }));
  const d = await api("horse/" + id);      // (16.9.1: no longer asks for horse_more, which this tab doesn't show)
  const h = d.horse;
  const res = d.results || [];
  const wins = res.filter((r) => r.rank === 1).length, seconds = res.filter((r) => r.rank === 2).length, thirds = res.filter((r) => r.rank === 3).length;
  let html = horseHead(d, "overview");
  html += tiles([
    ["Rating", fNum(h.horse_international_rating), `Peak ${fNum(h.horse_peak_rating)}`],
    ["Career earnings", fMoneyShort(h.horse_career_earnings)],
    ["Record", `${res.length}: ${wins}-${seconds}-${thirds}`, `Strike rate ${pct(wins, res.length)}`],
    ["Group wins", `${fNum(h.horse_g1_wins)} · ${fNum(h.horse_g2_wins)} · ${fNum(h.horse_g3_wins)}`, `G1 · G2 · G3 · Listed ${fNum(h.horse_listed_wins)}`],
    ["Value", fMoneyShort(h.horse_value_calculated)],
    ["Form", esc(h.horse_form || "—"), `Condition ${fNum(h.horse_condition)}%`],
  ]);

  const ppl = d.people || {};
  const pp = (k) => (ppl[k] ? L.person(ppl[k].id, ppl[k].name) : "—");
  const connections = kv([
    ["Stable", d.stable ? L.stable(d.stable.id, d.stable.name) : "—"],
    ["Manager", pp("horse_manager_id")], ["Head trainer", pp("horse_head_trainer_id")], ["Trainer", pp("horse_trainer_id")],
    ["Preferred jockey", pp("horse_prefered_jockey_id")], ["Caretaker", pp("horse_caretaker_id")],
    ["Running instruction", esc(h.horse_running_style_instruction || "—")],
  ]);
  const physical = kv([
    ["Breed", esc(h.horse_breed)], ["Colour", esc(h.horse_color)], ["Height", fHeight(h.horse_height)], ["Weight", fWeight(h.horse_weight)],
    ["Grade", fNum(h.horse_grade)],
    ["Stud fee", h.horse_stud_fee ? fMoney(h.horse_stud_fee) : "—"], ["In foal", d.in_foal ? dueText(d.in_foal) : h.horse_is_pregnant && h.horse_is_pregnant !== "0" && h.horse_is_pregnant !== "false" ? (isNum(h.horse_is_pregnant) && h.horse_is_pregnant > 1e8 ? `Yes, due ${fDate(h.horse_is_pregnant)}` : "Yes") : "No"],
  ]);

  // 16.7.16: every stable that has owned the horse, what it paid and whether that was at auction
  const own = d.owners || [];
  const HOW_TXT = { first: "Bred", auction: "Auction", private: "Private", free: '<span title="No money changed hands">Free</span>' };
  const owners = own.length ? table([
    // 16.8.6: kept simple (owner, from, paid, how); the current owner is in bold and an auction links to its sale
    { h: "Owner", f: (r) => { const n = r.stable_id ? L.stable(r.stable_id, r.stable) : esc(r.stable || "—"); return r.now ? `<b>${n}</b>` : n; } },
    { h: "From", cls: "num nowrap", f: (r) => fDate(r.from) },
    { h: "Paid", cls: "num nowrap", f: (r) => (r.how === "first" ? '<span class="muted">—</span>' : fMoney(r.price || 0)) },
    { h: "How", cls: "nowrap", f: (r) => (r.how === "auction" && r.sale_id ? `<a href="#/auction/${r.sale_id}" title="${esc(r.sale || "")}${r.house ? " · " + esc(r.house) : ""}">Auction</a>` : HOW_TXT[r.how] || "") },
  ], own, { noOwn: true }) : '<div class="empty">No owners recorded.</div>';

  // 16.8.6: Physical and Connections on one line; below, the pedigree (three quarters) beside Owners
  html += `<div class="hp-trio hp-duo">${panel("Physical", physical, "", "compact")}${panel("Connections", connections, "", "compact")}</div>`;
  html += `<div class="hp-pedrow">${horsePed3(d)}${panel("Owners", owners, "", "compact owners")}</div>`;
  const ent = (d.entries || []).slice().sort((x, y) => (x.race_time || 0) - (y.race_time || 0));
  if (ent.length) {
    html += `<div style="margin-top:16px">${panel("Upcoming races", table([
      { h: "Date", cls: "nowrap", f: (r) => fDateTime(r.race_time) },
      { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
      { h: "Course", f: (r) => L.course(r.course_id, r.course) },
      { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
      { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
      { h: "Purse", cls: "num", f: (r) => fMoney(r.purse) },
    ], ent))}</div>`;
  }
  // form guide (the same details as the race-page runner panel)
  const next = ent[0];
  let fg = "";
  try {
    let f;
    if (!next && String(h.horse_horse_id) === String(id)) {
      f = await runnerBaseP;
      if (f && f._err) throw f._err;
    } else {
      f = await api(`runner?horse=${h.horse_horse_id}` + (next ? `&race=${next.race_id}` : ""));
    }
    if (f) fg = panel("Form guide", `<div class="rpanel hp">${renderRunnerPanel(f, { noRuns: true, noPeople: true, condLabel: "next start's conditions", byDistance: res })}</div>`,
      next ? `For next start: ${L.race(next.race_id, next.race_name)} · ${fDate(next.race_time)}` : "Career summary");
  } catch (err) {
    if (err && err.name === "AbortError") throw err;
    fg = panel("Form guide", `<div class="err-box">${esc(err.message)}</div>`);
  }
  if (fg) html += `<div style="margin-top:16px">${fg}</div>`;

  // the last five starts; every start, and the horse's trials, are on the Races & trials tab (16.7.11)
  html += `<div style="margin-top:16px">${panel("Last 5 starts", table(raceRecordCols(), res.slice(0, 5), { rowClass: (r) => (r.rank === 1 ? "win" : ""), empty: "No races yet." }),
    res.length ? `<a href="#/horse/${h.horse_horse_id}/races">All ${fNum(res.length)} starts &amp; trials</a>` : `<a href="#/horse/${h.horse_horse_id}/races">Trials</a>`)}</div>`;

  // track records set by this horse: still standing, and broken since
  const trs = d.track_records || [], held = trs.filter((r) => r.current), former = trs.filter((r) => !r.current);
  const trWhere = (r) => `${L.course(r.course_id, r.course)} <span class="muted small">${esc(r.track || "")}</span>`;
  const trCols = [
    { h: "Racecourse", f: trWhere },
    { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
    { h: "Time", cls: "num", f: (r) => `<b>${fTime(r.time)}</b>` },
    { h: "Improved by", cls: "num", f: (r) => (isNum(r.prev_best) ? `${(r.prev_best - r.time).toFixed(2)}s` : '<span class="muted">first</span>') },
    { h: "Set", cls: "nowrap", f: (r) => fDate(r.date) },
    { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
    { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
  ];
  const trHeld = held.length ? table(trCols.concat([{ h: "Standing for", cls: "num", f: (r) => fDays(Math.max(0, Math.floor((GD() - r.date) / 86400))) }]), held)
    : '<div class="empty">This horse doesn\'t hold any course records right now.</div>';
  const trFormer = former.length ? table(trCols.concat([
    { h: "Broken by", f: (r) => (r.broken_by ? `${r.broken_by.horse_id === h.horse_horse_id ? "<b>itself</b>" : L.horse(r.broken_by.horse_id, r.broken_by.horse)} <span class="muted small">${fTime(r.broken_by.time)} · ${L.race(r.broken_by.race_id, fDate(r.broken_by.date))}</span>` : "—") },
    { h: "Held for", cls: "num", f: (r) => (r.broken_by ? fDays(Math.floor((r.broken_by.date - r.date) / 86400)) : "—") },
    { h: "Record now", f: (r) => (r.record_now ? `${fTime(r.record_now.time)} <span class="muted small">${L.horse(r.record_now.horse_id, r.record_now.horse)}</span>` : "—") },
  ]), former) : '<div class="empty">No earlier course records.</div>';
  const srs = d.section_records || [];
  const srBlock = srs.length ? `<div class="rp-h">Sectional records held <span class="muted small">· fastest ever for that section at that course and distance</span></div>` + table([
    { h: "Racecourse", f: trWhere }, { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
    { h: "Section", f: (r) => { const [a, b] = secBounds(r.distance)[r.sec - 1]; return `${SEC_NAMES[r.sec - 1]} <span class="muted small">${fLenRange(a, b)}</span>`; } },
    { h: "Time", cls: "num", f: (r) => `<b>${r.time.toFixed(2)}</b>` },
    { h: "Speed", cls: "num", f: (r) => { const [a, b] = secBounds(r.distance)[r.sec - 1]; return fSpeed(((b - a) / r.time) * 3.6); } },
    { h: "Set", cls: "nowrap", f: (r) => L.race(r.race_id, fDate(r.date)) }, { h: "Runs timed", cls: "num", f: (r) => fNum(r.runs) },
  ], srs) : "";
  html += `<div style="margin-top:16px">${panel(`Track records`, `<div class="rp-h" style="margin-top:0">Held now <span class="muted small">· ${held.length} course record${held.length === 1 ? "" : "s"} still standing</span></div>${trHeld}
    <div class="rp-h">Held in the past <span class="muted small">· ${former.length} record${former.length === 1 ? "" : "s"} since broken</span></div>${trFormer}${srBlock}`,
    `${trs.length} course record${trs.length === 1 ? "" : "s"} set in all${srs.length ? ` · ${srs.length} sectional record${srs.length === 1 ? "" : "s"}` : ""}`)}</div>`;

  // charts
  const runs = res.filter((r) => isNum(r.rank) && isNum(r.date)).slice().sort((x, y) => x.date - y.date);
  const GOLD = "#d4a017", SILVER = "#8f9aa8", BRONZE = "#b87333";
  const placeCol = (k) => (k === 1 ? GOLD : k === 2 ? SILVER : k === 3 ? BRONZE : null);
  const maxField = Math.max(3, ...runs.map((r) => Math.max(r.rank, r.runners || 0)));
  const finChart = lineChart([
    { name: "Finishing position", color: "#1d63d6", dots: true,
      points: runs.map((r) => [r.date, r.rank, `${r.race_name || "Historic race"} · ${r.course || ""} · ${fDist(r.distance)}${r.runners ? ` · ${ord(r.rank)} of ${r.runners}` : ""}`, placeCol(r.rank), r.race_id ? `#/race/${r.race_id}` : null]) },
    { name: "Field size", color: "#b8c2d3", dash: true, fmt: (v) => `${v} runners`, points: runs.filter((r) => r.runners).map((r) => [r.date, r.runners]) },
  ], { invert: true, yInt: true, yMin: 1, yMax: maxField, yFmt: (v) => ord(Math.round(v)), tipFmt: (v) => ord(Math.round(v)), height: 260, width: 1400 });
  // the charts (16.7.11): value, season by season and prize money by season on one line, then race ratings and finishing positions
  const fc = horseFormCharts(runs);
  const valuePanel = panel("Value over time", lineChart([{ name: "Value", points: (d.valuation || []).map((v) => [v.date, v.value]) }], { yFmt: fMoneyShort, tipFmt: fMoney, width: 420, height: 230 }), "Hover for values");
  if (runs.length) {
    html += `<div class="panel-head" style="margin-top:20px"><h2>Charts</h2></div><div class="grid cols-3">${valuePanel}${fc.seasons}${fc.prize}</div>`;
    html += `<div style="margin-top:16px">${fc.ratings}</div>`;
    html += `<div style="margin-top:16px">${panel("Finishing positions", finChart + `<div class="legend"><span><i style="background:${GOLD}"></i>Won</span><span><i style="background:${SILVER}"></i>2nd</span><span><i style="background:${BRONZE}"></i>3rd</span><span>1st is at the top · hover for the race, click a dot to open it · click a legend entry to hide a line</span></div>`,
      `${runs.length} starts`)}</div>`;
  } else html += `<div style="margin-top:16px">${valuePanel}</div>`;

  html += `<div style="margin-top:16px">${allFields(h)}</div>`;
  return html;
}
// ------------------------------------------------------------------ 16.7.11: a horse's Pedigree (offspring), Health and News tabs
function horseOffspringPanel(d) {
  const h = d.horse;
  return panel("Offspring", table([
    { h: "Name", f: (r) => `${L.horse(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Sex", f: (r) => esc(r.gender) }, { h: "Foaled", cls: "nowrap", f: (r) => fDate(r.birth) }, { h: "Age", cls: "num nowrap", f: (r) => ageCell(r.birth, r.died) },
    { h: h.horse_sex === "Female" ? "Sire" : "Dam", f: (r) => L.horse(r.mate_id, r.mate_name) },
    { h: "G1 wins", cls: "num", f: (r) => fNum(r.g1) }, { h: "Earnings", cls: "num", f: (r) => fMoney(r.earnings) },
  ], d.offspring, { empty: "No offspring." }), (d.offspring_total > (d.offspring || []).length ? `Top ${d.offspring.length} of ${fNum(d.offspring_total)} by earnings` : `${fNum(d.offspring_total || 0)} foals`) +
    (d.offspring_total ? ` · <a href="#/horse-table?${h.horse_sex === "Female" ? "dam" : "sire"}=${h.horse_horse_id}&status=all">Open in Horse table</a>` : ""), "tall");
}
async function horseNewsPage(id) {
  const d = await api("horse/" + id);
  const ev = d.events || [];
  return horseHead(d, "news") + panel("News", events(ev), ev.length ? `${fNum(ev.length)} item${ev.length === 1 ? "" : "s"}, newest first` : "");
}
async function horseHealthPage(id) {
  const d = await api("horse/" + id);
  const h = d.horse, hs = d.health || [], now = GD();
  const days = (r) => (isNum(r.start) ? Math.max(0, Math.round(((isNum(r.end) ? r.end : now) - r.start) / 86400)) : null);
  const open = hs.filter((r) => !isNum(r.end) || r.end > now);
  const inj = hs.filter((r) => r.type === "injury").length, ill = hs.filter((r) => r.type === "illness").length;
  const daysOut = hs.reduce((a, r) => a + (days(r) || 0), 0);
  const progress = (r) => (isNum(r.start_points) && r.start_points > 0 && isNum(r.points) ? Math.max(0, Math.min(1, 1 - r.points / r.start_points)) : null);
  const impact = (r) => (isNum(r.race_impact) ? `${fNum(r.race_impact * 100, 0)}% of its ability` : "—");
  const yesNo = (v) => (v ? "Yes" : "No");
  const dead = isNum(h.horse_deceased_date);
  let html = horseHead(d, "health");
  html += tiles([
    ["Now", dead ? "Deceased" : open.length ? esc(open.map((r) => r.name).join(", ")) : "Healthy", dead ? esc(h.horse_death_cause || "") : open.length ? `since ${fDate(Math.min(...open.map((r) => r.start)))}` : "No illness or injury"],
    ["Condition", isNum(h.horse_condition) ? fNum(h.horse_condition, 0) + "%" : "—", "Fitness to race right now"],
    ["Health risk", fNum(h.horse_health_risk, 1), isNum(h.horse_health_risk_floor) ? `Lowest it can go: ${fNum(h.horse_health_risk_floor, 1)}` : "Higher means more likely to get ill or hurt"],
    ["Weight", fWeight(h.horse_weight), isNum(h.horse_max_weight) ? `Most it has weighed: ${fWeight(h.horse_max_weight)}` : ""],
    ["Illnesses & injuries", fNum(hs.length), `${fNum(ill)} illness${ill === 1 ? "" : "es"} · ${fNum(inj)} injur${inj === 1 ? "y" : "ies"}`],
    ["Days affected", fNum(daysOut), hs.length ? `about ${fNum(daysOut / hs.length, 0)} days each` : ""],
  ]);
  // anything it has now, in full
  open.forEach((r) => {
    const p = progress(r);
    html += `<div style="margin-top:16px">${panel(`${esc(r.name)} <span class="badge ${r.type === "injury" ? "warn" : "bad"}">${esc(nice(r.type || ""))}</span>`, `${r.about ? `<p class="small" style="margin-top:0">${esc(r.about)}</p>` : ""}` + kv([
      ["Since", `${fDate(r.start)} · ${fDays(days(r))}`], ["Severity", fNum(r.severity)],
      ["Recovery", !isNum(p) ? "—" : `<span class="hl-prog"><i style="width:${(p * 100).toFixed(0)}%"></i></span> ` + (p >= 1
        ? (r.chronic ? "As far as it goes: it's chronic, so it stays with the horse" : "Recovered, not yet cleared") : `${fNum(p * 100, 0)}% of the way`)],
      ["Usual recovery time", isNum(r.recovery_days) ? `${fNum(r.recovery_days)} days` : "—"],
      ["Treatment", r.treatment ? `${esc(nice(String(r.treatment).toLowerCase()))}${isNum(r.treated) && String(r.treatment).toUpperCase() !== "UNTREATED" ? ` · from ${fDate(r.treated)}` : ""}` : "—"],
      ["Complications", fNum(r.complications || 0)], ["Racing while affected", impact(r)],
      ["Contagious", yesNo(r.contagious)], ["Chronic", yesNo(r.chronic)], r.restriction ? ["Restriction", esc(nice(r.restriction))] : null,
    ].filter(Boolean)), "Now")}</div>`;
  });
  // condition over time, and illnesses and injuries each year
  const st = (d.stats || []).filter((x) => isNum(x.condition));
  const yOf = (t) => new Date(t * 1000).getUTCFullYear();
  let yearChart = "";
  if (hs.length) {
    const ys = hs.filter((r) => isNum(r.start)).map((r) => yOf(r.start)), y0 = Math.min(...ys), y1 = Math.max(...ys, yOf(now)), years = [];
    for (let y = y0; y <= y1; y++) years.push(y);
    yearChart = colChart({ labels: years.map(String), stacked: true, total: "In all", fmt: (v) => fNum(v), tip: (v) => fNum(v), w: 600, title: "Illnesses and injuries each year",
      series: [{ name: "Illness", color: "var(--viz-1)", values: years.map((y) => hs.filter((r) => r.type === "illness" && yOf(r.start) === y).length) },
        { name: "Injury", color: "var(--viz-2)", values: years.map((y) => hs.filter((r) => r.type === "injury" && yOf(r.start) === y).length) }] });
  }
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Condition over time", lineChart([{ name: "Condition", points: st.map((x) => [x.date, x.condition]) }],
    { yFmt: (v) => fNum(v, 0) + "%", tipFmt: (v) => fNum(v, 1) + "%", height: 230 }), "From the game's monthly stat records")}
    ${panel("Illnesses & injuries by year", yearChart || '<div class="empty">No illnesses or injuries.</div>', hs.length ? `${fNum(hs.length)} in all` : "")}</div>`;
  html += `<div style="margin-top:16px">${panel("Health history", table([
    { h: "From", cls: "nowrap", f: (r) => fDate(r.start) },
    { h: "To", cls: "nowrap", f: (r) => (isNum(r.end) && r.end <= now ? fDate(r.end) : '<span class="badge warn">Ongoing</span>') },
    { h: "Days", cls: "num", f: (r) => fNum(days(r)) },
    { h: "Condition", f: (r) => `<span ${r.about ? `data-tip="${esc(r.about)}"` : ""}>${esc(r.name || "—")}</span>` },
    { h: "Type", f: (r) => esc(nice(r.type || "")) },
    { h: "Severity", cls: "num", f: (r) => fNum(r.severity) },
    { h: "Treatment", f: (r) => (r.treatment ? esc(nice(String(r.treatment).toLowerCase())) : '<span class="muted">—</span>') },
    { h: "Complications", cls: "num", f: (r) => fNum(r.complications || 0) },
    { h: "Racing while affected", cls: "num", f: impact },
    { h: "Contagious", f: (r) => yesNo(r.contagious) },
    { h: "Chronic", f: (r) => yesNo(r.chronic) },
  ], hs, { empty: "No illnesses or injuries.", rowClass: (r) => (!isNum(r.end) || r.end > now ? "own" : "") }), "Point at a condition for what it is", "tall")}</div>`;
  return html;
}
// a horse's race record: the columns used by Last 5 starts (Overview) and the Races & trials tab
const raceRecordCols = () => [
  { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
  { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name, '<span class="muted">Historic race</span>')} ${grade(r.race_type)}${codeTag(r.code)}` },
  { h: "Course", f: (r) => L.course(r.course_id, r.course) },
  { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
  { h: "Pos", f: (r) => pos(r.rank, r.runners) },
  { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
  { h: "Trainer", f: (r) => L.person(r.trainer_id, r.trainer) },
  { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) },
  { h: "Gear", f: (r) => gearAbbr(r.gear) },
  { h: "Time", cls: "num", f: (r) => fTime(r.time) },
  { h: "Odds", cls: "num", f: (r) => (isNum(r.odds) ? fOdds(r.odds) : "—") },
  { h: "Rating", cls: "num", f: (r) => fNum(r.rating) },
  { h: "Prize", cls: "num", f: (r) => fMoney(r.prize) },
];
// one timed trial run: the columns shared by a horse's Races & trials tab and a racecourse's Trials tab (16.7.11).
// The game times each distance as its own run and keeps only the finishing time, so there are no splits to show.
const trialSpeed = (r) => (r.time > 0 && r.distance ? fSpeed((r.distance / r.time) * 3.6) : "—");
const trialGap = (r) => (!(r.time > 0) || !isNum(r.best) ? "—" : r.time > r.best ? `+${(r.time - r.best).toFixed(2)}s` : '<b class="ok-t">Fastest</b>');
const trialCols = (o = {}) => [
  { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
].concat(o.horse ? [{ h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) }] : [])
  .concat(o.course ? [{ h: "Racecourse", f: (r) => L.course(r.course_id, r.course) }] : [])
  .concat([
    { h: "Track", f: (r) => `${esc(r.track || "—")}${r.surface ? ` <span class="muted small">${esc(r.surface)}</span>` : ""}` },
    { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
    { h: "Time", cls: "num", f: (r) => `<b>${fTime(r.time)}</b>` },
    { h: "Average speed", cls: "num", f: trialSpeed },
    { h: "Place", cls: "num", f: (r) => (isNum(r.place) ? `${ord(r.place)} <span class="muted small">of ${fNum(r.field)}</span>` : "—") },
    { h: "Behind fastest", cls: "num", f: trialGap },
    { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
    { h: "Condition", cls: "num", f: (r) => (isNum(r.condition) ? fNum(r.condition, 0) + "%" : "—") },
  ]).concat(o.revealed ? [{ h: "Speed shown", cls: "num", f: (r) => (isNum(r.speed_revealed) ? fNum(r.speed_revealed, 1) : "—") },
    { h: "Stamina shown", cls: "num", f: (r) => (isNum(r.stamina_revealed) ? fNum(r.stamina_revealed, 1) : "—") }] : []);
// ------------------------------------------------------------------ 16.7.11: a racecourse's Trials tab
async function courseTrialsPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, t] = await Promise.all([api("course/" + id), api("course_trials/" + id + "?" + new URLSearchParams(q))]);
  let html = courseHead(d, "trials");
  const ss = t.sessions || [];
  if (!ss.length) return html + panel("Trials", `<div class="empty">No timing trials have been run at this racecourse.</div>`);
  html += tiles([
    ["Trial sessions", fNum(ss.length), `${fNum(t.tracks.length)} track${t.tracks.length === 1 ? "" : "s"}: ${esc(t.tracks.join(", "))}`],
    ["Last session", fDate(ss[0].date), `${fNum(ss[0].horses)} horse${ss[0].horses === 1 ? "" : "s"} timed · ${esc(ss[0].track || "")}`],
    ["Timed runs", fNum(ss.reduce((a, s) => a + s.runs, 0)), `at ${fNum(t.distances.length)} distances, ${fDist(t.distances[0])} to ${fDist(t.distances[t.distances.length - 1])}`],
    ["Most horses in a session", fNum(Math.max(...ss.map((s) => s.horses))), ""],
  ]);
  const anyRevealed = (t.rows || []).some((r) => isNum(r.speed_revealed) || isNum(r.stamina_revealed));
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Trial sessions", table([
    { h: "Date", cls: "nowrap", f: (s) => `<a href="#/course/${id}/trials?date=${Math.round(s.date)}">${fDate(s.date)}</a>` },
    { h: "Track", f: (s) => `${esc(s.track || "—")} <span class="muted small">${esc(s.surface || "")}</span>` },
    { h: "Horses", cls: "num", f: (s) => fNum(s.horses) },
    { h: "Distances", cls: "num", f: (s) => `${fNum(s.distances)} <span class="muted small">${fDist(s.dmin)}–${fDist(s.dmax)}</span>` },
    { h: "Fastest most often", f: (s) => (s.top_id ? `${L.horse(s.top_id, s.top)} <span class="muted small">${fNum(s.top_n)} distance${s.top_n === 1 ? "" : "s"}</span>` : "—") },
  ], ss), "A session is a day on one track · click a date to see its runs")}
    ${panel("Fastest trial times", table([
      { h: "Track", f: (r) => esc(r.track || "—") },
      { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
      { h: "Time", cls: "num", f: (r) => `<b>${fTime(r.time)}</b>` },
      { h: "Speed", cls: "num", f: trialSpeed },
      { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
      { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
      { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
    ], t.fastest), "The quickest trial at each track and distance here", "tall")}</div>`;
  const filters = searchBox(q, "Search horse, stable or jockey") +
    select("date", q, [["", "Any session"]].concat(t.dates.map((x) => [String(Math.round(x)), fDate(x)]))) +
    (t.tracks.length > 1 ? select("track", q, [["", "Any track"]].concat(t.tracks.map((x) => [x, x]))) : "") +
    select("distance", q, [["", "Any distance"]].concat(t.distances.map((x) => [String(x), fDist(x)])));
  html += `<div style="margin-top:16px">${panel("Every trial run", `<div class="filters">${filters}</div>
    ${table(trialCols({ horse: true, revealed: anyRevealed }), t.rows, { empty: "No runs match. Try a different search or filter." })}
    ${t.total > t.rows.length ? `<div class="muted small">Showing the first ${fNum(t.rows.length)}; filter by session or distance to see the rest.</div>` : ""}`,
    `${fNum(t.total)} timed run${t.total === 1 ? "" : "s"}`, "tall")}</div>`;
  return html;
}
// ------------------------------------------------------------------ 16.7.11: a horse's Races & trials tab
// every start, then its timing trials: each session (a day at a course), and its times at every distance side by side
async function horseRacesPage(id) {
  const [d, t] = await Promise.all([api("horse/" + id), api("horse_trials/" + id).catch(() => ({ trials: [] }))]);
  const h = d.horse, res = d.results || [], tr = t.trials || [];
  const wins = res.filter((r) => r.rank === 1).length, seconds = res.filter((r) => r.rank === 2).length, thirds = res.filter((r) => r.rank === 3).length;
  // trial sessions: one per day and course, newest first
  const sessMap = new Map();
  tr.forEach((x) => {
    const k = `${x.date}|${x.course_id}`;
    if (!sessMap.has(k)) sessMap.set(k, { key: k, date: x.date, course_id: x.course_id, course: x.course, track: x.track, surface: x.surface, runs: [] });
    sessMap.get(k).runs.push(x);
  });
  const sess = [...sessMap.values()].sort((a, b) => b.date - a.date);
  sess.forEach((s) => {
    const js = [...new Map(s.runs.filter((x) => x.jockey_id).map((x) => [x.jockey_id, x])).values()];
    s.jockeys = js.map((x) => L.person(x.jockey_id, x.jockey)).join(", ") || "—";
    s.field = Math.max(0, ...s.runs.map((x) => x.field || 0));
    const placed = s.runs.filter((x) => isNum(x.place));
    s.bestPlace = placed.length ? Math.min(...placed.map((x) => x.place)) : null;
    s.avgPlace = placed.length ? placed.reduce((a, x) => a + x.place, 0) / placed.length : null;
    s.fastest = placed.filter((x) => x.place === 1).length;
    s.condition = s.runs.find((x) => isNum(x.condition))?.condition;
    s.speed = s.runs.find((x) => isNum(x.speed_revealed))?.speed_revealed;
    s.stamina = s.runs.find((x) => isNum(x.stamina_revealed))?.stamina_revealed;
    s.harness = s.runs.some((x) => x.harness);
  });
  const anyRevealed = sess.some((s) => isNum(s.speed) || isNum(s.stamina)), anyHarness = sess.some((s) => s.harness);
  let html = horseHead(d, "races");
  html += tiles([
    ["Starts", fNum(res.length), res.length ? `${fNum(wins)}-${fNum(seconds)}-${fNum(thirds)} · strike rate ${pct(wins, res.length)}${codeSplit(d.codes)}` : "No races yet"],
    ["Prize money", fMoneyShort(res.reduce((a, r) => a + (+r.prize || 0), 0)), "From its race record"],
    ["Last start", res.length ? fDate(res[0].date) : "—", res.length ? `${isNum(res[0].rank) ? ord(res[0].rank) : "—"}${res[0].runners ? ` of ${res[0].runners}` : ""} · ${esc(res[0].race_name || "Historic race")}` : ""],
    ["Trial sessions", fNum(sess.length), sess.length ? `${fNum(tr.length)} timed runs` : "None recorded"],
    ["Last trial", sess.length ? fDate(sess[0].date) : "—", sess.length ? esc(sess[0].course || "") : ""],
    ["Fastest in a trial", fNum(tr.filter((x) => x.place === 1).length), tr.length ? "Distances where it beat everyone timed with it" : ""],
  ]);
  html += `<div style="margin-top:16px">${panel("Race record", table(raceRecordCols(), res, { rowClass: (r) => (r.rank === 1 ? "win" : ""), empty: "No races yet." }), `${fNum(res.length)} starts`, "tall")}</div>`;
  if (!sess.length) {
    html += `<div style="margin-top:16px">${panel("Trials", `<div class="empty">No timing trials recorded for this horse.</div>`, "")}</div>`;
    return html;
  }
  // the sessions
  html += `<div style="margin-top:16px">${panel("Trial sessions", table([
    { h: "Date", cls: "nowrap", f: (s) => fDate(s.date) },
    { h: "Racecourse", f: (s) => `${L.course(s.course_id, s.course)} <span class="muted small">${esc(s.track || "")}${s.surface ? " · " + esc(s.surface) : ""}</span>` },
    { h: "Jockey", f: (s) => s.jockeys },
    { h: "Condition", cls: "num", f: (s) => (isNum(s.condition) ? fNum(s.condition, 0) + "%" : "—") },
    { h: "Distances", cls: "num", f: (s) => `${fNum(s.runs.length)} <span class="muted small">${fDist(Math.min(...s.runs.map((x) => x.distance)))}–${fDist(Math.max(...s.runs.map((x) => x.distance)))}</span>` },
    { h: "Horses timed", cls: "num", f: (s) => fNum(s.field) },
    { h: "Best place", cls: "num", f: (s) => (isNum(s.bestPlace) ? ord(s.bestPlace) : "—") },
    { h: "Average place", cls: "num", f: (s) => (isNum(s.avgPlace) ? fNum(s.avgPlace, 1) : "—") },
    { h: "Fastest at", cls: "num", f: (s) => (s.fastest ? `${fNum(s.fastest)} distance${s.fastest === 1 ? "" : "s"}` : "—") },
  ].concat(anyRevealed ? [{ h: "Speed shown", cls: "num", f: (s) => (isNum(s.speed) ? fNum(s.speed, 1) : "—") }, { h: "Stamina shown", cls: "num", f: (s) => (isNum(s.stamina) ? fNum(s.stamina, 1) : "—") }] : [])
    .concat(anyHarness ? [{ h: "Harness", f: (s) => (s.harness ? "Yes" : "No") }] : []), sess),
    "A session is a day at one course · places are against every horse timed there that day at the same distance")}</div>`;
  // Trial times by distance (16.8.5: drawn by trGridHtml so the sessions shown and what it's compared with switch in place)
  const allDists = [...new Set(tr.map((x) => x.distance))].sort((a, b) => a - b);
  const trKey = "hrm.trDist." + h.horse_horse_id, viewKey = "hrm.trView." + h.horse_horse_id;
  let trSaved = null, view = null;
  try { trSaved = JSON.parse(localStorage.getItem(trKey) || "null"); view = JSON.parse(localStorage.getItem(viewKey) || "null"); } catch (e) { /* none */ }
  const pick = view && Array.isArray(view.s) ? sess.filter((x) => view.s.includes(x.key)) : [];
  TR_VIEW = { sess, tr, t, h, viewKey, picked: new Set((pick.length ? pick : sess.slice(0, 8)).map((x) => x.key)), scope: (view && view.scope) || "all" };
  const dFrom = trSaved && allDists.includes(trSaved[0]) ? trSaved[0] : allDists[0], dTo = trSaved && allDists.includes(trSaved[1]) ? trSaved[1] : allDists[allDists.length - 1];
  const dOpt = (sel) => allDists.map((x) => `<option value="${x}" ${x === sel ? "selected" : ""}>${fDist(x)}</option>`).join("");
  const filterBar = `<div class="tr-filter" data-trkey="${trKey}">${allDists.length > 1 ? `<span class="small"><b>Distance</b></span>
    <select data-trd="from" aria-label="From distance">${dOpt(dFrom)}</select><span class="small muted">to</span><select data-trd="to" aria-label="To distance">${dOpt(dTo)}</select>
    <button class="btn sm" data-trd-all>All distances</button><span class="small muted tr-fn"></span>
    <span class="small muted">· picks the rows here and in Every trial run below</span>` : ""}</div>`;
  const sessBar = `<div class="tr-sess"><span class="small"><b>Sessions</b></span><span class="tr-chips">${sess.map((x) => `<button class="tr-chip ${TR_VIEW.picked.has(x.key) ? "on" : ""}" data-trs="${esc(x.key)}" title="${esc(`${x.course || ""} · ${x.track || ""}`)}">${fDate(x.date)} <span class="muted">${esc(x.course || "")}</span></button>`).join("")}</span>
    ${sess.length > 1 ? `<button class="btn sm" data-trs-set="latest">Latest 8</button><button class="btn sm" data-trs-set="all">All ${fNum(sess.length)}</button>` : ""}</div>`;
  const scopeBar = `<div class="tr-sess"><span class="small"><b>Compare with</b></span><div class="seg tr-scope">${[["track", "Same track"], ["course", "Same racecourse"], ["all", "All racecourses"]].map(([k, n]) =>
    `<button data-trscope="${k}" class="${TR_VIEW.scope === k ? "on" : ""}">${n}</button>`).join("")}</div><span class="small muted tr-scope-n"></span></div>`;
  html += `<div style="margin-top:16px">${panel("Trial times by distance", `${filterBar}${sessBar}${scopeBar}<div id="tr-grid">${trGridHtml()}</div>`, `${fNum(sess.length)} session${sess.length === 1 ? "" : "s"}`)}</div>`;
  html += `<div style="margin-top:16px">${panel("Every trial run", table(trialCols({ course: true, revealed: anyRevealed }), tr, { rowClass: (x) => `trd-${String(x.distance).replace(".", "_")}` }),
    `${fNum(tr.length)} timed runs · the game keeps each run's finishing time only, not splits`, "tall")}</div>`;
  return html;
}
// 16.8.5: a horse's Trial times by distance: its time at every distance in the sessions you pick (newest on the left), its own
// average, slowest and best over those sessions (gold underlines its best), its best race time there, and how its best compares
// with every horse's trials at that distance: on the same track, at the same racecourse, or at every racecourse
let TR_VIEW = null;
function trGridHtml() {
  const V = TR_VIEW, { h, t } = V, sel = V.sess.filter((x) => V.picked.has(x.key));
  if (!sel.length) return '<div class="empty">Pick at least one session above.</div>';
  const runs = sel.flatMap((x) => x.runs), dists = [...new Set(runs.map((x) => x.distance))].sort((a, b) => a - b);
  const RB = t.race || {}, gk = (dist) => String(+dist), anyRace = dists.some((dist) => RB[gk(dist)]);
  // what "all" means: the tracks or racecourses of the sessions picked, or everywhere
  const places = new Set(sel.map((x) => V.scope === "track" ? `${x.course_id}|${x.track}` : `${x.course_id}`));
  const inScope = (g) => V.scope === "all" || places.has(V.scope === "track" ? `${g.c}|${g.t}` : `${g.c}`);
  const groups = (t.groups || []).filter(inScope);
  const stat = (dist) => {
    const gs = groups.filter((g) => +g.d === +dist);
    if (!gs.length) return null;
    const n = gs.reduce((a, g) => a + g.n, 0), best = gs.reduce((a, g) => (g.min < a.min ? g : a));
    return { n, avg: gs.reduce((a, g) => a + g.sum, 0) / n, best: best.min, best_horse_id: best.best_horse_id, best_horse: best.best_horse,
      slowest: Math.max(...gs.map((g) => g.max)), horses: gs.length === 1 ? gs[0].horses : V.scope === "all" && (t.game || {})[gk(dist)] ? t.game[gk(dist)].horses : null };
  };
  const timesAt = new Map(dists.map((dist) => [dist, runs.filter((x) => x.distance === dist && x.time > 0).map((x) => x.time)]));
  const kmh = (dist, tm) => fSpeed((dist / tm) * 3.6);
  const sumCell = (dist, tm, cls) => (isNum(tm) && isFinite(tm) ? `<td class="num ${cls || ""}" data-sv="${tm}"><b>${fTime(tm)}</b><div class="tr-sub">${kmh(dist, tm)}</div></td>` : `<td class="num muted ${cls || ""}" data-sv="">—</td>`);
  const vsCell = (mine, ref, what) => (isNum(mine) && isNum(ref) ? `<td class="num" data-sv="${mine - ref}"><span class="tr-vs ${mine - ref <= 0 ? "good" : "bad"}" data-tip="Its best ${fTime(mine)} against ${what} ${fTime(ref)}">${mine - ref <= 0 ? "−" : "+"}${Math.abs(mine - ref).toFixed(2)}</span></td>` : `<td class="num muted" data-sv="">—</td>`);
  const where = V.scope === "track" ? "on the same track" : V.scope === "course" ? "at the same racecourse" : "at every racecourse";
  const head = `<tr><th class="num" data-cid="Distance">Distance</th>${sel.map((x, i) => `<th class="num" data-cid="Session ${i + 1}">${fDate(x.date)}<div class="muted small tr-sub">${esc(x.course || "")}</div></th>`).join("")}
    <th class="num tr-sum" data-tip="Its own average time at this distance, in the sessions picked">Its average</th><th class="num" data-tip="Its own slowest time at this distance, in the sessions picked">Its slowest</th><th class="num" data-tip="Its own best time at this distance, in the sessions picked">Its best</th>
    ${anyRace ? `<th class="num" data-tip="Its best time in a race over exactly this distance">Best in a race</th>` : ""}
    <th class="num tr-g" data-tip="Its best against the average of every horse's trial times at this distance ${where}: minus is faster">vs all: average</th>
    <th class="num tr-g" data-tip="Its best against the fastest trial time any horse has run at this distance ${where}: minus is faster">vs all: best</th>
    <th class="num tr-g" data-tip="The average of every horse's trial times at this distance ${where}">All: average</th><th class="num tr-g" data-tip="The fastest trial time any horse has run at this distance ${where}">All: best</th><th class="num tr-g" data-tip="The slowest trial time any horse has run at this distance ${where}">All: slowest</th></tr>`;
  const body = dists.map((dist) => {
    const ts = timesAt.get(dist), best = ts.length ? Math.min(...ts) : null, worst = ts.length ? Math.max(...ts) : null, avg = ts.length ? ts.reduce((a, x) => a + x, 0) / ts.length : null;
    const g = stat(dist) || {}, rb = RB[gk(dist)];
    return `<tr data-dist="${dist}"><td class="num" data-sv="${dist}"><b>${fDist(dist)}</b></td>${sel.map((s) => {
      const x = s.runs.find((r) => r.distance === dist);
      if (!x || !(x.time > 0)) return `<td class="num muted" data-sv="">—</td>`;
      const gap = isNum(x.best) && x.time > x.best ? `+${(x.time - x.best).toFixed(2)}s` : "fastest";
      const isBest = x.time === best && ts.length > 1;
      return `<td class="num tr-cell${isBest ? " tr-best" : ""}" data-sv="${x.time}" data-tip="${esc(`${fDist(dist)} on ${fDate(s.date)} at ${s.course || "the course"}: ${fTime(x.time)} · ${x.place ? ord(x.place) + " of " + x.field : ""} · fastest there ${fTime(x.best)} · ${kmh(dist, x.time)}`)}">
        ${fTime(x.time)}<div class="tr-sub">${x.place ? `${ord(x.place)}/${fNum(x.field)}` : ""} · ${gap}</div></td>`;
    }).join("")}${sumCell(dist, avg, "tr-sum")}${sumCell(dist, ts.length > 1 ? worst : null)}${sumCell(dist, best)}
      ${anyRace ? (rb ? `<td class="num" data-sv="${rb.best}"><b>${fTime(rb.best)}</b><div class="tr-sub">${fNum(rb.n)} race${rb.n === 1 ? "" : "s"}</div></td>` : `<td class="num muted" data-sv="">—</td>`) : ""}
      ${vsCell(best, g.avg, "the average of")}${vsCell(best, g.best, "the fastest,")}
      <td class="num tr-g" data-sv="${isNum(g.avg) ? g.avg : ""}">${isNum(g.avg) ? `${fTime(g.avg)}<div class="tr-sub">${fNum(g.n)} run${g.n === 1 ? "" : "s"}${isNum(g.horses) ? ` · ${fNum(g.horses)} horse${g.horses === 1 ? "" : "s"}` : ""}</div>` : "—"}</td>
      <td class="num tr-g" data-sv="${isNum(g.best) ? g.best : ""}">${isNum(g.best) ? `${fTime(g.best)}<div class="tr-sub">${g.best_horse_id ? (g.best_horse_id === h.horse_horse_id ? "this horse" : L.horse(g.best_horse_id, g.best_horse)) : ""}</div>` : "—"}</td>
      <td class="num tr-g" data-sv="${isNum(g.slowest) ? g.slowest : ""}">${isNum(g.slowest) ? fTime(g.slowest) : "—"}</td></tr>`;
  }).join("");
  const placeNames = [...new Map(sel.map((x) => [V.scope === "track" ? `${x.course_id}|${x.track}` : x.course_id, V.scope === "track" ? `${x.course || ""} ${x.track || ""}` : x.course || ""])).values()];
  return `<div class="wide-wrap"><table class="data wide tr-grid"><thead>${head}</thead><tbody>${body}</tbody></table></div>
    <div class="legend">${sel.length > 1 ? `<span><i class="tr-key best"></i>Its best time at that distance</span>` : ""}<span>Under each time: its place among the horses timed with it, and how far behind the fastest</span><span>Its average, slowest and best: its own times in the sessions picked</span>
      <span><span class="tr-vs good">−1.20</span> <span class="tr-vs bad">+0.80</span> its best against every horse's trials at that distance (seconds; minus is faster)</span>
      <span>All: every horse's trial times at that distance ${V.scope === "all" ? "at every racecourse in this save" : esc(`at ${placeNames.join(", ")}`)}</span></div>`;
}
function trRedraw() {
  const box = document.getElementById("tr-grid");
  if (!box || !TR_VIEW) return;
  // the old table's search, CSV and Reset columns buttons go with it (the new table gets its own)
  const pnl = box.closest(".panel");
  if (pnl) pnl.querySelectorAll(":scope > .panel-head .tbl-tools, :scope > .panel-head .btn-csv, :scope > .panel-head .cl-reset, :scope > .panel-head .cl-tbtn, .csv-bar, .cl-fnote").forEach((x) => x.remove());
  box.innerHTML = trGridHtml();
  try { localStorage.setItem(TR_VIEW.viewKey, JSON.stringify({ s: [...TR_VIEW.picked], scope: TR_VIEW.scope })); } catch (e) { /* this visit only */ }
  const bar = document.querySelector(".tr-filter");
  if (bar && bar.querySelector("[data-trd]")) trFilterApply(bar);
}
document.addEventListener("click", (e) => {
  const c = e.target.closest && e.target.closest("[data-trs], [data-trs-set], [data-trscope]");
  if (!c || !TR_VIEW) return;
  if (c.dataset.trscope) {
    TR_VIEW.scope = c.dataset.trscope;
    c.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === c));
  } else if (c.dataset.trsSet) {
    TR_VIEW.picked = new Set((c.dataset.trsSet === "all" ? TR_VIEW.sess : TR_VIEW.sess.slice(0, 8)).map((x) => x.key));
    document.querySelectorAll("[data-trs]").forEach((b) => b.classList.toggle("on", TR_VIEW.picked.has(b.dataset.trs)));
  } else {
    const k = c.dataset.trs;
    if (TR_VIEW.picked.has(k)) TR_VIEW.picked.delete(k); else TR_VIEW.picked.add(k);
    c.classList.toggle("on", TR_VIEW.picked.has(k));
  }
  trRedraw();
});
// 16.8.4: the trial distance filter (one distance, or from–to)
function trFilterApply(bar) {
  if (!bar || !bar.querySelector("[data-trd=from]")) return;
  const f = +bar.querySelector("[data-trd=from]").value, tt = +bar.querySelector("[data-trd=to]").value, lo = Math.min(f, tt), hi = Math.max(f, tt);
  let shown = 0, all = 0;
  document.querySelectorAll("table.tr-grid tbody tr[data-dist]").forEach((tr) => { const d = +tr.dataset.dist, ok = d >= lo && d <= hi; tr.hidden = !ok; all++; if (ok) shown++; });
  document.querySelectorAll("tr[class*='trd-']").forEach((tr) => { const m = /trd-([\d_]+)/.exec(tr.className); const d = m ? +m[1].replace("_", ".") : NaN; tr.hidden = !(d >= lo && d <= hi); });
  const n = bar.querySelector(".tr-fn");
  if (n) n.textContent = shown < all ? `${fNum(shown)} of ${fNum(all)} distances` : "";
  try { if (shown < all) localStorage.setItem(bar.dataset.trkey, JSON.stringify([lo, hi])); else localStorage.removeItem(bar.dataset.trkey); } catch (e) { /* this visit only */ }
}
document.addEventListener("change", (e) => { const s = e.target.closest && e.target.closest("[data-trd]"); if (s) trFilterApply(s.closest(".tr-filter")); });
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-trd-all]");
  if (!b) return;
  const bar = b.closest(".tr-filter"), f = bar.querySelector("[data-trd=from]"), t = bar.querySelector("[data-trd=to]");
  f.selectedIndex = 0; t.selectedIndex = t.options.length - 1; trFilterApply(bar);
});
// 16.7.11: a horse's season-by-season, prize-money and race-rating charts (its Overview puts them with value over time)
function horseFormCharts(runs) {
  const yOf = (t) => new Date(t * 1000).getUTCFullYear();
  const out = { seasons: "", prize: "", ratings: "" };
  if (!runs.length) return out;
  // years in between with no runs are kept, so gaps show
  const y0 = yOf(runs[0].date), y1 = yOf(runs[runs.length - 1].date), years = [];
  for (let y = y0; y <= y1; y++) years.push(y);
  const at = (fn) => years.map((y) => runs.filter((r) => yOf(r.date) === y && fn(r)).length);
  const wins = runs.filter((r) => r.rank === 1).length, total = runs.reduce((a, r) => a + (+r.prize || 0), 0);
  out.seasons = panel("Season by season", colChart({ labels: years.map(String), stacked: true, total: "Starts", fmt: (v) => fNum(v), tip: (v) => fNum(v), title: "Starts each year by result", empty: "No races yet.", w: 420,
    series: [{ name: "Won", color: "var(--viz-1)", values: at((r) => r.rank === 1) }, { name: "2nd", color: "var(--viz-2)", values: at((r) => r.rank === 2) },
      { name: "3rd", color: "var(--viz-3)", values: at((r) => r.rank === 3) }, { name: "Unplaced", color: "var(--viz-other)", values: at((r) => !(r.rank >= 1 && r.rank <= 3)) }] }),
    `${fNum(runs.length)} starts · ${fNum(wins)} wins`);
  out.prize = panel("Prize money by season", colChart({ labels: years.map(String), title: "Prize money each year", empty: "No prize money yet.", w: 420,
    series: [{ name: "Prize money", color: "var(--viz-1)", values: years.map((y) => runs.filter((r) => yOf(r.date) === y).reduce((a, r) => a + (+r.prize || 0), 0)) }] }),
    `${fMoneyShort(total)} in all`);
  const rated = runs.filter((r) => isNum(r.rating) && r.rating > 0);
  const best = rated.reduce((m, r) => Math.max(m, r.rating), 0);
  out.ratings = panel("Race ratings", rated.length ? lineChart([{ name: "Race rating", color: "#1d63d6", dots: true,
    points: rated.map((r) => [r.date, r.rating, `${r.race_name || "Historic race"} · ${r.course || ""} · ${fDist(r.distance)} · ${ord(r.rank)}${r.runners ? ` of ${r.runners}` : ""}`, r.rating === best ? "#d4a017" : null, r.race_id ? `#/race/${r.race_id}` : null]) }],
    { tipFmt: (v) => fNum(v), yInt: true, height: 240, width: 1400 }) + `<div class="legend"><span><i style="background:#d4a017"></i>Best: ${fNum(best)}</span><span>The game's rating for each run · click a dot to open the race</span></div>`
    : '<div class="empty">No rated runs yet.</div>', rated.length ? `${fNum(rated.length)} rated runs` : "");
  return out;
}

// ------------------------------------------------------------------ runner lines + form panels (race and meeting pages)
const rec = (a) => (a && a.length === 4 ? `${a[0]}: ${a[1]}-${a[2]}-${a[3]}` : "—");
function upText(n) { return n === 1 ? "1st up" : n === 2 ? "2nd up" : n === 3 ? "3rd up" : `${ord(n)} run this preparation`; }
function runnerTable(race, rows, kind) {
  const myId = (STATUS.player || {}).id;
  if (!rows || !rows.length) return `<div class="empty">${kind === "entries" ? "No entries yet." : "No results."}</div>`;
  const wt = kind === "results" && isNum(rows[0].time) ? rows[0].time : null;
  const head = kind === "results"
    ? `<th>Pos</th><th>Horse</th><th>Form</th><th class="num">Career</th><th class="num">Win / Place</th><th class="num">Rtg</th><th class="num">Time</th><th class="num">Margin</th><th class="num">SP</th><th class="num">Prize</th><th></th>`
    : `<th class="num">Bar.</th><th>Horse</th><th>Form</th><th class="num">Career</th><th class="num">Win / Place</th><th>Last start</th><th class="num">Rating</th><th></th>`;
  const cols = kind === "results" ? 11 : 8;
  const ownOn = ownHlOn();
  let owns = 0;
  const body = rows.map((x, i) => {
    const c = x.career || [0, 0, 0, 0];
    const wp = c[0] ? `${Math.round((100 * c[1]) / c[0])}% / ${Math.round((100 * (c[1] + c[2] + c[3])) / c[0])}%` : "—";
    const sub = `${isNum(x.birth) ? fNum(age(x.birth, race.race_time)) + "yo " : ""}${esc(x.color || "")} ${esc(x.gender || "")}` +
      ` · <span class="lbl">J:</span> ${L.person(x.jockey_id, x.jockey, "No jockey yet")}` + (x.trainer ? ` · <span class="lbl">T:</span> ${L.person(x.trainer_id, x.trainer)}` : "") +
      (x.stable ? ` · ${L.stable(x.stable_id, x.stable)}` : "");
    const horse = `<div class="rname">${L.horse(x.horse_id, x.horse)} <span class="bar">(${isNum(x.gate) ? x.gate : "–"})</span></div><div class="rsub">${sub}</div>`;
    const form = `<span class="form">${esc(x.form || "") || '<span class="muted">first start</span>'}</span>`;
    const arrow = `<button class="rtoggle" data-i="${i}" title="Show form">▸</button>`;
    const own = ownOn && isOwnRow(x);
    if (own) owns++;
    const cls = (kind === "results" ? (x.rank === 1 ? "win" : x.jockey_id === myId ? "me" : "") : x.jockey_id === myId ? "me" : "") + (own ? " own" : "");
    const cells = kind === "results"
      ? `<td>${pos(x.rank)}</td><td class="rhorse">${horse}</td><td>${form}</td><td class="num">${rec(x.career)}</td><td class="num">${wp}</td>
         <td class="num">${fNum(x.rating)}</td><td class="num">${fTime(x.time)}</td><td class="num">${wt && isNum(x.time) && x.rank > 1 ? fMargin(x.time - wt, race.distance, wt) : ""}</td>
         <td class="num">${isNum(x.odds) ? `<span class="box">${fOdds(x.odds)}</span>` : "—"}</td><td class="num">${fMoney(x.prize)}</td><td>${arrow}</td>`
      : `<td class="num"><span class="gate">${isNum(x.gate) ? x.gate : "–"}</span></td><td class="rhorse">${horse}</td><td>${form}</td><td class="num">${rec(x.career)}</td><td class="num">${wp}</td>
         <td>${x.last ? `${ord(x.last.rank)}${x.last.runners ? ` of ${x.last.runners}` : ""} <span class="muted small">${isNum(x.last.days) ? x.last.days + " days ago" : ""}</span>` : '<span class="muted">—</span>'}</td>
         <td class="num"><span class="box">${fNum(x.rating)}</span></td><td>${arrow}</td>`;
    return `<tr class="rline ${cls}">${cells}</tr><tr class="rdetail" hidden><td colspan="${cols}"><div class="rpanel" data-race="${race.race_id}" data-horse="${x.horse_id}"></div></td></tr>`;
  }).join("");
  return `<div class="tbl-wrap"><table class="data runners"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${owns ? OWN_KEY : ""}`;
}
function ring(w, p) {
  const R = 30, C = 2 * Math.PI * R, pw = Math.max(0, Math.min(1, w)), pp = Math.max(0, Math.min(1, p));
  return `<svg viewBox="0 0 80 80" width="96" height="96"><circle cx="40" cy="40" r="${R}" fill="none" stroke="#e6e9ef" stroke-width="8"/>
    <circle cx="40" cy="40" r="${R}" fill="none" stroke="#9db8ec" stroke-width="8" stroke-dasharray="${pp * C} ${C}" transform="rotate(-90 40 40)"/>
    <circle cx="40" cy="40" r="${R}" fill="none" stroke="#1f9d55" stroke-width="8" stroke-dasharray="${pw * C} ${C}" transform="rotate(-90 40 40)"/>
    <text x="40" y="34" text-anchor="middle" font-size="8.5" fill="#1f9d55" font-weight="700">Win</text>
    <text x="40" y="44" text-anchor="middle" font-size="9" fill="#18202f" font-weight="700">${(100 * pw).toFixed(1)}%</text>
    <text x="40" y="54" text-anchor="middle" font-size="8.5" fill="#3d6fd0" font-weight="700">Place ${(100 * pp).toFixed(0)}%</text></svg>`;
}
const GEAR_NAMES = { B: "Blinkers", E: "Earplugs", T: "Tongue tie" };
const gearName = (g) => (g ? g.split("").map((x) => GEAR_NAMES[x] || `gear code ${x}`).join(", ") : "");
// short gear letters, full names when you hover
function gearAbbr(g) {
  if (!g) return '<span class="muted">—</span>';
  return `<span class="gear" title="${esc(gearName(g))}">${g.split("").map((x) => `<i>${esc(x)}</i>`).join("")}</span>`;
}
const WEATHER_PREF = { A: "Any weather", D: "Dry", W: "Wet" };
function compactStyles(list) {
  const out = [];
  for (const x of list) { const last = out[out.length - 1]; if (last && last[0] === x) last[1]++; else out.push([x, 1]); }
  return out.map(([x, n]) => (n > 1 ? `${x} ×${n}` : x)).join(", ");
}
function renderRunnerPanel(d, opts = {}) {
  const h = d.horse, sf = d.short, race = d.race, car = sf.career || [0, 0, 0, 0];
  const gen = !race.race_id;  // horse page with no upcoming race: career summary, nothing highlighted
  const wPct = car[0] ? car[1] / car[0] : 0, pPct = car[0] ? (car[1] + car[2] + car[3]) / car[0] : 0;
  const cell = (label, value, hl, tip) => `<div class="rc ${hl ? "hl" : ""}"${tip ? ` data-tip="${esc(tip)}"` : ""}><div class="l">${label}</div><div class="v">${value}</div></div>`;
  // 16.18.4: what 1st up, 2nd up... mean, on hover
  const sd = sf.spell_days || 60, recTip = "Shown as starts: wins-seconds-thirds.";
  const upTip = (k) => (k === 1 ? `1st up: its first run after a break (more than ${sd} days since its last run), or its first ever start. How the horse goes fresh.`
    : k === 4 ? `4th up and later: its 4th run of a preparation onwards, each within ${sd} days of the one before.`
    : `${k === 2 ? "2nd" : "3rd"} up: its ${k === 2 ? "2nd" : "3rd"} run of a preparation, ${sd} days or less after the one before. A break of more than ${sd} days starts again at 1st up.`) + " " + recTip;
  const pc = (o) => (o && o.n ? `${o.n}: W ${Math.round((100 * o.w) / o.n)}% P ${Math.round((100 * o.p) / o.n)}%` : "—");
  const styleName = { F: "Leader", P: "On pace", M: "Midfield", B: "Back" };
  const gearNow = (d.gear || {}).now, gearLast = (d.gear || {}).last;
  const gearTxt = gearNow ? gearAbbr(gearNow) + (gearLast !== undefined && gearLast !== null && gearLast !== gearNow ? ` <span class="muted small">(was ${gearLast ? gearAbbr(gearLast) : "none"})</span>` : "")
    : (gearLast ? `<span class="muted">last start:</span> ${gearAbbr(gearLast)}` : "None");
  const top = `<div class="rp-top"><div class="rp-grid">
      ${cell("Overall", rec(sf.career))}${cell("Rating", fNum(h.rating))}${cell("Prize money", fMoney(d.prize_before))}
      ${cell("Type", `${esc(h.color || "")} / ${esc(h.gender || "")}`)}${cell("Age", d.age !== null ? d.age + "yo" : "—")}${cell("Sire", L.horse(h.sire_id, h.sire))}
      ${cell("Dam", L.horse(h.dam_id, h.dam))}${cell("Dam's sire", L.horse(h.damsire_id, h.damsire))}${opts.noPeople ? "" : cell("Trainer", L.person(h.trainer_id, h.trainer))}
      ${cell("Stable", L.stable(h.stable_id, h.stable))}${opts.noPeople ? "" : cell("Jockey last 50", d.jockey ? rec(d.jockey.last50) : "—")}
      ${cell("Expected settling", `${esc(d.settle || "—")}${(d.recent_styles || []).length ? ` <span class="muted small">recent: ${compactStyles(d.recent_styles.map((x) => styleName[x] || x))}</span>` : ""}`)}
      ${cell("Gear", gearTxt)}${cell("Days since last start", isNum(sf.days_since) ? `${sf.days_since} · ${gen ? "next run " : ""}${upText(sf.first_up_now)}` : gen ? "Unraced" : "First start", false, `Days since its last run. More than ${sd} days off counts as a break, so the next run is 1st up again.`)}
      ${cell("Preferences", `${esc({ S: "Sprint", M: "Mile", I: "Intermediate", L: "Long", E: "Extended" }[h.dist_pref] || h.dist_pref || "—")} · ${esc(WEATHER_PREF[h.weather_pref] || h.weather_pref || "Any weather")}`)}
    </div><div class="rp-ring">${ring(wPct, pPct)}</div></div>`;
  const W = race.weather, S = race.surface, D = race.direction, up = gen ? 0 : sf.first_up_now;
  const cond = `${esc(race.course || "")}, ${fDist(race.distance)}${W ? ", " + esc(W) : ""}${S ? ", " + esc(S) : ""}${D === "CW" ? ", clockwise" : D === "CCW" ? ", anti-clockwise" : ""}`;
  const short = `<div class="rp-h">Short form <span class="muted small">· ${gen ? "whole career, by conditions" : `highlighted = ${opts.condLabel || "today's conditions"} (${cond})`}</span></div>
    <div class="rp-short">
      ${gen ? "" : cell("Track", rec(sf.track), true) + cell("Distance", rec(sf.distance), true) + cell("Trk/Dst", rec(sf.track_distance), true)}${cell("Season", rec(sf.season))}
      ${cell("1st Up", rec(sf.up["1"]), up === 1, upTip(1))}${cell("2nd Up", rec(sf.up["2"]), up === 2, upTip(2))}${cell("3rd Up", rec(sf.up["3"]), up === 3, upTip(3))}${cell("4th Up+", rec(sf.up["4"]), up >= 4, upTip(4))}
      ${["Sunny", "Cloudy", "Rainy", "Stormy", "Foggy", "Snowy"].map((w) => cell(w, rec(sf.weather[w]), w === W)).join("")}
      ${["Turf", "Dirt", "Synthetic"].map((x) => cell(x, rec(sf.surface[x]), x === S)).join("")}
      ${cell("Clockwise", rec(sf.direction.CW), D === "CW")}${cell("Anti-clockwise", rec(sf.direction.CCW), D === "CCW")}${opts.noPeople ? "" : cell("Jockey / horse", rec(sf.jockey_horse), !gen)}
    </div>`;
  const people = `<div class="rp-h">Jockey and trainer</div><div class="rp-short">
      ${cell("Jockey", d.jockey ? L.person(d.jockey.id, d.jockey.name) : "—")}${cell("Jockey last 50", d.jockey ? rec(d.jockey.last50) : "—")}
      ${gen ? "" : cell("Jockey at this track", d.jockey ? pc(d.jockey.track) : "—") + cell("Jockey at this distance", d.jockey ? pc(d.jockey.distance) : "—")}
      ${cell("Trainer", d.trainer ? L.person(d.trainer.id, d.trainer.name) : "—")}${cell("Trainer last 100", d.trainer ? pc(d.trainer.last100) : "—")}
      ${gen ? "" : cell("Trainer at this track", d.trainer ? pc(d.trainer.track) : "—")}${cell("Trainer with this jockey", d.trainer ? pc(d.trainer.jockey) : "—")}
    </div>`;
  const runs = d.runs || [];
  const speed = (r) => (isNum(r.time) && r.time > 0 && r.distance ? fSpeed((r.distance / r.time) * 3.6) : "—");
  const lastRows = runs.map((r, i) => `<tr class="${i >= 6 ? "more-run" : ""} ${r.rank === 1 ? "win" : ""}" ${i >= 6 ? "hidden" : ""}>
      <td class="nowrap"><b>${ord(r.rank)}</b>${r.runners ? ` <span class="muted">of ${r.runners}</span>` : ""}</td>
      <td class="nowrap">${r.race_id ? L.race(r.race_id, fDate(r.date)) : fDate(r.date)}</td>
      <td>${r.meeting_id ? `<a href="#/meeting/${r.meeting_id}">${esc(r.course || "")}</a>` : esc(r.course || "Historic")}</td>
      <td class="num">${fDist(r.distance)}</td>
      <td>${grade(r.race_type)}</td><td class="num">${fNum(r.gate)}</td>
      <td>${L.person(r.jockey_id, r.jockey)}</td>
      <td>${esc(r.weather || "—")}</td>
      <td class="num">${fTime(r.time)}</td><td class="num">${speed(r)}</td>
      <td class="num">${isNum(r.winner_time) && isNum(r.time) && r.rank > 1 ? fMargin(r.time - r.winner_time, r.distance, r.winner_time) : "—"}</td>
      <td class="num">${isNum(r.odds) ? fOdds(r.odds) : "—"}</td><td class="num">${isNum(r.days) ? r.days : "—"}</td>
      <td class="num">${fMoneyShort(r.purse)}</td><td class="num">${fMoney(r.prize_won)}</td>
      <td class="small">${(r.top3 || []).map((t) => `${t.rank}. ${t.id === h.id ? `<b>${esc(t.name)}</b>` : L.horse(t.id, t.name)}`).join("&nbsp; ")}</td></tr>`).join("");
  const last = `<div class="rp-h">Last starts <span class="muted small">· ${isNum(sf.days_since) ? fDays(sf.days_since) + " since last start" : "no starts yet"}</span></div>
    ${runs.length ? `<div class="tbl-wrap"><table class="data rp-runs"><thead><tr><th>Place</th><th>Date</th><th>Track</th><th class="num">Distance</th><th>Class</th><th class="num">Barrier</th>
      <th>Jockey</th><th>Cond.</th><th class="num">Race time</th><th class="num">Avg speed</th><th class="num">Margin</th><th class="num">SP</th><th class="num">Days</th>
      <th class="num">Prize</th><th class="num">Prize won</th><th>Result</th></tr></thead><tbody>${lastRows}</tbody></table></div>
      ${runs.length > 6 ? `<div class="rp-more"><button class="btn" data-morerun>Show all ${runs.length}${d.runs_total > runs.length ? ` of ${d.runs_total}` : ""} starts</button></div>` : ""}` : '<div class="empty">No previous starts.</div>'}`;
  let byDist = "";
  if (opts.byDistance) {
    const groups = {};
    for (const r of opts.byDistance) {
      if (!isNum(r.distance) || !isNum(r.rank)) continue;
      const k = Math.round(r.distance / 100) * 100;
      const g = (groups[k] = groups[k] || [0, 0, 0, 0]);
      g[0]++; if (r.rank <= 3) g[r.rank]++;
    }
    const keys = Object.keys(groups).map(Number).sort((a, b) => a - b);
    const nextK = isNum(race.distance) ? Math.round(race.distance / 100) * 100 : null;
    const pcts = (g) => `<div class="rc-sub">W ${Math.round((100 * g[1]) / g[0])}% · P ${Math.round((100 * (g[1] + g[2] + g[3])) / g[0])}%</div>`;
    byDist = `<div class="rp-h">By distance <span class="muted small">· starts: wins-seconds-thirds at each distance (to the nearest 100 m)${nextK ? " · highlighted = next start's distance" : ""}</span></div>
      <div class="rp-short">${keys.length ? keys.map((k) => cell(fDist(k), rec(groups[k]) + pcts(groups[k]), k === nextK)).join("") : '<div class="empty">No starts yet.</div>'}</div>`;
  }
  if (opts.noRuns) return top + short + byDist + (opts.noPeople ? "" : people);
  return top + short + people + last + `<div class="rp-actions"><a class="btn" href="#/horse/${h.id}">Horse page &amp; full form</a><a class="btn" href="#/pedigree/${h.id}">Family tree</a></div>`;
}
let RUNNER_BOUND = false;
function bindRunnerToggles(root) {
  if (RUNNER_BOUND) return;
  RUNNER_BOUND = true;
  root.addEventListener("click", async (e) => {
    const more = e.target.closest("[data-morerun]");
    if (more) { const panel = more.closest(".rpanel"); $$("tr.more-run", panel).forEach((tr) => (tr.hidden = false)); more.parentNode.remove(); return; }
    const tg = e.target.closest(".rtoggle");
    if (!tg) return;
    const line = tg.closest("tr"), detail = line.nextElementSibling, panel = detail.querySelector(".rpanel");
    detail.hidden = !detail.hidden;
    tg.classList.toggle("open", !detail.hidden);
    tg.textContent = detail.hidden ? "▸" : "▾";
    if (!detail.hidden && !panel.dataset.loaded) {
      panel.dataset.loaded = "1";
      panel.innerHTML = '<div class="muted" style="padding:8px">Loading form…</div>';
      try { panel.innerHTML = renderRunnerPanel(await api(`runner?race=${panel.dataset.race}&horse=${panel.dataset.horse}`)); }
      catch (err) { if (err && err.name === "AbortError") { panel.dataset.loaded = ""; return; } panel.innerHTML = `<div class="err-box">${esc(err.message)}</div>`; panel.dataset.loaded = ""; }
    }
  });
}

// ------------------------------------------------------------------ races
// the same row of tabs at the top of every list page in a section
const SECTION_TABS = {
  racing: [["meetings", "#/meetings", "Meetings"], ["races", "#/races", "Races"], ["concepts", "#/concepts", "Concepts"], ["qualifying", "#/qualifying", "Qualifying"], ["courses", "#/courses", "Racecourses"]],
  horses: [["horse-table", "#/horse-table", "Horse table"], ["pedigrees", "#/pedigrees", "Pedigrees"], ["foal-sim", "#/foal-sim", "Foal Simulation"], ["notes", "#/notes", "Notes &amp; tags"]],
  stables: [["stables", "#/stables", "All stables"], ["stable-table", "#/stable-table", "Stable table"], ["stable-rankings", "#/stable-rankings", "Rankings"]],
  auctions: [["auctions", "#/auctions", "Sales"], ["auction-houses", "#/auction-houses", "Auction houses"]],
};
function sectionTabs(sec, active) {
  return `<div class="subtabs">${(SECTION_TABS[sec] || []).map(([k, h, t]) => `<a href="${h}" class="${k === active ? "on" : ""}">${t}</a>`).join("")}</div>`;
}
// ------------------------------------------------------------------ 16.6: Racing → Concepts and Qualifying
async function conceptsPage() {
  const d = await api("concepts?" + seasonQS(true));
  let html = raceSubTabs("concepts") + `<div class="page-head"><div><h1>Concepts</h1><div class="sub">Triple Crowns and other race series: win every race in one season to sweep it.
    ${seriesOwnSeason() ? "Each series keeps its own season, from its first race to its last" : `Seasons are your ${seasonText()}`} (<a href="#/settings?s=season">change in Settings</a>). A horse that has won every race run so far is marked <b>on for the sweep</b>.</div></div></div>`;
  const status = (c) => {
    const nx = c.next_season;
    if (!c.season) return `<span class="muted small">Not started yet${nx ? `<br>first race ${fDate(nx.start)}` : ""}</span>`;
    let out = "";
    if (c.alive && c.alive.won === c.alive.of) out = `<span class="badge good">Swept</span><div class="small">by ${L.horse(c.alive.horse_id, c.alive.horse)}</div>`;
    else if (c.alive && !c.season_done) out = `<span class="badge warn">On for the sweep</span><div class="small">${L.horse(c.alive.horse_id, c.alive.horse)} · ${fNum(c.alive.won)} of ${fNum(c.alive.of)} won</div>`;
    else out = `<span class="muted small">${c.season_done ? "Not swept" : "No sweep this season"}</span>`;
    return out + (c.season_done && nx ? `<div class="muted small">Next season starts ${fDate(nx.start)}</div>` : "");
  };
  html += panel(`Series <span class="muted small">${fNum(d.concepts.length)}</span>`, table([
    { h: "Series", f: (c) => `<a href="#/concept/${c.id}"><b>${esc(c.name)}</b></a>${c.about ? `<div class="muted small">${esc(c.about)}</div>` : ""}` },
    { h: "Season", cls: "nowrap", f: (c) => esc(c.season || (c.next_season ? c.next_season.label : "—")) },
    { h: "Its races", f: (c) => `<ol class="cc-legs">${c.legs.map((l) => `<li>${l.race_id ? L.race(l.race_id, l.race) : esc(l.race)} <span class="muted small">${esc(l.course || "")}</span>
        <div class="small">${l.winner ? `Won by ${L.horse(l.winner.horse_id, l.winner.horse)}` : l.date ? `<span class="muted">${fDate(l.date)}</span>` : '<span class="muted">Not run</span>'}</div></li>`).join("")}</ol>` },
    { h: "This season", f: status },
    { h: "Swept", cls: "num", f: (c) => (c.sweeps ? `${fNum(c.sweeps)}× <div class="muted small">last ${esc(c.last_sweep)}</div>` : '<span class="muted">never</span>') },
  ], d.concepts, { empty: "No concepts in this save." }));
  return html;
}
async function conceptPage(route) {
  const id = route.parts[1], q = route.q || {};
  const d = await api("concept/" + id + "?" + seasonQS(true));
  const c = d.concept, seasons = d.seasons || [];
  const run = seasons.filter((s) => s.started);
  const S = seasons.find((s) => s.label === q.season) || run[0] || seasons[0];
  let html = raceSubTabs("concepts") + `<div class="page-head"><div><div class="crumb"><a href="#/concepts">Concepts</a></div><h1>${esc(c.name)}</h1>
    <div class="sub">${c.about ? esc(c.about) + " · " : ""}${fNum(d.legs.length)} races · win all of them in one season to sweep it${d.points_scale.length ? ` · points ${d.points_scale.map((p) => fNum(p)).join("–")} for the first ${d.points_scale.length} in each race` : ""}</div></div></div>`;
  const swept = seasons.filter((s) => s.sweep);
  const cur = run[0];
  html += tiles([["Seasons run", fNum(run.length)], ["Swept", fNum(swept.length), swept.length ? `last by ${esc(swept[0].sweep.horse || "")} (${esc(swept[0].label)})` : "never"],
    cur ? ["This season", esc(cur.label), cur.alive && cur.alive.won === cur.alive.of ? `Swept by ${esc(cur.alive.horse)}` : cur.alive && !cur.done ? `${esc(cur.alive.horse)} on for the sweep (${cur.alive.won} of ${cur.alive.of})` : cur.done ? "Not swept" : "No sweep possible"] : null]);
  html += `<div style="margin-top:16px">${panel("Season by season", `<div class="tbl-wrap"><table class="data cc-grid"><thead><tr><th>Season</th>${d.legs.map((l, i) => `<th>${i + 1}. ${esc(l.race)}<div class="muted small">${esc(l.course || "")}</div></th>`).join("")}<th>Swept by</th></tr></thead><tbody>
    ${seasons.map((s) => {
      const ws = s.legs.map((l) => l.winner && l.winner.horse_id).filter(Boolean), dup = ws.filter((w, i) => ws.indexOf(w) !== i);
      return `<tr class="${s.sweep ? "win" : ""}"><td class="nowrap"><a href="#/concept/${c.id}?season=${encodeURIComponent(s.label)}">${esc(s.label)}</a></td>${s.legs.map((l) => `<td>${l.winner ? `<span class="${dup.includes(l.winner.horse_id) ? "cc-dbl" : ""}">${L.horse(l.winner.horse_id, l.winner.horse)}</span><div class="muted small">${esc(l.winner.jockey || "")}</div>`
        : l.race_id ? `<span class="muted small">${L.race(l.race_id, fDate(l.date))}</span>` : '<span class="muted">—</span>'}</td>`).join("")}
        <td>${s.sweep ? `<b>${L.horse(s.sweep.horse_id, s.sweep.horse)}</b><div class="muted small">${L.stable(s.sweep.stable_id, s.sweep.stable)}</div>` : ""}</td></tr>`;
    }).join("")}</tbody></table></div>`, "Highlighted: a horse that won more than one of the races that season · — : not run that season (or before the save began)")}</div>`;
  if (S && d.points_scale.length) {
    html += `<div style="margin-top:16px">${panel(`Points table, ${esc(S.label)}`, `<div class="filters" style="margin-bottom:8px">${select("season", { season: S.label }, seasons.filter((s) => s.started).map((s) => [s.label, s.label]))}</div>` + table([
      { h: "#", cls: "num muted", f: (r) => r._n }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
      { h: "Points", cls: "num", f: (r) => `<b>${fNum(r.points)}</b>` }, { h: "Wins", cls: "num", f: (r) => fNum(r.wins) }, { h: "Placed in", cls: "num", f: (r) => `${fNum(r.legs)} of ${fNum(d.legs.length)}` },
    ], S.table.map((r, i) => Object.assign({ _n: i + 1 }, r)), { empty: "No races run that season yet." }), `${d.points_scale.map((p) => fNum(p)).join("–")} points for the first ${d.points_scale.length} in each race`)}</div>`;
  }
  return html;
}
async function qualifyingPage(route) {
  const q = route.q || {};
  const d = await api("qualifying" + (q.target ? "?target=" + encodeURIComponent(q.target) : ""));
  let html = raceSubTabs("qualifying");
  const typ = (t) => (t.type === "points" ? `Points <span class="muted small">${esc(t.scale || "")}</span>` : "Qualifiers");
  if (d.target) {
    const t = d.target, pts = t.type === "points";
    const nx = t.next, ls = t.last;
    html += `<div class="page-head"><div><div class="crumb"><a href="#/qualifying">Qualifying</a></div><h1>${esc(t.name)} ${grade(t.grade)}</h1>
      <div class="sub">${t.course_id ? L.course(t.course_id, t.course) + " · " : ""}${pts ? `Places go to the horses with the most points from ${fNum(t.feeders.length)} races (points for the first five home; the scale differs by race)` : `Horses qualify by finishing in the places in ${fNum(t.feeders.length)} races`}
      ${nx ? ` · next run ${L.race(nx.race_id, fDate(nx.date))}` : ""}${ls ? ` · last run ${L.race(ls.race_id, fDate(ls.date))}` : ""}</div></div></div>`;
    html += `<div class="grid cols-2" style="margin-top:4px">${panel(`${pts ? "Points standings" : "Qualified so far"} <span class="muted small">${fNum(t.standings.length)}</span>`, table([
      { h: "#", cls: "num muted", f: (r) => r._n }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) },
      pts ? { h: "Points", cls: "num", f: (r) => `<b>${fNum(r.points)}</b>` } : { h: "Qualified in", f: (r) => r.earned.filter((x) => x.type === "qualifier").map((x) => (x.race_id ? L.race(x.race_id, x.source) : esc(x.source))).join(", ") },
      { h: "From", f: (r) => r.earned.map((x) => `${x.race_id ? L.race(x.race_id, x.source) : esc(x.source)}${pts ? ` <span class="muted small">${fNum(x.points)}</span>` : ""}`).join("<br>") },
    ], t.standings.map((r, i) => Object.assign({ _n: i + 1 }, r)), { empty: "No one has earned a place yet this time round." }), t.past_cycles ? `This time round · ${fNum(t.past_cycles)} results from earlier years not counted` : "This time round")}
      ${panel(`Races that lead to it <span class="muted small">${fNum(t.feeders.length)}</span>`, table([
        { h: "Race", f: (f) => (f.last || f.next ? L.race((f.next || f.last).race_id, f.source) : esc(f.source)) }, { h: "Course", f: (f) => esc(String(f.course || "").replace(/\b\w/g, (x) => x.toUpperCase())) },
        { h: pts ? "Points" : "Places", f: (f) => (pts ? esc(f.points || "") : `Top ${fNum(f.qualifiers || 1)}`) },
        { h: "Next", cls: "num nowrap", f: (f) => (f.next ? fDate(f.next.date) : '<span class="muted">—</span>') },
      ], t.feeders), pts ? "Points for the first five home" : "The first few home qualify")}</div>`;
    return html;
  }
  html += `<div class="page-head"><div><h1>Qualifying</h1><div class="sub">Races you have to earn a place in: by points (like the Kentucky Derby) or by finishing in the places in certain races. Click one for the standings and the races that lead to it.</div></div></div>`;
  html += panel(`Races <span class="muted small">${fNum(d.targets.length)}</span>`, table([
    { h: "Race", f: (t) => `<a href="${hashFor(["qualifying"], { target: t.cal })}"><b>${esc(t.name)}</b></a> ${grade(t.grade)}` },
    { h: "Course", f: (t) => (t.course_id ? L.course(t.course_id, t.course) : "—") }, { h: "How to get in", f: typ },
    { h: "Races leading to it", cls: "num", f: (t) => fNum(t.feeder_n) }, { h: "Horses in so far", cls: "num", f: (t) => fNum(t.open) },
    { h: "Yours", cls: "num", f: (t) => (t.yours ? `<span class="badge good">${fNum(t.yours)}</span>` : '<span class="muted">—</span>') },
    { h: "Next run", cls: "num nowrap", f: (t) => (t.next ? L.race(t.next.race_id, fDate(t.next.date)) : '<span class="muted">—</span>') },
  ], d.targets, { empty: "No qualifying races in this save." }));
  return html;
}

function raceSubTabs(active) { return sectionTabs("racing", active); }
async function racesPage(route) {
  return raceSubTabs("races") + await listPage({
    title: "Races", noun: "races", endpoint: "races", defaultSort: "date", ascDefault: ["name"],
    filters: (q) => searchBox(q, "Search races") +
      seg("when", q, [["past", "Results"], ["upcoming", "Upcoming"], ["all", "All"]], "past") +
      select("type", q, [["", "Any type"], ["G1", "Group 1"], ["G2", "Group 2"], ["G3", "Group 3"], ["listed", "Listed"], ["stakes", "Stakes"], ["open", "Open"], ["allowance", "Allowance"], ["juvenile", "Juvenile"], ["maiden", "Maiden"], ["maiden_2yo", "Maiden 2yo"]]) + select("code", q, CODE_OPTS("Any code")) +
      (q.course ? `<span class="chip">Course #${esc(q.course)} <a href="${hashFor(["races"], { ...q, course: "" })}">✕</a></span>` : ""),
    cols: [
      { h: "Date", sort: "date", cls: "nowrap", f: (r) => fDateTime(r.race_time) },
      { h: "Race", sort: "name", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
      { h: "Course", f: (r) => L.course(r.course_id, r.course) },
      { h: "Code", f: (r) => (r.code ? esc(CODE_NAMES[r.code] || r.code) : "—") },
      { h: "Distance", sort: "distance", cls: "num", f: (r) => fDist(r.distance) },
      { h: "Purse", sort: "purse", cls: "num", f: (r) => fMoney(r.purse) },
      { h: "Winner", f: (r) => L.horse(r.winner_id, r.winner_name, '<span class="muted">—</span>') },
    ],
  }, route);
}

// Track condition. The save has no going rating, so it is worked out from the race-day weather and rain
// (NZ / Australian 1-10 scale on turf; dirt uses Fast / Good / Muddy / Sloppy; synthetic tracks drain).
function trackCondition(day, surface) {
  const w = day && day.raceday_weather_condition;
  if (!w) return null;
  const rain = day.raceday_rain_intensity || 0, hum = day.raceday_humidity || 0;
  if (surface === "Synthetic") return { word: "Synthetic", n: null };
  let n;
  if (w === "Sunny") n = hum < 35 ? 2 : 3;
  else if (w === "Cloudy" || w === "Foggy") n = 4;
  else if (w === "Rainy") n = rain < 25 ? 5 : rain < 50 ? 6 : rain < 75 ? 7 : 8;
  else if (w === "Snowy") n = rain < 50 ? 7 : 9;
  else if (w === "Stormy") n = rain < 40 ? 7 : rain < 70 ? 9 : 10;
  else n = 4;
  if (surface === "Dirt") return { word: n <= 4 ? "Fast" : n <= 6 ? "Good" : n <= 8 ? "Muddy" : "Sloppy", n: null };
  return { word: n <= 2 ? "Firm" : n <= 4 ? "Good" : n <= 7 ? "Soft" : "Heavy", n };
}
function conditionTile(day, surface) {
  const tc = trackCondition(day, surface);
  if (!tc) return ["Track condition", "—"];
  const rain = day.raceday_rain_intensity;
  const cls = { Firm: "tc-firm", Good: "tc-good", Fast: "tc-good", Soft: "tc-soft", Muddy: "tc-soft", Heavy: "tc-heavy", Sloppy: "tc-heavy", Synthetic: "tc-syn" }[tc.word] || "";
  return ["Track condition", `<span class="tc ${cls}">${tc.word}${tc.n ? " " + tc.n : ""}</span>`,
    `${surface ? esc(surface) + " · " : ""}from ${esc(day.raceday_weather_condition)}${rain ? `, rain ${fNum(rain, 0)}%` : ""}`];
}

// Sectionals: the save records each runner at 25%, 50%, 75% and 90% of the trip and at the finish
const SEC_NAMES = ["1st quarter", "2nd quarter", "3rd quarter", "75–90%", "Final 10%"];
function secBounds(dist) {
  const pts = [0, 0.25, 0.5, 0.75, 0.9, 1].map((p) => Math.round(p * dist));
  return [1, 2, 3, 4, 5].map((k) => [pts[k - 1], pts[k]]);
}
function sectionalsPanel(list, dist) {
  return panel("Sectionals", fastestSections(list, dist) + sectionalsTable(list, dist), SEC_NOTE);
}
const SEC_NOTE = `Time for each section in seconds · under it: position and distance behind the leader at the end of that section, and average speed · Top speed = the runner's fastest section speed · <span class="sec-best">purple</span> = fastest in the race · click a heading to sort`;
const secSplit = (x, k) => (k === 1 ? x.t1 : isNum(x["t" + k]) && isNum(x["t" + (k - 1)]) ? x["t" + k] - x["t" + (k - 1)] : null);
// one line per section: who ran it fastest
function fastestSections(list, dist) {
  const D = list[0].d5 || dist, b = secBounds(D);
  const cells = [1, 2, 3, 4, 5].map((k) => {
    let best = null;
    for (const x of list) { const v = secSplit(x, k); if (isNum(v) && v > 0 && (!best || v < best.v)) best = { v, x }; }
    if (!best) return "";
    const m = b[k - 1][1] - b[k - 1][0];
    return `<div class="fs"><div class="l">${SEC_NAMES[k - 1]} <span class="muted">${fLenRange(b[k - 1][0], b[k - 1][1])}</span></div>
      <div class="v"><span class="sec-best">${best.v.toFixed(2)}</span> ${L.horse(best.x.horse_id, best.x.horse)}</div>
      <div class="s">${fSpeed((m / best.v) * 3.6)} · finished ${ord(best.x.rank)}</div></div>`;
  });
  let late = null;
  for (const x of list) { if (isNum(x.t5) && isNum(x.t2) && (!late || x.t5 - x.t2 < late.v)) late = { v: x.t5 - x.t2, x }; }
  let tops = null;
  for (const x of list) { const t = topSpeed(x, D); if (t && (!tops || t.kmh > tops.t.kmh)) tops = { t, x }; }
  if (tops) cells.push(`<div class="fs"><div class="l">Top speed <span class="muted">${SEC_NAMES[tops.t.k - 1]}</span></div>
      <div class="v"><span class="sec-best">${fSpeed(tops.t.kmh)}</span> ${L.horse(tops.x.horse_id, tops.x.horse)}</div><div class="s">fastest section speed in the race · finished ${ord(tops.x.rank)}</div></div>`);
  if (late) cells.push(`<div class="fs"><div class="l">Last 50% <span class="muted">${fLenRange(Math.round(D / 2), D)}</span></div>
      <div class="v"><b>${fDur(late.v)}</b> ${L.horse(late.x.horse_id, late.x.horse)}</div><div class="s">${fSpeed((D / 2 / late.v) * 3.6)} · finished ${ord(late.x.rank)}</div></div>`);
  return `<div class="rp-h" style="margin-top:0">Fastest sections</div><div class="fastest">${cells.join("")}</div>`;
}
// Top speed: the fastest average speed the runner held over any one section of the race
// (the save records each runner at 25%, 50%, 75%, 90% and the finish, so this is the best sectional speed).
function topSpeed(x, D) {
  const b = secBounds(D);
  let best = null;
  for (let k = 1; k <= 5; k++) {
    const v = secSplit(x, k);
    if (!isNum(v) || v <= 0) continue;
    const kmh = ((b[k - 1][1] - b[k - 1][0]) / v) * 3.6;
    if (!best || kmh > best.kmh) best = { kmh, k };
  }
  return best;
}
function sectionalsTable(list, dist) {
  const D = list[0].d5 || dist, b = secBounds(D);
  const split = secSplit;
  const best = [1, 2, 3, 4, 5].map((k) => Math.min(...list.map((x) => split(x, k)).filter((v) => isNum(v) && v > 0)));
  const kmh = (m, sec) => (sec > 0 ? ((m / sec) * 3.6).toFixed(1) : "—");
  const lead = (x, k) => (x["r" + k] === 1 ? "led" : isNum(x["m" + k]) ? `+${fLen(x["m" + k], 1)}` : "");
  const topBest = Math.max(...list.map((x) => (topSpeed(x, D) || { kmh: -1 }).kmh));
  const cols = [
    { h: "Fin", f: (x) => pos(x.rank) },
    { h: "Horse", f: (x) => `${L.horse(x.horse_id, x.horse)}${isNum(x.gate) ? ` <span class="muted small">(${x.gate})</span>` : ""}` },
  ].concat([1, 2, 3, 4, 5].map((k) => ({
    h: `${SEC_NAMES[k - 1]}<div class="sec-m">${fLenRange(b[k - 1][0], b[k - 1][1])}</div>`, cls: "num sec",
    f: (x) => {
      const v = split(x, k);
      if (!isNum(v)) return "—";
      return `<span class="${Math.abs(v - best[k - 1]) < 1e-6 ? "sec-best" : ""}">${v.toFixed(2)}</span>
        <div class="sec-sub">${ord(x["r" + k])}${lead(x, k) ? " · " + lead(x, k) : ""} · ${kmh(b[k - 1][1] - b[k - 1][0], v)}</div>`;
    },
  }))).concat([
    { h: "Finish time", cls: "num", f: (x) => `<b>${fTime(x.t5)}</b>` },
    { h: `<span title="Fastest average speed this runner held over any one section of the race">Top speed</span><div class="sec-m">and where</div>`, cls: "num",
      f: (x) => { const t = topSpeed(x, D); return t ? `<span class="${Math.abs(t.kmh - topBest) < 1e-6 ? "sec-best" : ""}">${fSpeed(t.kmh)}</span><div class="sec-sub">${SEC_NAMES[t.k - 1]}</div>` : "—"; } },
    { h: "Last 50% <div class=\"sec-m\">time · speed</div>", cls: "num", f: (x) => (isNum(x.t5) && isNum(x.t2) ? `${fDur(x.t5 - x.t2)}<div class="sec-sub">${kmh(D / 2, x.t5 - x.t2)}</div>` : "—") },
    { h: `<span title="The game's own speed reading as the horse crossed the line">Speed at finish</span>`, cls: "num", f: (x) => (isNum(x.v5) ? fSpeed(x.v5 * 3.6) : "—") },
  ]);
  return `<div class="rp-h">All runners</div>` + table(cols, list, { wide: true });
}
function sectionRecordsPanel(d, c) {
  const recs = d.section_records || [];
  if (!recs.length) return panel("Sectional records", '<div class="empty">No sectional times recorded here yet.</div>');
  const groups = [], byKey = {};
  recs.forEach((r) => {
    const k = r.track + "|" + r.distance;
    if (!byKey[k]) { byKey[k] = { track: r.track, distance: r.distance, secs: {}, runs: 0 }; groups.push(byKey[k]); }
    byKey[k].secs[r.sec] = r; byKey[k].runs = Math.max(byKey[k].runs, r.runs || 0);
  });
  groups.sort((a, b) => a.distance - b.distance || String(a.track).localeCompare(String(b.track)));
  const surface = (t) => { const v = c[TRACK_SURFACE_COL[t]]; return v ? ` <span class="muted small">${esc(v)}</span>` : ""; };
  const cell = (g, k) => {
    const r = g.secs[k];
    if (!r) return '<span class="muted">—</span>';
    const [a, b] = secBounds(g.distance)[k - 1];
    return `<b>${r.time.toFixed(2)}</b> <span class="muted small">${fSpeed((b - a) / r.time * 3.6)}</span>
      <div class="sec-sub">${L.horse(r.horse_id, r.horse)} · ${L.race(r.race_id, fDate(r.date))}</div>`;
  };
  return panel("Sectional records", table([
    { h: "Distance", cls: "nowrap", f: (g) => `<b>${fDist(g.distance)}</b>` },
    { h: "Track", cls: "nowrap", f: (g) => `${esc(g.track || "—")}${surface(g.track)}` },
  ].concat([1, 2, 3, 4, 5].map((k) => ({ h: SEC_NAMES[k - 1], cls: "sec", f: (g) => cell(g, k) }))).concat([
    { h: "Runs timed", cls: "num", f: (g) => fNum(g.runs) },
  ]), groups, { wide: true }), "Fastest time ever run for each section at each distance, and the horse that ran it · sections are 0–25%, 25–50%, 50–75%, 75–90% and the final 10% of the trip");
}

async function racePage(id) {
  const d = await api("race/" + id);
  const r = d.race, day = d.day || {};
  const res = d.results || [];
  const winTime = res.length && isNum(res[0].time) ? res[0].time : null;
  let html = `<div class="page-head"><div><div class="crumb"><a href="#/races">Races</a></div>
    <h1>${esc(r.races_race_name || "Race")} ${grade(r.races_type_of_race)}${codeTag(d.code)}</h1>
    <div class="sub">${fDateTime(r.races_race_date_time)} · ${d.course ? L.course(d.course.id, d.course.name) : "—"}${d.course && d.course.country ? ", " + esc(d.course.country) : ""}
    · Race ${fNum(r.races_race_number)} · ${fDist(r.races_distance)} ${esc(r.races_track || "")}</div></div></div>`;
  html += tiles([
    ["Purse", fMoney(r.races_prize_money_total)],
    ["Runners", fNum(res.length || (d.entries || []).length)],
    ["Weather", esc(day.raceday_weather_condition || "—"), isNum(day.raceday_temperature) ? `${fTemp(day.raceday_temperature)} · wind ${fSpeed(day.raceday_wind_speed, 0)}` : ""],
    ["Winning time", fTime(winTime)],
    ["Crowd", day.raceday_capacity ? fNum((day.raceday_vip_sold || 0) + (day.raceday_normal_sold || 0) + (day.raceday_standing_sold || 0)) : "—", day.raceday_capacity ? `Capacity ${fNum(day.raceday_capacity)}` : ""],
    conditionTile(day, d.surface),
  ]);
  const rinfo = { race_id: r.races_race_id, race_time: r.races_race_date_time, distance: r.races_distance };
  const openAll = `<button class="btn" data-openall>Open all form</button>`;
  html += res.length ? panel("Result", runnerTable(rinfo, res, "results"), `Click ▸ for a runner's form · ${openAll}`)
    : panel("Field", runnerTable(rinfo, d.entries || [], "entries"), `Form is up to the day before the race · click ▸ for a runner's form · ${openAll}`);
  if ((d.sectionals || []).length) html += `<div style="margin-top:16px">${sectionalsPanel(d.sectionals, r.races_distance)}</div>`;
  const prizes = [1, 2, 3, 4, 5].map((i) => [ord(i), fMoney(r["races_prize_money_" + i])]);
  html += `<div class="grid cols-3" style="margin-top:16px">
    ${panel("Conditions", kv([
      ["Type", grade(r.races_type_of_race) || "—"], ["Code", esc(CODE_NAMES[d.code] || "Flat")], ["Sex", esc(r.races_gender_restriction || "Open")], ["Breed", esc(r.races_breed_restriction || "Open")],
      ["Min rating", fNum(r.races_min_rating)], ["Maiden only", r.races_maiden_only ? "Yes" : "No"], ["Max runners", fNum(r.races_max_participants)],
      ["Entry fee", fMoney(r.races_entrance_fee)], ["Track", esc(r.races_track || "—")],
    ]))}
    ${panel("Prize money", kv(prizes.concat(r.races_prize_money_bonus_winner ? [["Winner bonus", fMoney(r.races_prize_money_bonus_winner)]] : [])))}
    ${panel("Race card", table([
      { h: "#", f: (x) => fNum(x.number) },
      { h: "Time", cls: "nowrap", f: (x) => { const t = new Date(x.time * 1000); return isNum(x.time) ? `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}` : "—"; } },
      { h: "Race", f: (x) => (String(x.id) === String(id) ? `<b>${esc(x.name)}</b>` : L.race(x.id, x.name)) + " " + grade(x.race_type) + codeTag(x.code) },
    ], d.card))}</div>`;
  const hist = d.history || [];
  const pastW = hist.filter((x) => x.winner_id);
  const upcoming = hist.filter((x) => !x.winner_id && isNum(x.date) && x.date > GD()).sort((a, b) => a.date - b.date);
  if (pastW.length) {
    html += `<div style="margin-top:16px">${panel("Past winners", table([
      { h: "Date", cls: "nowrap", f: (x) => L.race(x.race_id, fDate(x.date)) },
      { h: "Winner", f: (x) => L.horse(x.winner_id, x.winner) },
      { h: "Jockey", f: (x) => L.person(x.jockey_id, x.jockey) },
      { h: "Stable", f: (x) => L.stable(x.stable_id, x.stable) },
      { h: "Distance", cls: "num", f: (x) => fDist(x.distance) },
      { h: "Type", f: (x) => grade(x.race_type) },
      { h: "Time", cls: "num", f: (x) => fTime(x.time) },
      { h: "Prize", cls: "num", f: (x) => fMoney(x.prize) },
    ], pastW, { rowClass: (x) => (x.jockey_id === (STATUS.player || {}).id ? "me" : "") }), `${pastW.length} other running${pastW.length === 1 ? "" : "s"} of this race`)}</div>`;
  }
  if (upcoming.length) {
    html += `<div style="margin-top:16px">${panel("Coming up", `<div class="chips">${upcoming.map((x) => `<span class="chip">${L.race(x.race_id, fDate(x.date))}</span>`).join("")}</div>`, "Future runnings already scheduled")}</div>`;
  }
  html += `<div style="margin-top:16px">${allFields(r)}</div>`;
  return html;
}

// ------------------------------------------------------------------ meetings
async function meetingsPage(route) {
  return raceSubTabs("meetings") + await listPage({
    title: "Meetings", noun: "meetings", endpoint: "meetings", defaultSort: "date", ascDefault: ["course", "name"],
    filters: (q, data) => searchBox(q, "Search meetings or courses") +
      seg("when", q, [["past", "Results"], ["upcoming", "Upcoming"], ["all", "All"]], "past") +
      select("country", q, [["", "Any country"]].concat((data.countries || []).map((c) => [c, c]))) +
      select("group", q, [["", "Any meeting"], ["1", "With a Group race"]]) +
      (q.course ? `<span class="chip">Course #${esc(q.course)} <a href="${hashFor(["meetings"], { ...q, course: "" })}">✕</a></span>` : ""),
    cols: [
      { h: "Date", sort: "date", cls: "nowrap", f: (r) => fDate(r.date) },
      { h: "Meeting", sort: "name", f: (r) => `<a href="#/meeting/${r.id}"><b>${esc(r.name || "Race meeting")}</b></a>` },
      { h: "Racecourse", sort: "course", f: (r) => `${L.course(r.course_id, r.course)} <span class="muted small">${esc(r.country || "")}</span>` },
      { h: "Races", sort: "races", cls: "num", f: (r) => fNum(r.races) },
      { h: "Top race", f: (r) => (r.top_race_id ? `${grade(r.top_grade)} ${L.race(r.top_race_id, r.top_race_name)}` : '<span class="muted">—</span>') },
      { h: "Prize money", sort: "purse", cls: "num", f: (r) => fMoneyShort(r.purse) },
      { h: "Weather", f: (r) => `${esc(r.weather || "")}${isNum(r.temp) ? ` <span class="muted small">${fNum(r.temp, 0)}°</span>` : ""}` },
      { h: "Crowd", cls: "num", f: (r) => (r.crowd ? fNum(r.crowd) : "—") },
    ],
  }, route);
}

async function meetingPage(id) {
  const d = await api("meeting/" + id);
  const day = d.day, c = d.course || {};
  const races = d.races || [];
  const purse = races.reduce((a, r) => a + (r.purse || 0), 0);
  const crowd = (day.raceday_vip_sold || 0) + (day.raceday_normal_sold || 0) + (day.raceday_standing_sold || 0);
  const hm = (t) => { const x = new Date(t * 1000); return isNum(t) ? `${String(x.getUTCHours()).padStart(2, "0")}:${String(x.getUTCMinutes()).padStart(2, "0")}` : "—"; };
  const nav = `<div style="display:flex;gap:8px">${d.prev_meeting ? `<a class="btn" href="#/meeting/${d.prev_meeting.id}" title="Previous meeting at this course">‹ ${fDate(d.prev_meeting.date)}</a>` : ""}
    ${d.next_meeting ? `<a class="btn" href="#/meeting/${d.next_meeting.id}" title="Next meeting at this course">${fDate(d.next_meeting.date)} ›</a>` : ""}</div>`;
  let html = raceSubTabs("meetings") + `<div class="page-head"><div><div class="crumb"><a href="#/meetings">Meetings</a></div>
    <h1>${esc(day.raceday_raceseries_name || "Race meeting")}</h1>
    <div class="sub">${fDate(day.raceday_date)} · ${L.course(c.id, c.name)}${c.country ? ", " + esc(c.country) : ""}</div></div>${nav}</div>`;
  html += tiles([
    ["Races", fNum(races.length)], ["Prize money", fMoneyShort(purse)],
    ["Weather", esc(day.raceday_weather_condition || "—"), isNum(day.raceday_temperature) ? `${fTemp(day.raceday_temperature)} · wind ${fSpeed(day.raceday_wind_speed, 0)}` : ""],
    ["Crowd", day.raceday_capacity ? fNum(crowd) : "—", day.raceday_capacity ? `Capacity ${fNum(day.raceday_capacity)}` : ""],
    conditionTile(day, c.surface),
  ]);
  html += panel("Races at this meeting", table([
    { h: "Race", f: (r) => `<b>R${fNum(r.number)}</b>` },
    { h: "Time", cls: "nowrap", f: (r) => hm(r.race_time) },
    { h: "Name", f: (r) => `<a href="#" data-goto="race-${r.race_id}">${esc(r.race_name)}</a> ${grade(r.race_type)}` },
    { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
    { h: "Prize money", cls: "num", f: (r) => fMoney(r.purse) },
    { h: "Runners", cls: "num", f: (r) => fNum((r.results.length || (r.entries || []).length)) },
    { h: "Winner", f: (r) => { const w = r.results.find((x) => x.rank === 1); return w ? `${L.horse(w.horse_id, w.horse)} <span class="muted small">${esc(w.jockey || "")}</span>` : '<span class="muted">Not run yet</span>'; } },
  ], races), "Click a race name to jump to it");
  for (const r of races) {
    const res = r.results || [];
    let body = runnerTable({ race_id: r.race_id, race_time: r.race_time, distance: r.distance }, res.length ? res : r.entries || [], res.length ? "results" : "entries");
    if ((r.sectionals || []).length) body += `<details class="secbox" open><summary>Sectionals <span class="muted small">· fastest sections and every runner's splits</span></summary>
      ${fastestSections(r.sectionals, r.distance)}${sectionalsTable(r.sectionals, r.distance)}<div class="help" style="margin-top:6px">${SEC_NOTE}</div></details>`;
    html += `<div style="margin-top:16px" id="race-${r.race_id}">` + panel(`R${fNum(r.number)} · ${hm(r.race_time)} · ${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}`,
      body, `${fDist(r.distance)} ${esc(r.track || "")} · ${fMoney(r.purse)} · <a href="#/race/${r.race_id}">Race page</a>`) + `</div>`;
  }
  return html;
}
meetingPage.after = () => {
  $$("[data-goto]", APP).forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const el = document.getElementById(a.dataset.goto);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 110, behavior: "smooth" });
  }));
};

async function stableRacesPage(route) {
  const id = route.parts[1], q = route.q;
  const d = await api(`stable_races/${id}?` + new URLSearchParams(withSize(q)));
  const rec = d.record || {};
  const sort = q.sort || "date", dir = q.dir || "desc";
  let html = myStableBar(d.stable.id, "/races") + `<div class="page-head"><div><div class="crumb"><a href="#/stables">Stables</a> · ${L.stable(d.stable.id, d.stable.name)}</div>
    <h1>Every race · ${esc(d.stable.name)}</h1><div class="sub">${fNum(d.total)} ${Object.keys(q).some((k) => ["q", "type", "result", "year"].includes(k) && q[k]) ? "matching " : ""}runs</div></div>
    <div style="display:flex;gap:8px"><a class="btn" href="#/stable/${id}">Stable page</a>
    <a class="btn btn-csv" href="/api/export/stable_races?${new URLSearchParams({ ...q, stable: id })}" download data-tip="Download every matching race as a spreadsheet (CSV) file">${ICON_DL}Export CSV</a></div></div>`;
  html += tiles([
    ["Starts", fNum(rec.starts || 0)], ["Wins", fNum(rec.wins || 0), `Strike rate ${pct(rec.wins, rec.starts)}`],
    ["2nds · 3rds", `${fNum(rec.seconds || 0)} · ${fNum(rec.thirds || 0)}`],
    ["G1 · G2 · G3 · Listed", `${fNum(rec.g1 || 0)} · ${fNum(rec.g2 || 0)} · ${fNum(rec.g3 || 0)} · ${fNum(rec.listed || 0)}`],
    ["Total stakes won", fMoneyShort(rec.prize || 0)],
  ]);
  const filters = searchBox(q, "Search horses or races") + seg("result", q, [["wins", "Wins"], ["placed", "Placed (1st–3rd)"], ["", "All runs"]], "") +
    select("type", q, [["", "Any race type"], ["G1", "Group 1"], ["G2", "Group 2"], ["G3", "Group 3"], ["listed", "Listed"], ["stakes", "Stakes"], ["open", "Open"], ["allowance", "Allowance"], ["juvenile", "Juvenile"], ["maiden", "Maiden"], ["maiden_2yo", "Maiden 2yo"]]) +
    select("year", q, yearOptions(d.years));
  html += `<section class="panel"><div class="filters">${filters}</div>${table([
    { h: "Date", sort: "date", cls: "nowrap", f: (r) => fDate(r.date) },
    { h: "Race", sort: "race", f: (r) => `${L.race(r.race_id, r.race_name, '<span class="muted">Historic race</span>')} ${grade(r.race_type)}` },
    { h: "Meeting", f: (r) => (r.meeting_id ? `<a href="#/meeting/${r.meeting_id}">${esc(r.course || "Meeting")}</a>` : L.course(r.course_id, r.course)) },
    { h: "Distance", sort: "distance", cls: "num", f: (r) => fDist(r.distance) },
    { h: "Horse", sort: "horse", f: (r) => L.horse(r.horse_id, r.horse) },
    { h: "Jockey", sort: "jockey", f: (r) => L.person(r.jockey_id, r.jockey) },
    { h: "Pos", sort: "rank", f: (r) => pos(r.rank, r.runners) },
    { h: "Time", cls: "num", f: (r) => fTime(r.time) },
    { h: "Odds", cls: "num", f: (r) => (isNum(r.odds) ? `<span class="box">${fOdds(r.odds)}</span>` : "—") },
    { h: "Prize", sort: "prize", cls: "num", f: (r) => fMoney(r.prize) },
  ], d.rows, { sort, dir, ascCols: ["horse", "race", "jockey", "rank"], rowClass: (r) => (r.rank === 1 ? "win" : ""), empty: "No runs match." })}${pager(d)}</section>`;
  return html;
}

// ------------------------------------------------------------------ stables
async function stablesPage(route) {
  return listPage({
    title: "Stables", noun: "stables", endpoint: "stables", defaultSort: "prestige", ascDefault: ["name"], wide: true,
    filters: (q) => searchBox(q, "Search stables") + statusSeg("stable", q, "active"),
    cols: [
      { h: "Stable", sort: "name", cls: "nowrap", f: (r) => `${L.stable(r.id, r.name)}${r.liquidated ? ' <span class="badge dead">Closed</span>' : ""}${r.id === (STATUS.player_stable || {}).id ? ' <span class="badge good">Yours</span>' : ""}` },
      { h: "Owner", f: (r) => L.person(r.owner_id, r.owner) },
      { h: "Horses", sort: "horses", cls: "num", f: (r) => fNum(r.horses) },
      { h: "Starts", sort: "starts", cls: "num grp-start", f: (r) => fNum(r.starts) },
      { h: "Wins", sort: "wins", cls: "num", f: (r) => fNum(r.wins) },
      { h: "2nds", sort: "seconds", cls: "num", f: (r) => fNum(r.seconds) },
      { h: "3rds", sort: "thirds", cls: "num", f: (r) => fNum(r.thirds) },
      { h: "Win %", sort: "winpct", cls: "num", f: (r) => pct(r.wins, r.starts) },
      { h: "G1", sort: "g1", cls: "num grp-start", f: (r) => fNum(r.g1) },
      { h: "G2", sort: "g2", cls: "num", f: (r) => fNum(r.g2) },
      { h: "G3", sort: "g3", cls: "num", f: (r) => fNum(r.g3) },
      { h: "Listed", sort: "listed", cls: "num", f: (r) => fNum(r.listed) },
      { h: "Stakes won", sort: "prize", cls: "num grp-start", f: (r) => fMoney(r.prize) },
      { h: "Level", cls: "num grp-start", f: (r) => fNum(r.level) },
      { h: "Prestige", sort: "prestige", cls: "num", f: (r) => fNum(r.prestige, 1) },
      { h: "Founded", sort: "founded", cls: "nowrap", f: (r) => fDate(r.founded) },
    ],
  }, route);
}

// the heading and tabs shared by a stable's Overview and Financials tabs
function stableHead(d, on) {
  const s = d.stable, id = s.stable_stable_id;
  return myStableBar(id, on === "overview" ? "" : "/" + on) + `<div class="page-head"><div><div class="crumb"><a href="#/stables">Stables</a></div>
    <h1>${esc(s.stable_name)} ${s.stable_liquidated ? '<span class="badge dead">Closed</span>' : ""}${removedBadge(d)}</h1>
    <div class="sub">Owner ${d.owner ? L.person(d.owner.id, d.owner.name) : "—"}${(() => {
      const mg = (d.staff || []).filter((x) => x.role === "Manager");
      return mg.length ? ` · Manager ${mg.map((x) => `${L.person(x.id, x.name)}${x.id === (STATUS.meta || {}).player_id ? ' <span class="badge good">You</span>' : ""}`).join(", ")}` : "";
    })()}${d.city ? ` · ${esc(d.city.city)}, ${esc(d.city.country)}` : ""} · Founded ${fDate(s.stable_founded_date)}</div>${removedNote(d)}</div>
    <div style="display:flex;gap:8px"><a class="btn primary" href="#/stable/${id}/races">Every race</a><a class="btn" href="#/horse-table?stable=${id}&ever=1">All horses ever</a></div></div>
    <div class="subtabs"><a href="#/stable/${id}" class="${on === "overview" ? "on" : ""}">Overview</a><a href="#/stable/${id}/horses" class="${on === "horses" ? "on" : ""}">Stable horses <span class="tab-n">${fNum((d.horses || []).length)}</span></a><a href="#/stable/${id}/financials" class="${on === "financials" ? "on" : ""}">Financials</a><a href="#/stable/${id}/horse-money" class="${on === "horse-money" ? "on" : ""}">Horse finances</a><a href="#/stable/${id}/awards" class="${on === "awards" ? "on" : ""}">Awards</a>${(d.racecourses_owned || []).length || on === "racecourses" ? `<a href="#/stable/${id}/racecourses" class="${on === "racecourses" ? "on" : ""}">Racecourses <span class="tab-n">${fNum((d.racecourses_owned || []).length)}</span></a>` : ""}${d.breeding_n || on === "breeding" ? `<a href="#/stable/${id}/breeding" class="${on === "breeding" ? "on" : ""}">Breeding</a>` : ""}${d.auction_n || on === "auctions" ? `<a href="#/stable/${id}/auctions" class="${on === "auctions" ? "on" : ""}">Auctions</a>` : ""}<a href="#/stable/${id}/shares" class="${on === "shares" ? "on" : ""}">Ownership &amp; shares</a></div>`;
}
// the stable's money charts (moved here from the Overview tab in 10.2): same data, now on a log scale
const STABLE_LOG = { scale: "auto", logC: 1000, yFmt: fMoneyShort, tipFmt: fMoney };

async function stablePage(id, q = {}) {
  const hat = q.hat === "this" ? "this" : "", hview = q.hview === "table" ? "table" : "slider";
  const [d, more, sh] = await Promise.all([api("stable/" + id), api("stable_more/" + id).catch(() => ({})),
    api(`stable_horses/${id}?` + new URLSearchParams({ wins: "1", ads: "1", ...(hat ? { at: "this" } : {}) })).catch(() => null)]);
  const s = d.stable, lf = d.latest_finance || {};
  let html = stableHead(d, "overview");
  html += tiles([
    ["Cash", fMoneyShort(lf.snapshot_cash)], ["Net worth", fMoneyShort(lf.snapshot_net_worth)],
    ["Horses", fNum(d.horses.length), `Capacity ${fNum(s.stable_horse_capacity)}`], ["Staff", fNum(d.staff.length)],
    ["Prestige", fNum(s.stable_prestige, 1)], ["Share price", isNum(lf.snapshot_share_price) ? fMoneyDp(lf.snapshot_share_price, 2) : "—"],
  ]);
  const rec = d.record || {};
  html += `<h3 style="margin:4px 0 8px">All-time race record</h3>` + tiles([
    ["Starts", fNum(rec.starts || 0)],
    ["Wins", fNum(rec.wins || 0), `Strike rate ${pct(rec.wins, rec.starts)}`],
    ["2nds", fNum(rec.seconds || 0)],
    ["3rds", fNum(rec.thirds || 0)],
    ["Group & Listed wins", `${fNum(rec.g1 || 0)} · ${fNum(rec.g2 || 0)} · ${fNum(rec.g3 || 0)} · ${fNum(rec.listed || 0)}`, "G1 · G2 · G3 · Listed"],
    ["Total stakes won", fMoneyShort(rec.prize || 0), rec.prize ? fMoney(rec.prize) : ""],
  ]);
  html += `<div style="margin-top:16px">${stableHorsesShow(s.stable_stable_id, d, sh, hat, hview, q)}</div>`;
  html += `<div style="margin-top:16px">
    ${panel("Recent results", table([
      { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
      { h: "Race", f: (r) => `${L.race(r.race_id, r.race_name, '<span class="muted">Historic</span>')} ${grade(r.race_type)}` },
      { h: "Jockey", f: (r) => L.person(r.jockey_id, r.jockey) }, { h: "Pos", f: (r) => pos(r.rank) }, { h: "Prize", cls: "num", f: (r) => fMoney(r.prize) },
    ], d.recent_results, { rowClass: (r) => (r.rank === 1 ? "win" : ""), empty: "No results." }), `Last 100 · <a href="#/stable/${s.stable_stable_id}/races">every race</a>`, "tall")}</div>`;
  html += stableMorePanels(more || {}, d);
  html += `<div style="margin-top:16px">${allFields(s)}</div>`;
  return html;
}

// ------------------------------------------------------------------ stable financials tab
// category names are the game's own (snapshot_income_* / snapshot_expense_* columns, transaction_category); a few read better reworded
const FIN_LABELS = { "": "Uncategorised", medical_vet: "Medical & vet", horse_trade: "Horse trade", racecourse_ops: "Racecourse operations", breeder_fees: "Breeder fees", breeding_fees: "Breeding fees", older_years: "Older years (yearly totals)", living_and_upkeep: "Living & upkeep",
  houses_and_assets: "Houses & assets", shares_and_syndicates: "Shares & syndicates", win_shares: "Win shares" };
const finLabel = (k) => FIN_LABELS[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, " ");
// change on the year before; for expenses a rise is the bad direction, so the colours swap (costUp)
function finChange(cur, prev, costUp = false) {
  if (!isNum(cur) || !isNum(prev) || prev === 0) return '<span class="muted">—</span>';
  const p = ((cur - prev) / Math.abs(prev)) * 100;
  return `<span class="${(p >= 0) !== costUp ? "up" : "down"}">${p >= 0 ? "+" : ""}${fNum(p, 0)}%</span>`;
}
// short amount with the exact one on hover; ▲▼ change badge (for costs, up is the bad direction)
const finAmt = (v, cls = "") => `<span class="amt ${cls}" data-tip="${fMoney(v)}">${fMoneyShort(v)}</span>`;
function finPill(cur, prev, costUp, label) {
  if (!isNum(cur) || !isNum(prev) || prev === 0) return "";
  const pc = ((cur - prev) / Math.abs(prev)) * 100, good = (pc >= 0) !== costUp;
  return `<span class="chg ${good ? "good" : "bad"}" data-tip="${pc >= 0 ? "Up" : "Down"} ${fNum(Math.abs(pc), 0)}% on ${esc(label)} (${fMoney(prev)})">${pc >= 0 ? "▲" : "▼"} ${fNum(Math.abs(pc), 0)}%</span>`;
}
// what a year is compared with: the year before, or for a year still in progress the same months of the year before
function finPrev(years, y) {
  const i = years.indexOf(y), p = years[i - 1];
  if (y.prev_same) {
    const m = y.prev_same.months;
    return { ...y.prev_same, label: `${MONTHS[m[0] - 1]}–${MONTHS[m[m.length - 1] - 1]} ${y.prev_same.year}` };
  }
  if (!p || p.year !== y.year - 1 || y.months < 12) return null;
  return { ...p, label: String(p.year) };
}
// a tiny trend line for one category across the years
function finSpark(vals, color) {
  const n = vals.length;
  if (n < 2) return "";
  const W = 74, H = 22, lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
  const pts = vals.map((v, i) => [2 + (i * (W - 4)) / (n - 1), H - 3 - ((v - lo) / (hi - lo || 1)) * (H - 6)]);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><polyline points="${pts.map((p) => p.map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="${pts[n - 1][0].toFixed(1)}" cy="${pts[n - 1][1].toFixed(1)}" r="2.2" fill="${color}"/></svg>`;
}
// Income / Expenses by category: categories down the side (biggest this year first), years across, shaded by size within each row,
// then the trend, the change on the year before and the share of this year's total. "% of year" swaps amounts for shares.
function finYearTable(years, cats, key, totalKey, costUp = false) {
  if (!years.length) return '<div class="empty">No yearly figures.</div>';
  const last = years[years.length - 1], pv = finPrev(years, last);
  const used = cats.filter((c) => years.some((y) => (y[key][c] || 0) !== 0))
    .sort((a, b) => (last[key][b] || 0) - (last[key][a] || 0) || years.reduce((t, y) => t + (y[key][b] || 0) - (y[key][a] || 0), 0));
  if (!used.length) return '<div class="empty">Nothing recorded in any category.</div>';
  const tint = costUp ? "198,40,40" : "30,122,69", color = costUp ? "#c0504d" : "#1f5240";
  const cell = (v, total, rowMax) => {
    const pct = total ? (100 * v) / total : 0;
    const bg = v > 0 && rowMax > 0 ? `background:rgba(${tint},${(0.05 + 0.2 * (v / rowMax)).toFixed(3)})` : "";
    return `<td class="num fc" style="${bg}" data-sv="${v}" data-csv="${v}">${v === 0 ? '<span class="muted">—</span>' :
      `<span class="v-amt" data-tip="${fMoney(v)}">${fMoneyShort(v)}</span><span class="v-pct" data-tip="${fMoney(v)} of ${fMoney(total)}">${fNum(pct, pct < 10 ? 1 : 0)}%</span>`}</td>`;
  };
  const head = `<tr><th>Category</th>${years.map((y) => `<th class="num">${y.year}${y.months < 12 ? ` <span class="fy-part" data-tip="${y.months} of 12 months recorded">${y.months} mo</span>` : ""}</th>`).join("")}
    <th class="fc-trend">Trend</th><th class="num" data-tip="${last.year}${pv ? " vs " + esc(pv.label) : ""}">Change</th><th class="fc-share">Share of ${last.year}</th></tr>`;
  const body = used.map((c) => {
    const vals = years.map((y) => y[key][c] || 0), rowMax = Math.max(...vals);
    const cur = last[key][c] || 0, share = last[totalKey] ? (100 * cur) / last[totalKey] : 0;
    return `<tr><td class="fc-name">${esc(finLabel(c))}</td>${years.map((y) => cell(y[key][c] || 0, y[totalKey], rowMax)).join("")}
      <td class="fc-trend" data-csv="">${finSpark(vals, color)}</td>
      <td class="num" data-sv="${pv && pv[key][c] ? (cur - pv[key][c]) / Math.abs(pv[key][c]) : ""}" data-csv="${pv && pv[key][c] ? fNum((100 * (cur - pv[key][c])) / Math.abs(pv[key][c]), 0) + "%" : ""}">${pv ? finPill(cur, pv[key][c], costUp, pv.label) || '<span class="muted">—</span>' : '<span class="muted">—</span>'}</td>
      <td class="fc-share" data-sv="${share}" data-csv="${fNum(share, 1)}%"><span class="sbar"><i style="width:${Math.max(0, Math.min(100, share)).toFixed(1)}%;background:${color}"></i></span><span class="sval">${cur ? fNum(share, share < 10 ? 1 : 0) + "%" : "—"}</span></td></tr>`;
  }).join("");
  const totals = years.map((y) => y[totalKey]);
  const foot = `<tr class="fin-total"><td>Total</td>${years.map((y, i) => `<td class="num"><span class="amt" data-tip="${fMoney(y[totalKey])}">${fMoneyShort(y[totalKey])}</span>${
    i ? finPill(y[totalKey], (finPrev(years, y) || {})[totalKey], costUp, (finPrev(years, y) || {}).label || "") : ""}</td>`).join("")}
    <td class="fc-trend">${finSpark(totals, color)}</td><td class="num">${pv ? finPill(last[totalKey], pv[totalKey], costUp, pv.label) || "" : ""}</td><td class="fc-share"><span class="sval">100%</span></td></tr>`;
  return `<div class="fc-tools"><div class="seg fc-mode"><button class="on" data-fcmode="amt">Amounts</button><button data-fcmode="pct" data-tip="Each category as a share of that year's total">% of year</button></div>
    <span class="muted small">Darker = a bigger year for that category · click a heading to sort · hover for exact amounts</span></div>
    <div class="tbl-wrap fin-scroll fc-scroll"><table class="data fc-table"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-fcmode]");
  if (!b) return;
  const box = b.closest(".panel");
  box.querySelectorAll("[data-fcmode]").forEach((x) => x.classList.toggle("on", x === b));
  box.querySelector(".fc-table").classList.toggle("pct-mode", b.dataset.fcmode === "pct");
});

// Financials → Month by month: one year at a time (newest first), each month with ▸ for its categories
function finMonthly(months) {
  if (!months.length) return '<div class="empty">No monthly figures for this stable.</div>';
  const MN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const years = [...new Set(months.map((m) => m.year))].sort((a, b) => b - a);
  const cats = (o, sign) => Object.entries(o || {}).filter(([, v]) => v).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<tr><td>${esc(finLabel(k))}</td><td class="num">${finAmt(v)}</td></tr>`).join("") || `<tr><td class="muted" colspan="2">No ${sign}.</td></tr>`;
  const body = years.map((y, yi) => {
    const ms = months.filter((m) => m.year === y).sort((a, b) => b.date - a.date);
    const tot = ms.reduce((a, m) => [a[0] + m.income_total, a[1] + m.expense_total], [0, 0]);
    return `<tbody data-mb-year="${y}" ${yi ? "hidden" : ""}>${ms.map((m, i) => {
      const net = m.income_total - m.expense_total, d = new Date(m.date * 1000), key = `${y}-${i}`;
      return `<tr class="mb-row"><td><button class="fin-tg" data-mb="${key}" title="Show the categories">▸</button> <b>${MN[d.getUTCMonth()]}</b> <span class="muted small">${d.getUTCFullYear()}</span></td>
        <td class="num">${finAmt(m.income_total)}</td><td class="num">${finAmt(m.expense_total)}</td><td class="num">${finAmt(net, net >= 0 ? "pos" : "neg")}</td></tr>
        <tr class="fin-items" data-mb-row="${key}" hidden><td colspan="4"><div class="mb-cats">
          <div><h4>Income</h4><table class="data nosort mb-cat">${cats(m.income, "income")}</table></div>
          <div><h4>Expenses</h4><table class="data nosort mb-cat">${cats(m.expenses, "expenses")}</table></div></div></td></tr>`;
    }).join("")}<tr class="mb-total"><td>${y} total <span class="muted small">${ms.length} month${ms.length === 1 ? "" : "s"}</span></td><td class="num">${finAmt(tot[0])}</td><td class="num">${finAmt(tot[1])}</td>
      <td class="num">${finAmt(tot[0] - tot[1], tot[0] - tot[1] >= 0 ? "pos" : "neg")}</td></tr></tbody>`;
  }).join("");
  return `<div class="fd-tools"><div class="seg" role="group" aria-label="Year">${years.map((y, i) => `<button data-mb-y="${y}" class="${i ? "" : "on"}">${y}</button>`).join("")}</div>
    <span class="grow"></span><button class="btn sm" data-mb-all="open">Open all</button><button class="btn sm" data-mb-all="close">Close all</button></div>
    <div class="tbl-wrap"><table class="data fin-monthly nosort"><thead><tr><th>Month</th><th class="num">Income</th><th class="num">Expenses</th><th class="num">Net</th></tr></thead>${body}</table></div>`;
}
document.addEventListener("click", (e) => {
  const y = e.target.closest("[data-mb-y]");
  if (y) {
    const p = y.closest(".panel");
    p.querySelectorAll("[data-mb-y]").forEach((b) => b.classList.toggle("on", b === y));
    p.querySelectorAll("tbody[data-mb-year]").forEach((tb) => (tb.hidden = tb.dataset.mbYear !== y.dataset.mbY));
    return;
  }
  const t = e.target.closest("[data-mb]");
  if (t) {
    const row = t.closest("table").querySelector(`[data-mb-row="${t.dataset.mb}"]`);
    row.hidden = !row.hidden; t.textContent = row.hidden ? "▸" : "▾";
    return;
  }
  const all = e.target.closest("[data-mb-all]");
  if (all) {
    const tb = all.closest(".panel").querySelector("tbody[data-mb-year]:not([hidden])");
    if (!tb) return;
    const open = all.dataset.mbAll === "open";
    tb.querySelectorAll("[data-mb-row]").forEach((r) => (r.hidden = !open));
    tb.querySelectorAll("[data-mb]").forEach((b) => (b.textContent = open ? "▾" : "▸"));
  }
});

// an ownership group (stables a person owns outright, and the stables those, or a parent stable, hold a majority of):
// the switch between one stable and the whole group on Financials and Horse finances
let FIN_VIEW = null;
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-fsel]");
  if (!b || !FIN_VIEW) return;
  const k = b.dataset.fsel, box = document.getElementById("fin-" + k);
  if (!box || !FIN_VIEW[k]) return;
  box.innerHTML = FIN_VIEW[k](b.dataset.v);
  const r = parseHash();
  history.replaceState(null, "", hashFor(r.parts, Object.assign({}, r.q, { [k]: b.dataset.v })));
});
// 16.8.2: how many years a stable's Financials starts on: the charts' setting in Settings (months count as the last year)
function finYearsDefault() {
  const r = chartDefaultRange();
  if (r === "all") return "all";
  const m = /^(\d+)([ym])$/.exec(r);
  return m ? (m[2] === "y" ? m[1] : "1") : "all";
}
// 16.8.2: the top of a stable's Financials: whose figures these are (this stable, or the group: the stables in it, held by more than
// half, and the ones it holds less of, which aren't added in), beside its farm sponsors
function finTopRow(d, q, more) {
  const g = d.group, on = !!g && q.group === "1", me = d.stable.stable_stable_id, ex = d.group_excluded || [];
  const pctTxt = (x) => (isNum(x) ? `${fNum(x, x >= 99.95 || x >= 10 ? (x % 1 && x < 99.95 ? 1 : 0) : 2)}%` : "—");
  const who = (s) => (s.holder_kind ? ` <span class="muted small">${pctTxt(s.pct)} ${s.holder_kind === "person" ? "owned by" : "held by"} ${esc(s.holder)}${s.closed ? " · closed" : ""}</span>` : "");
  let body;
  if (!g) {
    body = `<div class="fo-me"><b>${esc(d.stable.stable_name)}</b> <span class="muted small">· not part of a group: these are its own figures</span></div>`;
  } else if (!on) {
    body = `<div class="fo-me"><b>${esc(d.stable.stable_name)}</b> <span class="muted small">· this stable's own figures</span></div>
      <div class="small muted">It's in a group of ${fNum(g.stables.length)} stables: <b>Whole group</b> adds them together.</div>`;
  } else {
    const about = g.person ? `Everything ${L.person(g.person.id, g.person.name)} owns outright, and the stables those hold more than half of` : "A parent stable and the stables it holds more than half of";
    body = `<div class="small"><b>Included</b> <span class="muted">· ${about}</span></div>
      <ul class="grp-list small fo-list">${g.stables.map((s) => `<li class="${s.parent_id ? "sub" : ""}">${s.id === me ? `<b>${esc(s.name)}</b>` : L.stable(s.id, s.name)}${who(s)}</li>`).join("")}</ul>`;
  }
  if (ex.length) body += `<div class="small" style="margin-top:8px"><b>Not included</b> <span class="muted">· held, but less than half: ${on ? "the group's" : "its"} share of their money isn't added in</span></div>
    <ul class="grp-list small fo-list">${ex.map((s) => `<li>${L.stable(s.id, s.name)} <span class="muted small">${pctTxt(s.pct)} held by ${esc(s.holder || "")}${s.closed ? " · closed" : ""}</span></li>`).join("")}</ul>`;
  const own = `<section class="panel fo-box"><div class="panel-head"><h2>${on ? "Whole group" : "This stable"}</h2>${g ? `<span class="note">${seg("group", q, [["", "This stable"], ["1", `Whole group · ${g.stables.length} stables`]], "")}</span>` : ""}</div>${body}</section>`;
  const fsp = (more && more.sponsors) || [];
  const fspNow = fsp.filter((x) => x.current), fspPaid = fsp.reduce((a, x) => a + (x.paid || 0), 0);
  const sponsors = `<section class="panel fsp"><div class="panel-head"><h2>Farm sponsors</h2><span class="note">${fsp.length ? `${fNum(fspNow.length)} now · ${fMoneyShort(fspPaid)} paid in all` : ""}</span></div>
    ${fsp.length ? `<ul class="cp-list fsp-list">${fsp.map((x) => `<li><div><b>${esc(x.brand)}</b>${x.current ? ' <span class="badge good">Now</span>' : ""}
      <div class="small muted">${esc(x.industry || "")}${x.industry ? " · " : ""}${fMoney(x.monthly)} a month · ${fDate(x.start)}–${x.end ? fDate(x.end) : "now"}</div></div><div class="num small"><b>${fMoneyShort(x.paid)}</b></div></li>`).join("")}</ul>`
      : '<div class="empty">No farm sponsors.</div>'}</section>`;
  return `<div class="grid fo-row">${own}${sponsors}</div>`;
}
function groupSwitch(d, q, what) {
  const g = d.group;
  if (!g) return "";
  const on = q.group === "1", me = d.stable.stable_stable_id;
  const who = (s) => (s.holder_kind ? ` <span class="muted small">${fNum(s.pct, s.pct % 1 ? 1 : 0)}% ${s.holder_kind === "person" ? "owned by" : "held by"} ${esc(s.holder)}${s.closed ? " · closed" : ""}</span>` : "");
  const list = g.stables.map((s) => `<li class="${s.parent_id ? "sub" : ""}">${s.id === me ? `<b>${esc(s.name)}</b>` : L.stable(s.id, s.name)}${who(s)}</li>`).join("");
  const about = g.person ? `Everything ${L.person(g.person.id, g.person.name)} owns outright, and the stables those hold a majority of` : "A parent stable and the stables it holds a majority of";
  return `<div class="grp-bar">${seg("group", q, [["", "This stable"], ["1", `Whole group · ${g.stables.length} stables`]], "")}
    <div class="grp-about small">${on ? `<b>${what} for the whole group, added together.</b> ` : ""}${about}:</div><ul class="grp-list small">${list}</ul></div>`;
}
// 16.21: the payment detail (category → type → each payment, for a year or month) and the month-by-month table, shared by a
// stable's Financials and a person's Finances. fin: {detail, detail_years, detail_year, detail_months, detail_from, detail_dir, months}
function finDetailSection(fin, q, id) {
  // detail: the transaction log, one year at a time: category → type → each payment
  const det = fin.detail, dys = fin.detail_years || [];
  const inc = fin.detail_dir === "in";
  const W = inc ? { what: "Income", paid: "Received in", payee: "Paid by", total: "Total received", filter: "Search payments", payments: "Payments", none: "No money received that year." }
    : { what: "Expense", paid: "Paid out in", payee: "Paid to", total: "Total paid out", filter: "Search payments", payments: "Payments", none: "No payments recorded that year." };
  // any year and month on record: the payment log has each payment for recent years; for the rest (the game keeps
  // only a yearly total of older payments) the breakdown comes from the monthly figures, by category
  const MNS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const snap = (fin.months || []).map((m) => ({ y: m.year, mo: new Date(m.date * 1000).getUTCMonth() + 1, m }));
  const allYears = [...new Set([...dys, ...snap.map((x) => x.y)])].filter(Boolean).sort((a, b) => b - a);
  const year = fin.detail_year || allYears[0];
  const logMonths = dys.includes(year) ? fin.detail_months || [] : [];
  const yearMonths = [...new Set([...logMonths, ...snap.filter((x) => x.y === year).map((x) => x.mo)])].sort((a, b) => a - b);
  const qMonth = yearMonths.includes(+q.month) ? +q.month : 0;
  const period = (qMonth ? MNS[qMonth - 1] + " " : "") + year;
  const fromLog = !!(det && det.year === year && (det.month || 0) === qMonth && (!qMonth || logMonths.includes(qMonth)));
  const dirSeg = viewSeg("dir", q, [["out", "Expenses"], ["in", "Income"]], "out");
  const pick = dirSeg + (allYears.length ? select("year", { year: String(year) }, allYears.map((y) => [String(y), String(y)]), "Which year")
    + select("month", { month: String(qMonth || "") }, [["", "Whole year"]].concat(yearMonths.map((m) => [String(m), MNS[m - 1] + (logMonths.length && !logMonths.includes(m) ? " (monthly figures)" : "")])), "Which month") : "");
  const fdBar = (pct, cls) => `<span class="sbar ${cls}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></span>`;
  let body;
  if (!fromLog) {
    // from the monthly figures: categories only (no individual payments that far back)
    const rowsM = snap.filter((x) => x.y === year && (!qMonth || x.mo === qMonth));
    const tot = {};
    rowsM.forEach((x) => Object.entries((inc ? x.m.income : x.m.expenses) || {}).forEach(([k, v]) => { tot[k] = (tot[k] || 0) + (v || 0); }));
    const cats = Object.entries(tot).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    const total = cats.reduce((a, c) => a + c[1], 0);
    const from = fin.detail_from ? new Date(fin.detail_from * 1000) : null;
    const why = from
      ? `The game's payment log only goes back to ${MNS[from.getUTCMonth()]} ${from.getUTCFullYear()} (it keeps a yearly total of older payments), so this is from the monthly figures, by category.`
      : "The game hasn't kept individual payments for this stable, so this is from the monthly figures, by category.";
    body = !cats.length ? `<div class="fd-tools">${pick}</div><div class="empty">${!allYears.length ? "The game hasn't kept individual payments for this stable (older years are only kept as yearly totals)."
        : rowsM.length ? W.none : "No figures for " + esc(period) + "."}</div>`
      : `<div class="fd-summary">
          <div><span class="lbl">${W.paid} ${esc(period)}</span><b>${finAmt(total)}</b></div>
          <div><span class="lbl">Months</span><b>${fNum(rowsM.length)}</b></div>
          <div><span class="lbl">Biggest category</span><b>${esc(finLabel(cats[0][0]))}</b> <span class="muted">${total ? fNum((100 * cats[0][1]) / total, 0) + "%" : ""}</span></div>
        </div>
        <div class="fd-tools">${pick}</div>
        <div class="note-line">${why}</div>
        <div class="tbl-wrap"><table class="data fin-detail nosort${inc ? " is-in" : ""}"><thead><tr><th>Category</th><th class="num">Total</th><th class="num">A month</th><th class="fd-share">Share</th></tr></thead>
        <tbody>${cats.map(([k, v]) => { const p = total ? (100 * v) / total : 0; return `<tr class="fin-cat"><td><b>${esc(finLabel(k))}</b></td><td class="num"><b>${finAmt(v)}</b></td><td class="num">${finAmt(v / Math.max(1, rowsM.length))}</td>
          <td class="fd-share">${fdBar(p, "cat")}<span class="sval">${fNum(p, p < 10 ? 1 : 0)}%</span></td></tr>`; }).join("")}</tbody>
        <tfoot><tr><td>${W.total}</td><td class="num">${finAmt(total)}</td><td class="num">${finAmt(total / Math.max(1, rowsM.length))}</td><td></td></tr></tfoot></table></div>`;
  } else if (!det.categories.length) body = `<div class="fd-tools">${pick}</div><div class="empty">${W.none}</div>`;
  else {
    const payee = (x) => (x.to_type === "person" && x.to_name ? L.person(x.to_id, x.to_name) : x.to_type === "stable" && x.to_name ? L.stable(x.to_id, x.to_name)
      : x.to_type === "racecourse" && x.to_name ? L.course(x.to_id, x.to_name) : esc(finLabel(x.to_type || "—")));
    const bar = (pct, cls) => `<span class="sbar ${cls}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></span>`;
    const payRows = (list, extra) => list.map((x) => `<tr data-fsearch="${esc(`${x.note || ""} ${x.to_name || ""} ${extra}`.toLowerCase())}"><td class="nowrap">${x.yearly
      ? `<span class="fd-yearly" data-tip="Every payment like this in ${new Date(x.date * 1000).getUTCFullYear()}, added up: the viewer keeps other people's payments from more than ${ROLLUP_YEARS()} years back as yearly totals">${new Date(x.date * 1000).getUTCFullYear()} total</span>`
      : fDate(x.date)}</td><td>${payee(x)}</td><td>${esc(x.note || "")}</td><td class="num">${fMoney(x.amount)}</td></tr>`).join("");
    const sid = id;
    const top = det.categories[0];
    // long lists start tidy: only the biggest category is opened out
    const fold = det.categories.reduce((a, c) => a + c.types.length, 0) > 12;
    let rowsHtml = "";
    det.categories.forEach((c, ci) => {
      const cp = det.total ? (100 * c.total) / det.total : 0;
      const shut = fold && ci > 0;
      rowsHtml += `<tr class="fin-cat" data-fcat="${ci}"><td><button class="fin-cg" data-fcat-tg="${ci}" title="Hide or show the types in this category">${shut ? "▸" : "▾"}</button> <b>${esc(finLabel(c.cat))}</b>
        <span class="muted small">${fNum(c.types.length)} type${c.types.length === 1 ? "" : "s"}</span></td>
        <td class="num">${fNum(c.n)}</td><td class="num"><b>${finAmt(c.total)}</b></td><td class="num">${c.n ? finAmt(c.total / c.n) : "—"}</td>
        <td class="fd-share">${bar(cp, "cat")}<span class="sval">${fNum(cp, cp < 10 ? 1 : 0)}%</span></td></tr>`;
      c.types.forEach((t, ti) => {
        const key = `${ci}-${ti}`, tp = c.total ? (100 * t.total) / c.total : 0;
        const hs = t.horses || null;
        const search = [t.type, finLabel(c.cat), ...t.items.map((x) => `${x.note || ""} ${x.to_name || ""}`), ...(hs || []).map((h) => h.name || "")].join(" ").toLowerCase();
        rowsHtml += `<tr class="fin-type" data-cl-child data-fcat-of="${ci}" data-fsearch="${esc(search)}" ${shut ? "hidden" : ""}><td><button class="fin-tg" data-fin="${key}" title="${hs ? "Show it by horse" : "Show each payment"}">▸</button> ${esc(t.type || "Other")}${hs ? ` <span class="muted small">· by horse (${fNum(hs.filter((h) => h.hid).length)})</span>` : ""}</td>
          <td class="num">${fNum(t.n)}</td><td class="num">${finAmt(t.total)}</td><td class="num">${t.n ? finAmt(t.total / t.n) : "—"}</td>
          <td class="fd-share">${bar(tp, "type")}<span class="sval muted">${fNum(tp, 0)}% of ${esc(finLabel(c.cat).toLowerCase())}</span></td></tr>
          <tr class="fin-items" data-fin-row="${key}" hidden><td colspan="5">${hs ? fdHorses(hs, t, key, payRows, W, sid) : ""}<div ${hs ? `data-fh-flat="${key}" hidden` : ""}><table class="data fd-pay nosort"><thead><tr><th>Date</th><th>${W.payee}</th><th>Note</th><th class="num">Amount</th></tr></thead><tbody>
          ${payRows(t.items, `${t.type} ${finLabel(c.cat)}`) || '<tr><td colspan="4" class="muted">No payments.</td></tr>'}
          </tbody></table>${t.n > t.items.length ? `<div class="muted small">Newest ${fNum(t.items.length)} of ${fNum(t.n)} payments.</div>` : ""}</div></td></tr>`;
      });
    });
    const nPay = det.categories.reduce((a, c) => a + c.n, 0);
    body = `<div class="fd-summary">
        <div><span class="lbl">${W.paid} ${esc(period)}</span><b>${finAmt(det.total)}</b></div>
        <div><span class="lbl">Payments</span><b>${fNum(nPay)}</b></div>
        <div><span class="lbl">Biggest category</span><b>${esc(finLabel(top.cat))}</b> <span class="muted">${det.total ? fNum((100 * top.total) / det.total, 0) + "%" : ""}</span></div>
      </div>
      <div class="fd-tools">${pick}<input type="search" class="fd-filter" placeholder="${W.filter}" aria-label="${W.filter}">
        <span class="grow"></span><button class="btn sm" data-fd-all="open" data-tip="Show every type in every category">Open all</button><button class="btn sm" data-fd-all="close" data-tip="Fold everything back to the categories">Close all</button></div>
      ${fin.rollup_year && year < fin.rollup_year ? `<div class="note-line">${year} is more than ${ROLLUP_YEARS()} years back, so the viewer keeps these payments as yearly totals: one line for each payer, payee and kind of payment (one-offs stay as they were), and no month-by-month detail.</div>` : ""}
      ${!qMonth && yearMonths.some((m) => !logMonths.includes(m)) ? `<div class="note-line">The payment log covers ${MNS[logMonths[0] - 1]}–${MNS[logMonths[logMonths.length - 1] - 1]} ${year} only; pick an earlier month to see it from the monthly figures.</div>` : ""}
      <div class="fd-none empty" hidden>Nothing matches that filter.</div>
      <div class="tbl-wrap"><table class="data fin-detail nosort${inc ? " is-in" : ""}"><thead><tr><th>Category / type</th><th class="num">Payments</th><th class="num">Total</th><th class="num">Average</th><th class="fd-share">Share</th></tr></thead>
      <tbody>${rowsHtml}</tbody><tfoot><tr><td>${W.total}</td><td class="num">${fNum(nPay)}</td><td class="num">${finAmt(det.total)}</td><td class="num">${nPay ? finAmt(det.total / nPay) : "—"}</td><td></td></tr></tfoot></table></div>`;
  }
  let html = finSect("Payments &amp; months", "Every payment for the year or month you pick, and each month's figures", "");
  html += `<div>${panel(`${W.what} detail${allYears.length ? " · " + esc(period) : ""}`, body,
    fromLog ? "From the game's payment log, so it can differ a little from the monthly totals above · ▸ shows each payment" : "From the game's monthly figures, by category")}</div>`;
  html += `<div style="margin-top:16px">${panel("Month by month", finMonthly(fin.months || []), "Each month's income and expenses · ▸ shows the categories" + rollupNote(fin.monthly_from))}</div>`;
  return html;
}
// 16.24: other people's history from more than ROLLUP_YEARS years back is kept as yearly totals (Settings → Stored data)
const ROLLUP_YEARS = () => (STATUS && STATUS.compact && STATUS.compact.rollup_years) || 5;
const rollupNote = (from) => (from ? ` · month by month from ${new Date(from * 1000).getUTCFullYear()}: earlier years are kept as yearly totals` : "");
const finSect = (title, sub, bar) => `<div class="fin-sect"><div class="fin-sect-h"><h2>${title}</h2><span class="muted small">${sub}</span></div>${bar}</div>`;
const finRangeBar = (name, cur, opts) => `<div class="fin-range"><div class="seg">${opts.map(([v, t]) => `<button data-fsel="${name}" data-v="${v}" class="${cur === v ? "on" : ""}">${t}</button>`).join("")}</div>
    <span class="small muted">Starts on <a href="#/settings?s=pages">your chart setting</a></span></div>`;
async function stableFinancePage(route) {
  const id = route.parts[1], q = route.q;
  const grpOn = q.group === "1";
  const [d, fin, more] = await Promise.all([api("stable/" + id), api(`stable_finance/${id}?` + new URLSearchParams({ ...(q.year ? { year: q.year } : {}), ...(q.month ? { month: q.month } : {}), ...(q.dir === "in" ? { dir: "in" } : {}), ...(grpOn ? { group: "1" } : {}) })), api("stable_more/" + id).catch(() => ({}))]);
  let html = stableHead(d, "financials") + finTopRow(d, q, more);
  const G = !!(fin.group && fin.group_monthly);
  const lf = (G ? fin.group_latest : d.latest_finance) || {};
  let monthly = (G ? fin.group_monthly : d.finance) || [];
  if (G) {
    const moved = (fin.internal || []).filter((x) => x.total);
    html += `<div class="note-line grp-note">The monthly figures below are each stable's own, added up, so money moved between the group's stables counts as income in one and spending in another (the net is unaffected). The payment detail leaves those moves out.${moved.length ? ` Moved between them: ${moved.map((x) => `${x.year} ${fMoneyShort(x.total)} (${fNum(x.n)} payment${x.n === 1 ? "" : "s"})`).join(" · ")}.` : ""}</div>`;
  }
  const yearsAll = (fin.years || []).map((y) => ({ ...y, net: (y.income_total || 0) - (y.expense_total || 0) }));
  const last = yearsAll[yearsAll.length - 1], prev = yearsAll[yearsAll.length - 2];
  if (!yearsAll.length && !(monthly || []).length) return html + `<div class="empty">No financial records for this stable.</div>`;
  // 16.8.2: the yearly reports show the last few years (yrs) and the monthly charts the last few months or years (mrs); both start
  // on the charts' setting in Settings, and switch in place (16.8.3: no reload of the whole tab, which was slow on a big save).
  // Month by month and the payment detail always show everything.
  const lastY = last ? last.year : new Date().getUTCFullYear();
  const spanYears = yearsAll.length ? lastY - yearsAll[0].year + 1 : 0;
  const monthlyAll = monthly, lastM = monthlyAll.length ? monthlyAll[monthlyAll.length - 1].date : 0;
  const spanDays = monthlyAll.length ? (lastM - monthlyAll[0].date) / 86400 : 0;
  const rangeBar = finRangeBar;
  const sect = finSect;
  if (last) html += tiles([
    [`Income ${last.year}`, fMoneyShort(last.income_total), prev ? `${finChange(last.income_total, prev.income_total)} on ${prev.year}` : ""],
    [`Expenses ${last.year}`, fMoneyShort(last.expense_total), prev ? `${finChange(last.expense_total, prev.expense_total, true)} on ${prev.year}` : ""],
    [`Net ${last.year}`, `<span class="${last.net >= 0 ? "up" : "down"}">${fMoneyShort(last.net)}</span>`, last.months < 12 ? `${last.months} months so far` : "Full year"],
    ["Cash", fMoneyShort(lf.snapshot_cash), lf.snapshot_date ? "at " + fDate(lf.snapshot_date) : ""],
    ["Net worth", fMoneyShort(lf.snapshot_net_worth)],
    sharePriceTile(d.finance),
  ], "tiles-sm");
  const amt = finAmt, pill = finPill;
  const yearlyHtml = (yrsQ) => {
    const nY = yrsQ === "all" ? 0 : +yrsQ || 0, fromY = nY ? lastY - nY + 1 : -Infinity;
    const years = yearsAll.filter((y) => y.year >= fromY);
    const bar = rangeBar("yrs", yrsQ, [["all", "All years"]].concat([10, 5, 3, 2, 1].filter((n) => n < spanYears || String(n) === yrsQ).map((n) => [String(n), n === 1 ? "Last year" : `Last ${n} years`])));
    const yrRows = years.slice().reverse().map((y) => {
      const pv0 = finPrev(yearsAll, y), pv = pv0 && { income: pv0.income_total, expenses: pv0.expense_total, label: pv0.label };
      const margin = y.income_total ? (100 * y.net) / y.income_total : null;
      return `<tr class="${y === last ? "fy-latest" : ""}">
        <td class="fy-year">${y.year}${y.months < 12 ? ` <span class="fy-part" data-tip="Only ${y.months} of 12 months recorded so far${pv ? ` · changes compare with ${esc(pv.label)}` : ""}">${y.months} mo</span>` : ""}</td>
        <td class="num">${amt(y.income_total)}${pv ? pill(y.income_total, pv.income, false, pv.label) : ""}</td>
        <td class="num">${amt(y.expense_total)}${pv ? pill(y.expense_total, pv.expenses, true, pv.label) : ""}</td>
        <td class="num">${amt(y.net, y.net >= 0 ? "pos" : "neg")}${isNum(margin) ? `<span class="fy-margin" data-tip="Net as a share of income">${fNum(margin, 0)}% margin</span>` : ""}</td></tr>`;
    }).join("");
    const yearTable = years.length ? `<div class="tbl-wrap fin-scroll"><table class="data fy"><thead><tr><th>Year</th><th class="num">Income</th><th class="num">Expenses</th><th class="num">Net</th></tr></thead>
      <tbody>${yrRows}</tbody></table></div>` : '<div class="empty">No yearly figures.</div>';
    return sect("Yearly", "Each year's totals, and both broken down by category", bar) + `<div class="grid cols-2">${panel("Year by year", yearTable, "▲▼ vs the year before · hover for exact amounts")}
      ${years.length >= 2 ? panel("Income vs expenses by year", lineChart([
        { name: "Income", color: "#1f5240", dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.income_total]) },
        { name: "Expenses", color: "#c0504d", dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.expense_total]) },
        { name: "Net", color: "#3e6e9e", dash: true, dots: true, points: years.map((y) => [yearStart(y.year) + YEAR_S / 2, y.net]) }],
        { ...STABLE_LOG, ranges: false, years: true, height: 240, partialYears: Object.fromEntries(years.filter((y) => y.months < 12).map((y) => [y.year, y.months])) }),
        years.some((y) => y.months < 12) ? "One dot per year · hollow dots are part years" : "One dot per year") : ""}</div>
      <div style="margin-top:16px">${panel("Income by category", finYearTable(years, fin.income_cats || [], "income", "income_total"))}</div>
      <div style="margin-top:16px">${panel("Expenses by category", finYearTable(years, fin.expense_cats || [], "expenses", "expense_total", true), "The game's own expense categories · the detail below breaks them down")}</div>`;
  };
  const monthlyHtml = (mrsQ) => {
    const mR = RANGES.find((r) => r[0] === mrsQ) || RANGES[0];
    const m = mR[2] ? monthlyAll.filter((f) => f.date > lastM - mR[2] * 86400) : monthlyAll;
    const bar = rangeBar("mrs", mR[0], RANGES.filter((r) => !r[2] || r[2] < spanDays + 31 || r[0] === mR[0]).filter((r) => ["all", "10y", "5y", "3y", "2y", "1y", "6m", "3m"].includes(r[0]) || r[0] === mR[0])
      .map((r) => [r[0], r[2] ? `Last ${r[1]}` : "All"]));
    // the section's range picks the months, so the charts don't have range buttons of their own
    const MO = { ...STABLE_LOG, ranges: false };
    return sect("Monthly", "Cash, net worth, income and expenses month by month", bar) + `<div class="grid cols-2">${panel("Net worth & cash", lineChart([
      { name: "Net worth", points: m.map((f) => [f.date, f.net_worth]) }, { name: "Cash", points: m.map((f) => [f.date, f.cash]) }], MO))}
      ${panel("Income vs expenses", lineChart([
        { name: "Income", color: "#1f5240", points: m.map((f) => [f.date, f.income]) }, { name: "Expenses", color: "#c0504d", points: m.map((f) => [f.date, f.expenses]) }], MO), (lf.snapshot_date ? "Monthly · latest " + fDate(lf.snapshot_date) : "Monthly") + rollupNote(d.monthly_from || fin.monthly_from))}</div>`;
  };
  FIN_VIEW = { yrs: (v) => yearlyHtml(v), mrs: (v) => monthlyHtml(v) };
  html += `<div id="fin-yrs">${yearlyHtml(q.yrs || finYearsDefault())}</div><div id="fin-mrs">${monthlyHtml(q.mrs || chartDefaultRange())}</div>`;
  html += finDetailSection(fin, q, id);
  html += sharePriceSection(d);
  return html;
}
// 16.13.2: the stable's share price. The game values every stable on the 1st of each month, so it moves once a month.
// Always this stable's own (a group has no share price of its own).
const sharePts = (fin) => (fin || []).filter((r) => isNum(r.share_price) && r.share_price > 0);
function sharePriceTile(fin) {
  const p = sharePts(fin);
  if (!p.length) return null;
  const cur = p[p.length - 1], yr = p.filter((r) => r.date <= cur.date - 360 * 86400).pop(), prev = p[p.length - 2];
  const base = yr || prev;
  const ch = base && base.share_price ? (cur.share_price - base.share_price) / base.share_price : null;
  return ["Share price", fMoneyDp(cur.share_price, 2),
    isNum(ch) ? `<span class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "▲" : "▼"} ${fNum(Math.abs(ch) * 100, 1)}%</span> ${yr ? "in a year" : "since " + fDate(prev.date)}` : `at ${fDate(cur.date)}`];
}
function sharePriceSection(d) {
  const p = sharePts(d.finance);
  if (!p.length) return "";
  const hi = p.reduce((a, r) => (r.share_price > a.share_price ? r : a)), lo = p.reduce((a, r) => (r.share_price < a.share_price ? r : a));
  const chart = lineChart([{ name: "Share price", points: p.map((r) => [r.date, r.share_price]) }], { yFmt: (v) => fMoneyDp(v, 2), tipFmt: (v) => fMoneyDp(v, 2), height: 240 });
  // one row a year: its first and last price, the change over the year, its high and low, and the market value and
  // number of shares at its last price
  const byYear = new Map();
  p.forEach((r) => { const y = new Date(r.date * 1000).getUTCFullYear(); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(r); });
  const years = [...byYear.entries()].map(([y, ms], i, all) => {
    const first = ms[0], last = ms[ms.length - 1];
    const prevEnd = i ? all[i - 1][1][all[i - 1][1].length - 1].share_price : null;
    const base = prevEnd || first.share_price;      // the change runs from the end of the year before when there is one
    const hiY = ms.reduce((a, r) => (r.share_price > a.share_price ? r : a)), loY = ms.reduce((a, r) => (r.share_price < a.share_price ? r : a));
    return { year: y, months: ms.length, start: base, end: last.share_price, change: base ? (last.share_price - base) / base : null,
      hi: hiY, lo: loY, market_cap: last.market_cap, total_shares: last.total_shares, partial: ms.length < 12 };
  }).reverse();
  const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pctCell = (v) => (isNum(v) ? `<span class="${v >= 0 ? "up" : "down"}">${v >= 0 ? "+" : "−"}${fNum(Math.abs(v) * 100, 1)}%</span>` : '<span class="muted">—</span>');
  const tbl = table([
    { h: "Year", cls: "nowrap", f: (r) => `<b>${r.year}</b>${r.partial ? ` <span class="muted small">${fNum(r.months)} month${r.months === 1 ? "" : "s"}</span>` : ""}` },
    { h: "Start", cls: "num", f: (r) => fMoneyDp(r.start, 2) },
    { h: "End", cls: "num", f: (r) => fMoneyDp(r.end, 2) },
    { h: "Change", cls: "num", f: (r) => pctCell(r.change) },
    { h: "High", cls: "num", f: (r) => `${fMoneyDp(r.hi.share_price, 2)} <span class="muted small">${MON3[new Date(r.hi.date * 1000).getUTCMonth()]}</span>` },
    { h: "Low", cls: "num", f: (r) => `${fMoneyDp(r.lo.share_price, 2)} <span class="muted small">${MON3[new Date(r.lo.date * 1000).getUTCMonth()]}</span>` },
    { h: "Market value", cls: "num", f: (r) => (isNum(r.market_cap) && r.market_cap ? fMoneyShort(r.market_cap) : '<span class="muted">—</span>') },
    { h: "Shares", cls: "num", f: (r) => (isNum(r.total_shares) && r.total_shares ? fNum(r.total_shares) : '<span class="muted">—</span>') },
  ], years);
  return `<div style="margin-top:16px">${panel("Share price over time", chart,
      `High ${fMoneyDp(hi.share_price, 2)} (${fDate(hi.date)}) · low ${fMoneyDp(lo.share_price, 2)} (${fDate(lo.date)}) · set once a month · hover for values`)}</div>
    <div style="margin-top:16px">${panel(`Share price by year <span class="muted small">${fNum(years.length)} year${years.length === 1 ? "" : "s"}</span>`, tbl, "Newest first · Start is the price at the end of the year before · market value and shares are at the year's last price")}</div>`;
}
// breeding money received, one more level down: each horse (the stable's stallions), its covers, total and average fee
function fdHorses(hs, t, key, payRows, W, sid) {
  const tot = hs.reduce((a, h) => a + (h.total || 0), 0), max = Math.max(...hs.map((h) => h.total || 0), 1);
  const covers = hs.some((h) => h.items.some((x) => /^Breeding fee/.test(x.note || "")));
  const rows = hs.map((h, hi) => {
    const k = `${key}-${hi}`, p = tot ? (100 * (h.total || 0)) / tot : 0;
    const who = h.hid ? L.horse(h.hid, h.name || "Horse " + h.hid) : '<span class="muted">Horse not found</span>';
    const notes = [h.gender && h.gender !== "Stallion" ? esc(h.gender) : "", h.hid && h.stable_id && String(h.stable_id) !== String(sid) ? (h.stable ? `now at ${L.stable(h.stable_id, h.stable)}` : "now elsewhere") : ""].filter(Boolean).join(" · ");
    const search = [h.name || "", ...h.items.map((x) => `${x.note || ""} ${x.to_name || ""}`)].join(" ").toLowerCase();
    return `<tr class="fh-row" data-fsearch="${esc(search)}"><td><button class="fh-tg" data-fh-tg="${k}" title="Show this horse's payments">▸</button> ${who}${notes ? ` <span class="muted small">${notes}</span>` : ""}</td>
      <td class="num">${fNum(h.n)}</td><td class="num"><b>${finAmt(h.total)}</b></td><td class="num">${h.n ? finAmt(h.total / h.n) : "—"}</td>
      <td class="fd-share"><span class="sbar type"><i style="width:${((100 * (h.total || 0)) / max).toFixed(1)}%"></i></span><span class="sval muted">${fNum(p, p < 10 ? 1 : 0)}%</span></td></tr>
      <tr class="fh-pay" data-fh-row="${k}" hidden><td colspan="5"><table class="data fd-pay nosort"><thead><tr><th>Date</th><th>${W.payee}</th><th>Note</th><th class="num">Amount</th></tr></thead>
      <tbody>${payRows(h.items, `${h.name || ""} ${t.type}`)}</tbody></table>${h.n > h.items.length ? `<div class="muted small">Newest ${fNum(h.items.length)} of ${fNum(h.n)} payments.</div>` : ""}</td></tr>`;
  }).join("");
  return `<div class="fh-tools"><div class="seg" role="group" aria-label="Show"><button class="on" data-fh-view="horse" data-k="${key}">By horse</button><button data-fh-view="pay" data-k="${key}">Each payment</button></div>
      <span class="muted small">${fNum(hs.filter((h) => h.hid).length)} horse${hs.filter((h) => h.hid).length === 1 ? "" : "s"} · biggest first</span></div>
    <div data-fh-horses="${key}"><table class="data fd-horses nosort"><thead><tr><th>Horse</th><th class="num">${covers ? "Covers" : "Payments"}</th><th class="num">Total</th><th class="num">${covers ? "Average fee" : "Average"}</th><th class="fd-share">Share</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td>All horses</td><td class="num">${fNum(hs.reduce((a, h) => a + h.n, 0))}</td><td class="num">${finAmt(tot)}</td><td class="num">${finAmt(tot / Math.max(1, hs.reduce((a, h) => a + h.n, 0)))}</td><td></td></tr></tfoot></table></div>`;
}
document.addEventListener("click", (e) => {
  const tg = e.target.closest("[data-fh-tg]");
  if (tg) {
    const row = document.querySelector(`[data-fh-row="${tg.dataset.fhTg}"]`);
    if (row) { row.hidden = !row.hidden; tg.textContent = row.hidden ? "▸" : "▾"; tg.title = row.hidden ? "Show this horse's payments" : "Hide the payments"; }
    return;
  }
  const v = e.target.closest("[data-fh-view]");
  if (v) {
    const k = v.dataset.k, horse = v.dataset.fhView === "horse";
    v.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === v));
    const hb = document.querySelector(`[data-fh-horses="${k}"]`), fb = document.querySelector(`[data-fh-flat="${k}"]`);
    if (hb) hb.hidden = !horse;
    if (fb) fb.hidden = horse;
  }
});
// expense detail: open/close a type's payments, collapse a category, open/close everything, and filter
function fdToggle(b, open) {
  const row = document.querySelector(`[data-fin-row="${b.dataset.fin}"]`);
  if (!row) return;
  row.hidden = !open;
  b.textContent = open ? "▾" : "▸";
  b.title = open ? "Hide the payments" : "Show each payment";
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".fin-tg");
  if (b) { const row = document.querySelector(`[data-fin-row="${b.dataset.fin}"]`); if (row) fdToggle(b, row.hidden); return; }
  const cg = e.target.closest("[data-fcat-tg]");
  if (cg) {
    const ci = cg.dataset.fcatTg, open = cg.textContent === "▸";
    cg.textContent = open ? "▾" : "▸";
    document.querySelectorAll(`tr[data-fcat-of="${ci}"]`).forEach((tr) => {
      tr.hidden = !open;
      const tb = tr.querySelector(".fin-tg");
      if (!open && tb) fdToggle(tb, false);
    });
    return;
  }
  const all = e.target.closest("[data-fd-all]");
  if (all) {
    const open = all.dataset.fdAll === "open";
    document.querySelectorAll(".fin-detail [data-fcat-tg]").forEach((x) => (x.textContent = open ? "▾" : "▸"));
    document.querySelectorAll(".fin-detail tr.fin-type").forEach((tr) => {
      tr.hidden = !open || !!tr.dataset.fhide;
      const tb = tr.querySelector(".fin-tg");
      if (tb && !open) fdToggle(tb, false);
    });
  }
});
document.addEventListener("input", (e) => {
  const f = e.target.closest(".fd-filter");
  if (!f) return;
  const q = f.value.trim().toLowerCase(), panel = f.closest(".panel");
  let any = false;
  panel.querySelectorAll("tr.fin-cat").forEach((cat) => {
    const ci = cat.dataset.fcat;
    let shown = 0;
    panel.querySelectorAll(`tr.fin-type[data-fcat-of="${ci}"]`).forEach((tr) => {
      const hit = !q || tr.dataset.fsearch.includes(q);
      tr.hidden = !hit;
      tr.dataset.fhide = hit ? "" : "1";
      const tb = tr.querySelector(".fin-tg"), items = panel.querySelector(`[data-fin-row="${tb.dataset.fin}"]`);
      // show only the matching payments, and open the type when the match is inside its payments
      let inPay = 0;
      items.querySelectorAll("tbody tr[data-fsearch]").forEach((p) => { const h = !q || p.dataset.fsearch.includes(q); p.hidden = !h; inPay += h ? 1 : 0; });
      fdToggle(tb, !!q && hit && inPay > 0 && !(tr.firstElementChild.textContent.toLowerCase().includes(q)));
      if (hit) shown++;
    });
    cat.hidden = !shown;
    if (shown) { any = true; cat.querySelector("[data-fcat-tg]").textContent = "▾"; }
  });
  panel.querySelector(".fd-none").hidden = any;
});

// ------------------------------------------------------------------ people: Family tree tab and Dynasty tab
const yrs = (r) => (r.birth ? yr(r.birth) : "?") + (r.died ? "–" + yr(r.died) : "");
const pLink = (r) => (r && r.id ? `${L.person(r.id, r.name)}${r.died ? ' <span class="muted">†</span>' : ""}${r.is_player ? ' <span class="badge good">You</span>' : ""}` : '<span class="muted">—</span>');
// what an ancestor is to you: Father, Grandmother, 3× great-grandfather...
const ancWord = (gen, male) => {
  const w = male ? ["father", "grandfather"] : ["mother", "grandmother"];
  const g = gen === 1 ? w[0] : gen === 2 ? w[1] : gen === 3 ? "great-" + w[1] : gen === 4 ? "great-great-" + w[1] : `${gen - 2}× great-${w[1]}`;
  return g.charAt(0).toUpperCase() + g.slice(1);
};
const treeLink = (id) => `<a class="tree-l" href="#/person/${id}/family" title="Their family tree">tree</a>`;
const PATH_WORD = (path) => path.split("").map((c) => (c === "F" ? "father" : "mother")).join("'s ").replace(/^./, (x) => x.toUpperCase());

async function personFamilyPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, f] = await Promise.all([api("person/" + id), api("family/" + id)]);
  let html = personHead(d, "family");
  const me = f.person, T = f.tree, rel = f.relatives || [];
  const known = Object.keys(T).length, living = rel.filter((r) => !r.died).length;
  html += tiles([
    ["Ancestors known", fNum(known), `of ${fNum(510)} places in 8 generations`],
    ["Generations back", fNum(f.deepest), f.deepest < 8 ? "the save has no older records" : "as far as the tree goes"],
    ["Blood relatives", fNum(rel.length), `${fNum(living)} alive`],
    ["Spouses & partners", fNum((f.spouses || []).length), (f.spouses || []).filter((x) => !x.divorced && !x.ended).map((x) => esc(x.name || "")).join(", ") || ""],
  ]);
  // ancestors: four generations as a chart, then up to eight as an outline
  const node = (path) => {
    const r = T[path], gen = path.length, row = parseInt(path.replace(/F/g, "0").replace(/M/g, "1"), 2) * (16 >> gen);
    const style = `grid-column:${gen};grid-row:${row + 1} / span ${16 >> gen};`;
    const cls = path.endsWith("F") ? "m" : "f";
    if (!r || !r.name) return `<div class="node g${gen} unk ${cls}" style="${style}" title="${esc(PATH_WORD(path))}">Not recorded</div>`;
    return `<div class="node g${gen} ${cls}" style="${style}" title="${esc(PATH_WORD(path))}"><a class="go" href="#/person/${r.id}" title="Open their page">↗</a>
      <div class="nm"><a href="#/person/${r.id}/family">${esc(r.name)}</a></div><div class="meta">${yrs(r)}${r.job ? " · " + esc(r.job) : ""}</div></div>`;
  };
  const paths = [];
  for (let g = 1; g <= 4; g++) for (let i = 0; i < 1 << g; i++) paths.push(i.toString(2).padStart(g, "0").replace(/0/g, "F").replace(/1/g, "M"));
  // the outline: one line per known ancestor, nested under their child, all eight generations
  const outline = (path, depth) => {
    const kids = ["F", "M"].map((c) => path + c).filter((k) => T[k] && T[k].name);
    if (!kids.length) return "";
    return `<ul class="fam-ol">${kids.map((k) => `<li><details ${depth < 2 ? "open" : ""}><summary><span class="fam-rel">${esc(ancWord(k.length, k.endsWith("F")))}</span>
      ${pLink(T[k])} <span class="muted small">${yrs(T[k])} · ${esc(PATH_WORD(k))}</span></summary>${outline(k, depth + 1)}</details></li>`).join("")}</ul>`;
  };
  const deep = Object.keys(T).some((k) => k.length > 4);
  html += panel("Ancestors", known ? `<div class="tree fam-tree">${paths.map(node).join("")}</div>
      <div class="legend"><span><i style="background:#5b84ad"></i>Father's side of each person</span><span><i style="background:#c07a8f"></i>Mother's side</span>
      <span>Click a name to see their family tree · ↗ opens their page</span></div>
      <h3 class="fam-h">All ${f.gens} generations <button class="btn sm" data-fam-all="1">Open all</button> <button class="btn sm" data-fam-all="0">Close all</button></h3>
      <div class="fam-outline"><div class="fam-root">${pLink(me)} <span class="muted small">${yrs(me)}</span></div>${outline("", 0)}</div>
      ${deep ? "" : `<p class="help">Nobody further back than ${f.deepest} generation${f.deepest === 1 ? "" : "s"} is recorded yet: the game only links parents and children born since your career began.</p>`}`
    : `<div class="empty">The save doesn't record ${esc(me.name)}'s parents. The game links parents and children for people born since your career began, so trees grow as generations pass.</div>`);
  // relatives, nearest first, in groups
  const reach = q.reach || "close";
  const inReach = (r) => reach === "all" || (reach === "close" ? r.up + r.down <= 2 : r.up <= 3 && r.down <= 3);
  const st = q.status || (q.alive === "1" ? "alive" : "all");
  const shown = rel.filter((r) => inReach(r) && (st === "all" || (st === "alive" ? !r.died : !!r.died)));
  const GROUPS = [
    ["Parents & grandparents", (r) => r.down === 0], ["Brothers & sisters", (r) => r.up === 1 && r.down === 1],
    ["Children & grandchildren", (r) => r.up === 0], ["Aunts & uncles", (r) => r.down === 1 && r.up >= 2],
    ["Nieces & nephews", (r) => r.up === 1 && r.down >= 2], ["Cousins", (r) => r.up >= 2 && r.down >= 2],
  ];
  const cols = [
    { h: "Name", cls: "nowrap", f: (r) => `${pLink(r)} ${treeLink(r.id)}` },
    { h: "Relation", f: (r) => `<b>${esc(r.relation)}</b>` },
    { h: "Born", cls: "num", f: (r) => yr(r.birth) }, { h: "Age", cls: "num nowrap", f: (r) => ageCell(r.birth, r.died) },
    { h: "Job now", f: (r) => (r.job ? esc(r.job) : '<span class="muted">—</span>') },
    { h: "Stable", f: (r) => (r.stable_id ? L.stable(r.stable_id, r.stable) : r.owns_id ? `Owns ${L.stable(r.owns_id, r.owns)}` : '<span class="muted">—</span>') },
    { h: "Married to", f: (r) => (r.spouses || []).map((x) => L.person(x.id, x.name)).join(", ") || '<span class="muted">—</span>' },
  ];
  const sp = (f.spouses || []);
  let relHtml = `<div class="filters">${viewSeg("reach", q, [["close", "Close family"], ["extended", "+ Aunts, uncles & cousins"], ["all", "Everyone"]], "close")}
    ${statusSeg("person", { status: q.status || (q.alive === "1" ? "alive" : "") }, "all")}</div>`;
  if (sp.length) relHtml += `<h3 class="fam-h">Spouses & partners</h3>` + table([
    { h: "Name", f: (r) => pLink(r) }, { h: "", f: (r) => (r.partner ? "Partner" : r.divorced ? `Divorced ${yr(r.divorced)}` : r.ended ? `Ended ${yr(r.ended)}` : "Married") },
    { h: "Married", cls: "num", f: (r) => (r.married ? fDate(r.married) : "—") }, { h: "Age", cls: "num", f: (r) => ageCell(r.birth, r.died) },
    { h: "Job now", f: (r) => (r.job ? esc(r.job) : "—") }], sp);
  let any = false;
  for (const [title, test] of GROUPS) {
    const list = shown.filter(test);
    if (!list.length) continue;
    any = true;
    relHtml += `<h3 class="fam-h">${title} <span class="muted small">${list.length}</span></h3>` + table(cols, list);
  }
  if (!any) relHtml += `<div class="empty">${rel.length ? "No relatives in this range. Try Everyone." : "No blood relatives are recorded in the save yet."}</div>`;
  html += panel("Relatives", relHtml, "Worked out from the parents and children the save records · nearest first");
  return html;
}
// ------------------------------------------------------------------ Tree chart tab: a drawn family tree
// Ancestors above (each couple side by side, their parents above them), the person in the middle with brothers and sisters
// beside them and partners next to them, and children and grandchildren below, joined by lines.
const TC = { W: 168, H: 54, GX: 14, GY: 46, CG: 10 };
async function personTreePage(route) {
  const id = route.parts[1], q = route.q || {};
  const up = Math.max(1, Math.min(8, +q.up || 4)), down = Math.max(0, Math.min(4, q.down === undefined ? 3 : +q.down));
  const sibs = q.sibs !== "0";
  const [d, f] = await Promise.all([api("person/" + id), api("family/" + id)]);
  let html = personHead(d, "tree");
  const T = f.tree, C = f.cards || {}, me = f.person;
  const boxes = [], lines = [];
  const box = (r, x, y, extra) => boxes.push({ r, x, y, extra: extra || "" });
  const card = (pid) => C[pid] || C[String(pid)] || null;
  // --- ancestors: widths first (only known people take room), then positions
  const has = (p) => T[p] && T[p].name;
  const wUp = (path) => {
    if (path.length >= up) return TC.W;
    const ps = ["F", "M"].filter((c) => has(path + c));
    if (!ps.length) return TC.W;
    const w = ps.map((c) => wUp(path + c)).reduce((a, b) => a + b, 0) + TC.GX * (ps.length - 1);
    return Math.max(TC.W, w);
  };
  const depthUp = (path) => (path.length >= up ? path.length : Math.max(path.length, ...["F", "M"].filter((c) => has(path + c)).map((c) => depthUp(path + c))));
  const maxUp = depthUp("");
  const rowY = (gen) => (maxUp - gen) * (TC.H + TC.GY);   // gen 0 = the person's row
  // place a person's parents centred over them; returns nothing, draws boxes and lines
  const placeUp = (path, cx) => {
    if (path.length >= up) return;
    const ps = ["F", "M"].filter((c) => has(path + c));
    if (!ps.length) return;
    const ws = ps.map((c) => wUp(path + c));
    let x = cx - (ws.reduce((a, b) => a + b, 0) + TC.GX * (ps.length - 1)) / 2;
    const y = rowY(path.length + 1), mids = [];
    ps.forEach((c, i) => {
      const mx = x + ws[i] / 2;
      box(T[path + c], mx - TC.W / 2, y);
      mids.push(mx);
      placeUp(path + c, mx);
      x += ws[i] + TC.GX;
    });
    // couple line, then down to the child
    const yMid = y + TC.H / 2, from = mids.length === 2 ? (mids[0] + mids[1]) / 2 : mids[0];
    if (mids.length === 2) lines.push(`M${mids[0] + TC.W / 2},${yMid} H${mids[1] - TC.W / 2}`);
    lines.push(`M${from},${mids.length === 2 ? yMid : y + TC.H} V${rowY(path.length) - TC.GY / 2} H${cx} V${rowY(path.length)}`);
  };
  // --- descendants: a person with their partners beside them and each partner's children below that couple
  const wFam = (fam, level) => {
    const kids = level < down ? fam.children : [];
    const kw = kids.map((k) => wDown(k, level + 1)).reduce((a, b) => a + b, 0) + TC.GX * Math.max(0, kids.length - 1);
    return Math.max(TC.W, kw);
  };
  const wDown = (node, level) => {
    const fs = (node.families || []).filter((x) => x.partner || (level < down && x.children.length));
    const own = TC.W + fs.filter((x) => x.partner).length * (TC.W + TC.CG);
    const fw = fs.map((x) => wFam(x, level)).reduce((a, b) => a + b, 0) + TC.GX * Math.max(0, fs.length - 1);
    return Math.max(own, fw);
  };
  // a person's row: former partners on the left, the person, current partners on the right (so no line crosses a box)
  const rowOf = (fs) => {
    const ps = fs.filter((x) => x.partner);
    const left = ps.filter((x) => x.divorced || x.ended), right = ps.filter((x) => !x.divorced && !x.ended);
    return { left, right, rowW: TC.W + ps.length * (TC.W + TC.CG), meOff: left.length * (TC.W + TC.CG) };
  };
  const placeDown = (node, cx, y, level, isMe) => {
    const fs = (node.families || []).filter((x) => x.partner || (level < down && x.children.length));
    const row = rowOf(fs);
    const meX = cx - row.rowW / 2 + row.meOff;
    if (!isMe) box(card(node.id), meX, y);
    const pos = {};
    row.left.forEach((fam, i) => {
      const px = meX - (row.left.length - i) * (TC.W + TC.CG);
      box(card(fam.partner), px, y, "divorced");
      pos[fam.partner] = px;
      lines.push({ d: `M${px + TC.W},${y + TC.H / 2} H${i === row.left.length - 1 ? meX : px + TC.W + TC.CG}`, cls: "div" });
    });
    row.right.forEach((fam, i) => {
      const px = meX + (i + 1) * (TC.W + TC.CG);
      box(card(fam.partner), px, y, "partner");
      pos[fam.partner] = px;
      if (i === 0) lines.push({ d: `M${meX + TC.W},${y + TC.H / 2} H${px}`, cls: "wed" });
    });
    if (level >= down) return;
    // children under each couple (or under the person for children with an unknown other parent)
    const ws = fs.map((x) => wFam(x, level));
    let x = cx - (ws.reduce((a, b) => a + b, 0) + TC.GX * Math.max(0, fs.length - 1)) / 2;
    const cy = y + TC.H + TC.GY;
    fs.forEach((fam, i) => {
      const kids = fam.children;
      const px = fam.partner ? pos[fam.partner] : null;
      const from = px === null ? meX + TC.W / 2 : px > meX ? (meX + TC.W + px) / 2 : (px + TC.W + meX) / 2;
      if (kids.length) {
        const kws = kids.map((k) => wDown(k, level + 1));
        let kx = x + (ws[i] - (kws.reduce((a, b) => a + b, 0) + TC.GX * (kids.length - 1))) / 2;
        const tops = [];
        kids.forEach((k, j) => {
          const kcx = kx + kws[j] / 2;
          tops.push(kcx);
          // a child's own row puts them first, then their partners: the child's box sits at the left of their own row
          const kr = rowOf((k.families || []).filter((z) => z.partner || (level + 1 < down && z.children.length)));
          placeDown(k, kcx, cy, level + 1, false);
          tops[j] = kcx - kr.rowW / 2 + kr.meOff + TC.W / 2;
          kx += kws[j] + TC.GX;
        });
        const bar = cy - TC.GY / 2;
        // from the middle of the couple's line (adjacent partners) or the bottom of the person's box
        const adjacent = px !== null && Math.abs(px - meX) <= TC.W + TC.CG + 1;
        lines.push(`M${from},${adjacent ? y + TC.H / 2 : y + TC.H} V${bar}`);
        lines.push(`M${Math.min(from, ...tops)},${bar} H${Math.max(from, ...tops)}`);
        tops.forEach((t) => lines.push(`M${t},${bar} V${cy}`));
      }
      x += ws[i] + TC.GX;
    });
  };
  // --- the person's row: older brothers and sisters, the person (with partners), younger ones
  const sib = sibs ? (f.siblings || []) : [];
  const older = sib.filter((r) => (r.birth || 0) <= (me.birth || 0)), younger = sib.filter((r) => (r.birth || 0) > (me.birth || 0));
  const meNode = { id: me.id, families: f.descendants || [] };
  const meW = wDown(meNode, 0);
  const leftW = older.length * (TC.W + TC.GX), rightW = younger.length * (TC.W + TC.GX);
  const ancW = wUp("");
  const total = Math.max(ancW, leftW + meW + rightW) + 40;
  const rMe = rowOf((meNode.families || []).filter((x) => x.partner || (0 < down && x.children.length)));
  const meRow = rMe.rowW;
  const cx = 20 + leftW + meW / 2 + Math.max(0, (total - 40 - (leftW + meW + rightW)) / 2);
  const meX = cx - meRow / 2 + rMe.meOff;
  const y0 = rowY(0);
  box(me, meX, y0, "focus");
  placeDown(meNode, cx, y0, 0, true);
  const meMid = meX + TC.W / 2;
  // the parents sit over the person (not the whole row), siblings hang off the same bar
  placeUp("", meMid);
  const sibX = [];
  const rowStart = meX - rMe.meOff, rowEnd = rowStart + meRow;
  older.forEach((r, i) => { const x = rowStart - (older.length - i) * (TC.W + TC.GX); box(r, x, y0, r.half ? "half" : ""); sibX.push(x + TC.W / 2); });
  younger.forEach((r, i) => { const x = rowEnd + TC.GX + i * (TC.W + TC.GX); box(r, x, y0, r.half ? "half" : ""); sibX.push(x + TC.W / 2); });
  if (sibX.length && (has("F") || has("M"))) {
    const bar = y0 - TC.GY / 2;
    lines.push(`M${Math.min(meMid, ...sibX)},${bar} H${Math.max(meMid, ...sibX)}`);
    sibX.forEach((sx) => lines.push(`M${sx},${bar} V${y0}`));
  }
  // --- size, then shift everything so nothing is cut off
  const xs = boxes.map((b) => b.x), ys = boxes.map((b) => b.y);
  const minX = Math.min(...xs) - 20, minY = Math.min(...ys) - 20;
  const width = Math.max(...xs) - minX + TC.W + 20, height = Math.max(...ys) - minY + TC.H + 20;
  const shift = (dd) => dd.replace(/([MLHV])(-?[\d.]+)(?:,(-?[\d.]+))?/g, (m0, c, a, b) =>
    c === "H" ? `H${+a - minX}` : c === "V" ? `V${+a - minY}` : `${c}${+a - minX},${+b - minY}`);
  const svg = lines.map((l) => (typeof l === "string" ? `<path d="${shift(l)}"/>` : `<path class="${l.cls}" d="${shift(l.d)}"/>`)).join("");
  const B = boxes.map((b) => {
    const r = b.r || {};
    const sex = r.sex === "Male" ? "m" : r.sex === "Female" ? "f" : "";
    const tag = b.extra === "divorced" ? ' <span class="tc-tag">· divorced</span>' : b.extra === "half" ? ' <span class="tc-tag">· half-sibling</span>' : "";
    return `<div class="tc-box ${sex} ${b.extra} ${r.died ? "dead" : ""}" style="left:${b.x - minX}px;top:${b.y - minY}px">
      ${r.id ? `<a class="tc-nm" href="#/person/${r.id}/tree" title="Make ${esc(r.name || "")} the centre of the tree">${esc(r.name || "")}</a>` : "Not recorded"}${r.is_player ? ' <span class="badge good">You</span>' : ""}
      <div class="tc-meta">${r.birth ? yrs(r) : ""}${r.job ? " · " + esc(r.job) : ""}${tag}</div>
      ${r.id ? `<a class="tc-go" href="#/person/${r.id}" title="Open their page">↗</a>` : ""}</div>`;
  }).join("");
  const tools = `<div class="filters tc-tools">
    <span class="small muted">Ancestors</span>${seg("up", { up: String(up) }, [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["6", "6"], ["8", "8"]].map(([v, t]) => [v, t + (v === "1" ? " gen" : "")]), "4")}
    <span class="small muted">Descendants</span>${seg("down", { down: String(down) }, [["0", "None"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]], "3")}
    ${seg("sibs", q, [["", "Brothers & sisters"], ["0", "Hide them"]], "")}
    <span class="grow"></span><button class="btn sm" data-tc-zoom="-1" title="Zoom out">−</button><button class="btn sm" data-tc-zoom="0">Fit</button><button class="btn sm" data-tc-zoom="1" title="Zoom in">+</button></div>`;
  html += panel("Family tree chart", boxes.length > 1 ? tools + `<div class="tc-wrap" id="tc-wrap"><div class="tc-size" id="tc-size"><div class="tc" id="tc" style="width:${width}px;height:${height}px">
      <svg width="${width}" height="${height}">${svg}</svg>${B}</div></div></div>
      <div class="legend"><span><i style="background:#5b84ad"></i>Male</span><span><i style="background:#c07a8f"></i>Female</span><span>— married · - - divorced</span>
      <span>Click a name to put them in the centre · ↗ opens their page · drag to move around</span></div>`
    : `<div class="empty">The save doesn't link ${esc(me.name)} to any parents, children, brothers, sisters or partners yet, so there's no tree to draw. The game links families for people born since your career began.</div>`,
    "Ancestors above, children below · grey boxes = died");
  return html;
}
personTreePage.after = () => tcInit();
function tcInit() {
  const wrap = $("#tc-wrap"), tc = $("#tc");
  if (!wrap || !tc) return;
  let z = 1;
  try { z = +sessionStorage.getItem("hrm.tcZoom") || 1; } catch (e) { /* default */ }
  const size = $("#tc-size");
  const setZ = (v) => {
    z = Math.max(0.3, Math.min(1.6, v));
    tc.style.transform = `scale(${z})`;
    size.style.width = tc.offsetWidth * z + "px"; size.style.height = tc.offsetHeight * z + "px";
    try { sessionStorage.setItem("hrm.tcZoom", z); } catch (e) { /* this view */ }
  };
  setZ(z);
  // centre on the person
  const focus = $(".tc-box.focus", tc);
  if (focus) { wrap.scrollLeft = (focus.offsetLeft + TC.W / 2) * z - wrap.clientWidth / 2; wrap.scrollTop = Math.max(0, (focus.offsetTop + TC.H / 2) * z - wrap.clientHeight / 2); }
  wrap.closest(".panel").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tc-zoom]");
    if (!b) return;
    const v = +b.dataset.tcZoom;
    setZ(v === 0 ? Math.min(1, wrap.clientWidth / tc.offsetWidth) : z * (v > 0 ? 1.2 : 1 / 1.2));
  });
  // drag to pan
  let drag = null;
  if (!PAGE_AC) PAGE_AC = new AbortController();
  const sig = { signal: PAGE_AC.signal };
  wrap.addEventListener("pointerdown", (e) => { if (e.target.closest("a, button")) return; drag = { x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: wrap.scrollTop }; wrap.classList.add("dragging"); });
  window.addEventListener("pointermove", (e) => { if (!drag) return; wrap.scrollLeft = drag.l - (e.clientX - drag.x); wrap.scrollTop = drag.t - (e.clientY - drag.y); }, sig);
  window.addEventListener("pointerup", () => { drag = null; wrap.classList.remove("dragging"); }, sig);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-fam-all]");
  if (!b) return;
  b.closest(".panel").querySelectorAll(".fam-outline details").forEach((x) => (x.open = b.dataset.famAll === "1"));
});

// ------------------------------------------------------------------ family pages: shared pieces (15.5)
const famInitials = (name) => String(name || "?").replace(/^(?:†\s*|\([A-Z]{1,3}\)\s*)+/, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const famAv = (r, cls = "") => `<span class="fav ${r && r.died ? "dead" : r && r.sex === "Female" ? "f" : "m"} ${cls}" aria-hidden="true">${esc(famInitials(r && r.name))}</span>`;
const famIc = (k, cls = "") => `<svg class="fic ${cls}" viewBox="0 0 16 16" aria-hidden="true">${({
  trophy: '<path d="M5 2.5h6v3a3 3 0 0 1-6 0zM5 3.5H3a2 2 0 0 0 2 2.5M11 3.5h2a2 2 0 0 1-2 2.5M8 8.5V11M5.5 13.5h5"/>',
  rings: '<circle cx="6" cy="9" r="3.5"/><circle cx="10" cy="9" r="3.5"/>',
  cake: '<path d="M2.5 13.5h11M3.5 13.5V9h9v4.5M8 9V6.5M8 4.5v-.5"/>',
  cross: '<path d="M8 2v12M5 5h6"/>',
  barn: '<path d="M2.5 7 8 3l5.5 4v7h-11z"/><path d="M6 14v-4h4v4"/>',
  flag: '<path d="M3.5 14V2.5"/><path d="M3.5 3h8l-1.6 2.5L11.5 8h-8"/>',
  star: '<path d="m8 2.5 1.7 3.6 3.8.4-2.9 2.6.8 3.8L8 11l-3.4 1.9.8-3.8-2.9-2.6 3.8-.4z"/>',
  crown: '<path d="M2.5 12h11l1-7-3.5 2.5L8 3 5 7.5 1.5 5z"/>',
  heart: '<path d="M8 13.5S2.5 10.2 2.5 6.3A2.8 2.8 0 0 1 8 4.8a2.8 2.8 0 0 1 5.5 1.5c0 3.9-5.5 7.2-5.5 7.2z"/>',
})[k] || ""}</svg>`;
// what someone does now: their current job, or the last one they had, or owner of a stable
function famRole(r) {
  if (r.job) return r.job;
  const c = (r.careers || []).slice().sort((a, b) => (b.start || 0) - (a.start || 0))[0];
  if (c) return c.role + (c.end ? " (former)" : "");
  if ((r.owned || r.stables || []).some((s) => !s.gone)) return "Owner";
  return "";
}
// "Different races won: 120 as jockey · 138 as trainer · 144 as manager"
const famWinsTip = (r) => `Different races won (each once): ${[["jockey", r.j_wins], ["trainer", r.t_wins], ["manager", r.m_wins]].filter(([, n]) => n).map(([k, n]) => `${fNum(n)} as ${k}`).join(" · ")}`;
// "Trainer of the Year ×2 · Hall of Fame"
const famAwards = (list) => {
  const n = {};
  (list || []).forEach((a) => (n[a.label] = (n[a.label] || 0) + 1));
  return Object.entries(n).map(([k, v]) => `${k}${v > 1 ? " ×" + v : ""}`);
};
const famChips = (r, max = 4) => {
  const out = [];
  if (r.wins) out.push(`<span class="fchip" data-tip="${esc(famWinsTip(r))}">${fNum(r.wins)} win${r.wins === 1 ? "" : "s"}</span>`);
  if (r.g1) out.push(`<span class="fchip gold">${fNum(r.g1)} × G1</span>`);
  famAwards(r.award_list).slice(0, Math.max(0, max - out.length)).forEach((a) => out.push(`<span class="fchip gold">${famIc("trophy")} ${esc(a)}</span>`));
  return out.join("");
};
const famAge = (b, d) => (isNum(b) ? Math.floor(((d || (STATUS && STATUS.meta && STATUS.meta.game_date) || Date.now() / 1000) - b) / (365.2425 * 86400)) : null);
// dynasty data for each person, kept while the same save is loaded (switching views doesn't fetch it again)
const DYN_CACHE = new Map();
function dynastyData(id) {
  const key = id + ":" + ((STATUS && STATUS.meta && STATUS.meta.loaded_at) || "");
  const hit = lruGet(DYN_CACHE, key);
  if (hit !== undefined) return hit;
  const p = api("dynasty/" + id).catch((e) => { DYN_CACHE.delete(key); throw e; });
  lruSet(DYN_CACHE, key, p, 200);
  return p;
}

// ------------------------------------------------------------------ Lifespans tab: the person and their ancestors on one time line
async function personLifespansPage(route) {
  const id = +route.parts[1], q = route.q || {};
  const [d, ls] = await Promise.all([api("person/" + id), api("lifespans/" + id)]);
  let html = personHead(d, "lifespans");
  const me = ls.person, now = ls.game_date || (STATUS && STATUS.meta && STATUS.meta.game_date) || Date.now() / 1000;
  const maxGen = Math.max(0, ...ls.people.map((p) => p.gen));
  const up = q.up === "all" || !q.up ? maxGen : Math.min(maxGen, +q.up || maxGen);
  const withSib = q.with === "sibs" || q.with === "both", withKids = q.with === "kids" || q.with === "both";
  const shown = ls.people.filter((p) => (p.path === "S" ? withSib : p.path === "C" ? withKids : p.gen <= up) && isNum(p.birth));
  const genName = (g) => (g === 1 ? "Parents" : g === 2 ? "Grandparents" : g === 3 ? "Great-grandparents" : `${g - 2}× great-grandparents`);
  const relOf = (p) => (p.path === "" ? (p.id === id ? "This person" : "") : p.path === "S" ? (p.half ? "Half-" + (p.sex === "Female" ? "sister" : "brother") : p.sex === "Female" ? "Sister" : "Brother")
    : p.path === "C" ? (p.sex === "Female" ? "Daughter" : "Son") : p.path.length === 1 ? (p.path === "F" ? "Father" : "Mother") : PATH_WORD(p.path));
  // the years shown: from the earliest birth to the game date
  const y0 = Math.floor(Math.min(...shown.map((p) => yearOf(p.birth))) / 10) * 10, y1 = yearOf(now) + 1;
  const span = Math.max(1, (Date.UTC(y1, 11, 31) / 1000) - Date.UTC(y0, 0, 1) / 1000);
  const P = (ts) => Math.max(0, Math.min(100, ((ts - Date.UTC(y0, 0, 1) / 1000) / span) * 100));
  const step = y1 - y0 > 60 ? 10 : 5;
  const ticks = [];
  for (let y = y0; y <= y1; y += step) ticks.push(y);
  const lines = ticks.map((y) => `<i style="left:${P(Date.UTC(y, 0, 1) / 1000).toFixed(2)}%"></i>`).join("") + `<i class="now" style="left:${P(now).toFixed(2)}%"></i>`;
  const row = (p) => {
    const end = p.died || now, sex = p.died ? "dead" : p.sex === "Female" ? "f" : "m";
    const clamp = (a, b) => [Math.max(a, p.birth), Math.min(b || end, end)];
    // careers: each job, plus owning a stable (only from when they were alive)
    const segs = (p.careers || []).map((c) => ({ role: c.role, a: c.start, b: c.end, where: c.stable }))
      .concat((p.owned || []).filter((o) => o.founded && o.founded >= p.birth).map((o) => ({ role: "Owner", a: o.founded, b: null, where: o.name })))
      .filter((s) => isNum(s.a));
    const segHtml = segs.map((s) => { const [a, b] = clamp(s.a, s.b); return b > a ? `<span class="ls-car ${sex}" style="left:${P(a).toFixed(2)}%;width:${(P(b) - P(a)).toFixed(2)}%" data-tip="${esc(`${s.role}${s.where ? " · " + s.where : ""} · ${yearOf(s.a)}–${s.b ? yearOf(s.b) : "now"}`)}"></span>` : ""; }).join("");
    const mk = [];
    (p.children || []).forEach((b) => mk.push(`<span class="ls-mk kid" style="left:${P(b).toFixed(2)}%" data-tip="Child born ${yearOf(b)}"></span>`));
    (p.marriages || []).filter((m) => m.date).forEach((m) => mk.push(`<span class="ls-mk wed" style="left:${P(m.date).toFixed(2)}%" data-tip="Married ${yearOf(m.date)}${m.divorced ? ` · divorced ${yearOf(m.divorced)}` : ""}"></span>`));
    if (p.first_win) mk.push(`<span class="ls-mk win" style="left:${P(p.first_win).toFixed(2)}%" data-tip="First win ${fDate(p.first_win)}"></span>`);
    if (p.first_g1) mk.push(`<span class="ls-mk g1" style="left:${P(p.first_g1.date).toFixed(2)}%" data-tip="${esc(`First Group 1 · ${p.first_g1.horse || ""} · ${p.first_g1.race || ""} · ${fDate(p.first_g1.date)}`)}"></span>`);
    (p.award_list || p.awards || []).forEach((a) => mk.push(`<span class="ls-mk aw" style="left:${P(a.date || Date.UTC(a.year, 11, 1) / 1000).toFixed(2)}%" data-tip="${esc(`${a.year} · ${a.label}`)}"></span>`));
    const roles = [...new Set(segs.map((s) => s.role))].slice(0, 3).join(" · ");
    const age = famAge(p.birth, p.died);
    return `<div class="ls-lab${p.id === id ? " me" : ""}">${famAv(p, "sm")}<div class="ls-who"><div>${p.id === id ? `<b>${esc(p.name)}</b>` : L.person(p.id, p.name)}</div><div class="small muted">${esc(relOf(p))}</div></div></div>
      <div class="ls-trk"><span class="ls-life ${sex}" style="left:${P(p.birth).toFixed(2)}%;width:${(P(end) - P(p.birth)).toFixed(2)}%" data-tip="${esc(`${p.name} · ${yearOf(p.birth)}–${p.died ? yearOf(p.died) + ` (aged ${age})` : `now (${age})`}`)}"></span>${segHtml}${mk.join("")}
      <span class="ls-cap" style="${P(p.birth) > 62 ? `right:${(100 - P(end)).toFixed(2)}%;text-align:right` : `left:${P(p.birth).toFixed(2)}%`}">${yearOf(p.birth)} – ${p.died ? yearOf(p.died) : ""}${roles ? ` · <b class="${sex}">${esc(roles)}</b>` : ""}${p.wins ? ` · ${fNum(p.wins)} win${p.wins === 1 ? "" : "s"}` : ""}</span></div>`;
  };
  let body = "";
  for (let g = up; g >= 1; g--) {
    const list = shown.filter((p) => p.gen === g && p.path !== "S" && p.path !== "C").sort((a, b) => (a.path < b.path ? -1 : 1));
    if (list.length) body += `<div class="ls-grp">${genName(g)}</div>` + list.map(row).join("");
  }
  const mine = shown.filter((p) => p.path === "" || p.path === "S").sort((a, b) => (a.birth || 0) - (b.birth || 0));
  body += `<div class="ls-grp">${esc(me.name || "")}${withSib ? " and brothers &amp; sisters" : ""}</div>` + mine.map(row).join("");
  const kidsRows = shown.filter((p) => p.path === "C").sort((a, b) => (a.birth || 0) - (b.birth || 0));
  if (kidsRows.length) body += `<div class="ls-grp">Children</div>` + kidsRows.map(row).join("");
  const axis = ticks.map((y) => `<span style="left:${P(Date.UTC(y, 0, 1) / 1000).toFixed(2)}%">${y}</span>`).join("");
  const tools = `<div class="filters">${seg("up", { up: q.up || "all" }, [["1", "Parents"], ["2", "Grandparents"], ["3", "Great-grandparents"], ["all", "Everyone"]].filter(([v]) => v === "all" || +v <= Math.max(1, maxGen)), "all")}
    ${seg("with", q, [["", "Ancestors"], ["sibs", "+ Brothers &amp; sisters"], ["kids", "+ Children"], ["both", "+ Both"]], "")}</div>`;
  const anc = ls.people.filter((p) => p.gen >= 1);
  html += panel("Lifespans", tools + `<div class="ls-scroll"><div class="ls"><div></div><div class="ls-axis">${axis}</div>
      <div class="ls-body"><div class="ls-lines">${lines}</div>${body}</div></div></div>
      <div class="legend ls-legend"><span><i class="ls-key life"></i>Life</span><span><i class="ls-key car"></i>Racing career (point at it for the job)</span><span><i class="ls-key aw"></i>Season award</span>
      <span><i class="ls-key g1"></i>First Group 1</span><span><i class="ls-key win"></i>First win</span><span><i class="ls-key wed"></i>Married</span><span><i class="ls-key kid"></i>Child born</span><span><i class="ls-key now"></i>Game date</span></div>
      ${anc.length ? "" : `<p class="help">The save doesn't link ${esc(me.name)}'s parents. The game links parents and children born since your career began, so this fills in as generations pass.</p>`}`,
    "Each bar is a life; the darker part is their career · point at anything for details");
  // facts across the people shown
  const facts = [];
  const parentAges = shown.filter((p) => (p.children || []).length).map((p) => (p.children[0] - p.birth) / (365.2425 * 86400));
  if (parentAges.length) facts.push(["Average age at their first child", fNum(parentAges.reduce((a, b) => a + b, 0) / parentAges.length, 0)]);
  const fw = shown.filter((p) => p.first_win).map((p) => [p, (p.first_win - p.birth) / (365.2425 * 86400)]).sort((a, b) => a[1] - b[1])[0];
  if (fw) facts.push(["Youngest first win", `${esc(fw[0].name)}, ${Math.floor(fw[1])}`]);
  const car = shown.map((p) => { const s = (p.careers || []).filter((c) => isNum(c.start)); if (!s.length) return null;
    const a = Math.min(...s.map((c) => c.start)), b = Math.max(...s.map((c) => c.end || p.died || now)); return [p, (b - a) / (365.2425 * 86400)]; }).filter(Boolean).sort((a, b) => b[1] - a[1])[0];
  if (car) facts.push(["Longest career", `${esc(car[0].name)}, ${Math.round(car[1])} years`]);
  const meRow = ls.people.find((p) => p.id === id);
  const oldest = anc.filter((p) => meRow && (p.died || now) > meRow.birth).sort((a, b) => b.gen - a.gen || (a.birth || 0) - (b.birth || 0))[0];
  if (oldest && meRow) facts.push([`${esc(String(me.name).split(" ")[0])} and ${esc(relOf(oldest).toLowerCase())} ${esc(oldest.name)}`, `${Math.max(0, Math.floor(((oldest.died || now) - meRow.birth) / (365.2425 * 86400)))} years together`]);
  const roles = {};
  shown.forEach((p) => new Set((p.careers || []).map((c) => c.role).concat((p.owned || []).length ? ["Owner"] : [])).forEach((r) => (roles[r] = (roles[r] || 0) + 1)));
  const tw = shown.reduce((a, p) => a + (p.wins || 0), 0), tg = shown.reduce((a, p) => a + (p.g1 || 0), 0), ta = shown.reduce((a, p) => a + (p.award_list || p.awards || []).length, 0);
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("At a glance", facts.length ? `<div class="kv-list">${facts.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>` : '<div class="empty">Not enough recorded yet.</div>')}
    ${panel("Careers in the family", (Object.keys(roles).length ? `<div class="fchips">${Object.entries(roles).sort((a, b) => b[1] - a[1]).map(([r, n]) => `<span class="fchip">${n} ${esc(r.toLowerCase())}${n > 1 ? "s" : ""}</span>`).join("")}</div>` : '<div class="muted">No jobs recorded.</div>')
      + `<div class="kv-list" style="margin-top:12px"><div><span>Wins between them</span><b>${fNum(tw)}</b></div><div><span>Group 1 wins</span><b>${fNum(tg)}</b></div><div><span>Season awards won</span><b>${fNum(ta)}</b></div></div>`, "Everyone on the chart above")}</div>`;
  return html;
}

// ------------------------------------------------------------------ Dynasty tab: Overview · Tree · Chronicle
async function personDynastyPage(route) {
  const id = +route.parts[1], q = route.q || {};
  const [d, y] = await Promise.all([api("person/" + id), dynastyData(id)]);
  let html = personHead(d, "dynasty");
  const M = y.members || [], byId = {};
  M.forEach((r) => (byId[r.id] = r));
  const view = ["tree", "chronicle"].includes(q.view) ? q.view : "overview";
  const name = esc(y.surname || "This");
  const switcher = `<div class="dy-views">${viewSeg("view", { view }, [["overview", "Overview"], ["tree", "Family tree"], ["chronicle", "Chronicle"]], "overview")}</div>`;
  const ctx = { id, q, y, M, byId, name };
  return html + switcher + (view === "tree" ? dynastyTree(ctx) : view === "chronicle" ? dynastyChronicle(ctx) : dynastyOverview(ctx));
}
function dynastyOverview({ id, q, y, M, byId, name }) {
  const members = M.filter((r) => r.kind === "member"), wed = M.filter((r) => r.kind === "married"), divd = M.filter((r) => r.kind === "divorced");
  const sum = (list, k) => list.reduce((a, r) => a + (r[k] || 0), 0);
  const head = byId[y.head];
  const hof = members.flatMap((r) => (r.award_list || []).filter((a) => a.cat === "hall_of_fame").map((a) => a.year)).sort()[0];
  const founded = Math.min(...M.map((r) => r.birth).filter(isNum));
  let html = `<div class="dy-hero"><div class="dy-crest" aria-hidden="true">${esc(famInitials(y.surname))}</div>
    <div class="dy-hero-t"><div class="dy-kick">${y.generations} generation${y.generations === 1 ? "" : "s"}${isNum(founded) ? ` · since ${yearOf(founded)}` : ""}</div>
      <h2>The ${name} dynasty</h2>
      <div class="dy-sub">${y.founders.length ? `Founded by ${y.founders.map((x) => (byId[x] ? L.person(x, byId[x].name) : "")).join(" &amp; ")} · ` : ""}${fNum(y.total)} ${name}${y.total === 1 ? "" : "s"}, ${fNum(y.living)} alive${wed.length ? ` · ${fNum(wed.length)} married in` : ""}
        ${y.unlinked_same_name ? ` · <a href="#/people?q=${encodeURIComponent(y.surname)}">${fNum(y.unlinked_same_name)} other ${name}${y.unlinked_same_name === 1 ? "" : "s"}</a> aren't linked to this family in the save` : ""}</div>
      <div class="dy-badges">${head ? `<span class="dy-badge gold">${famIc("crown")} Head of the family: ${L.person(head.id, head.name)}</span>` : ""}
        ${(y.family_stables || []).filter((s) => !s.gone).length ? `<span class="dy-badge">${famIc("barn")} ${fNum((y.family_stables || []).filter((s) => !s.gone).length)} family stable${(y.family_stables || []).filter((s) => !s.gone).length === 1 ? "" : "s"}</span>` : ""}
        ${hof ? `<span class="dy-badge">${famIc("trophy")} Hall of Fame ${hof}</span>` : ""}</div></div></div>`;
  const inJ = sum(wed.concat(divd), "j_wins");
  html += tiles([
    ["Jockey wins", fNum(sum(members, "j_wins")), inJ ? `+ ${fNum(inJ)} by those who married in` : ""],
    ["Trainer wins", fNum(sum(members, "t_wins"))],
    ["Manager wins", fNum(sum(members, "m_wins")), "shared with co-managers"],
    ["Group 1 wins", fNum(sum(members, "g1"))],
    ["Season awards", fNum(sum(members, "awards"))],
    ["Prize money", fMoneyShort(sum(members, "prize"))],
    ["Stables owned", fNum((y.family_stables || []).filter((s) => !s.gone).length), (y.family_stables || []).some((s) => s.gone) ? `+ ${fNum((y.family_stables || []).filter((s) => s.gone).length)} closed` : ""],
  ]);
  // the most decorated members, and the family's stables
  const score = (r) => (r.awards || 0) * 1000 + (r.g1 || 0) * 50 + (r.wins || 0);
  const pride = members.filter((r) => score(r) > 0).sort((a, b) => score(b) - score(a)).slice(0, 4);
  const pc = (r, sub) => `<div class="fpc">${famAv(r)}<div class="fpc-t"><div class="fpc-n">${L.person(r.id, r.name)}${r.id === id ? ' <span class="badge">This person</span>' : ""}</div><div class="fpc-s">${sub}</div><div class="fchips">${famChips(r, 5)}</div></div></div>`;
  const prideHtml = pride.length ? pride.map((r) => pc(r, `Generation ${r.gen || "?"}${famRole(r) ? " · " + esc(famRole(r)) : ""}${r.died ? ` · died ${yearOf(r.died)}` : ""}`)).join("") : `<div class="empty">No wins or awards in the family yet.</div>`;
  const fs = (y.family_stables || []).slice().sort((a, b) => (a.gone ? 1 : 0) - (b.gone ? 1 : 0) || (b.wins || 0) - (a.wins || 0));
  const famIds = new Set(fs.map((s) => s.id));
  const elsewhere = {};
  M.filter((r) => r.stable_id && !r.died && !famIds.has(r.stable_id)).forEach((r) => (elsewhere[r.stable_id] = elsewhere[r.stable_id] || { name: r.stable, who: [] }).who.push(r));
  const stHtml = (fs.length ? fs.map((s) => `<div class="fpc${s.gone ? " gone" : ""}"><span class="fpc-ic">${famIc("barn")}</span><div class="fpc-t"><div class="fpc-n">${L.stable(s.id, s.name)}${s.gone ? ' <span class="badge dead">Closed</span>' : ""}</div>
      <div class="fpc-s">${s.founded ? `Founded ${yearOf(s.founded)}` : "Founded —"}${byId[s.owner] ? ` · owner ${L.person(s.owner, byId[s.owner].name)}` : ""}${(s.family_staff || []).length ? ` · ${(s.family_staff || []).length} of the family work${(s.family_staff || []).length === 1 ? "s" : ""} here` : ""}</div>
      <div class="fchips"><span class="fchip">${fNum(s.wins)} wins</span>${s.g1 ? `<span class="fchip gold">${fNum(s.g1)} × G1</span>` : ""}<span class="fchip">${fNum(s.horses)} horses</span></div></div></div>`).join("") : '<div class="empty">Nobody in the family owns a stable.</div>')
    + Object.entries(elsewhere).sort((a, b) => b[1].who.length - a[1].who.length).slice(0, 4).map(([sid, e]) => `<div class="fpc other"><span class="fpc-ic">${famIc("barn")}</span><div class="fpc-t"><div class="fpc-n">${L.stable(+sid, e.name)}</div>
      <div class="fpc-s">Not family-owned · ${e.who.map((r) => `${L.person(r.id, r.name)}${r.job ? ` (${esc(r.job.toLowerCase())})` : ""}`).join(", ")}</div></div></div>`).join("");
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Pride of the family", `<div class="fpc-list">${prideHtml}</div>`, "Most decorated members")}${panel("Family stables", `<div class="fpc-list">${stHtml}</div>`)}</div>`;
  // generations
  const gens = [...new Set(M.map((r) => r.gen).filter(Boolean))].sort((a, b) => a - b);
  const pp = (r) => `<a class="dy-pp${r.kind !== "member" ? " in" : ""}${r.died ? " gone" : ""}${r.id === id ? " me" : ""}" href="#/person/${r.id}/dynasty">${famAv(r, "xs")}${esc(r.kind === "member" && (r.surname || "").toLowerCase() === (y.surname || "").toLowerCase() ? String(r.name).replace(/^(?:†\s*|\([A-Z]{1,3}\)\s*)+/, "").split(" ")[0] : r.name)}${r.kind === "divorced" ? " · div." : ""}</a>`;
  html += `<div style="margin-top:16px">${panel("Generations", gens.map((g) => { const list = M.filter((r) => r.gen === g).sort((a, b) => (a.kind === "member" ? 0 : 1) - (b.kind === "member" ? 0 : 1) || (a.birth || 0) - (b.birth || 0));
    const mm = list.filter((r) => r.kind === "member").length;
    return `<div class="dy-gen"><div><b>Generation ${g}</b><div class="small muted">${g === 1 ? "Founders" : `${fNum(mm)} ${name}${mm === 1 ? "" : "s"}`}</div></div><div class="dy-pps">${list.map(pp).join("")}</div></div>`; }).join(""), "Dashed = married into the family · click a name for their dynasty view")}</div>`;
  // everyone in a table
  const kind = q.who || "member";
  const dst = q.status || (q.alive === "1" ? "alive" : "all");
  const list = M.filter((r) => kind === "all" || r.kind === kind).filter((r) => dst === "all" || (dst === "alive" ? !r.died : !!r.died));
  html += `<div style="margin-top:16px">${panel("Members", `<div class="filters">${viewSeg("who", q, [["member", `${name}s (${members.length})`], ["married", `Married in (${wed.length})`]].concat(divd.length ? [["divorced", `Divorced (${divd.length})`]] : []).concat([["all", "Everyone"]]), "member")}
      ${statusSeg("person", { status: q.status || (q.alive === "1" ? "alive" : "") }, "all")}</div>` + table([
    { h: "Gen", cls: "num", f: (r) => (r.gen ? r.gen : "—") },
    { h: "Name", cls: "nowrap", f: (r) => `${pLink(r)} ${treeLink(r.id)}${r.kind === "divorced" ? ' <span class="badge">Divorced</span>' : r.kind === "married" ? ' <span class="badge">Married in</span>' : ""}${r.id === y.head ? ` <span class="badge gold-b">${famIc("crown")} Head</span>` : ""}` },
    { h: "Born", cls: "num", f: (r) => yr(r.birth) }, { h: "Age", cls: "num nowrap", f: (r) => ageCell(r.birth, r.died) },
    { h: "Job now", f: (r) => (r.job ? esc(r.job) : '<span class="muted">—</span>') },
    { h: "Stable", f: (r) => (r.stable_id ? L.stable(r.stable_id, r.stable) : '<span class="muted">—</span>') },
    { h: "Owns", f: (r) => (r.stables || []).map((s) => L.stable(s.id, s.name)).join(", ") || '<span class="muted">—</span>' },
    { h: "Jockey wins", cls: "num", f: (r) => fNum(r.j_wins) }, { h: "Trainer wins", cls: "num", f: (r) => fNum(r.t_wins) },
    { h: '<span data-tip="Every race their stable won while they were a manager there, shared with any co-manager">Manager wins</span>', cls: "num", f: (r) => fNum(r.m_wins) },
    { h: "G1", cls: "num", f: (r) => fNum(r.g1) }, { h: "Awards", cls: "num", f: (r) => (r.awards ? `<span data-tip="${esc(famAwards(r.award_list).join(" · "))}">${fNum(r.awards)}</span>` : "0") },
    { h: "Prize money", cls: "num", f: (r) => fMoneyShort(r.prize) },
    { h: "Married to", f: (r) => (r.spouses || []).map((x) => `${L.person(x.id, x.name)}${x.divorced ? ` <span class="muted small">(divorced ${yr(x.divorced)})</span>` : ""}`).join(", ") || '<span class="muted">—</span>' },
  ], list, { empty: "Nobody here." }))}</div>`;
  return html;
}
// the drawn tree: from the founders down, partners beside each member, children below; highlight by job or awards
function dynastyTree({ id, q, y, M, byId, name }) {
  const hl = q.hl || "", showWed = q.wed !== "0", layout = q.layout === "outline" ? "outline" : "drawn";
  const isHi = (r) => (hl === "jockey" ? /jockey/i.test(famRole(r)) || r.j_wins > 0 : hl === "trainer" ? /trainer/i.test(famRole(r)) || r.t_wins > 0
    : hl === "award" ? (r.awards || 0) > 0 || (r.g1 || 0) > 0 : hl === "working" ? !!r.job : false);
  const short = (r) => (r.kind === "member" && (r.surname || "").toLowerCase() === (y.surname || "").toLowerCase() ? String(r.name).replace(/^(?:†\s*|\([A-Z]{1,3}\)\s*)+/, "").split(" ")[0] : r.name);
  const card = (r, extra = "") => {
    const cls = [r.kind !== "member" ? "in" : "", r.died ? "gone" : "", r.id === id ? "me" : "", hl ? (isHi(r) ? "hi" : "dim") : "", extra].join(" ");
    const sub = r.died ? `${yr(r.birth)}–${yr(r.died)}` : `${yr(r.birth)}${famRole(r) ? " · " + esc(famRole(r)) : ""}`;
    const chips = [r.wins ? `<span class="fchip" data-tip="${esc(famWinsTip(r))}">${fNum(r.wins)} wins</span>` : "", r.g1 ? `<span class="fchip gold">${fNum(r.g1)} G1</span>` : "", r.awards ? `<span class="fchip gold" data-tip="${esc(famAwards(r.award_list).join(" · "))}">${famIc("trophy")} ${fNum(r.awards)}</span>` : ""].join("");
    return `<div class="dt-card ${cls}">${famAv(r, "sm")}<a class="dt-n" href="#/person/${r.id}/dynasty?view=tree" title="${esc(r.name)}: open their dynasty view">${esc(short(r))}</a><div class="dt-y">${sub}</div>${chips ? `<div class="dt-chips">${chips}</div>` : ""}${r.id === y.head ? `<span class="dt-head" data-tip="Head of the family">${famIc("crown")}</span>` : ""}</div>`;
  };
  const seen = new Set();
  const node = (x) => {
    const r = byId[x];
    if (!r || seen.has(x)) return "";
    seen.add(x);
    const sps = showWed ? (r.spouses || []).map((s) => byId[s.id] ? { ...byId[s.id], _div: s.divorced, _end: s.ended } : null).filter(Boolean).filter((s) => !seen.has(s.id) || s.kind !== "member") : [];
    sps.forEach((s) => { if (s.kind !== "member") seen.add(s.id); });
    const couple = card(r) + sps.map((s) => `<span class="dt-lk${s._div ? " div" : ""}" ${s._div ? `data-tip="Divorced ${yr(s._div)}"` : ""}>${famIc("heart")}</span>${card(s)}`).join("");
    const kids = (r.children || []).concat(sps.flatMap((s) => s.children || [])).filter((k, i, a) => a.indexOf(k) === i).map((k) => byId[k])
      .filter((k) => k && k.kind === "member" && !seen.has(k.id)).sort((a, b) => (a.birth || 0) - (b.birth || 0));
    const kidHtml = kids.map((k) => node(k.id)).filter(Boolean);
    return `<li><div class="dt-cp">${couple}</div>${kidHtml.length ? `<ul>${kidHtml.map((h) => h).join("")}</ul>` : ""}</li>`;
  };
  let treeHtml;
  if (layout === "drawn") {
    const roots = y.founders.filter((x) => byId[x]);
    const parts = roots.map((x) => node(x)).filter(Boolean);
    treeHtml = `<div class="dt-wrap" id="dt-wrap"><div class="dt-size" id="dt-size"><div class="dt-inner" id="dt-inner">${parts.map((p) => `<div class="dt"><ul>${p}</ul></div>`).join("")}</div></div></div>`;
  } else {
    const line = (r) => `${pLink(r)} <span class="muted small">${yrs(r)}${r.job ? " · " + esc(r.job) : ""}</span>${(r.spouses || []).length ? ` <span class="dyn-sp">♥ ${r.spouses.map((x) => x.divorced ? `<span class="dyn-div">${L.person(x.id, x.name)} <span class="small">(divorced ${yr(x.divorced)})</span></span>` : L.person(x.id, x.name)).join(", ")}</span>` : ""}`;
    const s2 = new Set();
    const branch = (x, depth) => {
      const r = byId[x];
      if (!r || s2.has(x)) return "";
      s2.add(x);
      const kids = (r.children || []).map((k) => byId[k]).filter((k) => k && k.kind === "member").sort((a, b) => (a.birth || 0) - (b.birth || 0));
      return kids.length ? `<li><details ${depth < 3 ? "open" : ""}><summary><span class="dyn-g">G${r.gen || "?"}</span>${line(r)}</summary><ul>${kids.map((k) => branch(k.id, depth + 1)).join("")}</ul></details></li>`
        : `<li class="leaf"><span class="dyn-g">G${r.gen || "?"}</span>${line(r)}</li>`;
    };
    treeHtml = `<div class="fam-tools"><button class="btn sm" data-fam-all="1">Open all</button> <button class="btn sm" data-fam-all="0">Close all</button></div>
      <ul class="dyn-tree fam-outline">${y.founders.map((x) => branch(x, 0)).join("")}</ul>`;
  }
  const tools = `<div class="filters">${viewSeg("layout", q, [["", "Drawn"], ["outline", "Outline"]], "")}
    <span class="small muted">Highlight</span>${seg("hl", q, [["", "Nobody"], ["jockey", "Jockeys"], ["trainer", "Trainers"], ["award", "Award &amp; G1 winners"], ["working", "Working now"]], "")}
    ${layout === "drawn" ? seg("wed", q, [["", "Married in"], ["0", "Hide them"]], "") : ""}
    ${layout === "drawn" ? `<span class="grow"></span><button class="btn sm" data-dt-zoom="-1" aria-label="Zoom out">−</button><button class="btn sm" data-dt-zoom="0">Fit</button><button class="btn sm" data-dt-zoom="1" aria-label="Zoom in">+</button>` : ""}</div>`;
  let html = panel(`The ${name} family tree`, tools + treeHtml + (layout === "drawn" ? `<div class="legend"><span><i class="dt-key hi"></i>Highlighted</span><span><i class="dt-key in"></i>Married in</span>
      <span>${famIc("heart")} married · on a dashed line, divorced</span><span><i class="dt-key gone"></i>Died</span><span>${famIc("crown")} head of the family</span><span>Click a name to see the tree from them · drag to move around</span></div>` : ""),
    "Founders at the top, each generation below");
  // branches: each of the founders' children and everyone descended from them
  const fam0 = y.founders.map((x) => byId[x]).filter(Boolean);
  const kids0 = [...new Set(fam0.flatMap((r) => r.children || []))].map((k) => byId[k]).filter((k) => k && k.kind === "member").sort((a, b) => (a.birth || 0) - (b.birth || 0));
  const below = (x, acc = new Set()) => { (byId[x] && byId[x].children || []).forEach((k) => { if (byId[k] && byId[k].kind === "member" && !acc.has(k)) { acc.add(k); below(k, acc); } }); return acc; };
  if (kids0.length) {
    const br = kids0.map((k) => {
      const ds = [...below(k.id)].map((x) => byId[x]), all = [k].concat(ds);
      const w = all.reduce((a, r) => a + (r.wins || 0), 0), g = all.reduce((a, r) => a + (r.g1 || 0), 0), aw = all.reduce((a, r) => a + (r.awards || 0), 0);
      const alive = all.filter((r) => !r.died).length;
      return `<div class="fpc${k.died ? " gone" : ""}"><div class="fpc-t"><div class="fpc-n">${L.person(k.id, String(k.name).replace(/^(?:†\s*|\([A-Z]{1,3}\)\s*)+/, "").split(" ")[0] + "'s line")} <span class="fchip">${ds.length ? `${fNum(ds.length)} descendant${ds.length === 1 ? "" : "s"}` : "No children"}</span></div>
        <div class="fpc-s">${[famRole(k) ? esc(famRole(k)) : "", k.died ? `died ${yearOf(k.died)}` : "", `${fNum(alive)} of ${fNum(all.length)} alive`].filter(Boolean).join(" · ")}</div>
        <div class="fchips">${w ? `<span class="fchip">${fNum(w)} wins</span>` : ""}${g ? `<span class="fchip gold">${fNum(g)} × G1</span>` : ""}${aw ? `<span class="fchip gold">${famIc("trophy")} ${fNum(aw)}</span>` : ""}</div></div></div>`;
    }).join("");
    html += `<div style="margin-top:16px">${panel("Branches", `<div class="fpc-grid">${br}</div>`, "Each of the founders' children and everyone descended from them")}</div>`;
  }
  return html;
}
// the family's story: births, marriages, deaths, stables, first wins, Group 1s and awards, decade by decade
function dynastyChronicle({ id, q, y, M, byId, name }) {
  const show = q.show || "", order = q.order || "";
  const fam = ["born", "died", "married", "divorced"], race = ["first_win", "first_g1", "award", "stable"];
  const ev = (y.events || []).filter((e) => !show || (show === "family" ? fam : race).includes(e.kind))
    .filter((e) => e.kind !== "stable" || !byId[e.who] || !byId[e.who].birth || e.date >= byId[e.who].birth);
  if (order === "old") ev.reverse();
  const P = (x) => (byId[x] ? L.person(x, byId[x].name) : "someone");
  const K = { born: ["cake", "born"], died: ["cross", "died"], married: ["rings", "wed"], divorced: ["rings", "div"], first_win: ["flag", "win"], first_g1: ["star", "g1"], award: ["trophy", "aw"], stable: ["barn", "st"] };
  const text = (e) => {
    const r = byId[e.who] || {};
    switch (e.kind) {
      case "born": return `${P(e.who)} is born`;
      case "died": return `${P(e.who)} dies${isNum(r.birth) ? `, aged ${famAge(r.birth, e.date)}` : ""}`;
      case "married": return `${P(e.who)} marries ${P(e.with)}`;
      case "divorced": return `${P(e.who)} and ${P(e.with)} divorce`;
      case "first_win": return `${P(e.who)}'s first winner${isNum(r.birth) ? `, aged ${famAge(r.birth, e.date)}` : ""}`;
      case "first_g1": return `${P(e.who)}'s first Group 1: ${e.race && e.race.horse_id ? L.horse(e.race.horse_id, e.race.horse) : "a win"}${e.race && e.race.race ? ` in the ${e.race.race_id ? L.race(e.race.race_id, e.race.race) : esc(e.race.race)}` : ""}`;
      case "award": return `${P(e.who)}: <b>${esc(e.label)}</b>`;
      case "stable": return `${P(e.who)} founds ${L.stable(e.stable_id, e.stable)}`;
    }
    return "";
  };
  let tl = "", dec = null;
  for (const e of ev) {
    const yy = yearOf(e.date), dd = Math.floor(yy / 10) * 10;
    if (dd !== dec) { dec = dd; tl += `<div class="cr-dec">${dd}s</div>`; }
    const [ic, cls] = K[e.kind] || ["star", ""];
    tl += `<div class="cr-ev"><div class="cr-yr" data-tip="${esc(fDate(e.date))}">${yy}</div><div class="cr-dot ${cls}">${famIc(ic)}</div><div class="cr-tx">${text(e)}</div></div>`;
  }
  const tools = `<div class="filters">${viewSeg("show", q, [["", "Everything"], ["family", "Family"], ["racing", "Racing"]], "")}${seg("order", q, [["", "Newest first"], ["old", "Oldest first"]], "")}</div>
    <div class="legend cr-legend"><span>${famIc("cake")} Born</span><span>${famIc("rings")} Married</span><span>${famIc("cross")} Died</span><span>${famIc("flag")} First win</span><span>${famIc("star")} First Group 1</span><span>${famIc("trophy")} Award</span><span>${famIc("barn")} Stable</span></div>`;
  // the side column: living members per year, wins per decade, milestones
  const now = y.game_date || (STATUS && STATUS.meta && STATUS.meta.game_date) || Date.now() / 1000;
  const mem = M.filter((r) => r.kind === "member" && isNum(r.birth));
  const ya = mem.length ? yearOf(Math.min(...mem.map((r) => r.birth))) : null, yb = yearOf(now);
  const pts = [];
  if (ya !== null) for (let yy = ya; yy <= yb; yy++) {
    const t0 = Date.UTC(yy, 0, 1) / 1000, t1 = Date.UTC(yy, 11, 31) / 1000;
    pts.push([Date.UTC(yy, 6, 2) / 1000, mem.filter((r) => r.birth <= t1 && (!r.died || r.died >= t0)).length]);
  }
  const chart = pts.length >= 2 ? lineChart([{ name: `Living ${name}s`, color: "#3e6e9e", points: pts }], { years: true, yInt: true, ranges: false, smooth: false, width: 420, height: 230, yFmt: (v) => fNum(v) }) : '<div class="empty">Not enough history yet.</div>';
  const dec2 = {};
  Object.entries(y.wins_by_year || {}).forEach(([yy, n]) => { const k = Math.floor(+yy / 10) * 10; dec2[k] = (dec2[k] || 0) + n; });
  const dmax = Math.max(1, ...Object.values(dec2));
  const wd = Object.keys(dec2).length ? `<div class="cr-bars">${Object.entries(dec2).sort((a, b) => a[0] - b[0]).map(([k, n]) => `<div class="cr-bar"><span>${k}s</span><div class="t"><i style="width:${((100 * n) / dmax).toFixed(1)}%"></i></div><b>${fNum(n)}</b></div>`).join("")}</div>` : '<div class="empty">No wins yet.</div>';
  const firstOf = (list, f) => list.filter(f).sort((a, b) => a.date - b.date)[0];
  const allEv = y.events || [];
  const g1 = firstOf(allEv, (e) => e.kind === "first_g1"), aw = firstOf(allEv, (e) => e.kind === "award");
  const best = Object.entries(y.wins_by_year || {}).sort((a, b) => b[1] - a[1])[0];
  const maxG = Math.max(0, ...mem.map((r) => r.gen || 0));
  const nextGen = mem.filter((r) => r.gen === maxG && r.first_win).sort((a, b) => a.first_win - b.first_win)[0];
  const ms = [g1 && ["First Group 1", `${yearOf(g1.date)} · ${P(g1.who)}`], aw && ["First season award", `${yearOf(aw.date)} · ${P(aw.who)}`],
    best && ["Best year", `${best[0]} · ${fNum(best[1])} wins`], nextGen && maxG > 1 && [`First winner in G${maxG}`, `${yearOf(nextGen.first_win)} · ${P(nextGen.id)}`]].filter(Boolean);
  return `<div class="cr-layout"><div class="cr-main">${panel("Family chronicle", tools + (tl ? `<div class="cr-rail">${tl}</div>` : '<div class="empty">Nothing to show.</div>'),
      "Births, marriages, deaths, stables and the big wins")}</div>
    <div class="cr-side">${panel(`Living ${name}s`, chart, "Each year")}${panel("Wins by decade", wd, "Jockey and trainer, every family member")}
      ${panel("Milestones", ms.length ? `<div class="kv-list">${ms.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>` : '<div class="empty">None yet.</div>')}</div></div>`;
}
// zoom and drag for the drawn dynasty tree
function dtInit() {
  const wrap = $("#dt-wrap"), inner = $("#dt-inner"), size = $("#dt-size");
  if (!wrap || !inner) return;
  let z = 1;
  try { z = +sessionStorage.getItem("hrm.dtZoom") || 1; } catch (e) { /* default */ }
  const setZ = (v) => {
    z = Math.max(0.3, Math.min(1.6, v));
    inner.style.transform = `scale(${z})`;
    size.style.width = inner.offsetWidth * z + "px"; size.style.height = inner.offsetHeight * z + "px";
    try { sessionStorage.setItem("hrm.dtZoom", z); } catch (e) { /* this view */ }
  };
  setZ(z);
  const me = $(".dt-card.me", inner);
  if (me) wrap.scrollLeft = Math.max(0, (me.offsetLeft + me.offsetWidth / 2) * z - wrap.clientWidth / 2);
  wrap.closest(".panel").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dt-zoom]");
    if (!b) return;
    const v = +b.dataset.dtZoom;
    setZ(v === 0 ? Math.min(1, (wrap.clientWidth - 8) / inner.offsetWidth) : z * (v > 0 ? 1.2 : 1 / 1.2));
  });
  let drag = null;
  if (!PAGE_AC) PAGE_AC = new AbortController();
  const sig = { signal: PAGE_AC.signal };
  wrap.addEventListener("pointerdown", (e) => { if (e.target.closest("a, button")) return; drag = { x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: wrap.scrollTop }; wrap.classList.add("dragging"); });
  window.addEventListener("pointermove", (e) => { if (!drag) return; wrap.scrollLeft = drag.l - (e.clientX - drag.x); wrap.scrollTop = drag.t - (e.clientY - drag.y); }, sig);
  window.addEventListener("pointerup", () => { drag = null; wrap.classList.remove("dragging"); }, sig);
}

// ------------------------------------------------------------------ horse / person awards tab
// Every season award and Group/Listed race win of a horse, or of a person (their own awards, and the race wins they rode,
// trained, managed or looked after).
async function entityAwardsPage(kind, route) {
  const id = route.parts[1], q = route.q || {};
  const [d, aw] = await Promise.all([api(kind + "/" + id), api(`awards_of/${kind}/${id}`)]);
  let html = kind === "horse" ? horseHead(d, "awards") : personHead(d, "awards");
  const all = aw.awards || [];
  const name = kind === "horse" ? d.horse.horse_name : d.person.person_full_name;
  if (!all.length) return html + `<div class="empty">${esc(name)} hasn't won or placed in any awards yet. <a href="#/awards">See all awards</a></div>`;
  const GR = { g1_race: "G1", g2_race: "G2", g3_race: "G3", listed_race: "listed" };
  const result = (a) => (a.kind === "race" ? "won" : a.cat === "hall_of_fame_nominee" ? "nominee" : a.cat === "worst_overall" ? "worst" : (a.rank || 1) === 1 ? "won" : "placed");
  // a person's own awards, the horse and concept awards of horses they worked with, and Group/Listed race wins
  const grp = (a) => (a.kind === "race" ? "race" : a.horse_award ? "horse" : "season");
  const season = all.filter((a) => grp(a) === "season"), horseAw = all.filter((a) => grp(a) === "horse"), races = all.filter((a) => a.kind === "race");
  const grades = Object.keys(GR).map((c) => [c, races.filter((a) => a.cat === c).length]).filter(([, n]) => n)
    .map(([c, n]) => `${n}× ${GR[c] === "listed" ? "Listed" : GR[c]}`).join(" · ");
  const hasRole = (a, r) => (a.role || "").split(" & ").includes(r);
  const roles = ["Owner", "Manager", "Head trainer", "Trainer", "Jockey", "Caretaker"].filter((r) => all.some((a) => hasRole(a, r)));
  const wonN = (l) => l.filter((a) => result(a) === "won").length;
  const tl = kind === "person" ? [
    ["Own awards", fNum(season.length), season.length ? `${fNum(wonN(season))} won · given to ${esc(name.split(" ")[0])}` : "None yet"],
    ["Horse, stable & concept awards", fNum(horseAw.length), horseAw.length ? `${fNum(wonN(horseAw))} won · horses and stables they worked with` : "None yet"],
    ["Group & Listed wins", fNum(races.length), grades || "None yet"],
  ] : [
    ["Season awards", fNum(season.length), season.length ? `${fNum(wonN(season))} won` : "None yet"],
    ["Group & Listed wins", fNum(races.length), grades || "None yet"],
  ];
  if (kind === "person") roles.forEach((r) => { const l = all.filter((a) => a.kind !== "season" || a.horse_award).filter((a) => hasRole(a, r)); const st = l.filter((a) => a.stable_award).length, ho = l.filter((a) => a.horse_award && !a.stable_award).length, rw = l.filter((a) => a.kind === "race").length;
    tl.push([`As ${r.toLowerCase()}`, fNum(l.length), [ho ? `${fNum(ho)} horse award${ho === 1 ? "" : "s"}` : "", st ? `${fNum(st)} stable award${st === 1 ? "" : "s"}` : "", rw ? `${fNum(rw)} race win${rw === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")]); });
  html += tiles(tl);
  const years = [...new Set(all.map((a) => a.year).filter(Boolean))].sort((a, b) => b - a);
  const type = q.type || "all", res = q.result || "all", yr = q.year || "", term = (q.q || "").toLowerCase(), role = kind === "person" ? q.role || "" : "";
  const typeOpts = kind === "person"
    ? [["all", `Everything (${all.length})`], ["season", `Own awards (${season.length})`], ["horse", `Horse & stable awards (${horseAw.length})`], ["race", `Race wins (${races.length})`]]

    : [["all", `Everything (${all.length})`], ["season", `Season awards (${season.length})`], ["race", `Race wins (${races.length})`]];
  const rows = all.filter((a) => (type === "all" || grp(a) === type || hasRole(a, type)) && (!role || role.split("|").some((r) => hasRole(a, r))) && (res === "all" || result(a) === "won") && (!yr || String(a.year) === String(yr))
    && (!term || `${a.label || ""} ${a.description || ""} ${a.horse || ""} ${a.stable || ""} ${a.jockey || ""}`.toLowerCase().includes(term)));
  const badge = (a) => ({ won: `<span class="badge good">${a.kind === "race" ? "Won" : a.cat === "hall_of_fame" ? "Inducted" : "Winner"}</span>`,
    placed: `<span class="badge">Runner-up · ${ord(a.rank)}</span>`, nominee: `<span class="badge">Nominated</span>`, worst: `<span class="badge dead">Worst of the year</span>` }[result(a)]);
  const cols = [
    { h: "Year", cls: "nowrap", f: (a) => (a.year ? `<b>${a.year}</b>` : "—") },
    { h: "Award", f: (a) => (a.kind === "race" ? `${grade(GR[a.cat])} <span class="small muted">race win</span>` : esc(a.label)) },
    { h: "Result", cls: "nowrap", f: badge },
    { h: "Details", f: (a) => (a.kind === "race" && a.race_id ? L.race(a.race_id, a.description, "Race") : a.description ? esc(a.description) : '<span class="muted">—</span>') },
  ];
  if (kind === "person") cols.splice(2, 0, { h: "Role", f: (a) => (a.role ? esc(a.role) : '<span class="muted">Own award</span>') }, { h: "Horse", f: (a) => (a.stable_award ? `<span class="muted small">Stable:</span> ${L.stable(a.stable_id, a.stable)}` : (a.kind === "race" || a.horse_award) && a.horse_id ? L.horse(a.horse_id, a.horse) : '<span class="muted">—</span>') });
  else cols.splice(2, 0, { h: "Jockey", f: (a) => (a.jockey_id ? L.person(a.jockey_id, a.jockey) : '<span class="muted">—</span>') });
  cols.push({ h: "Stable", f: (a) => (a.stable_id ? L.stable(a.stable_id, a.stable) : '<span class="muted">—</span>') });
  html += `<section class="panel"><div class="filters">
    ${viewSeg("type", q, typeOpts, "all")}${searchBox(q, kind === "person" ? "Search awards, horses or stables" : "Search awards, jockeys or stables")}
    ${seg("result", q, [["won", "Wins only"], ["all", "Wins and places"]], "all")}
    ${kind === "person" && roles.length ? select("role", q, [["", "Any role"]].concat(roles.map((r) => [r, `As ${r.toLowerCase()} (${all.filter((a) => hasRole(a, r)).length})`]),
      role.includes("|") || (roles.includes("Trainer") && roles.includes("Head trainer")) ? [["Trainer|Head trainer", `As trainer or head trainer (${all.filter((a) => hasRole(a, "Trainer") || hasRole(a, "Head trainer")).length})`]] : []), "Only awards and race wins in this role") : ""}
    ${select("year", q, yearOptions(years), "Only this year's awards")}</div>
    ${table(cols, rows, { rowClass: (a) => (result(a) === "won" ? "win" : ""), empty: "No awards match these filters." })}
    <div class="help">The stable is the one ${kind === "horse" ? "the horse raced for" : "they worked for"} at the time.${kind === "person" ? " Horse awards and race wins are those of horses they rode, trained, managed or looked after; stable awards (Stable of the Year, the Thravang Award, Breeder of the Year) go to the stable's managers and its owner. A manager shares in every one won while they managed the stable (the game names only one manager on each)." : ""} <a href="#/awards">All season awards</a></div></section>`;
  return html;
}

// ------------------------------------------------------------------ stable awards tab
// Every award tied to the stable: awards to the stable itself, awards won by its horses while they were in this stable
// (season awards and Group/Listed race wins) and awards won by its employees while they worked here.
async function stableAwardsPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, aw] = await Promise.all([api("stable/" + id), api("stable_awards/" + id)]);
  let html = stableHead(d, "awards");
  const all = aw.awards || [];
  if (!all.length) {
    return html + `<div class="empty">${esc(d.stable.stable_name)}, its horses and its employees haven't won or placed in any awards yet.
      <div class="help" style="margin-top:6px">Stable, horse, race-win and employee awards appear here once they have been given out. <a href="#/awards">See all awards</a></div></div>`;
  }
  // what the filter calls each row: the stable itself, a horse's season award, a horse's Group/Listed race win, or an employee
  const group = (a) => (a.etype === "stable" ? "stable" : a.etype === "person" ? "staff" : a.kind === "race" ? "race" : "horse");
  // a race win, a first place, or no place at all (a Hall of Fame induction) is a win; 2nd and 3rd are the runners-up the game lists
  // Worst Horse of the Year is an award nobody wants: shown as such, never counted as a win
  const result = (a) => (a.kind === "race" ? "won" : a.cat === "hall_of_fame_nominee" ? "nominee" : a.cat === "worst_overall" ? "worst" : (a.rank || 1) === 1 ? "won" : "placed");
  const count = (list) => list.length;
  const wins = (list) => list.filter((a) => result(a) === "won").length;
  const by = { stable: all.filter((a) => group(a) === "stable"), horse: all.filter((a) => group(a) === "horse"), race: all.filter((a) => group(a) === "race"), staff: all.filter((a) => group(a) === "staff") };
  const grades = ["g1_race", "g2_race", "g3_race", "listed_race"].map((c) => [c, by.race.filter((a) => a.cat === c).length]).filter(([, n]) => n)
    .map(([c, n]) => `${n}× ${{ g1_race: "G1", g2_race: "G2", g3_race: "G3", listed_race: "Listed" }[c]}`).join(" · ");
  html += tiles([
    ["Stable awards", fNum(count(by.stable)), count(by.stable) ? `${fNum(wins(by.stable))} won` : "None yet"],
    ["Horse awards", fNum(count(by.horse)), count(by.horse) ? `${fNum(wins(by.horse))} won · season awards` : "None yet"],
    ["Race wins", fNum(count(by.race)), grades || "No Group or Listed wins yet"],
    ["Employee awards", fNum(count(by.staff)), count(by.staff) ? `${fNum(wins(by.staff))} won` : "None yet"],
  ]);
  // filters: what kind, wins only or placings too, which year, and a text search
  const years = [...new Set(all.map((a) => a.year).filter(Boolean))].sort((a, b) => b - a);
  const type = q.type || "all", res = q.result || "all", yr = q.year || "", term = (q.q || "").toLowerCase();
  const rows = all.filter((a) => (type === "all" || group(a) === type) && (res === "all" || result(a) === "won") && (!yr || String(a.year) === String(yr))
    && (!term || `${a.who || d.stable.stable_name} ${a.label} ${a.description || ""}`.toLowerCase().includes(term)));
  const tabs = `<div class="filters">
    ${viewSeg("type", q, [["all", `Everything (${all.length})`], ["stable", `Stable (${by.stable.length})`], ["horse", `Horse awards (${by.horse.length})`], ["race", `Race wins (${by.race.length})`], ["staff", `Employees (${by.staff.length})`]], "all")}
    ${searchBox(q, "Search awards or names")}
    ${seg("result", q, [["won", "Wins only"], ["all", "Wins and places"]], "all")}
    ${select("year", q, yearOptions(years), "Only this year's awards")}</div>`;
  const who = (a) => (a.etype === "horse" ? `${L.horse(a.eid, a.who)} <span class="small muted">horse</span>` : a.etype === "person" ? `${L.person(a.eid, a.who)} <span class="small muted">employee</span>`
    : `${esc(d.stable.stable_name)} <span class="small muted">stable</span>`);
  const badge = (a) => ({ won: `<span class="badge good">${a.kind === "race" ? "Won" : a.cat === "hall_of_fame" ? "Inducted" : "Winner"}</span>`,
    placed: `<span class="badge">Runner-up · ${ord(a.rank)}</span>`, nominee: `<span class="badge">Nominated</span>`,
    worst: `<span class="badge dead">Worst of the year</span>` }[result(a)]);
  const gradeOf = { g1_race: "G1", g2_race: "G2", g3_race: "G3", listed_race: "listed" };
  html += `<section class="panel">${tabs}${table([
    { h: "Year", cls: "nowrap", f: (a) => (a.year ? `<b>${a.year}</b>` : "—") },
    { h: "Who", f: who },
    { h: "Award", f: (a) => (a.kind === "race" ? `${grade(gradeOf[a.cat])} <span class="small muted">race win</span>` : esc(a.label)) },
    { h: "Result", cls: "nowrap", f: badge },
    { h: "Details", f: (a) => (a.kind === "race" ? (a.race_id ? L.race(a.race_id, a.description, "Race") : esc(a.description || "—")) : a.description ? esc(a.description) : '<span class="muted">—</span>') },
  ], rows, { rowClass: (a) => (result(a) === "won" ? "win" : ""), empty: "No awards match these filters." })}
    <div class="help">Horses and employees are counted for the time they were at this stable: a horse that wins here and is later sold keeps the award with this stable. <a href="#/awards">All season awards</a></div></section>`;
  return html;
}

// ------------------------------------------------------------------ stable horse finances tab
const HM_STATUS = { current: ["In the stable", "good"], sold: ["Sold", ""], died: ["Died", "dead"], left: ["Left", ""] };
function hmBreakdown(book, total, color) {
  const rows = Object.entries(book).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<div class="muted small">Nothing recorded.</div>';
  return `<table class="hm-mini">${rows.map(([k, v]) => { const pc = total ? (100 * v) / total : 0;
    return `<tr><td>${esc(k)}</td><td class="num">${finAmt(v)}</td><td class="hm-bar"><span class="sbar"><i style="width:${Math.max(0, Math.min(100, pc)).toFixed(1)}%;background:${color}"></i></span></td><td class="num muted">${fNum(pc, pc < 10 ? 1 : 0)}%</td></tr>`; }).join("")}</table>`;
}
async function stableHorseMoneyPage(route) {
  const id = route.parts[1], q = route.q || {}, grpOn = q.group === "1";
  const [d, hm] = await Promise.all([api("stable/" + id), api("stable_horse_money/" + id + (grpOn ? "?group=1" : ""))]);
  let html = stableHead(d, "horse-money") + groupSwitch(d, q, "Horse finances");
  const G = !!hm.group;
  const hs = hm.horses || [];
  if (!hs.length) return html + `<div class="empty">This stable hasn't had any horses the save can show money for.</div>`;
  const cur = hs.filter((h) => h.status === "current");
  const sum = (list, k) => list.reduce((a, h) => a + (h[k] || 0), 0);
  const inc = sum(hs, "income"), exp = sum(hs, "expenses"), best = hs.slice().sort((a, b) => b.net - a.net)[0], worst = hs.slice().sort((a, b) => a.net - b.net)[0];
  html += tiles([
    ["Horses", fNum(hs.length), `${fNum(cur.length)} in the stable now · ${fNum(hs.length - cur.length)} in the past`],
    ["Earned by its horses", finAmt(inc), `Current horses ${fMoneyShort(sum(cur, "income"))}`],
    ["Spent on its horses", finAmt(exp), `Current horses ${fMoneyShort(sum(cur, "expenses"))}`],
    ["Net", `<span class="${inc - exp >= 0 ? "up" : "down"}">${fMoneyShort(inc - exp)}</span>`, exp ? `${fNum(((inc - exp) / exp) * 100, 0)}% return on costs` : ""],
    ["Most profitable", best ? L.horse(best.id, best.name) : "—", best ? `Net ${fMoneyShort(best.net)}` : ""],
    ["Costliest", worst && worst.net < 0 ? L.horse(worst.id, worst.name) : "—", worst && worst.net < 0 ? `Net ${fMoneyShort(worst.net)}` : "No horse lost money"],
  ]);
  // what the money is made of, for all horses together
  html += `<div class="grid cols-2">${panel("Income from horses", hmBreakdown(hm.totals.inc, inc, "#1f5240"), "All horses, now and past")}
    ${panel("Spending on horses", hmBreakdown(hm.totals.exp, exp, "#c0504d"), "All horses, now and past")}</div>`;
  // month and year only: start dates are sometimes only known to the year (the game's yearly cost records)
  const my = (ts) => { const d = new Date(ts * 1000); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const span = (h) => `${h.from ? my(h.from) : "—"} – ${h.status === "current" ? "now" : h.to ? my(h.to) : "—"}`;
  const status = (h) => { const [t, c] = HM_STATUS[h.status] || [h.status, ""];
    return `<span class="badge ${c}">${t}</span>${h.now_stable ? ` <span class="muted small">now ${L.stable(h.now_stable_id, h.now_stable)}</span>` : ""}${h.bred ? ' <span class="muted small" data-tip="Born at this stable">bred here</span>' : ""}`; };
  const rowsHtml = hs.map((h, i) => {
    const roi = h.expenses ? (100 * h.net) / h.expenses : null;
    const search = `${h.name} ${(HM_STATUS[h.status] || [""])[0]} ${h.now_stable || ""} ${(h.with || []).map((w) => w.name).join(" ")}`.toLowerCase();
    return `<tr class="hm-row" data-hm-status="${h.status === "current" ? "current" : "past"}" data-hm-search="${esc(search)}">
      <td><button class="fin-tg" data-hm="${i}" title="Show this horse's money in detail">▸</button> ${L.horse(h.id, h.name)}${G && h.with ? `<div class="muted small hm-with">${h.with.map((w) => esc(w.name)).join(" · ")}</div>` : ""}</td>
      <td>${status(h)}</td><td class="nowrap small" data-sv="${h.from || ""}">${span(h)}</td>
      <td class="num">${fNum(h.starts)}</td><td class="num">${fNum(h.wins)}</td>
      <td class="num" data-hmc="inc" data-sv="${h.income}" data-csv="${h.income}">${h.income ? finAmt(h.income) : '<span class="muted">—</span>'}</td>
      <td class="num" data-hmc="exp" data-sv="${h.expenses}" data-csv="${h.expenses}">${h.expenses ? finAmt(h.expenses) : '<span class="muted">—</span>'}</td>
      <td class="num" data-sv="${h.net}" data-csv="${h.net}">${finAmt(h.net, h.net >= 0 ? "pos" : "neg")}</td>
      <td class="num" data-sv="${roi === null ? "" : roi}" data-csv="${roi === null ? "" : fNum(roi, 0) + "%"}">${roi === null ? '<span class="muted">—</span>' : `<span class="${roi >= 0 ? "up" : "down"}">${roi >= 0 ? "+" : ""}${fNum(roi, 0)}%</span>`}</td></tr>
      <tr class="hm-more" data-hm-row="${i}" hidden><td colspan="9"><div class="hm-detail">
        <div><h4>Income</h4>${hmBreakdown(h.inc, h.income, "#1f5240")}</div>
        <div><h4>Expenses</h4>${hmBreakdown(h.exp, h.expenses, "#c0504d")}</div>
        <div><h4>Year by year</h4>${h.years.length ? `<table class="hm-mini"><tr><th></th><th class="num">In</th><th class="num">Out</th><th class="num">Net</th></tr>${h.years.slice().reverse().map((y) =>
          `<tr><td><b>${y.year}</b></td><td class="num">${finAmt(y.inc)}</td><td class="num">${finAmt(y.exp)}</td><td class="num">${finAmt(y.inc - y.exp, y.inc - y.exp >= 0 ? "pos" : "neg")}</td></tr>`).join("")}</table>` : '<div class="muted small">No dated figures.</div>'}</div>
      </div></td></tr>`;
  }).join("");
  html += `<div style="margin-top:16px">${panel("Every horse", `<div class="fd-tools">
      <input type="search" class="hm-filter fd-filter" placeholder="Search horses" aria-label="Search horses">
      <div class="seg"><button data-hm-show="current">In the stable ${fNum(cur.length)}</button><button data-hm-show="past">Past ${fNum(hs.length - cur.length)}</button><button class="on" data-hm-show="all">All ${fNum(hs.length)}</button></div><span class="grow"></span>
      <span class="muted small">▸ for each horse's breakdown · click a heading to sort</span></div>
    <div class="fd-none empty" hidden>No horses match.</div>
    <div class="tbl-wrap"><table class="data hm-table"><thead><tr><th>Horse</th><th>Status</th><th>With the stable</th><th class="num">Starts</th><th class="num">Wins</th>
      <th class="num">Income</th><th class="num">Expenses</th><th class="num">Net</th><th class="num" data-tip="Net as a share of what was spent on the horse">Return</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot><tr><td colspan="5">All horses shown</td><td class="num hm-t-inc">${finAmt(inc)}</td><td class="num hm-t-exp">${finAmt(exp)}</td><td class="num hm-t-net">${finAmt(inc - exp, inc - exp >= 0 ? "pos" : "neg")}</td><td></td></tr></tfoot></table></div>`,
    G ? "Only money while the horse was with the group's stables, added up (moves between them left out)" : "Only money while the horse was with this stable")}</div>`;
  html += `<p class="muted small hm-note">Where the figures come from: prize money from race results; sales and purchases from auctions; stud and breeding fees from the breeding records;
    feed, care, training and staff costs from the game's per-horse cost records (yearly up to 2017, monthly after); travel from the travel log (plus an older lifetime total for horses still here);
    and payments whose note names the horse (sponsorships, win shares, vet treatment, jockey fees). Stable-wide costs that aren't tied to one horse — facilities, wages, subscriptions — aren't included.</p>`;
  return html;
}
function hmApply(panel) {
  const show = (panel.querySelector("[data-hm-show].on") || {}).dataset?.hmShow || "all", q = (panel.querySelector(".hm-filter").value || "").trim().toLowerCase();
  let n = 0, inc = 0, exp = 0;
  panel.querySelectorAll("tr.hm-row").forEach((tr) => {
    const ok = (show === "all" || tr.dataset.hmStatus === show) && (!q || tr.dataset.hmSearch.includes(q));
    tr.hidden = !ok;
    const more = tr.nextElementSibling;
    if (!ok && more) { more.hidden = true; const b = tr.querySelector(".fin-tg"); if (b) b.textContent = "▸"; }
    if (ok) { n++; inc += +(tr.querySelector("td[data-hmc=inc]") || {}).dataset?.sv || 0; exp += +(tr.querySelector("td[data-hmc=exp]") || {}).dataset?.sv || 0; }
  });
  panel.querySelector(".fd-none").hidden = n > 0;
  panel.querySelector(".hm-t-inc").innerHTML = finAmt(inc);
  panel.querySelector(".hm-t-exp").innerHTML = finAmt(exp);
  panel.querySelector(".hm-t-net").innerHTML = finAmt(inc - exp, inc - exp >= 0 ? "pos" : "neg");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-hm]");
  if (b) { const row = document.querySelector(`[data-hm-row="${b.dataset.hm}"]`); if (row) { row.hidden = !row.hidden; b.textContent = row.hidden ? "▸" : "▾"; } return; }
  const s = e.target.closest("[data-hm-show]");
  if (s) { const p = s.closest(".panel"); p.querySelectorAll("[data-hm-show]").forEach((x) => x.classList.toggle("on", x === s)); hmApply(p); }
});
const hmApplyDebounced = debounce(hmApply, 100);
document.addEventListener("input", (e) => { const f = e.target.closest(".hm-filter"); if (f) hmApplyDebounced(f.closest(".panel")); });

// ------------------------------------------------------------------ people
let LANGS = null;
async function peoplePage(route) {
  const [langsRes, data] = await Promise.all([
    LANGS ? Promise.resolve(null) : api("people?meta=1&lang=__none__").catch(() => ({})),
    api("people?" + new URLSearchParams(withSize(route.q))),
  ]);
  if (!LANGS) LANGS = (langsRes && langsRes.languages) || [];
  return listPage({
    title: "People", noun: "people", endpoint: "people", defaultSort: "fame", ascDefault: ["name"], data,
    filters: (q) => searchBox(q, "Search people") + statusSeg("person", q, "alive") +
      select("role", q, [["", "Any role"], ["Jockey", "Jockeys"], ["Trainer", "Trainers"], ["Head trainer", "Head trainers"], ["Manager", "Managers"], ["Assistant manager", "Assistant managers"], ["Scout", "Scouts"], ["Stablehand", "Stablehands"]]) +
      (LANGS && LANGS.length ? select("lang", q, [["", "Any language"]].concat(LANGS.map((l) => [l, "Speaks " + l]))) : ""),
    cols: [
      { h: "Name", sort: "name", f: (r) => `${L.person(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}${r.id === (STATUS.player || {}).id ? ' <span class="badge good">You</span>' : ""}` },
      { h: "Role", f: (r) => esc(r.role || "—") },
      { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable_name) },
      { h: "Age", cls: "num", sort: "age", f: (r) => fNum(age(r.birth, r.died)) },
      { h: "Rides", cls: "num", f: (r) => fNum(r.jockey_starts) },
      { h: "Wins", cls: "num", sort: "jockey_wins", f: (r) => fNum(r.jockey_wins) },
      { h: "Jockey prize money", cls: "num", sort: "jockey_winnings", f: (r) => fMoneyShort(r.jockey_winnings) },
      { h: "Reputation", cls: "num", sort: "reputation", f: (r) => fNum(r.reputation, 1) },
      { h: "Fame", cls: "num", sort: "fame", f: (r) => fNum(r.fame, 0) },
      { h: "Languages", f: (r) => ((r.languages || []).length ? esc(r.languages.join(", ")) : '<span class="muted">—</span>') },
    ],
  }, route);
}

// ------------------------------------------------------------------ People → Overview
// Part 1: one section each for jockeys, trainers and managers, all drawn by roleSection().
// Part 2: the latest awards and news as small compact panels (compactPanel()), collapsed by default.
const PO_SECTIONS = {
  jockeys: { title: "Jockeys", noun: "jockeys", races: "Rides" },
  trainers: { title: "Trainers", noun: "trainers", races: "Runners" },
  managers: { title: "Managers", noun: "managers", races: "Runners", note: "A stable's race counts for every manager it had on the day, so co-managers share the same wins. (The game itself writes only one manager on each race.)" },
};

// one people section; the three sections only differ in their wording (PO_SECTIONS)
function roleSection(meta, sec, ctx) {
  const people = sec.people || [];
  const z = (v) => (v ? fNum(v) : '<span class="muted">0</span>');
  const first = sec.everyone ? (sec.page - 1) * 25 : 0;
  const rows = people.map((r, i) => Object.assign({ _n: first + i + 1 }, r));
  const table_ = people.length ? table([
    { h: "#", cls: "num muted", f: (r) => r._n },
    { h: "Name", cls: "nowrap", f: (r) => `${L.person(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}${r.is_player ? ' <span class="badge good">You</span>' : ""}
      <div class="muted small">${r.died ? "Died " + yr(r.died) : r.job ? esc(r.job) : "Not working now"}${r.birth ? ` · ${fNum(age(r.birth, r.died))}yo` : ""}</div>` },
    { h: "Stable", f: (r) => (r.stable_id ? L.stable(r.stable_id, r.stable) : '<span class="muted">—</span>') },
    { h: meta.races, cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => `${fNum(r.wins)} <span class="muted small">${r.starts ? pct(r.wins, r.starts) : ""}</span>` },
    { h: "Prize money", cls: "num", f: (r) => fMoneyShort(r.prize) },
    { h: "Group", cls: "num po-g", f: (r) => (r.group ? `<b>${fNum(r.group)}</b> <span class="muted small">${[["G1", r.G1], ["G2", r.G2], ["G3", r.G3]].filter(([, n]) => n).map(([g, n]) => `${n}×${g}`).join(" ")}</span>` : z(0)) },
    { h: "Listed", cls: "num po-l", f: (r) => z(r.listed) },
    { h: "Group + Listed", cls: "num", f: (r) => (r.total_gl ? `<b>${fNum(r.total_gl)}</b>` : z(0)) },
    { h: "Latest race", f: (r) => (r.last_race ? `${L.race(r.last_race.race_id, r.last_race.race)}
        <div class="muted small">${fDate(r.last_race.date)}${r.last_race.rank ? " · " + ord(r.last_race.rank) : ""}</div>` : '<span class="muted">No races yet</span>') },
  ], rows) : `<div class="empty">No ${meta.noun} ${ctx.who === "now" ? "working now " : ""}had races ${ctx.year ? "in " + ctx.year : "on record"}.</div>`;
  const when = ctx.year ? `in ${ctx.year}` : "of all time";
  const scope = ctx.who === "now" ? "working now" : "everyone";
  const more = sec.everyone
    ? `All ${fNum(sec.total)} ${meta.noun} (${scope}), by wins ${when} · <a href="#" data-po-all="">Top 8 only</a>`
    : `Top ${fNum(people.length)} ${scope === "everyone" ? "" : "working now "}by wins ${when}${sec.total > people.length ? ` · <a href="#" data-po-all="${sec.key}">Show all ${fNum(sec.total)}</a>` : ""}`;
  const pg = sec.everyone && sec.pages > 1 ? `<div class="pager"><span>${fNum(first + 1)}–${fNum(first + people.length)} of ${fNum(sec.total)}</span><span class="grow"></span>
    <button class="btn" data-page="1" ${sec.page <= 1 ? "disabled" : ""}>First</button><button class="btn" data-page="${sec.page - 1}" ${sec.page <= 1 ? "disabled" : ""}>Previous</button>
    <span>Page ${fNum(sec.page)} of ${fNum(sec.pages)}</span>
    <button class="btn" data-page="${sec.page + 1}" ${sec.page >= sec.pages ? "disabled" : ""}>Next</button><button class="btn" data-page="${sec.pages}" ${sec.page >= sec.pages ? "disabled" : ""}>Last</button></div>` : "";
  return panel(meta.title, table_ + pg + (meta.note && people.length ? `<p class="help">${meta.note}</p>` : ""), more, `po-sec${sec.everyone ? " po-all" : ""}`);
}

// compact panel: the first few items, collapsed by default. Expanding shows the rest of what was loaded;
// a fuller view can be added later by registering it in COMPACT_FULL (it then gets an "Open" link in the header).
const COMPACT_FULL = { /* awards: "#/...", news: "#/..." */ };
function compactPanel({ key, title, items, row, empty, shown = 4 }) {
  const list = items || [];
  const body = list.length ? `<ul class="cp-list">${list.map((it, i) => `<li class="${i >= shown ? "cp-more" : ""}">${row(it)}</li>`).join("")}</ul>` : `<div class="empty">${empty}</div>`;
  const more = list.length > shown ? `<button class="cp-toggle" data-cp="${key}" aria-expanded="false">Show ${fNum(list.length - shown)} more ▾</button>` : "";
  const full = COMPACT_FULL[key] ? `<a class="small" href="${COMPACT_FULL[key]}">Open</a>` : "";
  return `<section class="panel cp collapsed" data-cp-panel="${key}"><div class="panel-head"><h2>${title}</h2><span class="note">${full}</span></div>${body}${more}</section>`;
}
// Show all / Top 8 only on a People overview section
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-po-all]");
  if (!a) return;
  e.preventDefault();
  const q = Object.assign({}, parseHash().q, { all: a.dataset.poAll });
  delete q.page;
  if (!q.all) delete q.all;
  location.hash = "#/people-overview" + (Object.keys(q).length ? "?" + new URLSearchParams(q) : "");
  if (a.dataset.poAll) setTimeout(() => { const s = document.querySelector(".po-all"); if (s) s.scrollIntoView({ block: "start" }); }, 600);
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-cp]");
  if (!b) return;
  const p = b.closest(".cp"), open = p.classList.toggle("collapsed") === false;
  b.setAttribute("aria-expanded", open);
  b.textContent = open ? "Show fewer ▴" : `Show ${fNum(p.querySelectorAll(".cp-more").length)} more ▾`;
});

async function peopleOverviewPage(route) {
  const q = (route && route.q) || {};
  const d = await api("people_overview?" + new URLSearchParams(Object.fromEntries(Object.entries({ year: q.year, who: q.who, all: q.all, page: q.page }).filter(([, v]) => v))));
  const ctx = { year: d.year, who: d.who };
  let html = `<div class="page-head"><div><div class="crumb">People</div><h1>People overview</h1>
    <div class="sub">Jockeys, trainers and managers ${d.year ? "in " + d.year : "of all time"}: their races and their Group and Listed wins.</div></div>
    <div><a class="btn" href="#/people">All people</a></div></div>
    <div class="filters">${seg("who", q, [["", "Working now"], ["all", "All (incl. retired)"]], "")}
      ${select("year", q, yearOptions(d.years), "Show one year's races")}</div>`;
  const secs = (d.sections || []).map((sec) => roleSection(PO_SECTIONS[sec.key], sec, ctx)).join("");
  const awards = compactPanel({ key: "awards", title: "Latest awards", items: d.awards, empty: "No awards to people yet.",
    row: (a) => `<div class="cp-d">${a.date ? fDate(a.date) : a.year || ""}</div><div><b>${esc(a.label || "")}</b>${a.rank > 1 ? ` <span class="muted small">${ord(a.rank)}</span>` : ""}
      <div class="small">${a.pid ? L.person(a.pid, a.person) : esc(a.person || "")}</div></div>` });
  const news = compactPanel({ key: "news", title: "Latest news", items: d.news, empty: "No news about people yet.",
    row: (n) => `<div class="cp-d">${fDate(n.date)}</div><div class="small">${esc(n.text || n.type)}</div>` });
  html += `<div class="po-layout"><div class="po-main">${secs || '<div class="empty">This save has no staff or race results to show.</div>'}</div>
    <aside class="po-side">${awards}${news}</aside></div>`;
  return html;
}

// People → Jockeys: each person's jockey, trainer and stable numbers side by side
const CAREER_VIEWS = [["jockeys", "Jockeys"], ["trainers", "Trainers"], ["managers", "Stable managers"], ["all", "Everyone"]];
async function careersPage(route) {
  const q = route.q, view = CAREER_VIEWS.some(([v]) => v === q.view) ? q.view : "jockeys";
  const dflt = { jockeys: "jockey_wins", trainers: "trainer_wins", managers: "mgmt_winnings", all: "jockey_wins" }[view];
  const me = (STATUS.meta || {}).player_id;
  const strike = (w, n) => (n ? pct(w, n) : "—");
  const z = (v, f) => (v ? f(v) : '<span class="muted">—</span>');
  const html = await listPage({
    title: "Jockeys, trainers & stables", noun: "people", endpoint: "careers", defaultSort: dflt, ascDefault: ["name"], wide: true,
    intro: "Everyone's riding, training and stable-management record side by side. Trainer numbers include head trainer races. Stable numbers are for the stable where they work now (their main job). Click a heading to sort.",
    filters: (qq) => viewSeg("view", qq, CAREER_VIEWS, "jockeys") + searchBox(qq, "Search people") + statusSeg("person", qq, "alive") +
      select("job", qq, [["", "Any job now"], ["Jockey", "Jockey now"], ["Trainer", "Trainer now"], ["Head trainer", "Head trainer now"], ["Manager", "Manager now"], ["Assistant manager", "Assistant manager now"]]),
    tableOpts: { tcls: "careers", groups: [["", 3], ["Jockey", 4, "g-j"], ["Trainer", 4, "g-t"], ["Stable", 5, "g-s"]] },
    rowClass: (r) => (r.id === me ? "me" : ""),
    cols: [
      { h: "Name", sort: "name", f: (r) => `${L.person(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}${r.id === me ? ' <span class="badge good">You</span>' : ""}` },
      { h: "Age", cls: "num", sort: "age", f: (r) => fNum(age(r.birth, r.died)) },
      { h: "Job now", f: (r) => (r.jobs && r.jobs.length ? [...new Set(r.jobs.map((j) => j.role))].map(esc).join(", ") : '<span class="muted">—</span>') },
      { h: "Rides", cls: "num g-j", sort: "jockey_starts", f: (r) => z(r.j_starts, fNum) },
      { h: "Wins", cls: "num g-j", sort: "jockey_wins", f: (r) => z(r.j_wins, fNum) },
      { h: "Strike", cls: "num g-j", sort: "jockey_strike", f: (r) => strike(r.j_wins, r.j_starts) },
      { h: "Prize money", cls: "num g-j", sort: "jockey_winnings", f: (r) => z(r.j_prize, fMoneyShort) },
      { h: "Starts", cls: "num g-t", sort: "trainer_starts", f: (r) => z(r.t_starts, fNum) },
      { h: "Wins", cls: "num g-t", sort: "trainer_wins", f: (r) => z(r.t_wins, fNum) },
      { h: "Strike", cls: "num g-t", sort: "trainer_strike", f: (r) => strike(r.t_wins, r.t_starts) },
      { h: "Prize money", cls: "num g-t", sort: "trainer_winnings", f: (r) => z(r.t_prize, fMoneyShort) },
      { h: "Name", cls: "g-s", f: (r) => (r.stable_id ? L.stable(r.stable_id, r.stable) : '<span class="muted">—</span>') },
      { h: "Wins", cls: "num g-s", f: (r) => (r.stable_id ? `${fNum(r.s_wins)} <span class="muted small">/ ${fNum(r.s_starts)}</span>` : "") },
      { h: "Prize money", cls: "num g-s", f: (r) => (r.stable_id ? fMoneyShort(r.s_prize) : "") },
      { h: "Managed", cls: "num g-s", f: (r) => (r.managed_ever ? `${fNum(r.managed_ever)} stable${r.managed_ever === 1 ? "" : "s"}` : '<span class="muted">—</span>') },
      { h: '<span data-tip="The game\'s own career figure for prize money while managing">As manager</span>', cls: "num g-s", sort: "mgmt_winnings", f: (r) => z(r.m_prize, fMoneyShort) },
    ],
  }, route);
  return html;
}

// a person's page heading and its tabs (Overview · Awards)
function personHead(d, on) {
  const p = d.person, id = p.person_person_id;
  const dead = isNum(p.person_deceased_date);
  const current = (d.jobs || []).filter((j) => !j.end);
  return `<div class="page-head"><div><div class="crumb"><a href="#/people">People</a></div>
    <h1>${esc(p.person_full_name)} ${dead ? '<span class="badge dead">Deceased</span>' : ""}${removedBadge(d)}${p.person_is_player === "true" ? ' <span class="badge good">You</span>' : ""}</h1>
    <div class="sub">${fNum(age(p.person_birth_date, p.person_deceased_date))} years old · ${esc(p.person_sex || "")}${d.city ? ` · ${esc(d.city.city)}, ${esc(d.city.country)}` : ""}
    ${current.length ? " · " + current.map((j) => `${esc(j.role)} at ${L.stable(j.stable_id, j.stable)}`).join(", ") : ""}
    ${d.owns && d.owns.length ? " · Owns " + d.owns.map((s) => L.stable(s.id, s.name)).join(", ") : ""}</div>
    ${(d.languages || []).length ? `<div class="sub langs">Speaks ${langChips(d.languages)}</div>` : ""}${(d.traits || []).length ? `<div class="hp-traits">${chips(d.traits)}</div>` : ""}${removedNote(d)}</div></div>
    <div class="subtabs"><a href="#/person/${id}" class="${on === "overview" ? "on" : ""}">Overview</a><a href="#/person/${id}/finances" class="${on === "finances" ? "on" : ""}">Finances</a><a href="#/person/${id}/awards" class="${on === "awards" ? "on" : ""}">Awards</a>
      <a href="#/person/${id}/family" class="${on === "family" ? "on" : ""}">Family tree</a><a href="#/person/${id}/tree" class="${on === "tree" ? "on" : ""}">Tree chart</a><a href="#/person/${id}/lifespans" class="${on === "lifespans" ? "on" : ""}">Lifespans</a><a href="#/person/${id}/dynasty" class="${on === "dynasty" ? "on" : ""}">${esc(p.person_last_name || "Family")} dynasty</a>${p.person_jockey_starts > 0 || on === "season" ? `<a href="#/person/${id}/season" class="${on === "season" ? "on" : ""}">Jockey season</a>` : ""}<a href="#/compare?kind=person&a=${id}" class="st-cmp">Compare…</a></div>`;
}
// ------------------------------------------------------------------ a person's Overview tab
// Part 1: one section per role (jockey, trainer, manager), all drawn by roleRecordSection().
// Part 2: their latest awards and news as compact panels (compactPanel(), shared with People → Overview).
const ROLE_META = {
  jockey: { title: "As a jockey", role: "Jockey", noun: "jockey", races: "rides", none: "No rides recorded." },
  trainer: { title: "As a trainer", role: "Trainer|Head trainer", noun: "trainer or head trainer", races: "runners trained", none: "No runners trained." },
  manager: { title: "As a manager", role: "Manager", noun: "manager", races: "runners for stables they managed", none: "No runners while managing a stable.",
    note: "Every race their stable ran while they were a manager there, shared with any co-manager. (The game itself writes only one manager on each race.)" },
};
const ROLE_SHOW = 6;     // races shown before "Show all"
function roleRecordSection(key, rec, person) {
  const m = ROLE_META[key];
  const jobs = (rec.jobs_now || []).map((j) => `${esc(j.role)} at ${L.stable(j.stable_id, j.stable)}${j.since ? ` <span class="muted small">since ${yr(j.since)}</span>` : ""}`).join(" · ");
  const note = [jobs || `<span class="muted">Not working as a ${m.noun} now</span>`, rec.ranking > 0 ? `Ranked ${fNum(rec.ranking)}` : ""].filter(Boolean).join(" · ");
  if (!rec.starts && !(rec.jobs_now || []).length) {
    return `<section class="panel rr rr-empty"><div class="panel-head"><h2>${m.title}</h2><span class="note">${note}</span></div>
      <div class="empty">${m.none}</div></section>`;
  }
  const stat = (lbl, val, sub) => `<div class="rr-stat"><span class="lbl">${lbl}</span><b>${val}</b>${sub ? `<span class="sub">${sub}</span>` : ""}</div>`;
  // 16.8.1: the Group and Listed races won in this role are listed on the Awards tab, filtered to them
  const bigHref = `#/person/${person.person_person_id}/awards?type=race&role=${encodeURIComponent(m.role)}`;
  const split = [["G1", rec.G1], ["G2", rec.G2], ["G3", rec.G3]].filter(([, n]) => n).map(([g, n]) => `${n}×${g}`).join(" ");
  const stats = `<div class="rr-stats">${stat("Races", fNum(rec.starts), m.races)}${stat("Wins", fNum(rec.wins), rec.starts ? pct(rec.wins, rec.starts) + " strike rate" : "")}
    ${stat("Placed (top 3)", fNum(rec.places), rec.starts ? pct(rec.places, rec.starts) : "")}${stat("Prize money", fMoneyShort(rec.prize), "from these races")}
    ${stat("Group wins", fNum(rec.group), split)}${stat("Listed wins", fNum(rec.listed))}${stat("Group + Listed", rec.group + rec.listed ? `<a href="${bigHref}">${fNum(rec.group + rec.listed)}</a>` : "0", rec.group + rec.listed ? `<a href="${bigHref}">See them on the Awards tab</a>` : "")}</div>${m.note ? `<p class="help">${m.note}</p>` : ""}`;
  const races = rec.races || [];
  const racesHtml = races.length ? expandable(table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
    { h: "Race", f: (r) => `${L.race(r.race_id, r.race, '<span class="muted">Historic race</span>')} ${grade(r.type)}` },
    { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
    key === "manager" ? { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) } : { h: "Course", f: (r) => L.course(r.course_id, r.course) },
    { h: "Pos", cls: "num", f: (r) => (r.rank ? ord(r.rank) : "—") }, { h: "Prize", cls: "num", f: (r) => fMoneyShort(r.prize) },
  ], races.map((r, i) => Object.assign({ _i: i }, r)), { rowClass: (r) => `${r.rank === 1 ? "win" : ""} ${r._i >= ROLE_SHOW ? "more-row" : ""}` }), races.length, ROLE_SHOW)
    : `<div class="empty">${m.none}</div>`;
  return `<section class="panel rr"><div class="panel-head"><h2>${m.title}</h2><span class="note">${note}</span></div>${stats}
    <h3 class="rr-h">Latest races <span class="muted small">${fNum(rec.starts)} in all${rec.group + rec.listed ? ` · <a href="${bigHref}">Group &amp; Listed wins ${m.title.toLowerCase()} (${fNum(rec.group + rec.listed)})</a>` : ""}</span></h3>${racesHtml}</section>`;
}
async function personPage(id) {
  const d = await api("person/" + id);
  const p = d.person, R = d.roles || {};
  let html = personHead(d, "overview");
  // Group and Listed races won in any role (a race counts once even if they rode and trained the winner)
  const allBig = new Map();
  Object.values(R).forEach((r) => (r.big_wins || []).forEach((w) => allBig.set(w.race_id, w)));
  const bigs = [...allBig.values()];
  const now = (d.jobs || []).filter((j) => !j.end);
  html += tiles([
    ["Job now", now.length ? esc([...new Set(now.map((j) => j.role))].join(", ")) : "—", now.length ? now.map((j) => esc(j.stable || "")).join(", ") : "Not working at a stable"],
    ["Group wins", fNum(bigs.filter((w) => w.type !== "listed").length), "in any role"], ["Listed wins", fNum(bigs.filter((w) => w.type === "listed").length), "in any role"],
    ["Awards", fNum((d.awards || []).length)], ["Reputation", fNum(p.person_reputation, 1)], ["Fame", fNum(p.person_fame_calculated, 0)],
  ]);
  const skill = (l, k) => ({ label: l, cur: p["person_" + k + "_skill"], max: p["person_max_" + k + "_skill"] });
  const skills = bars([skill("Jockey", "jockey"), skill("Trainer", "trainer"), skill("Head trainer", "head_trainer"), skill("Manager", "manager"),
    skill("Asst. manager", "assistant_manager"), skill("Scout", "scout"), skill("Stablehand", "stablehand")]) +
    `<div class="legend"><span><i style="background:var(--green-2)"></i>Current</span><span><i style="background:#e2dccb"></i>Potential</span></div>`;
  const persona = bars([["Intelligence", "intelligence"], ["Temperament", "temperament"], ["Sociability", "sociability"], ["Negotiation", "negotiation"],
    ["Leadership", "leadership"], ["Karma", "karma"]].map(([l, k]) => ({ label: l, cur: p["person_" + k] })));
  const rel = d.relations || {};
  const family = kv([
    ["Spouse", rel.person_spouse_id ? L.person(rel.person_spouse_id.id, rel.person_spouse_id.name) : "—"],
    ["Partner", rel.person_partner_id ? L.person(rel.person_partner_id.id, rel.person_partner_id.name) : "—"],
    ["Parents", (d.parents || []).length ? d.parents.map((x) => L.person(x.id, x.name)).join(", ") : "—"],
    ["Children", (d.children || []).length ? d.children.map((x) => L.person(x.id, x.name)).join(", ") : "—"],
  ]);
  html += `<div class="grid cols-3">${panel("Skills", skills)}${panel("Personality", persona)}${panel("Family", family)}</div>`;
  // the two parts: roles (wide) and awards & news (narrow)
  const roles = ["jockey", "trainer", "manager"].map((k) => roleRecordSection(k, R[k] || {}, p)).join("");
  const awards = compactPanel({ key: "awards", title: "Latest awards", items: d.awards, empty: "No awards yet.",
    row: (a) => `<div class="cp-d">${a.date ? fDate(a.date) : esc(a.year || "")}</div><div><b>${esc(a.label || (a.category || "").replace(/_/g, " "))}</b>${a.rank > 1 ? ` <span class="muted small">${ord(a.rank)}</span>` : ""}
      ${a.horse_id ? `<div class="small">${L.horse(a.horse_id, a.horse)} <span class="muted">· as ${esc((a.role || "").toLowerCase())}</span></div>` : ""}
      ${a.stable_award ? `<div class="small">${L.stable(a.stable_id, a.stable)} <span class="muted">· as ${esc((a.role || "").toLowerCase())}</span></div>` : ""}
      ${a.description && !a.horse_id && !a.stable_award ? `<div class="muted small">${esc(a.description)}</div>` : ""}</div>` });
  const news = compactPanel({ key: "news", title: "Latest news", items: d.events, empty: "No news yet.",
    row: (n) => `<div class="cp-d">${fDate(n.date)}</div><div class="small">${esc(n.text || n.type)}</div>` });
  html += `<div style="margin-top:16px">${roles}</div>`;      // 16.10: the roles take the full width; awards and news are at the bottom
  // stables they own (16.8.1): every stable they hold shares in, however few, or only those they own outright or hold a majority of
  // (with the stables those hold a majority of, and one click to the group's combined financials and horse finances)
  const sh = d.shares_held || [], og = d.owned_groups || [];
  const shareTbl = sh.length ? table([
    { h: "Stable", f: (r) => `${L.stable(r.id, r.name)}${r.closed ? ' <span class="badge dead">Closed</span>' : ""}` },
    { h: "Stake", cls: "num", f: (r) => (r.total ? fNum((100 * r.shares) / r.total, (100 * r.shares) / r.total < 10 ? 2 : 1) + "%" : "—") },
    { h: "Shares", cls: "num", f: (r) => fNum(r.shares) },
    { h: "Since", cls: "nowrap", f: (r) => fDate(r.since) },
    { h: "Paid", cls: "num", f: (r) => (r.paid ? fMoney(r.paid) : '<span class="muted">—</span>') },
  ], sh, { noOwn: true }) : '<div class="empty">They don\'t hold shares in any stable.</div>';
  const groupsHtml = og.length ? og.map((g) => {
    const many = g.stables.length > 1, k = g.key, qs = many ? "?group=1" : "";
    return `<div class="og">
      <div class="og-h"><b>${g.full ? "Owned outright" : `Majority owner of ${esc(g.stables[0].name)}`}</b>${many ? ` <span class="muted small">· ${fNum(g.stables.length)} stables, with the stables they hold a majority of</span>` : ""}
        <span class="og-btns"><a class="btn sm" href="#/stable/${k}/financials${qs}">${many ? "Group financials" : "Financials"}</a> <a class="btn sm" href="#/stable/${k}/horse-money${qs}">${many ? "Group horse finances" : "Horse finances"}</a></span></div>
      <ul class="grp-list small">${g.stables.map((s) => `<li class="${s.parent_id ? "sub" : ""}">${L.stable(s.id, s.name)} <span class="muted">${fNum(s.pct, s.pct % 1 ? 1 : 0)}% ${s.holder_kind === "person" ? "owned by" : "held by"} ${esc(s.holder || "")}${s.closed ? " · closed" : ""}</span></li>`).join("")}</ul></div>`;
  }).join("") : '<div class="empty">They don\'t own or hold a majority of any stable.</div>';
  const nMaj = og.reduce((a, g) => a + g.stables.length, 0);
  // 16.8.2: what the stables they hold shares in hold in turn (and so on), with the person's own share worked through
  const via = d.shares_via || [];
  const effPct = (x) => (x >= 0.0995 ? fNum(100 * x, 1) : x >= 0.000995 ? fNum(100 * x, 2) : x > 0 ? "<0.01" : "0") + "%";
  const viaTbl = via.length ? table([
    { h: "Held by", f: (r) => `${r.depth > 1 ? `<span class="muted small">${"↳ ".repeat(r.depth - 1)}</span>` : ""}${L.stable(r.holder_id, r.holder)}` },
    { h: "Stable", f: (r) => `${L.stable(r.id, r.name)}${r.closed ? ' <span class="badge dead">Closed</span>' : ""}` },
    { h: "Its stake", cls: "num", f: (r) => effPct(r.stake) },
    { h: "Shares", cls: "num", f: (r) => fNum(r.shares) },
    { h: "Since", cls: "nowrap", f: (r) => fDate(r.since) },
    { h: "Works out to", cls: "num", f: (r) => `<span title="${esc(p.person_full_name)}'s share of this stable through their holdings">${effPct(r.eff)}</span>` },
  ], via, { noOwn: true }) + `<p class="help">“Works out to” is ${esc(p.person_name || (p.person_full_name || "").split(" ")[0])}'s share of the stable through these holdings: their stake in the holder times the holder's stake (and on down for stables held further along).</p>`
    : '<div class="empty">None of the stables they hold shares in hold shares in other stables.</div>';
  const ownPanel = panel("Stables they own", `<div class="seg po-own-seg" role="tablist"><button data-pown="all" class="on">All shares (${fNum(sh.length)})</button><button data-pown="via">Through their stables (${fNum(via.length)})</button><button data-pown="major">Owned &amp; majority (${fNum(nMaj)})</button></div>
    <div data-pown-v="all">${shareTbl}</div><div data-pown-v="via" hidden>${viaTbl}</div><div data-pown-v="major" hidden>${groupsHtml}</div>`, "Every stable they hold shares in, even a few");
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Jobs", table([
    { h: "Role", f: (r) => esc(r.role) }, { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) },
    { h: "From", cls: "nowrap", f: (r) => fDate(r.start) }, { h: "To", cls: "nowrap", f: (r) => (r.end ? fDate(r.end) : "Now") }, { h: "Salary", cls: "num", f: (r) => fMoney(r.salary) },
  ], d.jobs, { empty: "No jobs on record." }))}
    ${ownPanel}</div>`;
  html += personMorePanels(d);
  // 16.10: latest awards and news as small windows at the bottom of the page
  html += `<div class="mini-wins">${awards.replace('<span class="note"></span>', `<span class="note"><a class="small" href="#/person/${p.person_person_id}/awards">Every award and race win</a></span>`)}${news}</div>`;
  html += `<div style="margin-top:16px">${allFields(p)}</div>`;
  return html;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pown]");
  if (!b) return;
  const box = b.closest(".panel");
  box.querySelectorAll("[data-pown]").forEach((x) => x.classList.toggle("on", x === b));
  box.querySelectorAll("[data-pown-v]").forEach((x) => (x.hidden = x.dataset.pownV !== b.dataset.pown));
});
// ------------------------------------------------------------------ News: the Racing Gazette (16.10)
// a newspaper for a day, week or month of the game: race results, records, sales, deals, staff moves, health, births, awards, the leading sire
const NEWS_KICK = { HORSE_SALE: "Sale", AUCTION_WIN: "Auction", STABLE_DEAL: "Deal", HIRE_STAFF: "Hired", FIRE_STAFF: "Let go", STAFF_RESIGNATION: "Resigned",
  HORSE_DEATH: "Death", HORSE_INJURY: "Injury", HORSE_ILLNESS: "Illness", DISASTER: "Disaster", HORSE_BIRTH: "Foal", AWARD_RECEIVED: "Award", TRADE_OFFER_ACCEPTED: "Trade" };
// a story's words with the people, horses and stables it names turned into links
const NEWS_BARE_RE = /^(?:†\s*|\([A-Z]{1,3}\)\s*)+/;
const newsBare = (n) => n.replace(NEWS_BARE_RE, "").trim();
const NEWS_IDX = new WeakMap();
function newsNameIndex(N) {
  let idx = NEWS_IDX.get(N);
  if (idx) return idx;
  idx = {};
  for (const kind of Object.keys(N)) {
    const exact = new Map(), bare = new Map();
    const tbl = N[kind];
    if (tbl && typeof tbl === "object") {
      for (const [id, name] of Object.entries(tbl)) {
        const numId = +id;
        if (!exact.has(name)) exact.set(name, numId);
        const b = newsBare(name);
        if (!bare.has(b)) bare.set(b, numId);
      }
    }
    idx[kind] = { exact, bare };
  }
  NEWS_IDX.set(N, idx);
  return idx;
}
function newsFindId(N, kind, name) {
  const m = newsNameIndex(N)[kind];
  if (!m) return null;
  const id = m.exact.get(name);
  if (id !== undefined) return id;
  const b = m.bare.get(name);
  return b !== undefined ? b : null;
}
function newsText(e, N) {
  let t = e.text || "";
  const found = [];
  const add = (kind, id) => { const n = id && N[kind] && N[kind][String(id)]; if (n && !found.some((f) => f[0] === n)) found.push([n, kind, id]); };
  add(e.at, e.a); add(e.bt, e.b);
  for (const [kind, name] of e.refs || []) {
    const id = newsFindId(N, kind, name);
    if (id !== null) add(kind, id);
  }
  const inText = (n) => (t.includes(n) ? n : t.includes(newsBare(n)) ? newsBare(n) : null);
  // the people in a short story ("Went drinking together") are named before it
  if (found.length && !found.some(([n]) => inText(n))) t = found.map((f) => f[0]).join(" and ") + ": " + t.charAt(0).toLowerCase() + t.slice(1);
  found.sort((a, b) => b[0].length - a[0].length);
  const marks = [];
  for (const [n, kind, id] of found) {
    const w = inText(n);
    if (!w) continue;
    const i = t.indexOf(w);
    marks.push(L[kind](id, w));
    t = t.slice(0, i) + "\u0001" + (marks.length - 1) + "\u0002" + t.slice(i + w.length);
  }
  return esc(t).replace(/\u0001(\d+)\u0002/g, (_, k) => marks[+k]);
}
// 16.11.1: what made a horse in a Vale or Vets' story notable: yours, its Group wins, best rating, career prize money
function newsCareer(c, died) {
  if (!c) return "";
  const groups = [["Group 1", c.g1], ["Group 2", c.g2], ["Group 3", c.g3]].filter(([, n]) => n > 0).map(([g, n]) => (n === 1 ? `a ${g}` : `${fNum(n)} ${g}s`));
  const and = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1] : xs[0] || "");
  const bits = [];
  const won = died ? "won" : "has won";
  if (groups.length) bits.push(`${won} ${and(groups)}`);
  else if (c.listed > 0) bits.push(`${won} ${c.listed === 1 ? "a Listed race" : fNum(c.listed) + " Listed races"}`);
  if (c.peak > 0) bits.push(`${died ? "was" : "has been"} rated as high as ${fNum(c.peak)}`);
  if (c.earnings > 0) bits.push(`${died ? "earned" : "has earned"} ${fMoneyShort(c.earnings)} in prize money`);
  const own = c.own ? (died ? " One of your own." : " One of yours.") : "";
  return own + (bits.length ? ` ${c.own ? "It" : "The horse"} ${and(bits)}.` : "");
}
// a story's body text with a drop cap: in two columns only when there's enough of it (a short one in two columns
// leaves the drop cap no room in the first and it lands in the second)
const gzBody = (html) => `<p class="gz-body${html.replace(/<[^>]*>/g, "").length < 420 ? " gz-short" : ""}">${html}</p>`;
// a horse whose name didn't come back (it can happen with horses the game has since removed): still a link, never "?"
const newsNoName = (id) => (id ? L.horse(id, "a horse") : "a horse");
const newsOthers = (n, what, verb, word) => (n > 0 ? ` ${fNum(n)} ${what}${n === 1 ? "" : "s"} ${verb} this ${word}.` : "");
const newsSecs = (t) => (t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}` : t.toFixed(2));
const newsDay = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
async function newsPage(route) {
  const q = route.q || {};
  const tab = ["lists", "stats", "following", "sires"].includes(route.parts[1]) ? route.parts[1] : "headlines";
  const stats = tab === "stats", follow = tab === "following", sires = tab === "sires";
  const qq = { ...q };
  if (!stats) { if (qq.span === "custom") delete qq.span; delete qq.from; }   // (dates of your own are for Stats)
  if (qq.span !== "days") delete qq.n;
  const F = follow ? newsFollowIds() : null;
  const d = await api((stats ? "news_stats?" : follow ? "news_follow?" : sires ? "news_sires?" : "news?") +
    new URLSearchParams(follow ? { ...qq, h: F.horse, p: F.person, s: F.stable } : sires ? { sort: q.sort || "", all: q.all || "", page: q.page || "" } : qq));
  const N = d.names || {};
  const name = (kind, id) => (id && N[kind] && N[kind][String(id)]) || "";
  const nm = (kind, id) => (name(kind, id) ? L[kind](id, name(kind, id)) : "");
  const base = "#/news" + (tab === "headlines" ? "" : "/" + tab);
  const qs = (o, b = base) => { const u = new URLSearchParams(o).toString(); return b + (u ? "?" + u : ""); };
  const long = DTF_GB_LONG.format(new Date(d.to * 1000));
  const yr = new Date(d.to * 1000).getUTCFullYear(), no = Math.floor((d.to - Date.UTC(yr, 0, 1) / 1000) / 86400) + 1;
  const edition = { day: "Daily edition", week: "Weekly edition", month: "Monthly edition", year: "Yearly review", days: "Special edition", custom: "Special edition" }[d.span] || "";
  const tabs = [["headlines", "Front page", "#/news"], ["lists", "Results & lists", "#/news/lists"], ["stats", "Stats", "#/news/stats"], ["following", "Following", "#/news/following"], ["sires", "Stallions", "#/news/sires"]];
  const head = `<header class="gz-mast">
      <div class="gz-strap"><span>Vol. ${yr} · No. ${no}</span><span>${esc(long)}</span><span>${edition}</span></div>
      <h1 class="gz-title">The Racing Gazette</h1>
      <div class="gz-motto">${sires ? `The stallion book · as at ${esc(fDate(d.to))}` : esc(newsPeriodLabel(d))} · all the news from the turf</div>
      <nav class="gz-index">${tabs.map(([k, label, h]) => `<a href="${k === "sires" ? h : qs(sires ? {} : qq, h)}" class="${tab === k ? "on" : ""}">${esc(label)}</a>`).join("")}
        ${sires ? newsSireNav(d) : newsPeriodNav(d, qq, qs, stats ? ["day", "week", "month", "year", "days", "custom"] : ["day", "week", "month", "year", "days"])}</nav>
    </header>`;
  const wrap = (body) => `<div class="gz">${head}${body}</div>`;
  if (stats) return wrap(newsStats(d, nm));
  if (follow) return wrap(newsFollow(d, N, nm, F));
  if (sires) return wrap(newsSires(d, nm));
  return wrap(tab === "lists" ? newsLists(d, N, nm) : newsHeadlines(d, N, name, nm, qs(qq, "#/news/lists")));
}
// 16.11: the period a News page covers, and how to move between periods. Months and years are calendar ones (so far, for the
// current one); "Last … days" is a number of days you choose; Custom (Stats) is dates of your own
const NEWS_SPAN = { day: ["Day", "Previous day", "Next day"], week: ["Week", "Previous week", "Next week"], month: ["Month", "Previous month", "Next month"],
  year: ["Year", "Previous year", "Next year"], days: ["Last … days", "Earlier", "Later"], custom: ["Custom", "Earlier", "Later"] };
function newsPeriodLabel(d) {
  const to = fDate(d.to), from = fDate(d.from + 1), dt = new Date(d.to * 1000);
  const so = d.partial ? " (so far)" : "";
  const month = DTF_GB_MONTH.format(dt);
  return { day: to, week: `Week ending ${to}`, month: month + so, year: dt.getUTCFullYear() + so,
    days: d.latest ? `Last ${fNum(d.n)} day${d.n === 1 ? "" : "s"} (${from} – ${to})` : `${fNum(d.n)} day${d.n === 1 ? "" : "s"}: ${from} – ${to}`, custom: `${from} – ${to}` }[d.span] || to;
}
function newsPeriodNav(d, q, qs, spans) {
  const sp = d.span;
  const keep = (o) => { if (sp !== "custom") delete o.from; return o; };
  const latest = Object.fromEntries(Object.entries(q).filter(([k]) => k !== "to" && k !== "from"));
  const spanQ = (k) => {
    const o = { ...latest };
    if (k === "week") delete o.span; else o.span = k;
    if (k !== "days") delete o.n; else o.n = d.n || q.n || 14;
    if (k === "custom") { o.from = newsDay(d.from + 1); o.to = newsDay(d.to); }
    return qs(o);
  };
  const prev = d.prev ? `<a class="btn sm" href="${qs(keep({ ...q, ...d.prev }))}">◀ ${NEWS_SPAN[sp][1]}</a>` : "";
  const later = d.latest ? '<span class="muted small">Latest</span>'
    : `${d.next ? `<a class="btn sm" href="${qs(keep({ ...q, ...d.next }))}">${NEWS_SPAN[sp][2]} ▶</a> ` : ""}<a class="btn sm" href="${qs(latest)}">Latest</a>`;
  let pick = "";
  if (sp === "custom") {
    const href = qs({ ...latest, span: "custom", from: "__F__", to: "__T__" });
    pick = `<span class="nw-custom"><input type="date" id="nw-from" value="${newsDay(d.from + 1)}"> to <input type="date" id="nw-to" value="${newsDay(d.to)}"> <button class="btn sm" data-nw-apply="${esc(href)}">Show</button></span>`;
  } else if (sp === "days") {
    const href = qs({ ...latest, span: "days", n: "__N__" });
    pick = `<span class="nw-custom">Last <input type="number" id="nw-n" min="1" max="3660" value="${d.n}" style="width:64px"> days <button class="btn sm" data-nw-days="${esc(href)}">Show</button></span>`;
  }
  return `<div class="nw-nav">${prev}
    <span class="seg">${spans.map((k) => `<a class="${sp === k ? "on" : ""}" href="${spanQ(k)}">${NEWS_SPAN[k][0]}</a>`).join("")}</span>${pick}${later}</div>`;
}
function newsApply(b) {
  if (b.dataset.nwApply) {
    const f = $("#nw-from").value, t = $("#nw-to").value;
    if (!f || !t) return;
    const [a, z] = f <= t ? [f, t] : [t, f];
    location.hash = b.dataset.nwApply.replace("__F__", a).replace("__T__", z);
  } else if (b.dataset.nwDays) {
    const n = Math.max(1, Math.min(3660, parseInt($("#nw-n").value, 10) || 0));
    if (n) location.hash = b.dataset.nwDays.replace("__N__", n);
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-nw-apply], [data-nw-days]");
  if (b) newsApply(b);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.closest(".nw-custom input")) return;
  const b = e.target.closest(".nw-custom").querySelector("button");
  if (b) newsApply(b);
});

// 16.13: Stallions: the paper's stallion advertisements, the leading sires each with their racing and stud record, their
// stakes-winning sons and daughters and their fee. Sorted by their foals' prize money, stakes winners, Group 1 winners or
// their own race record; standing at stud now (alive, with a fee) or every sire.
const NEWS_SIRE_SORT = [["foals", "Foals' earnings"], ["g1", "Group 1 winners"], ["race", "Own race record"]];   // (16.15.2: no "Stakes winners")
function newsSireNav(d) {
  const href = (o) => { const u = new URLSearchParams(Object.fromEntries(Object.entries({ sort: d.sort, all: d.all ? "1" : "", ...o }).filter(([, v]) => v && v !== "foals"))).toString(); return "#/news/sires" + (u ? "?" + u : ""); };
  return `<div class="nw-nav"><span class="seg">${NEWS_SIRE_SORT.map(([k, l]) => `<a class="${d.sort === k ? "on" : ""}" href="${href({ sort: k, page: "" })}">${l}</a>`).join("")}</span>
    <span class="seg"><a class="${d.all ? "" : "on"}" href="${href({ all: "", page: "" })}">Standing at stud</a><a class="${d.all ? "on" : ""}" href="${href({ all: "1", page: "" })}">All sires</a></span></div>`;
}
function newsSires(d, nm) {
  const top = d.top || [], more = d.more || [];
  const years = (from, to) => (from ? Math.floor((to - from) / (365.25 * 86400)) : null);
  const AGE = ["foal", "yearling", "two-year-old", "three-year-old", "four-year-old", "five-year-old", "six-year-old"];
  const plural = (n, w) => `${fNum(n)} ${w}${n === 1 ? "" : "s"}`;
  const stableName = (id) => ((d.names || {}).stable || {})[String(id)] || "";
  const groups = (k) => [["G1", k.g1], ["G2", k.g2], ["G3", k.g3], ["LR", k.listed]].filter(([, n]) => n > 0).map(([g, n]) => (n > 1 ? `${g} ×${n}` : g)).join(", ");
  const pic = (a) => {
    const p = horsePic(a.id);
    return p ? horsePicBox(a.id, "sr-pic")
      : `<div class="sr-art"><span class="sr-art-k">At stud</span><span class="sr-art-fee">${a.fee ? fMoneyShort(a.fee) : "Private"}</span><span class="sr-art-s">${esc(stableName(a.stable_id))}</span></div>`;
  };
  // the full advertisement: one to a page in the banner at the top
  const ad = (a, rank) => {
    const age = years(a.birth, d.to), r = a.race, st = a.stud;
    const atStud = years(st.first_crop || a.stud_date, d.to);
    const grp = [["G1", r.g1], ["G2", r.g2], ["G3", r.g3], ["Listed", r.listed]].filter(([, n]) => n > 0).map(([g, n]) => `${n} ${g} win${n === 1 ? "" : "s"}`);
    const kids = (a.stakes || []).map((k) => `<li>${L.horse(k.id, k.name)} <span class="sr-g">${groups(k)}</span></li>`).join("");
    const b = a.bought;
    const bought = b ? `Bought by ${nm("stable", b.by_id) || esc(b.by || "")} from ${nm("stable", b.from_id) || esc(b.from || "")}` +
      ` as a ${AGE[Math.max(0, Math.min(6, years(a.birth, b.date) || 0))]}` + (b.record && b.record[0] ? ` (${b.record.join("-")} at the time)` : " (unraced at the time)") +
      (b.price ? ` for ${fMoneyShort(b.price)}` : "") + (b.how === "auction" ? " at auction" : "") + "."
      : (a.stable_id ? `Bred and standing at ${nm("stable", a.stable_id)}.` : "");
    return `<article class="sr-ad sr-big">
      <div class="sr-rank">No. ${rank}</div>
      <header class="sr-head"><h2>${L.horse(a.id, a.name)}</h2><div class="sr-sub">${esc(a.color || "")} · Stallion${age != null ? ` · ${age} years old` : ""}</div></header>
      <div class="sr-body">
        <figure class="sr-fig">${pic(a)}</figure>
        <div class="sr-facts">
          <h3>Racing career</h3>
          <p>${plural(r.starts, "start")} · ${plural(r.wins, "win")}<br>${fMoneyShort(r.earnings)} in career earnings${a.rating ? ` · rated ${fNum(a.rating)}` : ""}<br>
            ${grp.length ? grp.join(" · ") : "No Group wins"}<br>
            ${plural(r.seconds, "second")}${r.g1_seconds ? ` (${r.g1_seconds}× in G1)` : ""} · ${plural(r.thirds, "third")}${r.g1_thirds ? ` (${r.g1_thirds}× in G1)` : ""}</p>
          <h3>Stud career${atStud != null ? ` (${atStud < 1 ? "first season" : plural(atStud, "year")} so far)` : ""}</h3>
          <p>${plural(st.foals, "foal")}${st.pending ? ` (${fNum(st.pending)} on the way)` : ""}<br>
            ${st.foaling_rate != null ? `Foaling rate ${fNum(st.foaling_rate * 100, 0)}%<br>` : ""}
            ${fMoneyShort(st.earnings)} won by his foals on the track<br>
            ${st.fees ? `${fMoneyShort(st.fees)} in stud fees<br>` : ""}
            ${fNum(st.winners)} winners from ${plural(st.runners, "runner")}<br>
            <b>G1 winners: ${fNum(st.g1_winners)}</b>${st.g1_wins ? ` (${fNum(st.g1_wins)} G1 wins)` : ""}<br>
            <b>Other Group &amp; listed winners: ${fNum(st.gsw_ex_g1 || 0)}</b></p>
        </div>
        <div class="sr-kids">${kids ? `<h3>Group &amp; listed winners</h3><ul>${kids}</ul>${a.stakes_more ? `<p class="np-foot">…and ${fNum(a.stakes_more)} more Group &amp; listed winner${a.stakes_more === 1 ? "" : "s"}.</p>` : ""}`
          : '<h3>Group &amp; listed winners</h3><p class="np-foot">None yet.</p>'}</div>
      </div>
      <footer class="sr-foot"><span class="sr-fee">Fee: ${a.fee ? fMoney(a.fee) : "private treaty"}</span><span class="sr-prov">${bought}</span></footer>
    </article>`;
  };
  // the smaller advertisements underneath
  const small = (a, rank) => {
    const age = years(a.birth, d.to), r = a.race, st = a.stud;
    const best = (a.stakes || []).slice(0, 3).map((k) => `${L.horse(k.id, k.name)} <span class="sr-g">${groups(k)}</span>`).join(" · ");
    const photo = horsePic(a.id);
    return `<article class="sr-ad sr-small">
      ${photo ? `<div class="sr-rank">${rank}</div>` : ""}
      <figure class="sr-fig">${photo ? horsePicBox(a.id, "sr-pic") : `<div class="sr-art"><span class="sr-art-k">No.</span><span class="sr-art-fee">${rank}</span></div>`}</figure>
      <div class="sr-small-text">
        <h3>${L.horse(a.id, a.name)}</h3>
        <div class="sr-sub">${esc(a.color || "")}${age != null ? ` · ${age} yo` : ""}${a.stable_id ? ` · ${nm("stable", a.stable_id)}` : ""}</div>
        <p>${plural(st.foals, "foal")}${st.pending ? ` (+${fNum(st.pending)})` : ""} · ${fMoneyShort(st.earnings)} won · <b>${fNum(st.g1_winners)} G1W</b> · <b title="Group &amp; listed winners, not counting Group 1 winners">${fNum(st.gsw_ex_g1 || 0)} other Group &amp; listed W</b><br>
          <span class="muted">Raced: ${r.starts}-${r.wins}-${r.seconds}-${r.thirds} · ${fMoneyShort(r.earnings)}${r.g1 ? ` · ${r.g1} G1` : ""}</span></p>
        ${best ? `<p class="sr-best">${best}${a.stakes_more || (a.stakes || []).length > 3 ? " …" : ""}</p>` : ""}
      </div>
      <div class="sr-small-fee">${a.fee ? fMoneyShort(a.fee) : "Private"}<span>fee</span></div>
    </article>`;
  };
  const q = (o) => "#/news/sires?" + new URLSearchParams(Object.fromEntries(Object.entries({ sort: d.sort !== "foals" ? d.sort : "", all: d.all ? "1" : "", ...o }).filter(([, v]) => v)));
  const last = Math.min(d.total, d.more_start + more.length);
  const pager = d.pages > 1 ? `<div class="sr-pager">${d.page > 1 ? `<a class="btn sm" href="${q({ page: d.page - 1 })}">◀ Previous</a>` : ""}
      <span class="muted small">Page ${fNum(d.page)} of ${fNum(d.pages)}</span>
      ${d.page < d.pages ? `<a class="btn sm" href="${q({ page: d.page + 1 })}">Next ▶</a>` : ""}</div>` : "";
  if (!top.length && !more.length) return `<div class="gz-follow-empty"><h2>No stallions to advertise</h2><p>${d.page > 1 ? `There aren't that many. <a href="${q({ page: "" })}">Back to the first page</a>.` : `No ${d.all ? "sire has" : "stallion standing at stud has"} foals on record yet.`}</p></div>`;
  const how = esc(((NEWS_SIRE_SORT.find(([k]) => k === d.sort) || [])[1] || "").toLowerCase());
  const banner = top.length ? `<div class="gz-car sr-car" aria-roledescription="carousel">
      <div class="gz-car-track">${top.map((a, i) => `<div class="gz-slide">${ad(a, i + 1)}</div>`).join("")}</div>
      <div class="gz-car-bar"><button class="gz-car-btn" data-car="-1" aria-label="Previous stallion">‹</button>
        <span class="gz-car-dots">${top.map((a, i) => `<button data-car-to="${i}" class="${i ? "" : "on"}" aria-label="${esc(a.name)}"></button>`).join("")}</span>
        <span class="gz-car-n">1 / ${top.length}</span><button class="gz-car-btn" data-car="1" aria-label="Next stallion">›</button></div></div>` : "";
  return `<p class="gz-standfirst"><b>Stallions</b> · the leading sires ${d.all ? "of all time" : "standing at stud"}, by ${how}. Figures as at ${esc(fDate(d.to))}.</p>
    ${banner}
    ${more.length ? `<h2 class="sr-more-h">${d.page === 1 ? "More stallions" : "Stallions"} <span>${fNum(d.more_start + 1)}–${fNum(last)} of ${fNum(d.total)}</span></h2>
      <div class="sr-smalls">${more.map((a, i) => small(a, d.more_start + i + 1)).join("")}</div>` : ""}${pager}`;
}

// 16.11: Following: the edition's news about the horses, people and stables you've starred (★)
function newsFollowIds() {
  const out = { horse: [], person: [], stable: [] };
  for (const f of getFavs()) {
    const m = normHash(f.h).match(/^#\/(horse|person|stable)\/(\d+)(?:[/?]|$)/);
    if (m && !out[m[1]].includes(m[2])) out[m[1]].push(m[2]);
  }
  for (const k in out) out[k] = out[k].slice(0, 60).join(",");
  return out;
}
function newsFollow(d, N, nm, F) {
  const items = d.items || [];
  if (!F.horse && !F.person && !F.stable)
    return `<div class="gz-follow-empty"><h2>Nothing followed yet</h2><p>Open a horse, a person or a stable and click ☆ in the menu bar to add it to your Favourites. This page then fills with their news:
      their runs and wins, sales, injuries, staff moves, awards and records for the day, week or month.</p></div>`;
  const place = (n) => (n === 1 ? "Won" : n ? ordinal(n) : "Ran");
  const noone = () => "";
  const sumLine = (s, what = "runs") => (s && s.starts
    ? `<b>${fNum(s.wins)}</b> win${s.wins === 1 ? "" : "s"} from ${fNum(s.starts)} ${s.starts === 1 ? what.slice(0, -1) : what} · ${fNum(s.places)} placed · ${fMoneyShort(s.prize)}${s.best ? ` · best rating ${fNum(s.best)}` : ""}`
    : `No ${what} in this period.`);
  const run = (r, who) => `<li><span class="np-k ${r.rank === 1 ? "gz-win" : ""}">${place(r.rank)}</span>${who(r)} ${L.race(r.race_id, r.name)}
    <span class="np-when">${fDate(r.date)}${who === noone && r.jockey_id ? " · " + nm("person", r.jockey_id) : ""} · ${esc(r.course || "")}${r.type ? " · " + esc(r.type === "listed" ? "LR" : r.type) : ""}${r.rating ? " · rated " + fNum(r.rating) : ""}${r.prize ? " · " + fMoneyShort(r.prize) : ""}</span></li>`;
  const story = (e) => `<li><span class="np-k">${esc(NEWS_KICK[e.type] || "")}</span>${newsText(e, N)} <span class="np-when">${fDate(e.date)}</span></li>`;
  const award = (a) => `<li><span class="np-k">Award</span>${esc(a.label || a.text || "")}${a.rank && a.rank > 1 ? ` <span class="muted">(${ordinal(a.rank)})</span>` : ""} <span class="np-when">${fDate(a.date)}</span></li>`;
  const rec = (r) => `<li><span class="np-k">Record</span>${nm("horse", r.horse_id) || newsNoName(r.horse_id)} set a new record at ${L.course(r.course_id, r.course)}, ${fNum(r.distance)} m ${esc(r.track || "")}
    <span class="np-when">${fDate(r.date)} · ${newsSecs(r.time)}${r.prev_best ? ` (was ${newsSecs(r.prev_best)})` : ""}</span></li>`;
  const ul = (xs, fn) => (xs && xs.length ? `<ul class="np-list">${xs.map(fn).join("")}</ul>` : "");
  const block = (it) => {
    const title = nm(it.kind, it.id) || `${it.kind} ${it.id}`;
    let sub, runs;
    if (it.kind === "horse") {
      sub = sumLine(it.sum);
      runs = ul(it.runs, (r) => run(r, noone));
    } else if (it.kind === "person") {
      const parts = [];
      if (it.rides.starts || !it.trained.starts) parts.push("Riding: " + sumLine(it.rides, "rides"));
      if (it.trained.starts) parts.push("Training: " + sumLine(it.trained, "runners"));
      sub = parts.join("<br>");
      runs = ul(it.runs, (r) => run(r, (x) => `${nm("horse", x.horse_id) || newsNoName(x.horse_id)} ·`));
    } else {
      sub = sumLine(it.sum, "runners") + (it.share ? `<br>Shares: ${fMoney(it.share.before)} → ${fMoney(it.share.after)}
        <b class="${it.share.change >= 0 ? "np-up" : "np-down"}">${it.share.change > 0 ? "+" : ""}${fNum(it.share.change * 100, 1)}%</b>${d.share_dates && d.share_dates[0] ? ` <span class="muted">(${fDate(d.share_dates[0])} → ${fDate(d.share_dates[1])})</span>` : ""}` : "");
      runs = ul(it.runs, (r) => run(r, (x) => `${nm("horse", x.horse_id) || newsNoName(x.horse_id)}${x.jockey_id ? ` <span class="muted">(${nm("person", x.jockey_id)})</span>` : ""} ·`));
    }
    // (a race-win award story only repeats the win listed above)
    const news = ul(it.awards, award) + ul(it.records, rec) + ul(it.stories.filter((e) => !(e.type === "AWARD_RECEIVED" && /_race award/.test(e.text || ""))), story);
    const quiet = !runs && !news;
    return `<section class="gz-follow ${quiet ? "quiet" : ""}"><div class="gz-kick">${esc({ horse: "Horse", person: "Person", stable: "Stable" }[it.kind])}</div>
      <h3>${title}</h3><p class="gz-follow-sum">${sub}</p>${runs}${news}${quiet ? '<p class="np-foot">No news in this period.</p>' : ""}</section>`;
  };
  // busiest first; the quiet ones at the end
  const score = (it) => { const s = it.sum || it.rides || {}; return (s.wins || 0) * 100 + (it.trained ? it.trained.wins * 100 : 0) + (s.starts || 0) + it.stories.length + it.awards.length * 50 + it.records.length * 50; };
  const sorted = items.map((it, i) => [it, i]).sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1]).map((x) => x[0]);
  const n = items.length;
  return `<p class="gz-standfirst"><b>Your stable of interest</b> · ${esc(newsPeriodLabel(d))} · ${fNum(n)} followed from your Favourites (★).</p>
    <div class="gz-follows">${sorted.map(block).join("")}</div>`;
}

// 16.11: Stats: leaderboards for the period
function newsStats(d, nm) {
  const B = d.boards || {};
  const board = (title, rows, kind, val, note = "") => {
    const body = rows && rows.length
      ? `<ol class="nws-list">${rows.map((r, i) => `<li><span class="nws-rank">${i + 1}</span><span class="nws-name">${nm(kind, r.id) || "—"}</span><span class="nws-val">${val(r)}</span></li>`).join("")}</ol>`
      : `<p class="np-foot">${note || "Nothing in this period."}</p>`;
    return `<section class="gz-board"><h4>${title}</h4>${body}</section>`;
  };
  const runs = (r) => `<span class="muted">${fNum(r.wins)}/${fNum(r.starts)}</span>`;
  const hNote = d.min_horse ? "" : `<p class="muted small">Horses' strike rates and average ratings show for a month or longer (horses run every few weeks).</p>`;
  const minH = d.min_horse ? ` <span class="muted small">(${d.min_horse}+ starts)</span>` : "";
  const minP = ` <span class="muted small">(${d.min_people}+ rides)</span>`;
  const group = (title, boards, note = "") => `<h3 class="nws-group">${title}</h3>${note}<div class="nws-grid">${boards.filter(Boolean).join("")}</div>`;
  return `<div class="nws">
    <p class="gz-standfirst"><b>The form book</b> · ${esc(newsPeriodLabel(d))} · ${fNum(d.races)} races and ${fNum(d.runs)} runs. Every figure counts only the races run in this period.</p>
    ${group("Horses", [
      board("Best race rating", B.horse_best, "horse", (r) => `<b>${fNum(r.best)}</b>`),
      d.min_horse && board("Best average race rating" + minH, B.horse_avg, "horse", (r) => `<b>${r.avg}</b> ${runs(r)}`),
      board("Most prize money", B.horse_prize, "horse", (r) => `<b>${fMoneyShort(r.prize)}</b>`),
      board("Most wins", B.horse_wins, "horse", (r) => `<b>${fNum(r.wins)}</b> <span class="muted">of ${fNum(r.starts)}</span>`),
      d.min_horse && board("Best strike rate" + minH, B.horse_sr, "horse", (r) => `<b>${r.sr}%</b> ${runs(r)}`)], hNote)}
    ${group("Jockeys", [
      board("Most wins", B.jockey_wins, "person", (r) => `<b>${fNum(r.wins)}</b> <span class="muted">of ${fNum(r.starts)}</span>`),
      board("Most prize money won", B.jockey_prize, "person", (r) => `<b>${fMoneyShort(r.prize)}</b>`),
      board("Best strike rate" + minP, B.jockey_sr, "person", (r) => `<b>${r.sr}%</b> ${runs(r)}`)])}
    ${group("Trainers", [
      board("Most wins", B.trainer_wins, "person", (r) => `<b>${fNum(r.wins)}</b> <span class="muted">of ${fNum(r.starts)}</span>`),
      board("Most prize money won", B.trainer_prize, "person", (r) => `<b>${fMoneyShort(r.prize)}</b>`),
      board("Best strike rate" + minP, B.trainer_sr, "person", (r) => `<b>${r.sr}%</b> ${runs(r)}`)])}
    ${group("Stables and sires", [
      board("Stables: most prize money", B.stable_prize, "stable", (r) => `<b>${fMoneyShort(r.prize)}</b>`),
      board("Stables: most wins", B.stable_wins, "stable", (r) => `<b>${fNum(r.wins)}</b> <span class="muted">of ${fNum(r.starts)}</span>`),
      board("Sires: most wins by their foals", B.sire_wins, "horse", (r) => `<b>${fNum(r.wins)}</b> <span class="muted">of ${fNum(r.starts)}</span>`),
      board("Sires: most prize money by their foals", B.sire_prize, "horse", (r) => `<b>${fMoneyShort(r.prize)}</b>`)])}
  </div>`;
}

// 16.10.1: the front page: a lead story and a grid of stories, each with a picture (the horse's photo when it has one)
function newsHeadlines(d, N, name, nm, listsHref) {
  const R = d.results || [], H = d.health || {}, S = d.staff || {}, Y = d.yours || {};
  const pick = (arr, i) => arr[Math.abs(i) % arr.length];
  const typeName = (t) => (t === "listed" ? "Listed" : t || "");
  const mine = new Set((d.my_stables || []).map(Number));
  const stories = [], used = new Set();
  const add = (st) => { if (st && !used.has(st.key)) { used.add(st.key); stories.push(st); } };
  // a picture: the horse's profile photo, or a drawn panel for the section
  const art = (horseId, cls, big, small) => {
    const pic = horseId && horsePic(horseId);
    return pic ? `<div class="nw-img nw-photo ${cls}">${horsePicBox(horseId, "nw-pic")}</div>`
      : `<div class="nw-img nw-art ${cls}"><span class="nw-big">${big}</span>${small ? `<span class="nw-small">${esc(small)}</span>` : ""}</div>`;
  };
  const race = (r, lead) => {
    const h = name("horse", r.horse_id) || "A winner", j = name("person", r.jockey_id), st = name("stable", r.stable_id);
    const heads = lead ? [`${h} takes the ${r.name}`] : [`${h} wins the ${r.name}`, j ? `${j} steers ${h} to ${r.name} win` : `${h} too good in the ${r.name}`,
      `${h} too good in the ${r.name}`, st ? `${st}'s ${h} claims the ${r.name}` : `${h} claims the ${r.name}`];
    return { key: "r" + r.race_id, href: `#/race/${r.race_id}`, title: pick(heads, r.race_id), date: r.date, place: (r.course || "").toUpperCase(),
      chip: mine.has(Number(r.stable_id)) ? "Your stable" : typeName(r.type) + " result", chipCls: mine.has(Number(r.stable_id)) ? "you" : "r-" + (r.type || "listed").toLowerCase(),
      img: art(r.horse_id, "na-r-" + (r.type || "listed").toLowerCase(), esc(r.type === "listed" ? "LR" : r.type || ""), r.course),
      lede: `${nm("horse", r.horse_id) || "The winner"} won the ${typeName(r.type)} ${esc(r.name || "")}${r.distance ? ` over ${fNum(r.distance)} m` : ""} at ${L.course(r.course_id, r.course)}` +
        `${r.jockey_id ? `, ridden by ${nm("person", r.jockey_id)}` : ""}${r.trainer_id ? ` and trained by ${nm("person", r.trainer_id)}` : ""}${r.stable_id ? ` for ${nm("stable", r.stable_id)}` : ""}.` +
        `${r.purse ? ` The race was worth ${fMoney(r.purse)}.` : ""}` };
  };
  const ev = (e, o) => ({ key: e.type + e.date + (e.text || ""), date: e.date, lede: newsText(e, N) + ".", ...o });
  const horseId = (e) => {
    if (e.at === "horse" && e.a) return e.a;
    for (const [k, n] of e.refs || []) {
      if (k === "horse") {
        const id = newsFindId(N, "horse", n);
        if (id) return id;
      }
    }
    return null;
  };
  // the lead: the richest Group race (or the dearest sale in a quiet week)
  const lead = R[0] ? race(R[0], true) : null;
  if (lead) used.add(lead.key);
  // your stable first, then the big races, the sales ring, honours, the leading sire, staff, records, the vets, what's coming
  (Y.wins || []).slice(0, 2).forEach((r) => add(race(r)));
  R.filter((r) => r.type === "G1").slice(0, 4).forEach((r) => add(race(r)));
  (d.sales.top || []).slice(0, 2).forEach((e, i) => { const h = e.horse_name || "A horse";
    add(ev(e, { href: horseId(e) ? `#/horse/${horseId(e)}` : "#/auctions", title: i ? `${h} changes hands for ${fMoneyShort(e.price)}` : `${h} sells for ${fMoneyShort(e.price)}`,
      chip: "Sales ring", chipCls: "sales", img: art(horseId(e), "na-sales", fMoneyShort(e.price), "Sale"),
      lede: newsText(e, N) + (i ? "." : `, the dearest sale of the ${d.word}. ${fNum(d.sales.count)} horses changed hands for ${fMoneyShort(d.sales.total)}.`) })); });
  // the share market (16.12): the biggest riser and faller, and the biggest share deal
  const SH = d.shares || {};
  const pct = (x) => `${x > 0 ? "+" : ""}${fNum(x * 100, 1)}%`;
  const shWhen = SH.from_date ? `between ${fDate(SH.from_date)} and ${fDate(SH.to_date)}` : "";
  (SH.risers || []).slice(0, 1).forEach((m) => add({ key: "shr" + m.stable_id, href: `#/stable/${m.stable_id}/shares`, date: SH.to_date, chip: "Markets", chipCls: "sales",
    title: `${name("stable", m.stable_id) || "A stable"} shares jump ${fNum(m.change * 100, 0)}%`, img: art(null, "na-sales", pct(m.change), "Shares up"),
    lede: `${nm("stable", m.stable_id)} shares rose from ${fMoney(m.before)} to ${fMoney(m.after)} ${shWhen}, the best of any big stable, valuing it at ${fMoneyShort(m.cap)}.` +
      ((SH.risers || [])[1] ? ` ${nm("stable", SH.risers[1].stable_id)} was next, up ${fNum(SH.risers[1].change * 100, 0)}%.` : "") }));
  (SH.fallers || []).slice(0, 1).forEach((m) => add({ key: "shf" + m.stable_id, href: `#/stable/${m.stable_id}/shares`, date: SH.to_date, chip: "Markets", chipCls: "vets",
    title: `${name("stable", m.stable_id) || "A stable"} shares slide ${fNum(-m.change * 100, 0)}%`, img: art(null, "na-vets", pct(m.change), "Shares down"),
    lede: `${nm("stable", m.stable_id)} shares fell from ${fMoney(m.before)} to ${fMoney(m.after)} ${shWhen}, the steepest drop of any big stable. The company is now worth ${fMoneyShort(m.cap)}.` }));
  (SH.trades || []).filter((t) => t.total > 0).slice(0, 1).forEach((t) => add({ key: "sht" + t.stable_id + t.date + t.total, href: `#/stable/${t.stable_id}/shares`, date: t.date,
    chip: "Markets", chipCls: "sales", title: `${name("person", t.buyer_id) || "An investor"} buys ${fNum(t.shares)} ${name("stable", t.stable_id) || ""} shares for ${fMoneyShort(t.total)}`,
    img: art(null, "na-sales", fMoneyShort(t.total), "Shares"),
    lede: `${nm("person", t.buyer_id) || "An investor"} bought ${fNum(t.shares)} shares in ${nm("stable", t.stable_id)} from ${nm("person", t.seller_id) || "another shareholder"} at ${fMoney(t.price)} each` +
      `${t.type === "forced_sale" ? ", a forced sale" : ""}, the biggest share deal of the ${d.word}. ${fNum(SH.traded)} deals changed hands for ${fMoneyShort(SH.traded_value)}.` }));
  (d.honours || []).slice(0, 2).forEach((h) => add({ key: "h" + h.cat + h.eid, href: `#/${h.etype}/${h.eid}`, date: h.date, chip: "Honours", chipCls: "honours",
    title: `${name(h.etype, h.eid) || "A winner"} named ${h.label}`, img: art(h.etype === "horse" ? h.eid : null, "na-honours", "★", h.label),
    lede: `${nm(h.etype, h.eid)} is the ${esc(h.label)}.` }));
  // the leading sire of the edition: his foals' prize money and wins (16.11)
  (d.sires || []).slice(0, 1).forEach((s1) => { const sn = name("horse", s1.sire_id) || "A sire", nx = (d.sires || [])[1];
    add({ key: "sire" + s1.sire_id, href: `#/horse/${s1.sire_id}`, date: d.to, chip: `Sire of the ${d.word}`, chipCls: "honours",
      title: s1.wins > 1 ? `${sn}'s foals win ${fNum(s1.wins)} races and ${fMoneyShort(s1.prize)}` : `${sn} tops the sires' table with ${fMoneyShort(s1.prize)}`,
      img: art(s1.sire_id, "na-honours", fMoneyShort(s1.prize), "Leading sire"),
      lede: `Foals by ${nm("horse", s1.sire_id)} won ${fNum(s1.wins)} of their ${fNum(s1.starts)} starts this ${d.word}${s1.winners > 1 ? `, with ${fNum(s1.winners)} different winners` : ""}, and earned ${fMoney(s1.prize)}, more than any other sire's.` +
        (nx ? ` ${nm("horse", nx.sire_id)} was next with ${fMoneyShort(nx.prize)} from ${fNum(nx.wins)} win${nx.wins === 1 ? "" : "s"}.` : "") }); });
  (S.moves || []).filter((e) => /^(Manager|Head trainer|Head Trainer)$/.test(e.role)).slice(0, 2).forEach((e) => {
    const who = name("person", e.type === "HIRE_STAFF" ? e.a : e.b), st = ((e.refs || [])[0] || [])[1] || "a stable";
    add(ev(e, { href: `#/person/${e.type === "HIRE_STAFF" ? e.a : e.b}`, chip: "Stable news", chipCls: "staff",
      title: e.type === "HIRE_STAFF" ? `${st} appoints ${who} as ${e.role.toLowerCase()}` : `${st} parts ways with ${e.role.toLowerCase()} ${who}`,
      img: art(null, "na-staff", e.type === "HIRE_STAFF" ? "NEW" : "OUT", e.role) })); });
  (H.deaths || []).slice(0, 1).forEach((e) => add(ev(e, { href: `#/horse/${e.a}`, chip: "Vale", chipCls: "vets", title: `Vale ${(name("horse", e.a) || "").replace(/^†\s*/, "") || "a horse"}`,
    img: art(e.a, "na-vets", "†", "Vale"), lede: newsText(e, N) + "." + newsCareer(e.career, true) + newsOthers(((d.numbers || {}).deaths || H.deaths.length) - 1, "other horse", "died", d.word) })));
  (H.serious || []).slice(0, 1).forEach((e) => { const cond = ((e.text || "").split(" diagnosed with ")[1] || "injury").replace(/ and requires.*$/, "");
    add(ev(e, { href: `#/horse/${e.a}`, chip: "Vets' report", chipCls: "vets", title: `${(name("horse", e.a) || "A horse").replace(/^\([A-Z]{1,3}\)\s*/, "")} sidelined with ${cond.toLowerCase()}`,
      img: art(e.a, "na-vets", "+", "Vets"), lede: newsText(e, N) + "." + newsCareer(e.career, false) })); });
  (d.records || []).slice(0, 1).forEach((r) => add({ key: "tr" + r.race_id + r.horse_id, href: `#/course/${r.course_id}`, date: r.date, chip: "Track record", chipCls: "staff",
    title: `${name("horse", r.horse_id) || "A horse"} breaks the ${r.course} ${fNum(r.distance)} m record`, img: art(r.horse_id, "na-staff", (r.prev_best - r.time).toFixed(2) + "s", "Faster"),
    lede: `${nm("horse", r.horse_id)} ran ${fNum(r.distance)} m on the ${esc(r.track || "")} at ${L.course(r.course_id, r.course)} in ${newsSecs(r.time)}, ${(r.prev_best - r.time).toFixed(2)} seconds inside the old record of ${newsSecs(r.prev_best)}${r.jockey_id ? `, ridden by ${nm("person", r.jockey_id)}` : ""}.` +
      (d.records_count > 1 ? ` ${fNum(d.records_count - 1)} other track records fell this ${d.word}.` : "") }));
  (d.upcoming || []).slice(0, 1).forEach((r) => add({ key: "u" + r.id, href: `#/race/${r.id}`, date: r.date, chip: "Coming up", chipCls: "preview",
    title: `${r.name} headlines next week`, img: art(null, "na-r-" + (r.type || "g1").toLowerCase(), esc(r.type || ""), r.course),
    lede: `The ${esc(r.type || "")} ${esc(r.name || "")} at ${L.course(r.course_id, r.course)} on ${fDate(r.date)}${r.purse ? `, worth ${fMoney(r.purse)}` : ""}.` }));
  (d.deals || []).slice(0, 1).forEach((e) => add(ev(e, { href: "#/stables", chip: "Business", chipCls: "sales", title: e.text || "Stable deal", img: art(null, "na-sales", "$", "Business") })));
  R.slice(1).forEach((r) => { if (stories.length < 12) add(race(r)); });
  // the banner: the lead story, then the edition's other big stories, one of each kind (16.11.2); the rest go below
  const kinds = new Set(lead ? [lead.chip] : []), slides = [];
  for (const st of stories) {
    if (slides.length >= 5) break;
    if (kinds.has(st.chip)) continue;
    kinds.add(st.chip); slides.push(st);
  }
  const top = stories.filter((st) => !slides.includes(st)).slice(0, 12);
  const kicker = (st) => `<div class="gz-kick ${st.chipCls}">${esc(st.chip)}</div>`;
  const dateline = (st) => `<div class="gz-dateline">${st.place ? `<b>${esc(st.place)}</b> · ` : ""}${fDate(st.date)}</div>`;
  const card = (st) => `<article class="gz-story">${st.img}${kicker(st)}<h3><a href="${st.href}">${esc(st.title)}</a></h3>${dateline(st)}<p>${st.lede}</p></article>`;
  let leadHtml;
  if (lead) {
    const r = R[0];
    const run = (d.top_runs || []).find((x) => x.race_id === r.race_id && x.horse_id === r.horse_id);
    const best = run && (d.top_runs || [])[0] && run.rating >= d.top_runs[0].rating;
    const deck = `${typeName(r.type)} over ${fNum(r.distance || 0)} m${r.purse ? `, worth ${fMoneyShort(r.purse)}` : ""}${r.jockey_id ? ` — ridden by ${esc(name("person", r.jockey_id))}` : ""}`;
    leadHtml = `<article class="gz-lead na-r-${esc((r.type || "listed").toLowerCase())}">
      <div class="gz-lead-text">${kicker(lead)}<h2><a href="${lead.href}">${esc(lead.title)}</a></h2>
        <p class="gz-deck">${deck}</p>
        <div class="gz-byline">By our racing correspondent · <b>${esc((r.course || "").toUpperCase())}</b>, ${fDate(r.date)}</div>
        ${gzBody(lead.lede + (run ? ` The run earned a race rating of ${fNum(run.rating)}${best ? ", the best of the " + d.word : ""}.` : ""))}</div>
      <figure class="gz-lead-fig">${lead.img}<figcaption>${nm("horse", r.horse_id) || "The winner"}, ${esc(r.name || "")}</figcaption></figure></article>`;
  } else {
    leadHtml = `<article class="gz-lead"><div class="gz-lead-text"><div class="gz-kick">The ${d.word} in racing</div><h2>A quiet ${d.word} on the turf</h2>
      <p class="gz-deck">No Group or Listed races were run in this edition</p>${gzBody("The stories below are what happened off the track.")}</div></article>`;
  }
  const slide = (st) => `<article class="gz-lead gz-slide"><div class="gz-lead-text">${kicker(st)}<h2><a href="${st.href}">${esc(st.title)}</a></h2>
      <div class="gz-byline">${st.place ? `<b>${esc(st.place)}</b> · ` : ""}${fDate(st.date)}</div>${gzBody(st.lede)}
      <p class="gz-slide-more"><a href="${st.href}">Read more →</a></p></div>
    <figure class="gz-lead-fig">${st.img}<figcaption>${esc(st.chip)}</figcaption></figure></article>`;
  const all = [leadHtml.replace('class="gz-lead', 'class="gz-lead gz-slide'), ...slides.map(slide)];
  const banner = all.length < 2 ? leadHtml : `<div class="gz-car" aria-roledescription="carousel">
      <div class="gz-car-track">${all.join("")}</div>
      <div class="gz-car-bar"><button class="gz-car-btn" data-car="-1" aria-label="Previous story">‹</button>
        <span class="gz-car-dots">${all.map((_, i) => `<button data-car-to="${i}" class="${i ? "" : "on"}" aria-label="Story ${i + 1}"></button>`).join("")}</span>
        <span class="gz-car-n">1 / ${all.length}</span><button class="gz-car-btn" data-car="1" aria-label="Next story">›</button></div></div>`;
  return `<div class="gz-front">${banner}${top.length ? `<div class="gz-stories"><div class="gz-stories-in">${top.map(card).join("")}</div></div>` : ""}
    <p class="gz-more"><a href="${listsHref}">Every result, record, sale and staff move, and the races coming up, on the Results &amp; lists page →</a></p></div>`;
}

// 16.11.2: the front page's banner: scroll or swipe it, use ‹ ›, the dots, or ←/→; it turns over by itself until you do
const CAR_POS = {};      // (16.17.2) which slide a remembering slider was on: {key: the id on that slide}
function gzCarGo(car, i, user) {
  const tr = car.querySelector(".gz-car-track"), n = tr.children.length;
  if (!n) return;
  if (user) car.dataset.stop = "1";
  i = ((i % n) + n) % n;
  tr.scrollTo({ left: i * tr.clientWidth, behavior: "smooth" });
}
const gzCarAt = (car) => { const tr = car.querySelector(".gz-car-track"); return Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); };
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-car], [data-car-to]");
  const car = b && b.closest(".gz-car");
  if (!car) return;
  gzCarGo(car, b.dataset.carTo != null ? +b.dataset.carTo : gzCarAt(car) + +b.dataset.car, true);
});
document.addEventListener("keydown", (e) => {
  const car = document.querySelector(".gz-car");
  if (!car || (e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.target.closest("input, textarea, select, [contenteditable]")) return;
  gzCarGo(car, gzCarAt(car) + (e.key === "ArrowRight" ? 1 : -1), true);
});
document.addEventListener("scroll", (e) => {
  const tr = e.target && e.target.classList && e.target.classList.contains("gz-car-track") ? e.target : null;
  if (!tr) return;
  const car = tr.closest(".gz-car"), i = gzCarAt(car);
  if (car.dataset.key && tr.children[i] && tr.children[i].dataset.id) CAR_POS[car.dataset.key] = tr.children[i].dataset.id;
  car.querySelectorAll(".gz-car-dots button").forEach((b, k) => b.classList.toggle("on", k === i));
  const lab = car.querySelector(".gz-car-n");
  if (lab) lab.textContent = `${i + 1} / ${tr.children.length}`;
}, { capture: true, passive: true });
["wheel", "touchstart", "pointerdown"].forEach((t) => document.addEventListener(t, (e) => {
  const car = e.target.closest && e.target.closest(".gz-car");
  if (car && (t !== "wheel" || Math.abs(e.deltaX) > Math.abs(e.deltaY))) car.dataset.stop = "1";
}, { passive: true, capture: true }));
setInterval(() => {
  const car = document.querySelector(".gz-car");
  if (!car || car.dataset.stop || document.hidden || car.matches(":hover") || car.contains(document.activeElement)) return;
  gzCarGo(car, gzCarAt(car) + 1, false);
}, 9000);

// the second page: short lists of everything in the edition
function newsLists(d, N, nm) {
  const R = d.results || [];
  const date = (ts) => fDate(ts);
  const story = (e, cls = "") => `<li class="${cls}"><span class="np-k">${esc(NEWS_KICK[e.type] || "")}</span>${newsText(e, N)} <span class="np-when">${date(e.date)}</span></li>`;
  const sec = (title, body, cls = "") => (body ? `<section class="np-sec ${cls}"><h2>${title}</h2>${body}</section>` : "");
  const ul = (items, fn = story) => (items && items.length ? `<ul class="np-list">${items.map((e) => fn(e)).join("")}</ul>` : "");
  const n = d.numbers || {};
  const figs = [["Races run", fNum(n.races)], ["Prize money", fMoneyShort(n.prize)], ["Group & Listed winners", fNum(n.group_wins)], ["Horses sold", fNum(n.sales)],
    ["Spent on horses", fMoneyShort(n.sales_total)], ["Foals born", fNum(n.born)], ["Injuries & illnesses", fNum(n.injuries)], ["Deaths", fNum(n.deaths)],
    ["Staff hired", fNum(n.hired)], ["Staff let go", fNum(n.fired)], ["Shares traded", fMoneyShort(n.shares_traded)], ["Raised by stables", fMoneyShort(n.shares_raised)]];
  const numbers = `<section class="np-sec np-box"><h2>By the numbers</h2><dl>${figs.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></section>`;
  const resultRow = (r) => `<li><span class="np-k">${esc(r.type === "listed" ? "LR" : r.type || "")}</span>${L.race(r.race_id, r.name)} <span class="muted">· ${esc(r.course || "")}</span> — ${nm("horse", r.horse_id) || newsNoName(r.horse_id)}
    <span class="np-when">${date(r.date)}${r.jockey_id ? " · " + nm("person", r.jockey_id) : ""} · ${fMoneyShort(r.purse)}</span></li>`;
  const sale = (e) => `<li><span class="np-k">${fMoneyShort(e.price)}</span>${newsText(e, N)} <span class="np-when">${date(e.date)}</span></li>`;
  const honour = (h) => `<li><span class="np-k">${esc(h.label)}</span>${nm(h.etype, h.eid) || "—"}</li>`;
  const sireRow = (r) => `<li><span class="np-k">${fMoneyShort(r.prize)}</span>${nm("horse", r.sire_id) || newsNoName(r.sire_id)}<span class="np-when">${fNum(r.wins)} win${r.wins === 1 ? "" : "s"} from ${fNum(r.starts)} starts · ${fNum(r.runners)} runner${r.runners === 1 ? "" : "s"}</span></li>`;
  const place = (n) => (n === 1 ? "won" : n ? ordinal(n) : "ran");
  const topRun = (r) => `<li><span class="np-k">${fNum(r.rating)}</span>${nm("horse", r.horse_id) || newsNoName(r.horse_id)} ${place(r.rank)} the ${L.race(r.race_id, r.name)}
    <span class="np-when">${date(r.date)}${r.type ? " · " + esc(r.type === "listed" ? "LR" : r.type) : ""} · ${esc(r.course || "")}${r.jockey_id ? " · " + nm("person", r.jockey_id) : ""}</span></li>`;
  const secs = newsSecs;
  const record = (r) => `<li><span class="np-k">${secs(r.time)}</span>${nm("horse", r.horse_id) || newsNoName(r.horse_id)} set a new record at ${L.course(r.course_id, r.course)}, ${fNum(r.distance)} m ${esc(r.track || "")}
    <span class="np-when">${date(r.date)} · was ${secs(r.prev_best)} (${(r.prev_best - r.time).toFixed(2)}s faster)${r.jockey_id ? " · " + nm("person", r.jockey_id) : ""}</span></li>`;
  const up = (r) => `<li><span class="np-k">${esc(r.type)}</span>${L.race(r.id, r.name)} <span class="muted">· ${esc(r.course || "")}</span><span class="np-when">${date(r.date)} · ${fMoneyShort(r.purse)}</span></li>`;
  const Y = d.yours || {}, H = d.health || {}, S = d.staff || {};
  const health = ul(H.deaths) + ul(H.disasters) + ul(H.serious) +
    `<p class="np-foot">${fNum(H.injuries)} injuries and ${fNum(H.illnesses)} illnesses reported${H.pregnancy_losses ? `, and ${fNum(H.pregnancy_losses)} mares lost a foal` : ""}.</p>`;
  // three columns, each its own beat (16.11.2): the racing, the yards and their people, the money
  const col = (cls, title, sub, body) => `<div class="gz-col ${cls}"><div class="gz-col-head"><h3>${title}</h3><span>${sub}</span></div>${body || '<p class="np-foot">Nothing to report.</p>'}</div>`;
  const more = (xs, fn, n, what) => (xs && xs.length > n ? `<details class="np-more"><summary>${fNum(xs.length - n)} more ${what}</summary>${ul(xs.slice(n), fn)}</details>` : "");
  const track = sec("Results", (ul(R.slice(0, 12), resultRow) + more(R, resultRow, 12, "results")) || '<p class="np-foot">No Group or Listed races in this edition.</p>') +
    (d.upcoming && d.upcoming.length ? sec("Coming up", ul(d.upcoming, up)) : "") +
    sec("Top rated runs", ul(d.top_runs, topRun) + (d.top_runs && d.top_runs.length ? '<p class="np-foot">The game\'s race rating for each run.</p>' : "")) +
    sec("Records broken", ul(d.records, record) + (d.records_count > (d.records || []).length ? `<p class="np-foot">The ${d.records.length} biggest of ${fNum(d.records_count)} track records broken.</p>` : "")) +
    sec("Honours", ul(d.honours, honour));
  // the share market (16.12)
  const SH = d.shares || {};
  const pct = (x) => `${x > 0 ? "+" : ""}${fNum(x * 100, 1)}%`;
  const mover = (m) => `<li><span class="np-k ${m.change > 0 ? "np-up" : "np-down"}">${pct(m.change)}</span>${nm("stable", m.stable_id) || "A stable"}
    <span class="np-when">${fMoney(m.before)} → ${fMoney(m.after)} · worth ${fMoneyShort(m.cap)}</span></li>`;
  const trade = (t) => `<li><span class="np-k">${fMoneyShort(t.total)}</span>${nm("person", t.buyer_id) || "An investor"} bought ${fNum(t.shares)} ${nm("stable", t.stable_id) || ""} shares
    from ${nm("person", t.seller_id) || "a shareholder"} <span class="np-when">${fDate(t.date)} · ${fMoney(t.price)} each${t.type !== "purchase" ? " · " + esc(t.kind) : ""}</span></li>`;
  const raise = (r) => `<li><span class="np-k">${fMoneyShort(r.total)}</span>${nm("stable", r.stable_id) || "A stable"} · ${esc(r.kind)}
    <span class="np-when">${fNum(r.shares)} new shares to ${fNum(r.buyers)} investor${r.buyers === 1 ? "" : "s"} · ${fDate(r.date)}</span></li>`;
  const float = (f) => `<li><span class="np-k">Float</span>${nm("stable", f.stable_id) || "A stable"} offers ${fNum(f.shares)} shares at ${fMoney(f.price)}
    <span class="np-when">${fDate(f.date)} · closes ${fDate(f.deadline)}</span></li>`;
  const shWhen = SH.from_date ? `Share prices ${fDate(SH.from_date)} → ${fDate(SH.to_date)} (the game values stables on the 1st of each month); the smallest quarter of companies left out.` : "";
  const market = (SH.risers || []).length || (SH.fallers || []).length || (SH.trades || []).length || (SH.raises || []).length || (SH.floats || []).length
    ? sec("Share market", (SH.risers && SH.risers.length ? `<h4 class="np-sub">Risers</h4>${ul(SH.risers, mover)}` : "") +
        (SH.fallers && SH.fallers.length ? `<h4 class="np-sub">Fallers</h4>${ul(SH.fallers, mover)}` : "") + (shWhen ? `<p class="np-foot">${shWhen}</p>` : "") +
        (SH.trades && SH.trades.length ? `<h4 class="np-sub">Share deals</h4>${ul(SH.trades, trade)}<p class="np-foot">${fNum(SH.traded)} deals worth ${fMoneyShort(SH.traded_value)}.</p>` : "") +
        (SH.raises && SH.raises.length ? `<h4 class="np-sub">Money raised</h4>${ul(SH.raises, raise)}` : "") +
        (SH.floats && SH.floats.length ? `<h4 class="np-sub">New floats</h4>${ul(SH.floats, float)}` : ""))
    : "";
  const yourShares = (SH.yours || []).length ? `<h4 class="np-sub">Your share price${SH.yours.length > 1 ? "s" : ""}</h4>${ul(SH.yours, mover)}` : "";
  const yards = sec("Your corner", ul(Y.wins, resultRow) + ul(Y.stories) + yourShares, "np-you") +
    sec("Comings and goings", ul(S.moves) + `<p class="np-foot">${fNum(S.hired)} hired · ${fNum(S.fired)} let go · ${fNum(S.resigned)} resigned.</p>`) +
    sec("Vets' report", health);
  const money = numbers +
    sec("Sales ring", ul((d.sales || {}).top, sale) + ((d.sales || {}).count > 10 ? `<p class="np-foot">${fNum(d.sales.count)} horses changed hands for ${fMoneyShort(d.sales.total)}.</p>` : "")) +
    market +
    sec("Leading sires", ul(d.sires, sireRow) + (d.sires && d.sires.length ? '<p class="np-foot">By their foals\' prize money in this edition.</p>' : "")) +
    ((d.births || {}).count || ((d.births || {}).stories || []).length ? sec("Births", ul(d.births.stories) + `<p class="np-foot">${fNum(d.births.count)} foals born.</p>`) : "") +
    sec("Business", ul(d.deals));
  return `<div class="gz-lists gz-3col">
      ${col("gz-col-track", "On the track", "Results, races coming up, ratings, records and honours", track)}
      ${col("gz-col-yard", "Stables &amp; people", "Your corner, staff moves and the vets", yards)}
      ${col("gz-col-money", "Bloodstock &amp; business", "The numbers, sales, the share market, sires, foals and deals", money)}
    </div>`;
}

// ------------------------------------------------------------------ racecourses
async function coursesPage(route) {
  const data = await api("courses?" + new URLSearchParams(withSize(route.q)));
  const q = route.q;
  return `<div class="page-head"><div><h1>Racecourses</h1><div class="sub">${fNum(data.total)} racecourses</div></div></div>
    <section class="panel"><div class="filters">${searchBox(q, "Search courses or towns")}${select("country", q, [["", "Any country"]].concat(data.countries.map((c) => [c, c])))}</div>
    ${table([
      { h: "Racecourse", f: (r) => L.course(r.id, r.name) }, { h: "Town", f: (r) => esc(r.city || "") }, { h: "Country", f: (r) => esc(r.country || "") },
      { h: "Surface", f: (r) => esc(r.surface || "—") }, { h: "Direction", f: (r) => esc(r.direction || "—") },
      { h: "Capacity", cls: "num", f: (r) => fNum(r.capacity) }, { h: "Owner", f: (r) => L.stable(r.owner_id, r.owner) },
    ], data.rows, { empty: "No matches." })}${pager(data)}</section>`;
}

// ------------------------------------------------------------------ a racecourse's tabs (16.7.8)
function courseHead(d, on) {
  const c = d.course, id = c.racecourse_racecourse_id;
  const tab = (k, label) => `<a href="#/course/${id}${k ? "/" + k : ""}" class="${on === (k || "overview") ? "on" : ""}">${label}</a>`;
  return `<div class="page-head"><div><div class="crumb"><a href="#/courses">Racecourses</a></div>
    <h1>${esc(c.racecourse_name)}</h1><div class="sub">${esc(c.racecourse_location_city || "")}, ${esc(c.racecourse_location_country || "")}
    ${c.racecourse_nickname ? " · “" + esc(c.racecourse_nickname) + "”" : ""}${d.owner ? ` · owned by ${L.stable(d.owner.id, d.owner.name)}` : ""}</div>${removedNote(d)}</div>
    <a class="btn" href="#/races?course=${id}&when=all">All races here</a></div>
    <div class="subtabs">${tab("", "Overview")}${tab("upcoming", "Upcoming races")}${tab("results", "Results")}${tab("records", "Track records")}${tab("sectionals", "Sectional records")}${tab("trials", "Trials")}${tab("finances", "Finances")}</div>`;
}
async function courseTabPage(route) {
  const id = route.parts[1], on = route.parts[2];
  if (!on) return coursePage(id);
  if (on === "upcoming" || on === "results") return courseRacesPage(route);
  if (on === "finances") return courseFinancePage(route);
  if (on === "trials") return courseTrialsPage(route);
  const d = await api("course/" + id);
  if (on === "records") return courseHead(d, "records") + trackRecordsPanel(d, d.course);
  if (on === "sectionals") return courseHead(d, "sectionals") + sectionRecordsPanel(d, d.course);
  return coursePage(id, d);
}
async function courseRacesPage(route) {
  const id = route.parts[1], upcoming = route.parts[2] === "upcoming";
  const q = { ...route.q, course: id, when: upcoming ? "upcoming" : "past" };
  const [d, data] = await Promise.all([
    api("course/" + id),
    api("races?" + new URLSearchParams(withSize(q))),
  ]);
  return listPage({
    title: upcoming ? "Upcoming races" : "Results", noun: "races", endpoint: "races", defaultSort: "date", ascDefault: ["name"], noHead: true, head: courseHead(d, upcoming ? "upcoming" : "results"), data,
    filters: (q) => searchBox(q, "Search races") +
      select("type", q, [["", "Any type"], ["G1", "Group 1"], ["G2", "Group 2"], ["G3", "Group 3"], ["listed", "Listed"], ["stakes", "Stakes"], ["open", "Open"], ["allowance", "Allowance"], ["juvenile", "Juvenile"], ["maiden", "Maiden"]]),
    cols: [
      { h: "Date", sort: "date", cls: "nowrap", f: (r) => fDateTime(r.race_time) },
      { h: "Race", sort: "name", f: (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}` },
      { h: "Distance", sort: "distance", cls: "num", f: (r) => fDist(r.distance) },
      { h: "Purse", sort: "purse", cls: "num", f: (r) => fMoney(r.purse) },
      { h: upcoming ? "Entries" : "Runners", cls: "num", f: (r) => (r.runners ? fNum(r.runners) : '<span class="muted">—</span>') },
    ].concat(upcoming ? [] : [
      { h: "Winner", f: (r) => L.horse(r.winner_id, r.winner_name, '<span class="muted">—</span>') },
      { h: "Jockey", f: (r) => (r.winner_jockey_id ? L.person(r.winner_jockey_id, r.winner_jockey) : '<span class="muted">—</span>') },
      { h: "Stable", f: (r) => (r.winner_stable_id ? L.stable(r.winner_stable_id, r.winner_stable) : '<span class="muted">—</span>') },
      { h: "Time", cls: "num", f: (r) => (isNum(r.winner_time) ? fTime(r.winner_time) : '<span class="muted">—</span>') },
    ]),
  }, { parts: route.parts, q });
}

// ------------------------------------------------------------------ charts for money pages (16.7.9)
// Column charts (grouped or stacked), a profit chart (blue above zero, red below), ranked meter lists, a split bar and
// deltas. Colours are CSS variables (--viz-*, light and dark steps of a colour-blind-checked palette); text never wears
// a series colour; every chart has a legend for two or more series and a table of the same numbers beside it; hovering
// (or tabbing to) a column shows every series at that point.
const VZ = new Map();
let VZ_N = 0;
function vzNice(lo, hi) {
  const guess = (hi - lo || 1) / 4, pow = Math.pow(10, Math.floor(Math.log10(guess)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((x) => x >= guess);
  const min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step, ticks = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.abs(t) < step / 1e6 ? 0 : t);
  return { min, max, ticks };
}
// a column from the baseline to v, 4px rounded at its data end, square at the baseline
function vzCol(x, w, yBase, yEnd, round = true) {
  const h = Math.abs(yEnd - yBase);
  if (h < 0.5) return "";
  const r = round ? Math.min(4, w / 2, h) : 0, up = yEnd < yBase, top = Math.min(yBase, yEnd), bot = Math.max(yBase, yEnd);
  if (!r) return `M${x},${top}h${w}v${h}h${-w}z`;
  return up ? `M${x},${bot}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bot}Z`
    : `M${x},${top}V${bot - r}Q${x},${bot} ${x + r},${bot}H${x + w - r}Q${x + w},${bot} ${x + w},${bot - r}V${top}Z`;
}
// opts: labels (x), series [{name, color, values}], stacked, signed (one series coloured by sign), fmt (axis), tip (values),
// total (label for a total row in the hover), long (full labels for the hover), height
function colChart(o) {
  const labels = o.labels || [], series = (o.series || []).filter((s) => s.values.some((v) => isNum(v) && v)), fmt = o.fmt || fMoneyShort, tip = o.tip || fMoney;
  if (!labels.length || !series.length) return `<div class="empty">${o.empty || "No money recorded in this period."}</div>`;
  const W = o.w || (o.wide ? 1240 : 600), H = o.height || 230, padL = 60, padR = 6, padT = 12, padB = 26, plotW = W - padL - padR, plotH = H - padT - padB;
  let lo = 0, hi = 0;
  labels.forEach((_, i) => {
    if (o.stacked) {
      let pos = 0, neg = 0;
      series.forEach((s) => { const v = s.values[i] || 0; if (v >= 0) pos += v; else neg += v; });
      hi = Math.max(hi, pos); lo = Math.min(lo, neg);
    } else series.forEach((s) => { const v = s.values[i]; if (isNum(v)) { hi = Math.max(hi, v); lo = Math.min(lo, v); } });
  });
  const sc = vzNice(lo, hi), y = (v) => padT + ((sc.max - v) / (sc.max - sc.min || 1)) * plotH, band = plotW / labels.length;
  const nb = o.stacked ? 1 : series.length, bw = Math.max(3, Math.min(24, (band * 0.72 - (nb - 1) * 2) / nb));
  const id = "vz" + ++VZ_N;
  let g = "";
  sc.ticks.forEach((t) => { g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${padL - 8}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`; });
  let marks = "";
  const every = Math.ceil(labels.length / (o.wide ? 24 : 12));
  labels.forEach((lab, i) => {
    const cx = padL + band * i + band / 2;
    if (o.stacked) {
      let pos = 0, neg = 0;
      const segs = series.map((s) => ({ s, v: s.values[i] || 0 })).filter((x) => x.v);
      const lastPos = segs.filter((x) => x.v > 0).pop(), lastNeg = segs.filter((x) => x.v < 0).pop();
      segs.forEach((x) => {
        const from = x.v > 0 ? pos : neg, to = from + x.v;
        if (x.v > 0) pos = to; else neg = to;
        const isEnd = x === lastPos || x === lastNeg;
        const y0 = y(from) + (from === 0 ? 0 : (x.v > 0 ? -1 : 1)), y1 = y(to) + (isEnd ? 0 : (x.v > 0 ? 1 : -1));     // 2px surface gap between segments
        marks += `<path d="${vzCol(cx - bw / 2, bw, y0, y1, isEnd)}" style="fill:${x.s.color}"/>`;
      });
    } else {
      const x0 = cx - (nb * bw + (nb - 1) * 2) / 2;
      series.forEach((s, k) => {
        const v = s.values[i];
        if (!isNum(v) || !v) return;
        const col = o.signed ? (v < 0 ? "var(--viz-8)" : "var(--viz-1)") : s.color;
        marks += `<path d="${vzCol(x0 + k * (bw + 2), bw, y(0), y(v))}" style="fill:${col}"/>`;
      });
    }
    marks += `<rect class="band" data-vz="${id}" data-i="${i}" tabindex="0" x="${padL + band * i}" y="${padT}" width="${band}" height="${plotH}" aria-label="${esc(lab)}"/>`;
    if (i % every === 0 || i === labels.length - 1) g += `<text class="xl" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>`;
  });
  g += `<line class="base" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>`;
  VZ.set(id, { labels: o.long || labels, series, tip, total: o.total, signed: o.signed });
  const legend = series.length > 1 ? `<div class="vz-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  return `<div class="vz"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || "Chart")}"><g>${g}</g><g>${marks}</g></svg>${legend}</div>`;
}
function vzTipHtml(d, i) {
  let h = `<div class="h">${esc(d.labels[i])}</div>`, total = 0;
  d.series.forEach((s) => {
    const v = s.values[i];
    if (!isNum(v) || (!v && d.series.length > 2)) return;     // a stack's empty parts are left out
    total += v;
    const col = d.signed ? (v < 0 ? "var(--viz-8)" : "var(--viz-1)") : s.color;
    h += `<div class="r"><i style="background:${col}"></i><span>${esc(s.name)}</span><b>${esc(d.tip(v))}</b></div>`;
  });
  if (d.total) h += `<div class="r t"><i></i><span>${esc(d.total)}</span><b>${esc(d.tip(total))}</b></div>`;
  return h;
}
let VZ_TIP = null, VZ_RAF = 0, VZ_EV = null, VZ_LAST_EL = null, VZ_W = 0, VZ_H = 0;
function vzTip() {
  if (!VZ_TIP) {
    VZ_TIP = document.createElement("div");
    VZ_TIP.className = "vz-tip";
    document.body.appendChild(VZ_TIP);
  }
  return VZ_TIP;
}
function vzHide() {
  if (VZ_RAF) { cancelAnimationFrame(VZ_RAF); VZ_RAF = 0; }
  VZ_EV = null;
  if (VZ_TIP && VZ_TIP.style.display !== "none") {
    VZ_TIP.style.display = "none";
    VZ_LAST_EL = null;
  }
}
function vzShow(el, x, y) {
  const d = VZ.get(el.dataset.vz);
  if (!d) return;
  const t = vzTip();
  if (VZ_LAST_EL !== el || t.style.display === "none") {
    VZ_LAST_EL = el;
    t.innerHTML = vzTipHtml(d, +el.dataset.i);
    t.style.display = "block";
    const r = t.getBoundingClientRect();
    VZ_W = r.width;
    VZ_H = r.height;
  }
  t.style.left = Math.min(window.innerWidth - VZ_W - 8, x + 14) + "px";
  t.style.top = Math.max(8, Math.min(window.innerHeight - VZ_H - 8, y - VZ_H / 2)) + "px";
}
document.addEventListener("pointermove", (e) => {
  if (!VZ.size) return;
  const el = e.target.closest && e.target.closest("[data-vz]");
  if (!el) { vzHide(); return; }
  VZ_EV = { el, x: e.clientX, y: e.clientY };
  if (!VZ_RAF) {
    VZ_RAF = requestAnimationFrame(() => {
      VZ_RAF = 0;
      if (VZ_EV && VZ_EV.el.isConnected) vzShow(VZ_EV.el, VZ_EV.x, VZ_EV.y);
      else vzHide();
    });
  }
});
document.addEventListener("focusin", (e) => {
  const el = e.target.closest && e.target.closest("[data-vz]");
  if (el) { const r = el.getBoundingClientRect(); vzShow(el, r.right, r.top + r.height / 2); }
});
document.addEventListener("focusout", vzHide);
// ranked bars, one hue: name, bar, amount and share (largest first)
function meterList(rows, o = {}) {
  const list = rows.filter((r) => isNum(r.value) && r.value).sort((a, b) => b.value - a.value);
  if (!list.length) return `<div class="empty">${o.empty || "None in this period."}</div>`;
  const max = Math.max(...list.map((r) => Math.abs(r.value))), color = o.color || "var(--viz-1)";
  return `<div class="meters">${list.map((r) => `<div class="meter-row"><div class="n">${esc(r.name)}${r.note ? `<small>${r.note}</small>` : ""}</div>
    <div class="track" role="img" aria-label="${esc(r.name)}: ${esc((o.fmt || fMoney)(r.value))}"><div class="fill" style="width:${(100 * Math.abs(r.value)) / max}%;background:${r.color || color}"></div></div>
    <div class="v">${(o.fmt || fMoney)(r.value)}${isNum(r.share) ? `<small>${Math.round(r.share * 100)}%</small>` : ""}</div></div>`).join("")}</div>`;
}
// one whole split into parts: each part's share printed on it where it fits, a legend of names
function splitBar(parts, o = {}) {
  const list = parts.filter((p) => p.value > 0), tot = list.reduce((a, p) => a + p.value, 0);
  if (!tot) return "";
  return `<div class="split-bar" role="img" aria-label="${esc(list.map((p) => `${p.name} ${Math.round((100 * p.value) / tot)}%`).join(", "))}">${list.map((p) => {
    const pc = (100 * p.value) / tot;
    return `<div class="${p.dark ? "dk" : ""}" style="flex:${p.value} 1 0;background:${p.color}" title="${esc(p.name)}: ${esc((o.fmt || fMoney)(p.value))} (${Math.round(pc)}%)">${pc >= 9 ? Math.round(pc) + "%" : ""}</div>`;
  }).join("")}</div><div class="vz-legend">${list.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.name)}</span>`).join("")}</div>`;
}
// change against an earlier period, with an arrow so it isn't colour alone
function deltaHtml(cur, prev, o = {}) {
  if (!isNum(cur) || !isNum(prev) || !prev) return "";
  const ch = (cur - prev) / Math.abs(prev), up = ch > 0.005, down = ch < -0.005, good = o.lowerIsBetter ? down : up, bad = o.lowerIsBetter ? up : down;
  return `<span class="delta ${good ? "good" : bad ? "bad" : "flat"}">${up ? "▲" : down ? "▼" : "■"} ${Math.abs(ch) < 10 ? Math.round(Math.abs(ch) * 100) + "%" : "×" + fNum(Math.abs(cur / prev), 1)} ${esc(o.vs || "vs the 12 months before")}</span>`;
}
const ordinal = (n) => { const sfx = ["th", "st", "nd", "rd"], v = n % 100; return n + (sfx[(v - 20) % 10] || sfx[v] || sfx[0]); };
const placeText = (p) => (p ? `${ordinal(p[0])} of ${fNum(p[1])}` : "—");
// the income types, each always the same colour; the rare ones go to Other
const INCOME_COLOR = { "Tickets": "var(--viz-1)", "Food, drink & parking": "var(--viz-2)", "Media rights": "var(--viz-3)", "Betting commission": "var(--viz-4)", "Sponsorship": "var(--viz-5)", "Subsidy": "var(--viz-6)", "Fees": "var(--viz-7)" };
function incomeGroup(cat) { return cat === "Sponsor event bonuses" ? "Sponsorship" : INCOME_COLOR[cat] ? cat : "Other"; }
function incomeStack(rows) {
  const names = Object.keys(INCOME_COLOR).concat(["Other"]);
  return names.map((n) => ({ name: n, color: INCOME_COLOR[n] || "var(--viz-other)",
    values: rows.map((r) => Object.entries(r.income_cats || {}).reduce((a, [c, v]) => a + (incomeGroup(c) === n ? v : 0), 0)) }));
}

// ------------------------------------------------------------------ 16.16: the horses on a stable's Overview
// A slider of the stable's horses (racing first: their record and their G1, G2, G3, Listed and Stakes wins split out, and
// their biggest wins), or the same in a table; the record over whole careers or only the races run for this stable.
function stableHorsesShow(sid, d, sh, hat, hview, q) {
  const list = ((sh && sh.rows) || []).slice();
  const thisOnly = hat === "this";
  const earn = (r) => r.earnings || 0;
  list.sort((a, b) => (b.g1 - a.g1) || (b.g2 - a.g2) || (b.g3 - a.g3) || (earn(b) - earn(a)) || ((b.rating || 0) - (a.rating || 0)));
  const bar = `<div class="filters sh-filters"><span class="sh-grp"><span class="sh-l">Show</span>${viewSeg("hview", q, [["slider", "Slider"], ["table", "Table"]], "slider")}</span>
    <span class="sh-grp"><span class="sh-l">Record</span>${seg("hat", q, [["", "Whole career"], ["this", "Only for this stable"]], "")}</span></div>`;
  const g = (n, label, cls) => `<div class="sl-g ${cls}${n ? "" : " zero"}"><b>${fNum(n || 0)}</b><span>${label}</span></div>`;
  const plural = (n, w) => `${fNum(n || 0)} ${w}${n === 1 ? "" : "s"}`;
  const groups = (k) => [["G1", k.g1], ["G2", k.g2], ["G3", k.g3], ["LR", k.listed]].filter(([, n]) => n > 0).map(([gr, n]) => (n > 1 ? `${gr} ×${n}` : gr)).join(", ");
  // one horse to a page, set out like the paper's stallion advertisements (16.17)
  const ad = (r, n) => {
    const p = horsePic(r.id), male = r.sex === "Male" || /stallion|colt|gelding/i.test(r.gender || "");
    const pic = p ? horsePicBox(r.id, "sr-pic") : `<div class="sr-art"><span class="sr-art-k">Form</span><span class="sr-art-fee">${esc(r.form || "—")}</span><span class="sr-art-s">${esc(r.color || "")}</span></div>`;
    const wins = (r.big_wins || []).slice(0, 5).map((w) => `<li>${grade(w.type)} ${L.race(w.race_id, w.name)} <span class="sr-g">${fDate(w.date)}${w.prize ? " · " + fMoneyShort(w.prize) : ""}</span></li>`).join("");
    const b = r.breeding;
    const kids = b && b.kids && b.kids.length ? `<ul>${b.kids.map((k) => `<li>${L.horse(k.id, k.name)} <span class="sr-g">${groups(k) || plural(k.wins, "win")} · ${fMoneyShort(k.earnings)}</span></li>`).join("")}</ul>` : "";
    const breeding = b ? `<div class="sh-breed"><div class="sh-bstats"><h3>${male ? "Stud record" : "Breeding record"}</h3>
        <p>${plural(b.foals, "foal")}${b.pending ? ` (${fNum(b.pending)} on the way${b.due && !male ? `, due ${fDate(b.due)}` : ""})` : ""} · ${fNum(b.winners)} winners from ${plural(b.runners, "runner")}<br>
          ${fMoneyShort(b.earnings)} won by ${male ? "his" : "her"} foals${male && r.stud_fee ? ` · stud fee ${fMoneyShort(r.stud_fee)}` : ""}<br>
          <b>G1 winners: ${fNum(b.g1_winners)}</b>${b.g1_wins ? ` (${fNum(b.g1_wins)} G1 wins)` : ""} · <b>Other Group &amp; listed winners: ${fNum(b.other_gl)}</b></p></div>
        <div class="sh-bkids"><h3>Best offspring</h3>${kids || '<p class="np-foot">None has won yet.</p>'}</div></div>` : "";
    return `<article class="sr-ad sr-big sh-ad" data-snap-name="${esc(r.name || "")}">
      <div class="sr-snap" data-snap-skip><button class="btn sm" data-snap="gallery" data-hid="${r.id}" data-tip="Take a picture of this box and keep it in ${esc(r.name || "the horse")}'s gallery">${ICON_PHOTO}Save to gallery</button><button class="btn sm" data-snap="download" data-hid="${r.id}" data-tip="Take a picture of this box and download it (PNG)">${ICON_DL}Download</button></div>
      <div class="sr-rank" data-snap-skip>${n} of ${list.length}</div>
      <header class="sr-head"><h2>${L.horse(r.id, r.name)}</h2><div class="sr-sub">${esc(r.color || "")} · ${esc(r.gender || "")} · ${fNum(age(r.birth, r.died))} years old</div>
        ${r.sire || r.dam ? `<div class="sr-sub sr-par">by ${r.sire_id > 0 ? L.horse(r.sire_id, r.sire || "unknown") : "unknown"} out of ${r.dam_id > 0 ? L.horse(r.dam_id, r.dam || "unknown") : "unknown"}</div>` : ""}</header>
      <div class="sr-body sh-body">
        <figure class="sr-fig">${pic}</figure>
        <div class="sh-side">
          <div class="sh-rc"><h3>Racing career${thisOnly ? " <span class=\"sr-g\">for this stable</span>" : ""}</h3>
            <p>${plural(r.starts, "start")} · ${plural(r.wins, "win")}${r.starts ? ` (${pct(r.wins || 0, r.starts)})` : ""} · ${plural(r.seconds, "second")} · ${plural(r.thirds, "third")}<br>
              ${fMoneyShort(earn(r))} ${thisOnly ? "in prize money" : "in career earnings"} · rated ${isNum(r.rating) ? fNum(r.rating) : "—"}${r.peak ? ` (peak ${fNum(r.peak)})` : ""} · form ${esc(r.form || "—")}</p></div>
          <div class="sl-gs sl-gs-sm">${g(r.g1, "G1", "g1")}${g(r.g2, "G2", "g2")}${g(r.g3, "G3", "g3")}${g(r.listed, "Listed", "lr")}${g(r.stakes, "Stakes", "sk")}</div>
          <div class="sr-kids sh-wins"><h3>Top races won</h3>${wins ? `<ul>${wins}</ul>` : `<p class="np-foot">${r.starts ? "No Group, Listed or Stakes wins yet." : "Hasn't raced yet."}</p>`}</div>
        </div>
      </div>
      ${breeding}
      <footer class="sr-foot"><span class="sr-fee">Value ${fMoneyShort(r.value)}</span><span class="sr-prov">${isNum(r.condition) ? `${fNum(r.condition)}% fit` : ""}${r.stable_id && +r.stable_id !== +sid ? ` · now at ${L.stable(r.stable_id, r.stable)}` : ""}</span></footer>
    </article>`;
  };
  let body;
  if (!list.length) body = '<div class="empty">No horses.</div>';
  else if (hview === "table") {
    body = table([
      { h: "Horse", f: (r) => L.horse(r.id, r.name) }, { h: "Age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) }, { h: "Sex", f: (r) => esc(r.gender || "") },
      { h: "Rating", cls: "num", f: (r) => fNum(r.rating) }, { h: "Form", f: (r) => esc(r.form || "") },
      { h: "Races", cls: "num", f: (r) => fNum(r.starts || 0) }, { h: "Wins", cls: "num", f: (r) => fNum(r.wins || 0) },
      { h: "Win %", cls: "num", f: (r) => (r.starts ? pct(r.wins || 0, r.starts) : '<span class="muted">—</span>') },
      { h: '<span data-tip="Placings: 2nd and 3rd places">Places</span>', cls: "num", f: (r) => fNum(r.places || 0) },
      { h: "G1", cls: "num", f: (r) => fNum(r.g1 || 0) }, { h: "G2", cls: "num", f: (r) => fNum(r.g2 || 0) }, { h: "G3", cls: "num", f: (r) => fNum(r.g3 || 0) },
      { h: "Listed", cls: "num", f: (r) => fNum(r.listed || 0) },
      { h: '<span data-tip="Wins in Stakes races (the class below Listed)">Stakes</span>', cls: "num", f: (r) => fNum(r.stakes || 0) },
      { h: "Foals", cls: "num", f: (r) => (r.breeding ? fNum(r.breeding.foals) : '<span class="muted">—</span>') },
      { h: '<span data-tip="What its foals have won">Foals\' earnings</span>', cls: "num", f: (r) => (r.breeding ? fMoneyShort(r.breeding.earnings) : '<span class="muted">—</span>') },
      { h: "Condition", cls: "num", f: (r) => (isNum(r.condition) ? fNum(r.condition) + "%" : "—") }, { h: "Value", cls: "num", f: (r) => fMoneyShort(r.value) },
      { h: thisOnly ? '<span data-tip="Prize money won while running for this stable">Prize money</span>' : "Earnings", cls: "num", f: (r) => fMoney(earn(r)) },
    ], list, { wide: true, tcls: "ht-compact", empty: "No horses." });
  } else {
    // (16.17.2) stays on the same horse when Record or Show changes
    const key = "stable-horses:" + sid, start = Math.max(0, list.findIndex((r) => String(r.id) === CAR_POS[key]));
    body = `<div class="gz-car sl-car gzv" aria-roledescription="carousel" data-key="${key}" data-start="${start}"${start ? ' data-stop="1"' : ""}><div class="gz-car-track">${list.map((r, i) => `<div class="gz-slide" data-id="${r.id}">${ad(r, i + 1)}</div>`).join("")}</div>
      ${list.length > 1 ? `<div class="gz-car-bar"><button class="gz-car-btn" data-car="-1" aria-label="Previous horse">‹</button>
        ${list.length <= 30 ? `<span class="gz-car-dots">${list.map((r, i) => `<button data-car-to="${i}" class="${i === start ? "on" : ""}" aria-label="${esc(r.name)}"></button>`).join("")}</span>` : ""}
        <span class="gz-car-n">${start + 1} / ${list.length}</span><button class="gz-car-btn" data-car="1" aria-label="Next horse">›</button></div>` : ""}</div>`;
  }
  const note = (thisOnly ? "Counting only races run for this stable · " : "") + (hview === "slider" ? "Best Group records first" : "Click a heading to sort");
  return `<section class="panel"><div class="panel-head"><h2>Horses <span class="muted small">${fNum(list.length)}</span></h2><span class="note">${note} · <a href="#/stable/${sid}/horses">Full records on Stable horses →</a></span></div>${bar}${body}</section>`;
}

// ------------------------------------------------------------------ 16.23: what each column means, on hover
// Every table's column headings (and chart legend names) get a short description when you point at them, from this
// list, unless the heading already has its own. Keys are the heading as shown, in lower case.
const COL_TIPS = {
  // horses and people
  "horse": "The horse. Click its name for its page.",
  "horses": "How many horses.",
  "name": "The name. Click it for its page where there is one.",
  "sex": "Colt, filly, gelding, mare or stallion.",
  "age": "Age in years, by today's game date (or at death for those that have died).",
  "born": "When it was born (game date).",
  "foaled": "When the foal was born (game date).",
  "colour": "Its coat colour.",
  "coat colour": "Its coat colour.",
  "sire": "Its father.",
  "dam": "Its mother.",
  "mare": "The mare (mother).",
  "foal": "The foal.",
  "stable": "The stable. Click it for its page.",
  "stable now": "The stable it's with now.",
  "owner": "Who owns it.",
  "owned": "How much or how many of it is owned.",
  "jockey": "The jockey who rode.",
  "jockeys": "How many jockeys.",
  "trainer": "The trainer.",
  "trainers": "How many trainers.",
  "managers": "How many managers.",
  "stablehands": "How many stablehands.",
  "scouts": "How many scouts.",
  "staff": "How many staff work there.",
  "role": "Their job or part in it.",
  "job": "The job.",
  "job now": "Their job today.",
  "relation": "How they're related.",
  "married": "Who they're married to.",
  "married to": "Who they're married to.",
  "languages": "Languages they speak.",
  "reputation": "How well thought of they are in racing (higher is better).",
  "fame": "How famous they are (higher is better).",
  "prestige": "How highly rated the stable or place is in the game (higher is better).",
  "legacy": "The stable's lasting standing in the game, built up over the years.",
  "experience": "The stable's experience points in the game.",
  "level": "Its level in the game; higher levels unlock more.",
  "gen": "Generation: 1 is the parents, 2 the grandparents, and so on back.",
  "generation": "How many generations back: 1 is the parents, 2 the grandparents, and so on.",
  "ancestor": "A horse in the family tree.",
  // racing record
  "starts": "How many races it ran in.",
  "races": "How many races.",
  "rides": "How many races they rode in.",
  "runs timed": "How many runs have times on record.",
  "wins": "How many races it won.",
  "total wins": "Wins added up across them all.",
  "jockey wins": "Wins as a jockey.",
  "trainer wins": "Wins as a trainer.",
  "2nd": "How many times it finished second.",
  "3rd": "How many times it finished third.",
  "2nds": "How many second places.",
  "3rds": "How many third places.",
  "places": "Second and third places.",
  "placed": "Share of rides that finished in the first three.",
  "win %": "Share of races won.",
  "strike": "Strike rate: the share of races won.",
  "record": "Races run and won.",
  "own record": "Its own races and wins.",
  "form": "Where it finished in its last few races.",
  "rating": "Its rating: how good the game rates it (higher is better).",
  "rtg": "Its rating: how good the game rates it (higher is better).",
  "peak": "The highest rating it ever reached.",
  "top rating": "The highest rating among them.",
  "avg rating": "The average rating.",
  "condition": "How fit and healthy it is now, out of 100.",
  "g1": "Group 1 wins (the top races).",
  "g2": "Group 2 wins.",
  "g3": "Group 3 wins.",
  "listed": "Listed race wins (one step below Group 3).",
  "g1 wins": "Group 1 wins (the top races).",
  "g2 wins": "Group 2 wins.",
  "g3 wins": "Group 3 wins.",
  "listed wins": "Listed race wins (one step below Group 3).",
  "group wins": "Group 1, 2 and 3 wins.",
  "group": "Group 1, 2 and 3 wins.",
  "group + listed": "Group 1, 2, 3 and Listed wins.",
  "stakes won": "Stakes race wins (black-type races below Listed).",
  "stakes wins": "Stakes race wins.",
  "stakes winners": "How many became stakes winners (won a Group, Listed or stakes race).",
  "g1 winners": "How many won a Group 1.",
  "winners": "How many won at least one race.",
  "winners / runners": "How many won a race, out of how many raced.",
  "runners": "How many raced.",
  "earnings": "Prize money won.",
  "own earnings": "Prize money it won itself.",
  "prize money": "Prize money won.",
  "prize": "Prize money won in that race.",
  "jockey prize money": "Prize money from the races they rode.",
  "progeny earnings": "Prize money won by its foals.",
  "offspring earnings": "Prize money won by its foals.",
  "their earnings": "Prize money won by these horses.",
  "earn rank": "Where its earnings rank among all horses, as a top percentage (Top 1% = in the best 1%).",
  "pedigree": "How good its family is, as a top percentage among all horses (Top 1% = in the best 1%).",
  "breeding ability": "How good the game rates it as a parent (higher is better).",
  "fans": "How many fans it has.",
  "fan level": "Its fan level: how big its following is.",
  "fans then": "Its fans at that time.",
  "rank then": "Its rank at that time.",
  "sponsor": "Who sponsors it, and what they pay.",
  "value": "What the game says it's worth now.",
  "last run": "When it last raced.",
  "latest race": "Their most recent race.",
  "last runner": "Its most recent runner.",
  "best horse": "Its best horse by prize money.",
  "best": "Its best horse.",
  "top race": "The richest race.",
  "biggest race": "The race with the biggest prize.",
  // a race
  "pos": "Where it finished.",
  "fin": "Where it finished.",
  "result": "How it ended.",
  "race": "The race. Click it for the race page.",
  "winner": "Who won.",
  "date": "When it happened (game date).",
  "time": "The time it took (minutes:seconds).",
  "finish time": "Its finishing time (minutes:seconds).",
  "margin": "How far behind the winner it finished, in seconds.",
  "odds": "Its betting odds.",
  "sp": "Starting price: its betting odds when the race started.",
  "distance": "The race length in metres.",
  "distances": "The race lengths it has run.",
  "course": "The racecourse.",
  "racecourse": "The racecourse.",
  "track": "The track surface (turf, dirt or synthetic).",
  "surface": "The track surface (turf, dirt or synthetic).",
  "direction": "Which way round the track runs.",
  "weather": "The weather on the day.",
  "purse": "Total prize money for the race.",
  "gear": "Gear it wore (like blinkers or a tongue tie).",
  "harness": "Whether it was in harness.",
  "career": "Its career so far: starts, then wins-seconds-thirds.",
  "win / place": "Share of races won, and share finished in the first three.",
  "meeting": "The race day (meeting).",
  "meetings": "How many race days (meetings).",
  "crowd": "How many people came.",
  "entries": "How many entries.",
  "code": "The kind of racing: flat, harness or steeplechase.",
  "type": "What kind it is.",
  "kind": "What kind it is.",
  "speed": "Speed in km/h.",
  "average speed": "Average speed over the run, in km/h.",
  "speed shown": "The speed it showed in this run (the game's speed figure).",
  "stamina shown": "The stamina it showed in this run (the game's stamina figure).",
  "behind fastest": "How far behind the fastest run it was.",
  "fastest most often": "The horse with the fastest time at the most distances.",
  "fastest at": "The distances where it holds the fastest time.",
  "horses timed": "How many horses have times on record.",
  "best place": "Its best finishing position.",
  "average place": "Its average finishing position.",
  "place": "Where it finished.",
  "1st quarter 0–600 m": "Time for this part of the race in seconds; under it: position and distance behind the leader at the end of it, and average speed.",
  "top speed and where": "The fastest average speed it held over any one section of the race, and which section.",
  "last 50% time · speed": "How long it took to run the second half of the race, and its average speed over it.",
  "speed at finish": "Its speed as it crossed the line.",
  "section": "Which part of the race.",
  "set": "When the record was set.",
  "improved by": "How much faster than the old record.",
  "standing for": "How long the record has stood.",
  "held for": "How long the record stood before it was broken.",
  "broken by": "Who broke the record.",
  "record now": "The record time today.",
  "records held": "How many course records it holds.",
  "records set": "How many course records it has set.",
  "latest record": "Its most recent course record.",
  // breeding
  "foals": "How many foals.",
  "foals bred": "How many foals it bred.",
  "stud fee": "What it costs to breed a mare to this stallion.",
  "fees earned": "Stud fees earned.",
  "avg per foal": "Prize money won per foal, on average.",
  "per runner": "Prize money won per foal that raced, on average.",
  "family winners": "Winners in the mare's family.",
  "family per runner": "Prize money per runner in the mare's family.",
  "best of her family": "The best horse from her family.",
  "his daughters' foals": "Foals of his daughters (as broodmare sire).",
  "bms": "Broodmare sire: the mare's father.",
  "cross": "The sire line crossed with mares by this broodmare sire.",
  "covered by": "The stallion that covered her.",
  "due": "When the foal is due (game date).",
  "to go": "How long until the foal is due (game time).",
  "foal to be named": "The name picked for the foal.",
  "twins": "Whether she's carrying twins.",
  "mares in foal": "How many mares are in foal.",
  "at stud": "How many stallions stand at stud.",
  "yearlings": "How many yearlings (1 year olds).",
  "2yo": "How many 2 year olds.",
  "3yo+": "How many horses 3 and older.",
  "appears": "How many times it appears in the family tree.",
  "in generations": "Which generations it appears in.",
  "share of pedigree": "How much of the horse's blood comes from it.",
  "places known": "How many places in this generation of the family tree are known.",
  "complete": "How much of this generation of the family tree is known.",
  "different horses": "How many different horses fill this generation.",
  "show": "Tick to highlight it in the family tree.",
  // health, training
  "days": "How many days.",
  "severity": "How serious it is.",
  "treatment": "How it's being treated.",
  "complications": "Any complications.",
  "racing while affected": "Whether it raced while it had this.",
  "contagious": "Whether it can spread to other horses.",
  "chronic": "Whether it's long-lasting.",
  "campaign": "The racing plan it's on.",
  "stage": "Which stage of it.",
  "season": "The racing season (year).",
  "points": "Points earned towards the series or qualification.",
  "earned in": "Where the points were earned.",
  "series": "The race series.",
  "its races": "The races in it.",
  "this season": "This season's results.",
  "swept": "How many times one horse won every race in it.",
  "placed in": "Races it placed in.",
  "qualified in": "Where it qualified.",
  "next": "What's next.",
  "next run": "Its next race.",
  "how to get in": "What a horse needs to qualify.",
  "races leading to it": "The races that qualify horses for it.",
  "horses in so far": "Horses that have qualified so far.",
  "yours": "Your horses in it.",
  // jockey season
  "offered": "When the ride was offered.",
  "fee": "What the ride pays.",
  "win chance": "The game's chance of the horse winning.",
  "wins in contract": "Wins during the sponsorship contract.",
  // money: stables, people, places
  "cash": "Money in the bank.",
  "net worth": "What it owns less what it owes.",
  "market value": "What the stable is worth at its share price.",
  "share price": "The price of one share.",
  "price a share": "The price of one share.",
  "shares": "How many shares.",
  "your shares": "The shares you hold.",
  "shares offered": "How many shares were put up for sale.",
  "shareholder": "Who holds the shares.",
  "stake": "Their share of the stable.",
  "its stake": "That stable's share.",
  "works out to": "Their real share of this stable, counting what they hold through other stables.",
  "of the stable": "Their share of the whole stable.",
  "held by": "Who holds it.",
  "held through": "The stable they hold the shares through (or themselves).",
  "through": "The stable it goes through (or personally).",
  "investor": "Who wants to invest.",
  "wants to": "Whether they want to buy or sell.",
  "opened": "When the share offer opened.",
  "deadline": "When the share offer closes.",
  "holders' price": "The price existing shareholders pay for new shares.",
  "taken by holders": "New shares taken up by existing shareholders.",
  "sold on the market": "New shares sold to others.",
  "raised": "Money raised from the offer.",
  "offering": "The share offer.",
  "could take": "How many new shares they were allowed to buy.",
  "took": "How many they bought.",
  "answer": "What they said.",
  "dividends": "Money paid out to shareholders.",
  "income": "Money coming in.",
  "expenses": "Money going out.",
  "costs": "Money going out.",
  "profit": "Income less expenses.",
  "net": "Money in less money out.",
  "money in": "Money coming in.",
  "money out": "Money going out.",
  "money": "The amount of money.",
  "spent": "Money spent.",
  "sales": "How many sold, or money from sales.",
  "property": "Racecourses and auction houses it owns.",
  "loans": "Money borrowed and still owed.",
  "horses' value": "What its horses are worth now, added up.",
  "wages a year": "What its staff are paid each year.",
  "salary": "Pay each year.",
  "salary a year": "Pay each year.",
  "bonus up to": "The most bonus they can earn.",
  "win share": "Their share of the prize money from wins.",
  "contract": "The kind of contract.",
  "since": "Since when.",
  "since jan 1": "Change since 1 January.",
  "rank on jan 1": "Its rank on 1 January.",
  "gained this year": "How much it has gained this year.",
  "founded": "When it was founded.",
  "country": "The country.",
  "town": "The town.",
  "capacity": "How many it can hold.",
  "facilities": "Its buildings and facilities.",
  "facility": "The building or facility.",
  "built": "When it was built.",
  "cost to build": "What it cost to build.",
  "licence": "Its racing licence.",
  "a day": "Cost each day.",
  "a month": "What's paid each month.",
  "per meeting": "Average for each race day.",
  "per race": "Average for each race.",
  "total purses": "All the race prize money added up.",
  "prize money paid": "Prize money paid out to winners.",
  "betting commission": "The racecourse's cut of the betting.",
  "surplus paid out": "Extra money paid out to the owner.",
  "biggest income": "Where most money came from.",
  "biggest expense": "Where most money went.",
  "deal": "The kind of deal.",
  "industry": "What the sponsor does.",
  "win bonus": "Extra paid for each win.",
  "paid so far": "Money paid up to now.",
  "paid": "What was paid.",
  "paid ahead": "Tax paid in advance during the year.",
  "deductions": "Amounts taken off before tax.",
  "owed": "Tax owed for the year.",
  "late penalty": "Extra charged for paying late.",
  "avoided": "Tax they avoided paying, and how.",
  "borrowed": "How much was borrowed.",
  "still owed": "How much is left to pay back.",
  "rate": "The interest rate.",
  "taken in all": "How much was taken in all.",
  "caught": "When they were caught.",
  "cost": "What it cost.",
  "gain": "Its value now less what was paid.",
  "worth today": "What it's worth today.",
  "at book value": "What it's worth counting what the stable owns, not its share price.",
  "in all": "Added up over all time.",
  "payments": "How many payments.",
  "latest": "The most recent one.",
  "year": "The year.",
  "month": "The month.",
  "years": "Which years.",
  "change": "How much it went up or down.",
  "high": "The highest it reached.",
  "low": "The lowest it reached.",
  "start": "At the start.",
  "end": "At the end.",
  // auctions and assets
  "auction house": "The auction house running the sale.",
  "sale": "The auction sale.",
  "sold": "How many were sold.",
  "horses sold": "How many horses were sold.",
  "seller": "Who sold it.",
  "buyer": "Who bought it.",
  "sold by": "Who sold it.",
  "bought by": "Who bought it.",
  "bought": "When it was bought, or how many horses were bought.",
  "sold for": "What it sold for.",
  "price": "What it sold for, or costs.",
  "price now": "What it costs now.",
  "top price": "The highest price paid.",
  "starting price": "The bidding started at this price.",
  "reserve": "The lowest price the seller would take.",
  "buyout": "The price that wins it straight away.",
  "auto-bid": "The most an automatic bidder would pay.",
  "commission": "The auction house's cut of each sale, as a share of the price.",
  "its cut": "Money the auction house took from sales.",
  "house's cut": "The auction house's share of the price.",
  "entry fee": "What it costs to enter a horse.",
  "sponsorship": "Money from sponsors.",
  "to its owner": "Money passed on to the owner.",
  "paid to its owner": "Money paid to the owner.",
  "put in by its owner": "Money the owner put in.",
  "for sale": "How many are for sale.",
  "upkeep a year": "What it costs to keep each year.",
  "asset": "The house, yacht, car or other asset.",
  "tier": "Its tier: higher tiers are more upmarket.",
  "rarity": "How rare it is.",
  "home": "Whether it's their home.",
  "item": "The item.",
  "managed": "How many stables they've managed.",
  "managed by": "The stable that runs it.",
  "owns": "The stables they own.",
  "courses": "How many racecourses.",
  "syndicate": "Whether the syndicate is still going.",
  "details": "More about it.",
  "which": "Which ones.",
  "total": "The whole amount.",
  "with": "Who it was with.",
  "for": "What or who it's for.",
  "who": "Who it is.",
  "what": "What it was.",
  "version": "The viewer version.",
  "saved": "When it was saved.",
  "loaded on": "When it was loaded into the viewer.",
  "game date of file": "The game date inside the save.",
  "older records kept": "Older records kept from earlier saves.",
  "you are": "Your part in it.",
  "where": "Where it is.",
  // joined & left
  "joined": "When it joined the stable.",
  "how": "How it happened.",
  "from": "Where it came from, or when it started.",
  "to": "Where it went, or when it ended.",
  "left": "When it left the stable.",
  "went": "How it left: sold, moved, rehomed or died.",
  "awards": "Awards won.",
  "awards won": "How many awards won.",
  "award": "The award.",
  "status": "Where things stand.",
  "notes": "Your notes.",
  "latest note": "Your most recent note.",
  "tags": "Your tags.",
  "changed": "When it last changed.",
  "message": "What was said.",
  "replied": "When the reply came.",
  // charts
  "finishing position": "Where it finished in each race (1 = won).",
  "field size": "How many ran in each race.",
  "race rating": "Its rating in each race.",
  "unplaced": "Races it finished outside the first three.",
  "won": "Races it won.",
  "illness": "Days it was ill.",
  "injury": "Days it was injured.",
  "other": "Everything else.",
};
function colTipKey(t) {
  return String(t || "").replace(/[▲▼⋮ⓘ]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}
// a few headings mean something else depending on the table they're in (the other headings give it away)
const COL_TIPS_IN = [
  [(k, hs) => k === "margin" && hs.includes("profit"), "Profit as a share of income."],
  [(k, hs) => k === "condition" && (hs.includes("capacity") || hs.includes("founded")), "How well kept the building is, out of 100."],
];
function colTipFor(text, heads) {
  const k = colTipKey(text);
  if (!k) return null;
  for (const [test, tip] of COL_TIPS_IN) if (test(k, heads || [])) return tip;
  if (COL_TIPS[k]) return COL_TIPS[k];
  // sections of a race: "1st quarter 0–600 m", "75–90% 1,800–2,160 m", "Final 10% 2,160–2,400 m"
  if (/^(1st|2nd|3rd) quarter|^\d+–\d+%|^final 10%|^first \d+%|^last \d+%/.test(k)) return "Time for this part of the race in seconds. Under it: its position and how far behind the leader it was at the end of this part, and its average speed.";
  return null;
}
// Fill in the descriptions on every table heading and chart legend name that doesn't have one yet
function applyColTips(root) {
  for (const th of (root || document).querySelectorAll("table.data thead th:not([data-ct])")) {
    th.dataset.ct = "1";
    if (th.hasAttribute("data-tip") || [...th.querySelectorAll("[data-tip],[title]")].some((x) => !x.closest(".cl-mbtn, .cl-rs, .sarr"))) continue;
    const row = th.parentElement, heads = row ? [...row.cells].map((c) => colTipKey(clLabel(c))) : [];
    const tip = colTipFor(clLabel(th), heads);
    if (tip) { th.dataset.tip = tip; th.classList.add("th-tip"); }
  }
  for (const lg of (root || document).querySelectorAll(".ch-legend .lg:not([data-ct])")) {
    lg.dataset.ct = "1";
    const tip = colTipFor(lg.childNodes.length ? [...lg.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ") : lg.innerText);
    if (tip) { lg.dataset.tip = tip + "\n\nClick to hide or show this line · double-click to show only this line"; lg.removeAttribute("title"); }
  }
}
let COL_TIP_PEND = false;
new MutationObserver(() => {
  if (COL_TIP_PEND) return;
  COL_TIP_PEND = true;
  requestAnimationFrame(() => { COL_TIP_PEND = false; applyColTips(document); });
}).observe(document.documentElement, { childList: true, subtree: true });

// ------------------------------------------------------------------ 16.22: a picture of a horse's box on a stable's Overview
// The box is drawn into a PNG in the page itself (html-to-image, loaded the first time it's needed), without the buttons
// and the "3 of 139"; then it's added to the horse's gallery or downloaded.
let SNAP_LIB = null;
function snapLib() {
  if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
  return SNAP_LIB || (SNAP_LIB = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "/html-to-image.js?v=" + encodeURIComponent((STATUS && STATUS.version) || "");
    s.onload = () => ok(window.htmlToImage); s.onerror = () => { SNAP_LIB = null; no(new Error("the picture maker didn't load")); };
    document.head.appendChild(s);
  }));
}
function snapBg(el) {
  for (let e = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return getComputedStyle(document.body).backgroundColor || "#111";
}
async function snapBox(box) {
  const lib = await snapLib();
  await document.fonts.ready;
  return lib.toBlob(box, {
    pixelRatio: Math.max(2, window.devicePixelRatio || 1), backgroundColor: snapBg(box), cacheBust: false,
    style: { margin: "0", transform: "none" },
    filter: (n) => !(n.dataset && "snapSkip" in n.dataset),
  });
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-snap]");
  if (!b) return;
  e.preventDefault();
  const box = b.closest(".sh-ad"), hid = b.dataset.hid, name = (box && box.dataset.snapName) || "Horse";
  if (!box || b.disabled) return;
  b.disabled = true;
  const t = toast("Taking the picture…", null, 60000);
  try {
    const blob = await snapBox(box);
    if (!blob) throw new Error("the picture came out empty");
    t.remove();
    if (b.dataset.snap === "download") {
      const day = (GD() && new Date(GD() * 1000).toISOString().slice(0, 10)) || "";
      saveBlob(blob, `${name.replace(/[\\/:*?"<>|]+/g, "").trim() || "Horse"}${day ? " " + day : ""}.png`);
    } else {
      const r = await fetch(`/api/horse_images/${hid}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "it couldn't be saved (" + r.status + ")");
      await loadHorsePics(true);
      toast(`Saved to ${esc(name)}'s gallery.`, ["Open gallery", () => galleryOpen(hid, name)]);
    }
  } catch (err) {
    t.remove();
    toast(`Couldn't take the picture: ${esc(err.message || String(err))}`);
  } finally {
    b.disabled = false;
  }
});

// ------------------------------------------------------------------ 16.13.3: a stable's Stable horses tab
// This stable's horses, or every horse your stables own or bred (yours: the ones you own and those held by more than half);
// the record either over the whole career or only from races run for your stables.
async function stableHorsesPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, h] = await Promise.all([api("stable/" + id), api(`stable_horses/${id}?` + new URLSearchParams({ ...(q.scope ? { scope: q.scope } : {}), ...(q.at ? { at: q.at } : {}), ...(q.status ? { status: q.status } : {}) }))]);
  let html = stableHead(d, "horses");
  const yours = h.scope === "yours", atY = h.at === "yours", list = h.rows || [];
  // three plain choices, each with its own label: which horses, which races count, alive or not
  const grp = (label, html) => `<span class="sh-grp"><span class="sh-l">${label}</span>${html}</span>`;
  const bar = `<div class="filters sh-filters">${h.has_player && (h.is_yours || yours) ? grp("Horses", viewSeg("scope", q, [["", "In this stable"], ["yours", "Owned or bred by your stables"]], "")) : ""}
    ${h.has_player ? grp("Record", seg("at", q, [["", "Whole career"], ["yours", "Only for your stables"]], "")) : ""}${grp("Status", statusSeg("horse", q, "alive"))}</div>`;
  const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
  html += tiles([
    ["Horses", fNum(list.length), yours ? `${fNum(list.filter((r) => r.yours_now).length)} with your stables now · ${fNum(list.filter((r) => r.bred_by_id).length)} bred by them` : (h.status === "alive" ? "with this stable now" : "")],
    ["Races", fNum(sum("starts")), atY ? "for your stables" : "whole careers"],
    ["Wins", fNum(sum("wins")), `${pct(sum("wins"), sum("starts"))} strike rate`],
    ["Places", fNum(sum("places")), "2nd and 3rd"],
    ["Group & Listed wins", `${fNum(sum("g1"))} · ${fNum(sum("g2"))} · ${fNum(sum("g3"))} · ${fNum(sum("listed"))}`, `G1 · G2 · G3 · Listed · ${fNum(sum("stakes"))} Stakes`],
    [atY ? "Prize money" : "Earnings", fMoneyShort(sum("earnings")), atY ? "won for your stables" : "career earnings"],
  ], "tiles-sm");
  const cols = [
    { h: "Horse", f: (r) => `${L.horse(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}${r.bred_by_id ? `<span class="tgs"><span class="tg auto bred" data-tip="Bred by ${esc(r.bred_by || "your stable")}">${tagIc("home")}Home-bred</span></span>` : ""}` },
    { h: "Age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) }, { h: "Sex", f: (r) => esc(r.gender || "") },
    ...(yours ? [
      { h: "Stable now", cls: "ell", f: (r) => `${L.stable(r.stable_id, r.stable)}${r.yours_now ? "" : ' <span class="muted small">not yours</span>'}` },
    ] : []),
    { h: "Rating", cls: "num", f: (r) => fNum(r.rating) }, { h: "Form", f: (r) => esc(r.form || "") },
    { h: "Races", cls: "num", f: (r) => fNum(r.starts || 0) }, { h: "Wins", cls: "num", f: (r) => fNum(r.wins || 0) },
    { h: "Win %", cls: "num", f: (r) => (r.starts ? pct(r.wins || 0, r.starts) : '<span class="muted">—</span>') },
    { h: '<span data-tip="Placings: 2nd and 3rd places">Places</span>', cls: "num", f: (r) => fNum(r.places || 0) },
    { h: "G1", cls: "num", f: (r) => fNum(r.g1 || 0) }, { h: "G2", cls: "num", f: (r) => fNum(r.g2 || 0) }, { h: "G3", cls: "num", f: (r) => fNum(r.g3 || 0) },
    { h: "Listed", cls: "num", f: (r) => fNum(r.listed || 0) },
    { h: '<span data-tip="Wins in Stakes races (the class below Listed)">Stakes</span>', cls: "num", f: (r) => fNum(r.stakes || 0) },
    ...(yours ? [] : [{ h: "Condition", cls: "num", f: (r) => (isNum(r.condition) ? fNum(r.condition) + "%" : "—") }]),
    { h: "Value", cls: "num", f: (r) => fMoneyShort(r.value) },
    { h: atY ? '<span data-tip="Prize money won while running for your stables">Prize money</span>' : "Earnings", cls: "num", f: (r) => fMoney(r.earnings) },
  ];
  const title = yours ? "Your stables' horses" : "Horses";
  const note = (yours ? "Your stables: the ones you own, and every stable they or you hold more than half of · " : "")
    + (atY ? "Counting only races run for your stables · " : "") + "Home-bred: bred by one of your stables · click a heading to sort";
  html += `<section class="panel" style="margin-top:16px"><div class="panel-head"><h2>${title} <span class="muted small">${fNum(list.length)}</span></h2><span class="note">${note}</span></div>${bar}${table(cols, list, { wide: true, tcls: "ht-compact", empty: "No horses." })}</section>`;
  return html;
}

// ------------------------------------------------------------------ 16.13: a stable's Breeding tab
// (shown when the stable has built a breeding facility: every horse of its that has had a foal, is at stud, in foal or on its
// breeding list, with its offspring's record, like the
// game's own breeding list, and the most successful foals of its dams and of its sires)
async function stableBreedingPage(route) {
  const id = route.parts[1], q = route.q || {};
  const [d, b] = await Promise.all([api("stable/" + id), api("stable_breeding/" + id)]);
  let html = stableHead(d, "breeding");
  const fac = b.facilities || [], all = b.horses || [];
  if (!fac.length && !all.length) return html + panel("Breeding", '<div class="empty">This stable hasn\'t built a breeding facility.</div>');
  const show = q.show || "all";
  const list = all.filter((r) => (show === "sires" ? r.male : show === "dams" ? !r.male : true));
  const sires = all.filter((r) => r.male), dams = all.filter((r) => !r.male);
  const sum = (xs, k) => xs.reduce((a, r) => a + (r[k] || 0), 0);
  html += tiles([
    ["Breeding facilities", fNum(fac.reduce((a, f) => a + (f.n || 0), 0)), fac.map((f) => esc(nice(f.type))).join(" · ") || "None built"],
    ["Stallions", fNum(sires.length), `${fNum(sires.filter((r) => r.at_stud).length)} at stud`],
    ["Broodmares", fNum(dams.length), `${fNum(dams.filter((r) => r.in_foal).length)} in foal`],
    ["Foals", fNum(sum(all, "foals")), `${fNum(sum(all, "winners"))} winners`],
    ["Stud fees earned", fMoneyShort(sum(sires, "fees")), "By its stallions, all time"],
    ["Offspring G1 wins", fNum(sum(all, "g1")), `${fMoneyShort(sum(all, "earnings"))} earned by offspring`],
  ]);
  const ped = (r) => `<a href="#/horse/${r.id}/pedigree" data-tip="Open ${esc(r.name)}'s pedigree and offspring">${esc(r.name)}</a>`;
  const status = (r) => [r.at_stud ? '<span class="badge good">At stud</span>' : "", r.in_foal ? `<span class="badge"${r.due ? ` data-tip="Foal due ${fDate(r.due)}, ${dueIn(r.due)}${r.pregnancy && r.pregnancy.sire ? ` · by ${esc(r.pregnancy.sire)}` : ""}"` : ""}>In foal</span>` : "",
    !r.at_stud && !r.in_foal && r.listed ? '<span class="badge" title="On the breeding list in the game">Breeding list</span>' : ""].filter(Boolean).join(" ");
  const money0 = (v) => (v ? fMoneyShort(v) : '<span class="muted">$0</span>');
  const n0 = (v) => (v ? fNum(v) : '<span class="muted">0</span>');
  const due = b.foals_due || [];
  if (due.length) html += `<div style="margin-top:16px">${panel(tipT(`Foals due <span class="muted small">${fNum(due.length)}</span>`, "Every mare of this stable that's in foal, soonest first: when the foal is due (the date the game has set), how long to go in game time, the stallion that covered her, the name picked for the foal, and the stud fee paid."), table([
    { h: "Due", cls: "nowrap", sort: "due", f: (r) => (isNum(r.due) ? `<b>${fDate(r.due)}</b>` : '<span class="muted">—</span>') },
    { h: "To go", cls: "nowrap", f: (r) => `<span class="${isNum(r.due) && r.due < GD() ? "down" : ""}">${dueIn(r.due) || "—"}</span>` },
    { h: "Mare", f: (r) => `${L.horse(r.mare_id, r.mare)} <span class="muted small">${ageAt(r.birth, GD())}</span>` },
    { h: "Covered by", f: (r) => (r.sire_id ? L.horse(r.sire_id, r.sire) : '<span class="muted">—</span>') },
    { h: "Foal to be named", f: (r) => (r.foal_name ? esc(r.foal_name) : '<span class="muted">—</span>') },
    { h: "Twins", f: (r) => (r.twins ? '<span class="badge">Twins</span>' : "") },
    { h: "Stud fee", cls: "num", f: (r) => (r.fee ? fMoneyShort(r.fee) : '<span class="muted">—</span>') },
    { h: "", f: (r) => (r.sire_id ? `<a class="btn sm" href="#/foal-sim?sire=${r.sire_id}&dam=${r.mare_id}" data-tip="See what this foal might be like">Foal Simulation</a>` : "") },
  ], due, { noOwn: true }), "Soonest first")}</div>`;
  const filters = `<div class="filters">${viewSeg("show", q, [["all", `All <span class="muted small">${fNum(all.length)}</span>`], ["sires", `Stallions <span class="muted small">${fNum(sires.length)}</span>`], ["dams", `Mares <span class="muted small">${fNum(dams.length)}</span>`]], "all")}</div>`;
  html += `<section class="panel" style="margin-top:16px"><div class="panel-head"><h2>Breeding horses <span class="muted small">${fNum(list.length)}</span></h2>
    <span class="note">Click a name for its pedigree and every foal · click a heading to sort</span></div>${filters}${table([
    { h: "Horse", f: (r) => `${ped(r)} ${status(r)}` },
    { h: "Sex", f: (r) => esc(r.gender || r.sex || "—") },
    { h: "Age", cls: "num", f: (r) => ageAt(r.birth, GD()) },
    { h: "Coat colour", f: (r) => esc(r.color || "—") },
    { h: "Stud fee", cls: "num", f: (r) => (r.stud_fee ? fMoneyShort(r.stud_fee) : '<span class="muted">—</span>') },
    { h: "Fees earned", cls: "num", f: (r) => (r.male ? money0(r.fees) : '<span class="muted">—</span>') },
    { h: '<span data-tip="Average Earnings Index: what its runners earned, against the average runner born the same year (same breed). 1.00 is average, 2.00 twice it.">AEI</span>', cls: "num", f: (r) => (isNum(r.aei) ? fNum(r.aei, 2) : '<span class="muted">—</span>') },
    { h: "Offspring earnings", cls: "num", f: (r) => money0(r.earnings) },
    { h: "Avg per foal", cls: "num", f: (r) => money0(r.avg) },
    { h: "Foals", cls: "num", f: (r) => n0(r.foals) },
    { h: "Runners", cls: "num", f: (r) => n0(r.runners) },
    { h: "Winners", cls: "num", f: (r) => n0(r.winners) },
    { h: "G1 wins", cls: "num", f: (r) => n0(r.g1) },
    { h: "G2 wins", cls: "num", f: (r) => n0(r.g2) },
    { h: "G3 wins", cls: "num", f: (r) => n0(r.g3) },
    { h: "Listed wins", cls: "num", f: (r) => n0(r.listed_wins) },
  ], list, { wide: true, noOwn: true, empty: show === "all" ? "No horses with foals, at stud, in foal or on the breeding list." : "None." })}</section>`;
  // the most successful foals of the stable's dams, and of its sires
  const foalCols = (mine) => [
    { h: "Foal", f: (r) => `${L.horse(r.id, r.name)}${r.died ? ' <span class="badge dead">Dead</span>' : ""}` },
    { h: "Sex", f: (r) => esc(r.gender || r.sex || "—") },
    { h: "Born", cls: "num", f: (r) => (isNum(r.birth) ? String(new Date(r.birth * 1000).getUTCFullYear()) : "—") },
    mine === "dam" ? { h: "Dam", f: (r) => L.horse(r.dam_id, r.dam) } : { h: "Sire", f: (r) => L.horse(r.sire_id, r.sire) },
    mine === "dam" ? { h: "Sire", f: (r) => L.horse(r.sire_id, r.sire) } : { h: "Dam", f: (r) => L.horse(r.dam_id, r.dam) },
    { h: "Stable now", cls: "ell", f: (r) => L.stable(r.stable_id, r.stable) },
    { h: "Starts", cls: "num", f: (r) => fNum(r.starts) },
    { h: "Wins", cls: "num", f: (r) => fNum(r.wins) },
    { h: "G1", cls: "num", f: (r) => n0(r.g1) }, { h: "G2", cls: "num", f: (r) => n0(r.g2) }, { h: "G3", cls: "num", f: (r) => n0(r.g3) },
    { h: "Listed", cls: "num", f: (r) => n0(r.listed) },
    { h: "Earnings", cls: "num", f: (r) => fMoneyShort(r.earnings) },
  ];
  const who = ownedSet().has(+id) || +id === +((STATUS && STATUS.meta) || {}).player_stable_id ? "Your" : "Its";
  html += `<div style="margin-top:16px">${panel(`${who} dams' most successful foals`, table(foalCols("dam"), b.dam_foals, { noOwn: true, empty: "None of its mares' foals has won or earned yet." }), "Top 25 by earnings, from the mares in the list above")}</div>`;
  html += `<div style="margin-top:16px">${panel(`${who} sires' most successful foals`, table(foalCols("sire"), b.sire_foals, { noOwn: true, empty: "None of its stallions' foals has won or earned yet." }), "Top 25 by earnings, from the stallions in the list above")}</div>`;
  return html;
}

async function stableCoursesPage(route) {
  const id = route.parts[1];
  const [d, sc] = await Promise.all([api("stable/" + id), api("stable_courses/" + id)]);
  const list = sc.courses || [];
  let html = stableHead(d, "racecourses");
  if (!list.length) return html + panel("Racecourses", '<div class="empty">This stable doesn\'t own a racecourse.</div>');
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ms = sc.months12 || [], p = sc.prev12 || {};
  const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
  const tot = { income: sum("income_12m"), expenses: sum("expenses_12m"), profit: sum("profit_12m"), meetings: sum("meetings_12m") };
  const pctTxt = (x) => (isNum(x) ? `${Math.round(x * 100)}%` : "—");
  html += tiles([
    ["Racecourses", fNum(list.length), list.filter((r) => r.for_sale).length ? `${list.filter((r) => r.for_sale).length} for sale` : "owned by this stable"],
    ["Income", fMoneyShort(tot.income), p.complete && p.income ? deltaHtml(tot.income, p.income) : "last 12 months"],
    ["Expenses", fMoneyShort(tot.expenses), p.complete && p.expenses ? deltaHtml(tot.expenses, p.expenses, { lowerIsBetter: true }) : "last 12 months"],
    ["Profit", `<span class="${tot.profit >= 0 ? "up" : "dn"}">${fMoneyShort(tot.profit)}</span>`, `${pctTxt(tot.income ? tot.profit / tot.income : null)} of income kept`],
    ["Meetings", fNum(tot.meetings), "last 12 months"],
    ["Income per meeting", tot.meetings ? fMoneyShort(tot.income / tot.meetings) : "—", "last 12 months"],
  ]);
  const short = ms.map((m) => `${MON[m.month - 1]} ${String(m.year).slice(2)}`), long = ms.map((m) => `${MONTHS_LONG[m.month - 1]} ${m.year}`);
  html += `<div class="grid cols-2">
    ${panel("Income and expenses, month by month", colChart({ labels: short, long, series: [{ name: "Income", color: "var(--viz-1)", values: ms.map((m) => m.income) }, { name: "Expenses", color: "var(--viz-2)", values: ms.map((m) => m.expenses) }], title: "Income and expenses by month" }), "All this stable's racecourses together")}
    ${panel("Profit, month by month", colChart({ labels: short, long, series: [{ name: "Profit", color: "var(--viz-1)", values: ms.map((m) => m.profit) }], signed: true, title: "Profit by month" }), "Above the line: made money · below: lost money")}</div>`;
  html += `<div style="margin-top:16px">${breakdownPanel(sc.breakdown, `All ${list.length > 1 ? `${fNum(list.length)} racecourses` : "its racecourse"} together, from the save's payment log`)}</div>`;      // 16.7.18
  if (list.length > 1) {
    html += `<div class="grid cols-2" style="margin-top:16px">${panel("Income by racecourse", meterList(list.map((r) => ({ name: r.name, value: r.income_12m, share: tot.income ? r.income_12m / tot.income : null }))), "Last 12 months")}
      ${panel("Profit by racecourse", colChart({ labels: list.map((r) => r.name.length > 14 ? r.name.slice(0, 13) + "…" : r.name), long: list.map((r) => r.name), series: [{ name: "Profit", color: "var(--viz-1)", values: list.map((r) => r.profit_12m) }], signed: true, title: "Profit by racecourse" }), "Last 12 months")}</div>`;
  }
  html += `<div style="margin-top:16px">${panel("Racecourses owned", table([
    { h: "Racecourse", f: (r) => `${L.course(r.id, r.name)}${r.demolished ? ' <span class="badge dead">Demolished</span>' : ""}${r.for_sale ? ' <span class="badge">For sale</span>' : ""}<div class="muted small">${esc([r.city, r.country].filter(Boolean).join(", "))}</div>` },
    { h: "Capacity", cls: "num", f: (r) => fNum(r.capacity) },
    { h: "Licence", f: (r) => esc(r.licence || "—") },
    { h: "Track", cls: "num", f: (r) => (isNum(r.track_condition) ? fNum(r.track_condition, 0) + "%" : "—") },
    { h: "Facilities", cls: "num", f: (r) => (isNum(r.facilities) ? fNum(r.facilities, 0) + "%" : "—") },
    { h: "Meetings", cls: "num", f: (r) => fNum(r.meetings_12m) },
    { h: "Income", cls: "num", f: (r) => `${fMoney(r.income_12m)}<div class="muted small">${placeText(r.income_rank)}</div>` },
    { h: "Expenses", cls: "num", f: (r) => fMoney(r.expenses_12m) },
    { h: "Profit", cls: "num", f: (r) => `<span class="${r.profit_12m >= 0 ? "up" : "dn"}">${fMoney(r.profit_12m)}</span><div class="muted small">${placeText(r.profit_rank)}</div>` },
    { h: "Margin", cls: "num", f: (r) => pctTxt(r.income_12m ? r.profit_12m / r.income_12m : null) },
    { h: "", f: (r) => `<a href="#/course/${r.id}/finances">Finances</a> · <a href="#/course/${r.id}/upcoming">Races</a>` },
  ], list, { wide: true }), "Last 12 months (this month so far and the 11 before) · ranks are among all racecourses")}</div>`;
  return html;
}

let COURSE_BK = null;
function breakdownPanel(b, note) {
  COURSE_BK = { b: b || {} };
  // the last 12 months first, then the years newest first (the keys of an object holding years would sort the years first)
  const keys = Object.keys(COURSE_BK.b).sort((x, y) => (x === "last12" ? -1 : y === "last12" ? 1 : +y - +x));
  return panel("Income and expenses in detail", `<div class="bk-bar">${keys.length > 1 ? `<div class="seg">${keys.map((k, i) => `<button data-bk="${k}" class="${i ? "" : "on"}">${k === "last12" ? "Last 12 months" : k}</button>`).join("")}</div>` : ""}</div>
    <div id="bk-body">${courseStatement("last12")}</div>`, note);
}
function courseStatement(key) {
  const p = (COURSE_BK && COURSE_BK.b[key]) || null;
  if (!p) return '<div class="empty">No payments recorded for this period.</div>';
  const inc = p.income || [], exp = p.expenses || [], mt = p.meetings || 0;
  const ti = inc.reduce((a, x) => a + x.total, 0), te = exp.reduce((a, x) => a + x.total, 0);
  const each = (v, n, what) => (n ? `${fNum(n)} ${what}${n === 1 ? "" : "s"} · ${fMoneyShort(v / n)} each` : "");
  const DETAIL = {
    "Tickets": (x) => (x.race_days ? `${fNum(x.race_days)} race day${x.race_days === 1 ? "" : "s"} · ${fMoneyShort(x.total / x.race_days)} per race day` : ""),
    "Food, drink & parking": (x) => (x.race_days ? `${fNum(x.race_days)} race day${x.race_days === 1 ? "" : "s"} · ${fMoneyShort(x.total / x.race_days)} per race day` : ""),
    "Media rights": (x) => each(x.total, x.races, "race"),
    "Betting commission": (x) => each(x.total, x.n, "race"),
    "Sponsorship": (x) => `${fNum(x.sub.length)} sponsor${x.sub.length === 1 ? "" : "s"} · ${fNum(x.n)} monthly payments`,
    "Sponsor event bonuses": (x) => `${fNum(x.events)} events`,
    "Subsidy": () => "Paid by the game when a racecourse nobody owns runs at a loss",
    "Fees": (x) => `${fNum(x.n)} payment${x.n === 1 ? "" : "s"}`,
    "Operating costs": (x) => `${fNum(x.n)} monthly payment${x.n === 1 ? "" : "s"} · staff, maintenance and marketing in one sum (the game doesn't split it)`,
    "Prize money": (x) => `${fNum(x.races)} races · ${fNum(x.n)} prizes`,
  };
  const color = (k, side) => (side === "inc" ? INCOME_COLOR[incomeGroup(k)] || "var(--viz-other)" : "var(--viz-2)");
  const rowsHtml = (list, tot, side) => list.map((x) => {
    const share = tot ? x.total / tot : 0;
    const subs = (x.sub || []).length > 1 ? x.sub : [], shown = subs.slice(0, 8), rest = subs.slice(8);      // a single sub-line would only repeat the line
    return `<tr class="bk-line"><td><span class="bk-dot" style="background:${color(x.label, side)}"></span><b>${esc(x.label)}</b>${DETAIL[x.label] ? `<div class="small muted">${DETAIL[x.label](x)}</div>` : ""}</td>
      <td class="num nowrap"><b>${fMoney(x.total)}</b></td>
      <td class="num bk-share"><span class="bk-meter"><i style="width:${Math.round(share * 100)}%;background:${color(x.label, side)}"></i></span>${Math.round(share * 100)}%</td>
      <td class="num nowrap">${mt ? fMoneyShort(x.total / mt) : "—"}</td></tr>` +
      shown.map((sx) => `<tr class="bk-sub"><td>${esc(sx.label)}${x.label === "Sponsor event bonuses" || x.label === "Sponsorship" ? "" : ` <span class="muted small">${fNum(sx.n)} ${x.label === "Prize money" ? "prize" : "payment"}${sx.n === 1 ? "" : "s"}</span>`}</td>
        <td class="num nowrap">${fMoney(sx.total)}</td><td class="num muted small">${x.total ? Math.round((100 * sx.total) / x.total) : 0}% of ${esc(x.label.toLowerCase())}</td><td></td></tr>`).join("") +
      (rest.length ? `<tr class="bk-sub"><td class="muted">${fNum(rest.length)} more</td><td class="num nowrap">${fMoney(rest.reduce((a, r) => a + r.total, 0))}</td><td></td><td></td></tr>` : "");
  }).join("");
  const tbl = (title, list, tot, side) => `<table class="data bk-tbl"><thead><tr><th>${title}</th><th class="num">Amount</th><th class="num">Share</th><th class="num">Per meeting</th></tr></thead>
    <tbody>${list.length ? rowsHtml(list, tot, side) : `<tr><td colspan="4" class="muted">None in this period.</td></tr>`}</tbody>
    <tfoot><tr><td><b>Total ${title.toLowerCase()}</b></td><td class="num nowrap"><b>${fMoney(tot)}</b></td><td></td><td class="num nowrap">${mt ? fMoneyShort(tot / mt) : "—"}</td></tr></tfoot></table>`;
  const pr = ti - te;
  return `<div class="grid cols-2 bk-cols"><div>${tbl("Income", inc, ti, "inc")}</div><div>${tbl("Expenses", exp, te, "exp")}
    <div class="bk-net"><span>Profit${mt ? ` <span class="muted small">${fNum(mt)} meeting${mt === 1 ? "" : "s"}</span>` : ""}</span><b class="${pr >= 0 ? "up" : "dn"}">${fMoney(pr)}</b></div>
    ${p.surplus ? `<div class="stat-note" style="margin-top:8px">Also paid out as surplus: ${fMoney(p.surplus)} (profit handed over by a racecourse nobody owns; not counted as an expense).</div>` : ""}</div></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-bk]");
  if (!b) return;
  b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  const body = $("#bk-body");
  if (body) body.innerHTML = courseStatement(b.dataset.bk);
});
async function courseFinancePage(route) {
  const id = route.parts[1];
  const [d, f] = await Promise.all([api("course/" + id), api("course_finances/" + id)]);
  const c = f.course, l = f.last12, p = f.prev12 || {}, cmp = p.complete;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let html = courseHead(d, "finances");
  const margin = (r) => (r.income ? r.profit / r.income : null);
  const pctTxt = (x) => (isNum(x) ? `${Math.round(x * 100)}%` : "—");
  const perMeet = (v, n) => (n ? v / n : null);
  const tickets = (c.racecourse_last_month_vip_sold || 0) + (c.racecourse_last_month_normal_sold || 0) + (c.racecourse_last_month_standing_sold || 0);
  const fill = c.racecourse_last_month_race_days && c.racecourse_max_attendance ? tickets / c.racecourse_last_month_race_days / c.racecourse_max_attendance : null;
  // headline figures for the last 12 months, against the 12 before when the game still keeps those in detail
  html += tiles([
    ["Income", fMoneyShort(l.income), cmp ? deltaHtml(l.income, p.income) : "last 12 months"],
    ["Expenses", fMoneyShort(l.expenses), cmp ? deltaHtml(l.expenses, p.expenses, { lowerIsBetter: true }) : "prize money and running costs"],
    ["Profit", `<span class="${l.profit >= 0 ? "up" : "dn"}">${fMoneyShort(l.profit)}</span>`, `${pctTxt(margin(l))} of income kept${cmp && p.profit ? " · " + deltaHtml(l.profit, p.profit) : ""}`],
    ["Income per meeting", isNum(perMeet(l.income, l.meetings)) ? fMoneyShort(perMeet(l.income, l.meetings)) : "—",
      `${fNum(l.meetings)} meetings, ${fNum(l.races)} races${isNum(f.typical_per_meeting) ? ` · a typical racecourse takes ${fMoneyShort(f.typical_per_meeting)}` : ""}`],
    ["Income rank", placeText((f.rank || {}).income), `profit rank ${placeText((f.rank || {}).profit)} · among all racecourses`],
    ["Crowds last month", fNum(tickets), fill !== null ? `${pctTxt(fill)} of capacity per meeting` : "no meetings last month"],
  ]);
  if (!cmp && (p.income || p.expenses)) html += `<div class="stat-note" style="margin:-6px 0 12px">No comparison with the 12 months before: the game only keeps a yearly total for some of them.</div>`;
  // 16.7.18: income and expenses line by line (each sponsor, prize money by class of race…), for the last 12 months or a year
  html += breakdownPanel(f.breakdown, "Every payment, grouped from the save's payment log");
  // month by month
  const ms = f.months12 || [];
  const short = ms.map((m) => `${MON[m.month - 1]} ${String(m.year).slice(2)}`), long = ms.map((m) => `${MONTHS_LONG[m.month - 1]} ${m.year}`);
  const ie = (rows) => [{ name: "Income", color: "var(--viz-1)", values: rows.map((r) => r.income) }, { name: "Expenses", color: "var(--viz-2)", values: rows.map((r) => r.expenses) }];
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel("Income and expenses, month by month", colChart({ labels: short, long, series: ie(ms), title: "Income and expenses by month" }), "Last 12 months · by the month the money was paid")}
    ${panel("Profit, month by month", colChart({ labels: short, long, series: [{ name: "Profit", color: "var(--viz-1)", values: ms.map((m) => m.profit) }], signed: true, title: "Profit by month" }), "Above the line: made money · below: lost money")}</div>`;
  const topCat = (cats) => { const e = Object.entries(cats || {}).sort((a, b) => b[1] - a[1])[0]; return e ? `${esc(e[0])} <span class="muted small">${fMoneyShort(e[1])}</span>` : '<span class="muted">—</span>'; };
  html += `<div style="margin-top:16px">${panel("Income by type, month by month", colChart({ labels: short, long, series: incomeStack(ms), stacked: true, total: "Total income", title: "Income by type by month", wide: true }) + table([
      { h: "Month", f: (m) => `<b>${MONTHS_LONG[m.month - 1]} ${m.year}</b>` },
      { h: "Meetings", cls: "num", f: (m) => (m.meetings ? fNum(m.meetings) : '<span class="muted">—</span>') },
      { h: "Races", cls: "num", f: (m) => (m.races ? fNum(m.races) : '<span class="muted">—</span>') },
      { h: "Income", cls: "num", f: (m) => fMoney(m.income) }, { h: "Biggest income", f: (m) => topCat(m.income_cats) },
      { h: "Expenses", cls: "num", f: (m) => fMoney(m.expenses) }, { h: "Biggest expense", f: (m) => topCat(m.expense_cats) },
      { h: "Profit", cls: "num", f: (m) => `<span class="${m.profit >= 0 ? "up" : "dn"}">${fMoney(m.profit)}</span>` },
    ], ms.slice().reverse()), "Tickets, food, media rights, subsidy and running costs are paid once a month, often the month after the meetings they're for")}</div>`;
  // year by year
  const ys = f.years || [];
  const yl = ys.map((y) => String(y.year));
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel("Income and expenses, year by year", colChart({ labels: yl, series: ie(ys), title: "Income and expenses by year" }), "Calendar years")}
    ${panel("Profit, year by year", colChart({ labels: yl, series: [{ name: "Profit", color: "var(--viz-1)", values: ys.map((y) => y.profit) }], signed: true, title: "Profit by year" }), "Above the line: made money · below: lost money")}</div>`;
  html += `<div style="margin-top:16px">${panel("Year by year", table([
      { h: "Year", f: (y) => `<b>${y.year}</b>${y.itemised ? "" : ' <span class="muted small" title="The game only keeps a yearly total of these payments">yearly total</span>'}` },
      { h: "Meetings", cls: "num", f: (y) => fNum(y.meetings) }, { h: "Races", cls: "num", f: (y) => fNum(y.races) },
      { h: "Income", cls: "num", f: (y) => fMoney(y.income) }, { h: "Expenses", cls: "num", f: (y) => fMoney(y.expenses) },
      { h: "Profit", cls: "num", f: (y) => `<span class="${y.profit >= 0 ? "up" : "dn"}">${fMoney(y.profit)}</span>` },
      { h: "Margin", cls: "num", f: (y) => pctTxt(margin(y)) },
      { h: "Per meeting", cls: "num", f: (y) => (isNum(y.per_meeting_income) ? fMoneyShort(y.per_meeting_income) : "—") },
      { h: "Per race", cls: "num", f: (y) => (y.races ? fMoneyShort(y.income / y.races) : "—") },
      { h: "Prize money", cls: "num", f: (y) => (y.itemised && y.prize_paid ? `${fMoneyShort(y.prize_paid)} <span class="muted small">${pctTxt(y.income ? y.prize_paid / y.income : null)}</span>` : '<span class="muted">—</span>') },
      { h: "Surplus paid out", cls: "num", f: (y) => (y.surplus ? fMoney(y.surplus) : '<span class="muted">—</span>') },
    ], ys.slice().reverse(), { empty: "No money recorded for this racecourse yet." }), "Margin is the share of income kept as profit · prize money also shows its share of income · years marked “yearly total” only have one total in the save")}</div>`;
  const itemYears = ys.filter((y) => y.itemised && (y.income || y.expenses)).slice(-6);
  if (itemYears.length) {
    const cats = (key) => [...new Set(itemYears.flatMap((y) => Object.keys(y[key])))];
    const rowsFor = (key, label) => cats(key).map((cat) => ({ cat, label, vals: itemYears.map((y) => y[key][cat] || 0) }));
    html += `<div style="margin-top:16px">${panel("By type, year by year", table([{ h: "", f: (r) => `${esc(r.cat)} <span class="muted small">${r.label.toLowerCase()}</span>` }]
      .concat(itemYears.map((y, k) => ({ h: String(y.year), cls: "num", f: (r) => (r.vals[k] ? fMoney(r.vals[k]) : '<span class="muted">—</span>') }))),
      rowsFor("income_cats", "Income").concat(rowsFor("expense_cats", "Expense"))), "The years the game keeps every payment for")}</div>`;
  }
  // meetings
  html += `<div style="margin-top:16px">${panel("Meetings", table([
      { h: "Date", cls: "nowrap", f: (m) => L.race(m.first_race_id, fDate(m.date)) }, { h: "Meeting", f: (m) => esc(m.name || "") },
      { h: "Races", cls: "num", f: (m) => fNum(m.races) }, { h: "Runners", cls: "num", f: (m) => (m.runners ? fNum(m.runners) : '<span class="muted">—</span>') },
      { h: "Biggest race", f: (m) => (m.top_race_id ? `${L.race(m.top_race_id, m.top_race_name)} ${grade(m.top_grade)}` : "—") },
      { h: "Total purses", cls: "num", f: (m) => (m.purse ? fMoney(m.purse) : '<span class="muted">—</span>') },
      { h: "Betting commission", cls: "num", f: (m) => (isNum(m.betting) ? fMoney(m.betting) : '<span class="muted">—</span>') },
      { h: "Prize money paid", cls: "num", f: (m) => (isNum(m.prizes) ? fMoney(m.prizes) : '<span class="muted">—</span>') },
    ], f.meetings || [], { empty: "No meetings yet." }), "Money paid on the day itself; tickets, food, media rights, subsidy and running costs are settled monthly")}</div>`;
  // prices and budgets against the average racecourse
  const av = f.averages || {};
  const vsAvg = (k, money = true) => {
    const v = c[k], a = av[k];
    if (!isNum(v)) return "—";
    const val = money ? fMoney(v) : fNum(v);
    if (!isNum(a) || !a) return val;
    const ch = (v - a) / a;
    return `${val} <span class="stat-note">${Math.abs(ch) < 0.03 ? "about average" : `${ch > 0 ? "▲" : "▼"} ${Math.round(Math.abs(ch) * 100)}% vs average ${fMoney(a)}`}</span>`;
  };
  const pct = (v) => (isNum(v) ? `${fNum(100 * v, 1)}%` : "—");
  html += `<div class="grid cols-3" style="margin-top:16px">
    ${panel("Prices", kv([["VIP ticket", vsAvg("racecourse_vip_ticket_price")], ["Normal ticket", vsAvg("racecourse_normal_ticket_price")], ["Standing ticket", vsAvg("racecourse_standing_ticket_price")],
      ["Parking", vsAvg("racecourse_parking_price")], ["Food", vsAvg("racecourse_food_price")], ["Drink", vsAvg("racecourse_drink_price")]]), "Against the average racecourse")}
    ${panel("Budgets", kv([["Staff", vsAvg("racecourse_staff_budget")], ["Maintenance", vsAvg("racecourse_maintenance_budget")], ["Marketing", vsAvg("racecourse_marketing_budget")],
      ["Prize pool contribution", vsAvg("racecourse_prize_pool_contribution")], ["Monthly dividend", isNum(c.racecourse_monthly_dividend) ? fMoney(c.racecourse_monthly_dividend) : "—"]]), "Against the average racecourse")}
    ${panel("Business", kv([["Owner", f.owner ? L.stable(f.owner.id, f.owner.name) : "—"],
      ["Betting commission rate", !isNum(c.racecourse_betting_commission_rate) ? "—" : c.racecourse_betting_commission_rate < 1 ? pct(c.racecourse_betting_commission_rate) : `${fNum(c.racecourse_betting_commission_rate, 2)}%`],
      ["Media rights multiplier", fNum(c.racecourse_media_rights_multiplier, 2)], ["Licence", `${esc(c.racecourse_licence_grade || "—")}${c.racecourse_licence_expires ? ` · until ${fDate(c.racecourse_licence_expires)}` : ""}`],
      ["Tickets sold last month", `VIP ${fNum(c.racecourse_last_month_vip_sold)} · normal ${fNum(c.racecourse_last_month_normal_sold)} · standing ${fNum(c.racecourse_last_month_standing_sold)}`],
      ["For sale", c.racecourse_for_sale ? `Yes · asking ${fMoney(c.racecourse_asking_price)}` : "No"]]))}</div>`;
  if ((f.monthly || []).length) {
    const m = f.monthly;
    html += `<div class="grid cols-2" style="margin-top:16px">${panel("The racecourse's own monthly figures", lineChart([
        { name: "Income", color: "#257de0", points: m.map((x) => [x.date, x.income]) }, { name: "Costs", color: "#f47230", points: m.map((x) => [x.date, x.costs]) }], { yFmt: fMoneyShort, tipFmt: fMoney }), "As the game records them each month")}
      ${panel("Value and cash", lineChart([{ name: "Value", color: "#257de0", points: m.map((x) => [x.date, x.value]) }, { name: "Cash", color: "#00b894", points: m.map((x) => [x.date, x.cash]) }], { yFmt: fMoneyShort, tipFmt: fMoney }), "What the racecourse is worth, and its cash")}</div>`;
  }
  if ((f.sponsors || []).length) html += `<div style="margin-top:16px">${panel("Sponsors", sponsorTable(f.sponsors, [{ h: "Deal", f: (r) => esc(nice(r.type)) }]), "Companies sponsoring this racecourse")}</div>`;
  return html;
}

async function coursePage(id, preloaded) {
  const [d, f] = await Promise.all([
    preloaded ? Promise.resolve(preloaded) : api("course/" + id),
    api("course_finances/" + id).catch(() => null),
  ]);
  const c = d.course;
  const tracks = ["outer_oval", "center_oval", "inner_oval"].filter((t) => c[`racecourse_${t}_track_surface`])
    .map((t) => [esc(t.replace("_", " ").replace(/^./, (x) => x.toUpperCase())), `${esc(c[`racecourse_${t}_track_surface`])} · ${fDist(c[`racecourse_${t}_track_distance`])}`]);
  if (c.racecourse_straight_track_material) tracks.push(["Straight", `${esc(c.racecourse_straight_track_material)} · ${fDist(c.racecourse_straight_track_distance)}`]);
  let html = courseHead(d, "overview");
  html += tiles([
    ["Capacity", fNum(c.racecourse_max_attendance)], ["Direction", esc(c.racecourse_direction || "—")],
    ["Track condition", fNum(c.racecourse_condition_of_track, 0) + "%"], ["Facilities", fNum(c.racecourse_condition_of_facilities, 0) + "%"],
    ["Awareness", fNum(c.racecourse_awareness, 0)], ["Built", fDate(c.racecourse_build_date)],
  ]);
  if (f && f.last12) {
    const l = f.last12, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], ms = f.months12 || [];
    const tickets = (c.racecourse_last_month_vip_sold || 0) + (c.racecourse_last_month_normal_sold || 0) + (c.racecourse_last_month_standing_sold || 0);
    const fill = c.racecourse_last_month_race_days && c.racecourse_max_attendance ? tickets / c.racecourse_last_month_race_days / c.racecourse_max_attendance : null;
    html += `<div class="grid cols-2">${panel("Business, last 12 months", kv([
        ["Income", `${fMoney(l.income)} <span class="stat-note">${placeText((f.rank || {}).income)} of racecourses</span>`],
        ["Expenses", fMoney(l.expenses)],
        ["Profit", `<span class="${l.profit >= 0 ? "up" : "dn"}">${fMoney(l.profit)}</span> <span class="stat-note">${placeText((f.rank || {}).profit)}</span>`],
        ["Meetings", `${fNum(l.meetings)} · ${fNum(l.races)} races`],
        ["Income per meeting", l.meetings ? fMoney(l.income / l.meetings) : "—"],
        ["Crowds last month", `${fNum(tickets)} tickets${fill !== null ? ` · ${Math.round(fill * 100)}% of capacity per meeting` : ""}`],
      ]) + `<div style="margin-top:10px"><a class="btn" href="#/course/${id}/finances">Finances</a></div>`, "Payments the game keeps in detail")}
      ${panel("Profit, month by month", colChart({ labels: ms.map((m) => `${MON[m.month - 1]} ${String(m.year).slice(2)}`), long: ms.map((m) => `${MONTHS_LONG[m.month - 1]} ${m.year}`),
        series: [{ name: "Profit", color: "var(--viz-1)", values: ms.map((m) => m.profit) }], signed: true, height: 200, title: "Profit by month" }), "Last 12 months")}</div><div style="height:16px"></div>`;
  }
  const dayCols = [
    { h: "Date", cls: "nowrap", f: (r) => L.race(r.first_race_id, fDate(r.date)) }, { h: "Meeting", f: (r) => esc(r.name || "") },
    { h: "Races", cls: "num", f: (r) => fNum(r.races) },
    { h: "Top race", f: (r) => (r.top_race_id ? `${grade(r.top_grade)} ${L.race(r.top_race_id, r.top_race_name)}` : '<span class="muted">—</span>') },
    { h: "Weather", f: (r) => esc(r.weather || "") },
  ];
  html += `<div class="grid cols-3">${panel("Tracks", tracks.length ? kv(tracks) : '<div class="empty">No track details.</div>')}
    ${panel("People", kv([["Owner", d.owner ? L.stable(d.owner.id, d.owner.name) : "—"], ["Manager", d.manager ? L.person(d.manager.id, d.manager.name) : "—"]]))}
    ${panel("Tickets", kv([["VIP", fMoney(c.racecourse_vip_ticket_price)], ["Normal", fMoney(c.racecourse_normal_ticket_price)], ["Standing", fMoney(c.racecourse_standing_ticket_price)]]))}</div>
    <div class="grid cols-2" style="margin-top:16px">
    ${panel("Recent meetings", table(dayCols, d.recent_days.slice(0, 20), { empty: "None yet." }), `<a href="#/races?course=${c.racecourse_racecourse_id}">All results here</a>`)}
    ${panel("Upcoming meetings", table(dayCols, d.upcoming_days.slice(0, 20), { empty: "None scheduled." }))}
    ${panel("Feature races", table([
      { h: "Race", f: (r) => `${L.race(r.race_id, r.name)} ${grade(r.race_type)}` }, { h: "Distance", cls: "num", f: (r) => fDist(r.distance) },
    ], d.big_races, { empty: "No group or listed races." }), "", "span-2")}</div>`;
  if ((d.sponsors || []).length) html += `<div style="margin-top:16px">${panel("Sponsors", sponsorTable(d.sponsors, [{ h: "Deal", f: (r) => esc(nice(r.type)) }]), "Companies sponsoring this racecourse")}</div>`;
  html += `<div style="margin-top:16px">${allFields(c)}</div>`;
  return html;
}

const TRACK_SURFACE_COL = { "Outer Oval": "racecourse_outer_oval_track_surface", "Center Oval": "racecourse_center_oval_track_surface",
  "Inner Oval": "racecourse_inner_oval_track_surface", "Straight Track": "racecourse_straight_track_material" };
function trackRecordsPanel(d, c) {
  const recs = d.track_records || [];
  const groups = [], byKey = {};
  recs.forEach((r) => {
    const k = r.track + "|" + r.distance;
    if (!byKey[k]) { byKey[k] = { track: r.track, distance: r.distance, list: [] }; groups.push(byKey[k]); }
    byKey[k].list.push(r);
  });
  groups.sort((a, b) => a.distance - b.distance || String(a.track).localeCompare(String(b.track)));
  if (!groups.length) return panel("Track records", '<div class="empty">No races with recorded times here yet.</div>');
  const surface = (t) => { const v = c[TRACK_SURFACE_COL[t]]; return v ? ` <span class="muted small">${esc(v)}</span>` : ""; };
  const raceCell = (r) => `${L.race(r.race_id, r.race_name)} ${grade(r.race_type)}${codeTag(r.code)}`;
  const body = groups.map((g, i) => {
    const cur = g.list[0];
    const hist = g.list.map((r, j) => `<tr class="${j === 0 ? "win" : ""}">
      <td class="nowrap">${fDate(r.date)}</td><td class="num"><b>${fTime(r.time)}</b></td>
      <td class="num">${isNum(r.prev_best) ? "−" + (r.prev_best - r.time).toFixed(2) + "s" : '<span class="muted">First winning time</span>'}</td>
      <td>${L.horse(r.horse_id, r.horse)}</td><td>${L.person(r.jockey_id, r.jockey)}</td><td>${L.stable(r.stable_id, r.stable)}</td><td>${raceCell(r)}</td>
      <td class="muted small">${j === 0 ? "Current record" : `Stood until ${fDate(g.list[j - 1].date)}`}</td></tr>`).join("");
    return `<tr>
      <td class="nowrap"><button class="linklike" data-rec="${i}" title="Show earlier record holders"><span class="arrow">▸</span> ${fDist(g.distance)}</button></td>
      <td class="nowrap">${esc(g.track || "—")}${surface(g.track)}</td>
      <td class="num"><b>${fTime(cur.time)}</b></td>
      <td>${L.horse(cur.horse_id, cur.horse)}</td>
      <td class="nowrap">${fDate(cur.date)}</td>
      <td>${L.person(cur.jockey_id, cur.jockey)}</td>
      <td>${raceCell(cur)}</td>
      <td class="num">${g.list.length > 1 ? `${g.list.length - 1}×` : '<span class="muted">—</span>'}</td></tr>
      <tr class="rec-hist" data-hist="${i}" hidden><td colspan="8"><div class="rec-box">
        <div class="small muted" style="margin-bottom:6px">Every time the ${fDist(g.distance)} record on the ${esc(g.track || "track")} was lowered, newest first</div>
        <table class="data"><thead><tr><th>Date</th><th class="num">Time</th><th class="num">Improved by</th><th>Horse</th><th>Jockey</th><th>Stable</th><th>Race</th><th></th></tr></thead>
        <tbody>${hist}</tbody></table></div></td></tr>`;
  }).join("");
  return panel("Track records", `<div class="tbl-wrap"><table class="data rec-table"><thead><tr><th>Distance</th><th>Track</th><th class="num">Record</th><th>Horse</th>
    <th>Set on</th><th>Jockey</th><th>Race</th><th class="num" title="How many times the record has been lowered">Broken</th></tr></thead><tbody>${body}</tbody></table></div>`,
    `Fastest winning time at each distance · click a distance for earlier holders · <a href="#" data-rec-all>expand all</a>`);
}
coursePage.after = () => {
  const toggle = (i, open) => {
    const row = $(`tr[data-hist="${i}"]`), btn = $(`[data-rec="${i}"]`);
    if (!row || !btn) return;
    row.hidden = open === undefined ? !row.hidden : !open;
    btn.querySelector(".arrow").textContent = row.hidden ? "▸" : "▾";
  };
  $$("[data-rec]", APP).forEach((b) => b.addEventListener("click", () => toggle(b.dataset.rec)));
  const all = $("[data-rec-all]", APP);
  if (all) all.addEventListener("click", (e) => {
    e.preventDefault();
    const open = all.textContent === "expand all";
    $$("[data-rec]", APP).forEach((b) => toggle(b.dataset.rec, open));
    all.textContent = open ? "collapse all" : "expand all";
  });
};

// ------------------------------------------------------------------ raw tables
function filterToApi(text) {
  const t = text.trim();
  if (!t) return "";
  if (/^null$/i.test(t)) return "null:";
  if (/^!null$/i.test(t)) return "notnull:";
  let m;
  if ((m = t.match(/^(>=|<=|!=|=|>|<)\s*(.*)$/))) return { ">=": "ge", "<=": "le", "!=": "ne", "=": "eq", ">": "gt", "<": "lt" }[m[1]] + ":" + m[2];
  return "has:" + t;
}
let DATES_ON = true;
async function tablesPage(route) {
  const name = route.parts[1] || "";
  const q = route.q;
  let params = null;
  if (name) {
    params = { page: q.page || 1, size: q.size || prefPageSize() || 100, sort: q.sort || "", dir: q.dir || "", q: q.q || "" };
    Object.entries(q).forEach(([k, v]) => { if (k.startsWith("f.") && v) params[k] = filterToApi(v); });
  }
  const [tablesRes, d] = await Promise.all([
    TABLES_CACHE ? Promise.resolve(null) : api("tables"),
    name ? api("table/" + encodeURIComponent(name) + "?" + new URLSearchParams(params)) : Promise.resolve(null),
  ]);
  if (!TABLES_CACHE) TABLES_CACHE = tablesRes.tables;
  const list = `<section class="panel list"><input type="search" id="tfilter" placeholder="Search ${TABLES_CACHE.length} tables">
    ${TABLES_CACHE.map((t) => `<a href="${hashFor(["tables", t.name])}" class="${t.name === name ? "on" : ""} ${t.rows === 0 ? "zero" : ""}" data-name="${esc(t.name)}"><span>${esc(t.name)}</span><span class="n">${fNum(t.rows)}</span></a>`).join("")}</section>`;
  if (!name) {
    return settingsTabs("tables") + `<div class="page-head"><div><h1>All tables</h1><div class="sub">Every table in the database, exactly as stored. Pick one on the left.</div></div></div>
      <div class="raw">${list}<section class="panel"><p>Tips</p><ul class="help">
      <li>Click a column name to sort; click again to reverse.</li>
      <li>Type in the box under a column and press Enter to filter: plain text finds rows that contain it; <code>=5</code>, <code>&gt;100</code>, <code>&lt;=2018</code>, <code>!=0</code> compare; <code>null</code> / <code>!null</code> find empty or filled cells.</li>
      <li>IDs that point to a horse, person, stable, race or racecourse are links. Click any row to see all of its fields.</li></ul></section></div>`;
  }
  const head = d.columns.map((c) => `<th data-col="${esc(c)}" title="${esc(c)}">${esc(c)}${q.sort === c ? (q.dir === "desc" ? " ▼" : " ▲") : ""}</th>`).join("");
  const flt = d.columns.map((c) => `<th><input data-f="${esc(c)}" value="${esc(q["f." + c] || "")}" placeholder="Search"></th>`).join("");
  const body = d.rows.map((r, i) => `<tr data-i="${i}">${r.map((v, j) => `<td class="${v === null ? "null" : ""}">${fieldValue(d.columns[j], v, DATES_ON)}</td>`).join("")}</tr>`).join("");
  const anyFilter = Object.keys(q).some((k) => k.startsWith("f.") && q[k]) || q.q;
  APP._rawData = d;
  const rawExp = `<a class="btn btn-csv" href="/api/export/raw/${encodeURIComponent(name)}?${new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([k]) => !["page", "size"].includes(k))))}" download data-tip="Download every matching row of this table (all pages, with your filters and sort) as a spreadsheet (CSV) file">${ICON_DL}Export CSV</a>`;
  return settingsTabs("tables") + `<div class="page-head"><div><div class="crumb"><a href="#/tables">All tables</a></div><h1>${esc(name)}</h1>
    <div class="sub">${fNum(d.total)} rows${anyFilter ? " match" : ""} · ${d.columns.length} columns</div></div>
    <div class="filters" style="margin:0"><input type="search" data-q="q" value="${esc(q.q || "")}" placeholder="Search this table">
    <label class="small"><input type="checkbox" id="dates" ${DATES_ON ? "checked" : ""}> Show dates</label> ${rawExp}
    ${select("size", q, [["100", "100 per page"], ["250", "250 per page"], ["500", "500 per page"]])}
    ${anyFilter ? `<a class="btn" href="${hashFor(["tables", name])}">Clear filters</a>` : ""}</div></div>
    <div class="raw">${list}<section class="panel" style="padding:10px">
    ${d.rows.length || anyFilter ? `<div class="grid-scroll"><table class="raw-grid"><thead><tr>${head}</tr><tr class="flt">${flt}</tr></thead><tbody>${body}</tbody></table></div>` : '<div class="empty">This table is empty.</div>'}
    ${!d.rows.length && anyFilter ? '<div class="empty">No rows match.</div>' : ""}
    ${pager(d)}</section></div>`;
}
tablesPage.after = (route) => {
  const name = route.parts[1];
  const tf = $("#tfilter");
  if (tf) {
    tf.addEventListener("input", () => {
      const v = tf.value.toLowerCase();
      $$(".raw .list a").forEach((a) => (a.style.display = a.dataset.name.toLowerCase().includes(v) ? "" : "none"));
    });
    const on = $(".raw .list a.on"), box = $(".raw .list");
    if (on && box) box.scrollTop = on.offsetTop - box.clientHeight / 2;
  }
  if (!name) return;
  const upd = (changes) => {
    const q = { ...route.q, ...changes };
    if (!("page" in changes)) delete q.page;
    APP.dataset.keep = "1";
    go(route.parts, q);
  };
  $$("table.raw-grid thead th[data-col]").forEach((th) => th.addEventListener("click", () => {
    const c = th.dataset.col;
    upd({ sort: c, dir: route.q.sort === c && route.q.dir !== "desc" ? "desc" : "asc" });
  }));
  $$("table.raw-grid input[data-f]").forEach((inp) => inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") upd({ ["f." + inp.dataset.f]: inp.value.trim() });
  }));
  const dates = $("#dates");
  if (dates) dates.addEventListener("change", () => { DATES_ON = dates.checked; render(); });
  $$("table.raw-grid tbody tr").forEach((tr) => tr.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const d = APP._rawData, row = d.rows[+tr.dataset.i];
    openDrawer(`<h2>${esc(name)} row</h2>${`<div class="allfields" style="grid-template-columns:1fr">${d.columns.map((c, j) =>
      `<div><span class="k">${esc(c)}</span><span class="v">${fieldValue(c, row[j])}${isDateCol(c) && isNum(row[j]) && Math.abs(row[j]) >= 1e7 ? ` <span class="muted small">(${row[j]})</span>` : ""}</span></div>`).join("")}</div>`}`);
  }));
};

function openDrawer(html) {
  closeDrawer();
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.id = "drawer-ov"; ov.style.background = "rgba(18,30,25,.25)";
  ov.innerHTML = `<aside class="drawer"><button class="btn close">Close</button>${html}</aside>`;
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest(".close") || e.target.closest("a")) closeDrawer(); });
  document.body.appendChild(ov);
}
function closeDrawer() { const o = $("#drawer-ov"); if (o) o.remove(); }

// ------------------------------------------------------------------ v2: Pedigrees tab
const yr = (ts) => (isNum(ts) ? new Date(ts * 1000).getUTCFullYear() : "—");
const KIND_LABEL = { sires: "Sires", dams: "Dams", damsires: "Broodmare sires" };
const KIND_INTRO = {
  sires: "Stallions ranked by how their foals have performed. A runner is a foal that has raced; a winner has won at least once; a stakes winner has won a Group or Listed race.",
  dams: "Mares ranked by how their foals have performed. A runner is a foal that has raced; a winner has won at least once; a stakes winner has won a Group or Listed race.",
  damsires: "A broodmare sire is the sire of a horse's dam. These figures cover the foals of each stallion's daughters, so they show how his line carries on through his fillies.",
};
// stables you own (yours, and ones your stables own), not ones you only manage or hold shares in
const ownedStableIds = () => new Set(((STATUS && STATUS.my_stables) || []).filter((s) => s.mine && !/^(Manager|Assistant manager)$/.test(s.role)).map((s) => s.id));
// the Top sires / Top dams / Broodmare sires columns and filters, shared with Foal Simulation (16.19)
function pedYears() {
  const years = [["", "Any year"]];
  const gy = new Date(GD() * 1000).getUTCFullYear();
  for (let y = gy; y >= gy - 40; y--) years.push([String(y), String(y)]);
  return years;
}
function pedFilters(kind, q, owned) {
  const offspring = kind === "damsires" ? "Grand-foals" : "Foals", years = pedYears();
  return searchBox(q, "Search horses") + statusSeg("horse", q, "all") +
    select("osex", q, [["", "Any sex of foal"], ["Male", "Colts only"], ["Female", "Fillies only"]]) +
    select("minrunners", q, [["", "Any runners"], ["1", "1+ runners"], ["5", "5+ runners"], ["10", "10+ runners"], ["25", "25+ runners"], ["50", "50+ runners"], ["100", "100+ runners"]]) +
    rangeBox(`${offspring} foaled`, select("from", q, years), select("to", q, years)) +
    pedStableFilter(q);
}
// (16.19) your stables (the ones in the side menu: owned, managed or with shares), together or one at a time
function pedStableFilter(q) {
  const ms = (STATUS && STATUS.my_stables) || [];
  if (!ms.length) return "";
  return select("mine", q, [["", "Any stable"], ["1", ms.length > 1 ? "Your stables only" : `Your stable only (${ms[0].name})`]].concat(ms.length > 1 ? ms.map((x) => [String(x.id), x.name]) : []),
    "Only horses standing in your stables: the ones in the side menu under Your stables (owned, managed or with shares)");
}
function pedCols(kind, owned) {
  const offspring = kind === "damsires" ? "Grand-foals" : "Foals";
  const tablesLink = (r) => kind === "damsires" ? "" : ` <a class="small" href="#/horse-table?${kind === "dams" ? "dam" : "sire"}=${r.id}&status=all" title="All foals in the Horse table">foals ↗</a>`;
  return [
    { h: KIND_LABEL[kind].replace(/s$/, ""), sort: "name", f: (r) => `${L.horse(r.id, r.name)} <a class="small" href="#/pedigree/${r.id}" title="Family tree">tree</a>${tablesLink(r)}` },
    { h: "Born", sort: "birth", cls: "num", f: (r) => yr(r.birth) },
    { h: "Sire", f: (r) => L.horse(r.sire_id, r.sire) },
    { h: "Dam", f: (r) => L.horse(r.dam_id, r.dam) },
    { h: offspring, sort: "foals", cls: "num grp-start", f: (r) => fNum(r.foals) },
    { h: "Runners", sort: "runners", cls: "num", f: (r) => fNum(r.runners) },
    { h: "Winners", sort: "winners", cls: "num", f: (r) => fNum(r.winners) },
    { h: "Winners / runners", sort: "winner_pct", cls: "num", f: (r) => pct(r.winners, r.runners) },
    { h: "Stakes winners", sort: "stakes_winners", cls: "num", f: (r) => fNum(r.stakes_winners) },
    { h: "G1 winners", sort: "g1_winners", cls: "num", f: (r) => fNum(r.g1_winners) },
    { h: "Total wins", sort: "wins", cls: "num", f: (r) => fNum(r.wins) },
    { h: "Progeny earnings", sort: "earnings", cls: "num grp-start", f: (r) => fMoney(r.earnings) },
    { h: "Per runner", sort: "per_runner", cls: "num", f: (r) => (r.runners ? fMoney(r.earnings / r.runners) : "—") },
    { h: "Best " + (kind === "damsires" ? "grand-foal" : "foal"), f: (r) => (r.best ? `${L.horse(r.best.id, r.best.name)} <span class="muted small">${fMoneyShort(r.best.earnings)}</span>` : "—") },
    { h: "Own earnings", sort: "own_earnings", cls: "num grp-start", f: (r) => fMoneyShort(r.own_earnings) },
    { h: "Stud fee", sort: "stud_fee", cls: "num", f: (r) => (r.stud_fee ? fMoney(r.stud_fee) : "—") },
    { h: "Stable", f: (r) => L.stable(r.stable_id, r.stable) + (owned.has(r.stable_id) ? ' <span class="badge good">Yours</span>' : "") },
  ];
}
async function pedigreesPage(route) {
  const q = route.q, kind = q.kind || "sires";
  const owned = ownedStableIds();
  return listPage({
    title: "Pedigrees", noun: KIND_LABEL[kind].toLowerCase(), endpoint: "pedigrees", defaultSort: "earnings", ascDefault: ["name"],
    exportName: "pedigrees", wide: true, intro: KIND_INTRO[kind],
    headBtns: `<a class="btn btn-ic" href="#/foal-sim">${icon("foal")}<span>Foal Simulation</span></a>`,
    filters: (q) => viewSeg("kind", q, [["sires", "Sires"], ["dams", "Dams"], ["damsires", "Broodmare sires"]], "sires") + pedFilters(kind, q, owned),
    cols: pedCols(kind, owned),
  }, route);
}

const REP_COLORS = ["#b5872c", "#3e6e9e", "#7a4f9a", "#c0504d", "#2f8f6a", "#a8714a"];
const PED_GENS = [4, 8, 12, 16];
let PED = null;
function pedGens(q) {
  let g = parseInt(q.gens, 10);
  return PED_GENS.includes(g) ? g : 4;   // opens at 4 generations unless more are picked
}
function gensText(gens) {
  return Object.entries(gens).sort((a, b) => a[0] - b[0]).map(([g, c]) => (c > 1 ? `${g}×${c}` : g)).join(", ");
}
// the family tree as its own page (#/pedigree/<id>), or as a horse's Pedigree tab (#/horse/<id>/pedigree, 16.7.5):
// in the tab, names in the tree open that horse's Pedigree tab, so the horse page's tabs stay at the top
let PED_TAB = false;
const pedHref = (hid) => (PED_TAB ? `#/horse/${hid}/pedigree` : `#/pedigree/${hid}`);
async function horsePedigreePage(route) {
  const id = route.parts[1], depth = pedGens(route.q || {});
  const [head, ped] = await Promise.all([api("horse/" + id), api(`pedigree/${id}?gens=${depth}`)]);
  // the family tree, then the horse's offspring (16.7.11)
  PED_NO_BL = true;
  let html;
  try { html = await pedigreePage(id, route.q, head, ped); } finally { PED_NO_BL = false; }
  return html + `<div style="margin-top:16px">${horseOffspringPanel(head)}</div>` + blShell(false);
}
horsePedigreePage.after = (route) => pedigreePage.after(route);
// (16.19) "Foal Simulation" from a horse's family tree, with this horse as the sire or dam (not for geldings)
const fsBtn = (me) => (me.gender === "Gelding" ? "" : `<a class="btn btn-ic" href="#/foal-sim?${me.sex === "Female" ? "dam" : "sire"}=${me.id}" data-tip="Pair this horse with a ${me.sex === "Female" ? "sire" : "dam"} and see the family tree their foal would have">${icon("foal")}<span>Foal Simulation</span></a>`);
async function pedigreePage(id, q, horse, preloaded) {
  PED_TAB = !!horse;
  const depth = pedGens(q || {});
  const d = preloaded || await api(`pedigree/${id}?gens=${depth}`);
  const keepSel = PED && PED.horse && d.horse && PED.horse.id === d.horse.id && PED.sel ? PED.sel : null;
  PED = { ...d };
  if (keepSel) PED.sel = keepSel;
  const me = d.horse;
  const genBtns = `<div class="seg" title="How many generations to go back">${PED_GENS.map((g) =>
    `<button data-gens="${g}" class="${g === depth ? "on" : ""}">${g} generations</button>`).join("")}</div>`;
  let html = horse ? horseHead(horse, "pedigree") + `<div class="ped-tabbar"><span class="muted small">${esc(me.name)}'s family tree</span>${genBtns}${fsBtn(me)}</div>` :
    `<div class="page-head"><div><div class="crumb"><a href="#/pedigrees">Pedigrees</a></div>
    <h1>${esc(me.name)} <span class="muted" style="font-weight:400;font-size:calc(var(--tf) + 5px)">family tree</span></h1>
    <div class="sub">${esc(me.sex === "Female" ? "Filly / mare" : "Colt / stallion")} · born ${yr(me.birth)} · ${esc(me.color || "")}
    · ${me.starts ? `${me.wins} wins from ${me.starts} starts` : "unraced"} · ${fMoney(me.earnings)}</div></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${genBtns}${fsBtn(me)}<a class="btn" href="#/horse/${me.id}">Horse page</a></div></div>`;
  return html + pedigreeBody(d, depth);
}
// (16.19) everything under the heading: shared by a horse's family tree and Foal Simulation (`sim`: a foal that doesn't exist yet,
// so no own-foals panel and no link to its own page)
function pedigreeBody(d, depth, sim) {
  const me = d.horse, t = d.tree, deep = d.deep;
  const repColor = {};
  d.repeats.forEach((r, i) => (repColor[r.id] = REP_COLORS[i % REP_COLORS.length]));
  const node = (path) => {
    const h = t[path];
    const gen = path.length, row = parseInt(path.replace(/s/g, "0").replace(/d/g, "1"), 2) * (16 >> gen);
    const style = `grid-column:${gen};grid-row:${row + 1} / span ${16 >> gen};`;
    const sexCls = path.endsWith("s") ? "m" : "f";
    if (!h) return `<div class="node g${gen} unk ${sexCls}" style="${style}">Unknown</div>`;
    const rep = repColor[h.id];
    const bits = [yr(h.birth), h.starts ? `${h.wins}/${h.starts} wins` : "unraced", h.earnings ? fMoneyShort(h.earnings) : ""].filter(Boolean);
    return `<div class="node g${gen} ${sexCls} ${rep ? "rep" : ""}" style="${style}${rep ? `--rep:${rep};` : ""}" title="${esc(h.name)}">
      <a class="go" href="#/horse/${h.id}" title="Open horse page">↗</a>
      <div class="nm"><a href="${pedHref(h.id)}">${esc(h.name)}</a> ${h.g1 ? `<span class="badge G1">${h.g1}× G1</span>` : h.stakes_wins ? '<span class="badge listed">SW</span>' : ""}</div>
      ${gen <= 3 ? `<div class="meta">${bits.join(" · ")}</div>` : `<div class="meta">${bits.slice(0, 2).join(" · ")}</div>`}</div>`;
  };
  const sumKV = (x) => (x && x.foals ? kv([["Foals", fNum(x.foals)], ["Runners", fNum(x.runners)], ["Winners", `${fNum(x.winners)} (${pct(x.winners, x.runners)} of runners)`],
    ["Stakes winners", fNum(x.stakes_winners)], ["Progeny earnings", fMoney(x.earnings)]]) : '<div class="empty">No foals recorded.</div>');
  const sibCols = (otherLabel) => [
    { h: "Horse", f: (r) => `${L.horse(r.id, r.name)} <a class="small" href="${pedHref(r.id)}">tree</a>` },
    { h: "Sex", f: (r) => esc(r.gender) }, { h: "Born", cls: "num", f: (r) => yr(r.birth) }, { h: "Age", cls: "num nowrap", f: (r) => ageCell(r.birth, r.died) },
    otherLabel ? { h: otherLabel, f: (r) => L.horse(r.other_id, r.other) } : null,
    { h: "Record", cls: "num", f: (r) => (r.starts ? `${r.wins}/${r.starts}` : "unraced") },
    { h: "Stakes wins", cls: "num", f: (r) => fNum(r.stakes_wins) }, { h: "G1", cls: "num", f: (r) => fNum(r.g1) },
    { h: "Earnings", cls: "num", f: (r) => fMoney(r.earnings) },
  ].filter(Boolean);
  const ps = d.progeny_summary;
  let html = "";
  const coiTile = [tipT("Inbreeding (COI)", TIPS.coi), `<span id="coi-val">…</span>`, `over ${depth} generations`];
  if (!deep) {
    const paths = [];
    for (let g = 1; g <= 4; g++) for (let i = 0; i < 1 << g; i++) paths.push(i.toString(2).padStart(g, "0").replace(/0/g, "s").replace(/1/g, "d"));
    const GEN_NAMES = ["Parents", "Grandparents", "Great-grandparents", "3× great-grandparents"];
    const tree = `<div class="anc-tools"><span class="small muted">Show or hide:</span>${GEN_NAMES.map((n, i) => `<button class="btn on-btn" data-tg4="${i + 1}">▾ ${n}</button>`).join("")}
        <span class="grow"></span><button class="btn" data-tg4all="1">Expand all</button><button class="btn" data-tg4all="0">Hide all</button></div>
      <div class="tree" id="tree4">${paths.map(node).join("")}</div>
      <div class="legend"><span><i style="background:#2f6fc4"></i>Sire line</span><span><i style="background:#d0457a"></i>Dam line</span>
      <span>Click a name to move the tree to that horse · ↗ opens its horse page</span></div>`;
    const reps = d.repeats.length ? `<div class="rep-list">${d.repeats.map((r) => `<span class="chip" style="--rep:${repColor[r.id]};border-width:2px">${L.horse(r.id, r.name)} <b>${r.gens.join("×")}</b></span>`).join("")}</div>
      <p class="help">These ancestors appear more than once. The numbers are the generations they appear in (1 = parents, 2 = grandparents…), so 3×4 means a great-grandparent on one side and a great-great-grandparent on the other.</p>`
      : `<p class="help">No ancestor appears twice in four generations (no close inbreeding).</p>`;
    html += tiles([coiTile]).replace('class="tiles"', 'class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(150px,220px))"');
    html += panel(tipT("Four generations", TIPS.four), tree + reps);
  } else {
    const gl = deep.generations, last = gl[gl.length - 1] || { gen: 0, known: 0, possible: 1 };
    const atDepth = gl.find((g) => g.gen === depth);
    html += tiles([
      coiTile,
      ["Different ancestors", fNum(deep.ancestor_total), `in ${depth} generations`],
      ["Appear more than once", fNum(deep.repeated_total), "ancestors repeated in the pedigree"],
      ["Deepest generation known", fNum(last.gen), last.gen < depth ? "the save has no older records" : ""],
      ["Generation " + depth + " complete", atDepth ? pct(atDepth.known, atDepth.possible) : "0%", atDepth ? `${fNum(atDepth.known)} of ${fNum(atDepth.possible)} places known` : "no ancestors that far back"],
    ]);
    html += panel(tipT(`Family tree · ${depth} generations`, TIPS.deep), `<div class="anc-list" id="anc-list"></div>`,
      `D = dam, S = sire, read from ${esc(me.name)} outwards (DS = dam's sire) · † = deceased · click a name to move the tree to that horse`);
    const blood = (a) => `<span class="blood" style="width:${Math.max(2, Math.min(80, a.blood * 160))}px"></span>${(100 * a.blood).toFixed(a.blood >= 0.1 ? 1 : 2)}%`;
    const ancCols = [
      { h: "Show", cls: "nowrap", f: (a) => `<label class="pick" title="Highlight where this horse appears in the family tree"><input type="checkbox" class="anc-pick" data-id="${a.id}"><i class="sw"></i></label>` },
      { h: "Ancestor", f: (a) => `${L.horse(a.id, a.name)} <a class="small" href="${pedHref(a.id)}">tree</a>` },
      { h: "Born", cls: "num", f: (a) => yr(a.birth) },
      { h: "Appears", cls: "num", f: (a) => `${fNum(a.times)}×` },
      { h: "In generations", f: (a) => `<span class="small">${esc(gensText(a.gens))}</span>` },
      { h: "Share of pedigree", f: blood },
      { h: "Record", cls: "num", f: (a) => (a.starts ? `${a.wins}/${a.starts}` : "unraced") },
      { h: "G1", cls: "num", f: (a) => fNum(a.g1) },
      { h: "Earnings", cls: "num", f: (a) => fMoneyShort(a.earnings) },
    ];
    const repeated = deep.ancestors.filter((a) => a.times > 1).sort((a, b) => b.blood - a.blood).slice(0, 150);
    const byShare = deep.ancestors.slice().sort((a, b) => b.blood - a.blood).slice(0, 150);
    html += `<div style="margin-top:16px">` + panel(tipT("Most influential ancestors", TIPS.infl),
      `<div class="filters"><div class="seg"><button data-anc="rep" class="on">Repeated ancestors</button><button data-anc="all">All ancestors</button></div>
       <span class="help">Share of pedigree adds up each appearance: a parent is 50%, a grandparent 25%, and so on. Tick <b>Show</b> to highlight a horse everywhere it appears in the family tree above.</span>
       <button class="btn" id="anc-clear" hidden>Clear highlights</button></div>
       <div id="anc-rep">${table(ancCols, repeated, { empty: "No ancestor appears more than once." })}</div>
       <div id="anc-all" hidden>${table(ancCols, byShare)}</div>`, "Top 150", "tall") + `</div>`;
    const lineList = (lst) => lst.length ? `<div class="lineage">${lst.map((x, i) => `<div class="li"><span class="gn">Gen ${i + 1}</span>
      <span>${L.horse(x.id, x.name)} <span class="muted small">${yr(x.birth)}</span></span>
      <span class="muted small">${x.starts ? `${x.wins}/${x.starts}` : "unraced"}${x.g1 ? ` · ${x.g1}× G1` : ""}</span></div>`).join("")}</div>` : '<div class="empty">Unknown.</div>';
    html += `<div class="grid cols-3" style="margin-top:16px">
      ${panel(tipT("Generation by generation", TIPS.bygen), table([
        { h: "Generation", f: (g) => `${g.gen}` },
        { h: "Places known", cls: "num", f: (g) => `${fNum(g.known)} / ${fNum(g.possible)}` },
        { h: "Complete", cls: "num", f: (g) => pct(g.known, g.possible) },
        { h: "Different horses", cls: "num", f: (g) => fNum(g.distinct) },
      ], gl), "Fewer different horses than places means repeats")}
      ${panel(tipT("Sire line", TIPS.sireline), lineList(deep.sire_line), "Sire, his sire, and so on")}
      ${panel(tipT("Dam line", TIPS.damline), lineList(deep.dam_line), "Dam, her dam, and so on")}</div>`;
  }
  html += `<div class="grid ${sim ? "cols-2" : "cols-3"}" style="margin-top:16px">
    ${panel(tipT("Sire's foals", TIPS.sirefoals), sumKV(d.sire_summary), t.s ? L.horse(t.s.id, t.s.name) : "")}
    ${panel(tipT("Dam's foals", TIPS.damfoals), sumKV(d.dam_summary), t.d ? L.horse(t.d.id, t.d.name) : "")}
    ${sim ? "" : panel(tipT(`${esc(me.name)}'s own foals`, TIPS.ownfoals), sumKV(ps), ps && ps.foals ? `<a href="#/horse-table?${d.progeny_col}=${me.id}&status=all">See them all</a>` : "")}</div>`;
  html += `<div style="margin-top:16px">${panel(tipT("Full brothers and sisters", TIPS.full), table(sibCols(null), d.full_siblings, { empty: "None — no other foal has the same sire and dam." }), "Same sire and dam")}</div>`;
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel(tipT("Half siblings through the dam", TIPS.halfdam), table(sibCols("Sire"), d.half_dam, { empty: "None." }), t.d ? `Out of ${L.horse(t.d.id, t.d.name)}` : "", "tall")}
    ${panel(tipT("Half siblings through the sire", TIPS.halfsire), table(sibCols("Dam"), d.half_sire, { empty: "None." }),
      d.half_sire_total ? `Top ${d.half_sire.length} of ${fNum(d.half_sire_total)} · <a href="#/horse-table?sire=${me.sire_id}&status=all">all</a>` : "", "tall")}</div>`;
  if (!PED_NO_BL) html += blShell(sim);
  return html;
}

// ------------------------------------------------------------------ 16.19: Foal Simulation
// Pick a sire and a dam from the Top sires / Top dams tables (or every stallion and mare), and see the family tree, repeated
// ancestors, inbreeding and would-be brothers and sisters of the foal they'd have. Nothing is written to the save.
// Each side keeps its own search, filters, sort and page; the chosen pair is kept by horse id (and in the address, so Back,
// favourites and a reload bring it back).
const FS = {
  side: { s: { q: { status: "alive" }, all: false, page: 1 }, d: { q: { status: "alive" }, all: false, page: 1 } },
  sel: { s: null, d: null }, gens: 4, seq: { s: 0, d: 0, r: 0 },
};
const FS_KIND = { s: "sires", d: "dams" }, FS_WORD = { s: "Sire", d: "Dam" };
function fsHash() {
  const p = new URLSearchParams();
  if (FS.sel.s) p.set("sire", FS.sel.s.id);
  if (FS.sel.d) p.set("dam", FS.sel.d.id);
  if (FS.gens !== 4) p.set("gens", FS.gens);
  const qs = p.toString();
  return "#/foal-sim" + (qs ? "?" + qs : "");
}
function fsSyncHash() {
  const h = fsHash();
  if (location.hash !== h) history.replaceState(null, "", h);   // no reload: the tables stay as they are
}
async function foalSimPage(route) {
  const q = route.q || {};
  FS.gens = PED_GENS.includes(+q.gens) ? +q.gens : 4;
  // a pair from the address (a link, Back, a favourite): look up names for ids we don't know yet
  // (a side the address doesn't name keeps what was picked before)
  await Promise.all([["sire", "s"], ["dam", "d"]].map(async ([k, side]) => {
    const id = parseInt(q[k], 10);
    if (id && (!FS.sel[side] || FS.sel[side].id !== id)) {
      try { const p = await api(`pedigree/${id}?gens=4`); FS.sel[side] = { id, name: p.horse.name }; } catch (e) { if (e && e.name === "AbortError") throw e; FS.sel[side] = null; }
    }
  }));
  const sidePanel = (side) => `<section class="panel fs-panel" data-fs="${side}">
      <div class="fs-top"><h2>${tipT(FS_WORD[side], side === "s" ? TIPS.fsSire : TIPS.fsDam)}</h2><span class="fs-pickname" id="fs-name-${side}"></span></div>
      <div class="filters fs-mode"><select data-fsmode aria-label="Which ${FS_KIND[side]} to list" data-tip="${esc(TIPS.fsMode)}">
        <option value="top" ${FS.side[side].all ? "" : "selected"}>Top ${FS_KIND[side] === "sires" ? "Sires" : "Dams"}</option>
        <option value="all" ${FS.side[side].all ? "selected" : ""}>All candidates (including horses without foals)</option></select></div>
      <div class="fs-body" id="fs-body-${side}"><div class="loading">Loading ${FS_KIND[side]}…</div></div></section>`;
  return `<div class="page-head"><div><div class="crumb"><a href="#/pedigrees">Pedigrees</a></div><h1>Foal Simulation</h1>
      <div class="sub">Tick one sire and one dam to see the family tree their foal would have: repeated ancestors, inbreeding (COI) and its would-be brothers and sisters. The foal is only shown here; nothing is added to your save.</div></div></div>
    <div class="fs-grid">${sidePanel("s")}${sidePanel("d")}</div>
    <div id="fs-result"></div>`;
}
foalSimPage.after = () => {
  fsSyncHash();
  for (const side of ["s", "d"]) { fsName(side); fsLoad(side); }
  fsResult();
};
function fsName(side) {
  const el = $("#fs-name-" + side), p = FS.sel[side];
  if (!el) return;
  el.innerHTML = p ? `${L.horse(p.id, p.name)} <button class="linklike fs-clear" data-fsclear="${side}" title="Clear this ${FS_WORD[side].toLowerCase()}">✕</button>`
    : `<span class="muted">No ${FS_WORD[side].toLowerCase()} selected</span>`;
}
function fsParams(side) {
  const st = FS.side[side], p = { kind: FS_KIND[side], ...st.q, page: String(st.page) };
  if (st.all) p.all = "1";
  if (st.size) p.size = String(st.size); else { const pref = prefPageSize(); if (pref) p.size = String(pref); }
  Object.keys(p).forEach((k) => (p[k] === "" || p[k] === undefined) && delete p[k]);
  return p;
}
async function fsLoad(side) {
  const box = $("#fs-body-" + side);
  if (!box) return;
  const st = FS.side[side], kind = FS_KIND[side], seq = ++FS.seq[side];
  box.classList.add("busy");
  let d;
  try { d = await api("pedigrees?" + new URLSearchParams(fsParams(side))); }
  catch (e) { if (e && e.name === "AbortError") return; if (seq === FS.seq[side]) box.innerHTML = `<div class="err-box">${esc(e.message)}</div>`; return; }
  if (seq !== FS.seq[side] || !$("#fs-body-" + side)) return;
  const owned = ownedStableIds(), q = st.q;
  const sort = q.sort || "earnings", dir = q.dir || (sort === "name" ? "asc" : "desc");
  const pick = FS.sel[side];
  const ck = { h: `<span class="fs-ckh" title="Tick to choose this ${FS_WORD[side].toLowerCase()}">✓</span>`, cls: "fs-ck", f: (r) =>
    `<input type="checkbox" class="fs-pick" data-id="${r.id}" data-name="${esc(r.name)}" ${pick && pick.id === r.id ? "checked" : ""} aria-label="Choose ${esc(r.name)} as the ${FS_WORD[side].toLowerCase()}">` };
  const title = st.all ? `All ${kind}` : `Top ${kind === "sires" ? "Sires" : "Dams"}`;
  const noun = st.all ? (kind === "sires" ? "stallions" : "mares") : kind;
  const intro = st.all ? (kind === "sires" ? "Every stallion and colt in the save (not geldings), with or without foals. Those without foals show 0." : "Every mare and filly in the save, with or without foals. Those without foals show 0.") : KIND_INTRO[kind];
  const exp = `<a class="btn btn-csv" href="/api/export/pedigrees?${new URLSearchParams({ ...fsParams(side), page: "1" })}" download data-tip="Download every matching row (all pages, with your filters and sort) as a spreadsheet (CSV) file">${ICON_DL}Export CSV</a>`;
  const filters = pedFilters(kind, q, owned) + (Object.keys(q).some((k) => !["sort", "dir"].includes(k) && q[k] !== "" && !(k === "status" && q[k] === "alive")) ? `<button class="btn fb-clear" data-fsreset title="Put the filters back to how they start">Clear filters</button>` : "");
  const tbl = table([ck].concat(pedCols(kind, owned)), d.rows, { sort, dir, wide: true, ascCols: ["name"], empty: "No matches. Try a different search or filter." });
  const html = `<div class="fs-head"><div class="fs-title">${title} <span class="note">${fNum(d.total)} ${d.total === 1 ? singular(noun) : noun}</span></div>${exp}</div>
    <div class="filters">${filters}</div><div class="note-line">${intro}</div>
    <div class="fs-view">${tbl}${pager(d)}</div>`;
  // keep the cursor in a search box that's being typed in
  const focused = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.q;
  const caret = focused ? document.activeElement.selectionStart : null;
  box.innerHTML = fsAttrs(html);
  box.classList.remove("busy");
  if (focused) { const el = $(`[data-fq="${focused}"]`, box); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch (e) { /* not a text box */ } } }
}
// the shared filter and pager controls carry data-q / data-seg / data-page, which the page-wide handlers would turn into a
// whole-page reload: here they're renamed so each side reloads only its own table
const fsAttrs = (html) => html.replace(/data-q="/g, 'data-fq="').replace(/data-seg="/g, 'data-fseg="').replace(/data-page="/g, 'data-fpage="').replace(/ data-size-pref/g, "");
function fsSet(side, changes, keepPage) {
  const st = FS.side[side];
  Object.assign(st.q, changes);
  Object.keys(st.q).forEach((k) => (st.q[k] === "" || st.q[k] === undefined) && delete st.q[k]);
  if (!keepPage) st.page = 1;
  fsLoad(side);
}
function fsPick(side, id, name, on) {
  FS.sel[side] = on ? { id, name } : null;
  // one per side: untick the others in this table
  $$(`[data-fs="${side}"] .fs-pick`).forEach((cb) => (cb.checked = on && +cb.dataset.id === id));
  fsName(side);
  fsSyncHash();
  fsResult();
}
async function fsResult() {
  const box = $("#fs-result");
  if (!box) return;
  const seq = ++FS.seq.r, s = FS.sel.s, d = FS.sel.d;
  if (!s || !d) {
    PED = null;
    box.innerHTML = `<section class="panel fs-wait"><div class="empty">${!s && !d ? "Tick a sire on the left and a dam on the right" : !s ? "Now tick a sire on the left" : "Now tick a dam on the right"} to see their foal's family tree.</div></section>`;
    return;
  }
  box.classList.add("busy");
  const coiP = api(`foal_sim_coi?sire=${s.id}&dam=${d.id}&gens=${FS.gens}`).catch(() => null);
  let r;
  try { r = await api(`foal_sim?sire=${s.id}&dam=${d.id}&gens=${FS.gens}`); }
  catch (e) { if (e && e.name === "AbortError") return; if (seq === FS.seq.r) { box.classList.remove("busy"); box.innerHTML = `<div class="err-box">${esc(e.message)}</div>`; } return; }
  if (seq !== FS.seq.r || !$("#fs-result")) return;
  if (r.error) { box.classList.remove("busy"); box.innerHTML = `<div class="err-box">${esc(r.error)}</div>`; return; }
  const keepSel = PED && PED.fsKey === `${s.id}-${d.id}` && PED.sel ? PED.sel : null;
  PED = { ...r, fsKey: `${s.id}-${d.id}` };
  if (keepSel) PED.sel = keepSel;
  PED_TAB = false;
  const genBtns = `<div class="seg" title="How many generations to go back">${PED_GENS.map((g) =>
    `<button data-fsgens="${g}" class="${g === FS.gens ? "on" : ""}">${g} generations</button>`).join("")}</div>`;
  box.innerHTML = `<div class="fs-res-head"><h2>${L.horse(s.id, s.name)} <span class="muted">×</span> ${L.horse(d.id, d.name)}<span class="tip-t" data-tip="${esc(TIPS.fsPair)}"><span class="tip-i">ⓘ</span></span></h2>
      <span class="muted small">Their foal's family tree: the sire and dam are generation 1</span><span class="grow"></span>${genBtns}</div>` + pedigreeBody(r, FS.gens, true);
  box.classList.remove("busy");
  blWatch(`sire=${s.id}&dam=${d.id}`);
  coiP.then((j) => {
    if (seq !== FS.seq.r) return;
    const el = $("#coi-val");
    if (el) el.textContent = j && isNum(j.coi) ? (100 * j.coi).toFixed(j.coi < 0.001 && j.coi > 0 ? 3 : 2) + "%" : "—";
  });
  if (PED.deep) {
    drawAncestorList();
    $$("[data-anc]", box).forEach((b) => b.addEventListener("click", () => {
      $$("[data-anc]", box).forEach((x) => x.classList.toggle("on", x === b));
      $("#anc-rep").hidden = b.dataset.anc !== "rep";
      $("#anc-all").hidden = b.dataset.anc !== "all";
    }));
  }
}
document.addEventListener("click", (e) => {
  const pnl = e.target.closest("[data-fs]");
  const g = e.target.closest("[data-fsgens]");
  if (g) { FS.gens = +g.dataset.fsgens; fsSyncHash(); fsResult(); return; }
  const clr = e.target.closest("[data-fsclear]");
  if (clr) { fsPick(clr.dataset.fsclear, null, null, false); return; }
  if (!pnl) return;
  const side = pnl.dataset.fs, st = FS.side[side];
  const sb = e.target.closest("[data-fseg]");
  if (sb) { fsSet(side, { [sb.dataset.fseg]: sb.dataset.v }); return; }
  const pg = e.target.closest("[data-fpage]");
  if (pg && !pg.disabled) { st.page = +pg.dataset.fpage; fsLoad(side); return; }
  if (e.target.closest("[data-fsreset]")) { st.q = { status: "alive", ...(st.q.sort ? { sort: st.q.sort, dir: st.q.dir } : {}) }; st.page = 1; fsLoad(side); return; }
  const th = e.target.closest("th[data-sort]");
  if (th && !e.target.closest(".cl-rs, .cl-mbtn")) {
    const k = th.dataset.sort, cur = st.q.sort || "earnings", curDir = st.q.dir || (cur === "name" ? "asc" : "desc");
    const dir = cur === k ? (curDir === "asc" ? "desc" : "asc") : (th.dataset.asc ? "asc" : "desc");
    fsSet(side, { sort: k, dir });
  }
}, true);
document.addEventListener("change", (e) => {
  const pnl = e.target.closest && e.target.closest("[data-fs]");
  if (!pnl) return;
  const side = pnl.dataset.fs, st = FS.side[side], el = e.target;
  if (el.classList.contains("fs-pick")) { fsPick(side, +el.dataset.id, el.dataset.name, el.checked); return; }
  if (el.hasAttribute("data-fsmode")) { st.all = el.value === "all"; st.page = 1; fsLoad(side); return; }
  if (el.dataset.fq === "size") { st.size = +el.value; try { localStorage.setItem("hrm.pageSize", el.value); } catch (err) { /* this page only */ } st.page = 1; fsLoad(side); return; }
  if (el.dataset.fq && el.type !== "search") fsSet(side, { [el.dataset.fq]: el.value });
});
document.addEventListener("input", debounce((e) => {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.fq || el.type !== "search") return;
  const pnl = el.closest("[data-fs]");
  if (pnl) fsSet(pnl.dataset.fs, { [el.dataset.fq]: el.value.trim() });
}, 250));

// ------------------------------------------------------------------ 16.19: broodmare sire & female family
// Shown under the family tree on every Pedigree and in Foal Simulation; worked out separately so the tree appears at once.
let BL_SEQ = 0, PED_NO_BL = false;
// the Broodmare sire & female family box: open in Foal Simulation; on pedigree pages folded away at the bottom and only
// worked out when it's opened
function blShell(open) {
  return `<details class="bl-details" id="bl-details" style="margin-top:16px" ${open ? "open" : ""}><summary class="bl-sum"><span class="bl-sum-t">${tipT("Broodmare sire &amp; female family", TIPS.bl)}</span>
    <span class="muted small">The dam's sire, the female line and what they tend to produce</span><span class="bl-sum-x">${open ? "Hide" : "Show"}</span></summary>
    <div id="bl-box" class="bl-box"><section class="panel"><div class="loading">Working out the broodmare sire and female family…</div></section></div></details>`;
}
function blWatch(params) {
  const det = $("#bl-details");
  if (!det) return;
  const go = () => { const x = $(".bl-sum-x", det); if (x) x.textContent = det.open ? "Hide" : "Show"; if (det.open && !det.dataset.loaded) { det.dataset.loaded = "1"; blLoad(params); } };
  det.addEventListener("toggle", go);
  go();
}
const damWord = (n) => (n === 1 ? "Dam" : `${ord(n)} dam`);
const sexMark = (sx) => (sx === "Female" ? '<span class="bl-sx f" title="Mare / filly">♀</span>' : sx === "Male" ? '<span class="bl-sx m" title="Stallion / colt / gelding">♂</span>' : "");
const pctTxt = (v, dp = 0) => (isNum(v) ? (100 * v).toFixed(dp) + "%" : "—");
async function blLoad(params) {
  const seq = ++BL_SEQ;
  let d;
  try { d = await api("bloodlines?" + params); }
  catch (e) { if (e && e.name === "AbortError") return; if (seq === BL_SEQ) { const b = $("#bl-box"); if (b) b.innerHTML = `<div class="err-box">${esc(e.message)}</div>`; } return; }
  const box = $("#bl-box");
  if (seq !== BL_SEQ || !box || !d) return;
  box.innerHTML = blRender(d);
}
function blRender(d) {
  const base = d.base, bms = d.bms, fam = d.family, sim = d.root.simulated;
  const who = (r) => (sim && r.of_sim ? "The foal" : L.horse(r.of_id, r.of_name));
  // ---- tiles
  const nickMain = bms && bms.nicks && bms.nicks[0];
  const tl = [];
  if (bms) {
    tl.push([tipT("Broodmare sire", TIPS.bms), L.horse(bms.horse.id, bms.horse.name), bms.rank ? `the dam's sire · ranked #${fNum(bms.rank.rank)} of ${fNum(bms.rank.of)}` : "the dam's sire"]);
    const g = bms.grandfoals;
    tl.push([tipT("His daughters' foals", TIPS.bmsfoals), `${fNum(g.runners)} runner${g.runners === 1 ? "" : "s"}`, g.runners ? `${pctTxt(g.win_pct)} winners · ${fNum(g.stakes_winners)} stakes winners` : `${fNum(g.n)} foals, none raced yet`]);
    if (nickMain) tl.push([tipT("The cross before", TIPS.nick), nickMain.cross.n ? `${fNum(nickMain.cross.n)} foal${nickMain.cross.n === 1 ? "" : "s"}` : "Never tried",
      nickMain.cross.n ? `by ${esc(nickMain.name)} out of ${esc(bms.horse.name)} mares · ${fNum(nickMain.cross.winners)} winner${nickMain.cross.winners === 1 ? "" : "s"}` : `${esc(nickMain.name)} hasn't had a foal out of a ${esc(bms.horse.name)} mare`]);
  }
  if (fam && fam.taproot) tl.push([tipT("Female family", TIPS.taproot), L.horse(fam.taproot.id, fam.taproot.name), `oldest recorded mare in the line, ${fam.taproot.gen} generations back`]);
  if (fam && fam.pick) tl.push([tipT("Family stakes winners", TIPS.famsw), fNum((fam.line.find((x) => x.id === fam.pick.id) || {}).family ? fam.line.find((x) => x.id === fam.pick.id).family.stakes_winners : 0),
    `descended through daughters from the ${damWord(fam.pick.n).toLowerCase()}, ${esc(fam.pick.name)}`]);
  let html = `<div class="bl-head"><span class="muted small">${sim ? "For the foal of this pairing" : "For " + esc(d.root.name)}: the dam's sire (BMS), the female line, and what they tend to produce compared with all horses. Point at a title for what it means.</span></div>`;
  html += tiles(tl).replace('class="tiles"', 'class="tiles bl-tiles"');
  // ---- BMS panel with the nick
  const cmp = (a, b) => {
    if (!isNum(a) || !isNum(b) || !b) return "";
    const r = a / b;
    return `<span class="${r >= 1.15 ? "up" : r <= 0.87 ? "dn" : "muted"}">${r >= 1 ? "▲" : "▼"} ${r.toFixed(1)}×</span>`;
  };
  let bmsPanel = '<div class="empty">The dam\'s sire isn\'t recorded.</div>';
  if (bms) {
    const g = bms.grandfoals;
    bmsPanel = kv([
      ["Daughters", `${fNum((bms.daughters || {}).n)} (${fNum((bms.daughters || {}).alive)} alive)`],
      ["Their foals", fNum(g.n)], ["Runners", fNum(g.runners)],
      ["Winners", g.runners ? `${fNum(g.winners)} (${pctTxt(g.win_pct)} of runners · all horses ${pctTxt(base.win_pct)})` : "—"],
      ["Stakes winners", g.runners ? `${fNum(g.stakes_winners)} (${pctTxt(g.stakes_pct, 1)} of runners · all horses ${pctTxt(base.stakes_pct, 1)})` : "—"],
      ["Earnings per runner", g.runners ? `${fMoney(g.per_runner)} <span class="muted small">all horses ${fMoneyShort(base.per_runner)}</span>` : "—"],
      ["Rank as broodmare sire", bms.rank ? `#${fNum(bms.rank.rank)} of ${fNum(bms.rank.of)}` : "—"],
    ]);
    if (bms.nicks.length) {
      bmsPanel += `<h3 class="bl-sub">${tipT("How the cross has worked before", TIPS.nick)} <span class="muted small">(the "nick")</span></h3>` + table([
        { h: "Cross", cls: "bl-cross", f: (n) => n.kind === "sire" ? `${L.horse(n.id, n.name)} × ${esc(bms.horse.name)} mares` : `Sons of ${L.horse(n.id, n.name)} × ${esc(bms.horse.name)} mares` },
        { h: "Foals", cls: "num", f: (n) => fNum(n.cross.n) },
        { h: "Runners", cls: "num", f: (n) => fNum(n.cross.runners) },
        { h: "Winners", cls: "num", f: (n) => (n.cross.runners ? `${fNum(n.cross.winners)} <span class="muted small">${pctTxt(n.cross.win_pct)}</span>` : "—") },
        { h: "Stakes winners", cls: "num", f: (n) => fNum(n.cross.stakes_winners) },
        { h: "Per runner", cls: "num", f: (n) => (n.cross.runners ? fMoneyShort(n.cross.per_runner) : "—") },
        { h: tipT("Against his usual", "Prize money per runner from this cross, compared with all of the sire's runners (or all the sons' runners). ▲ 2.0× means twice as good as usual."), cls: "num", f: (n) => (n.cross.runners >= 3 ? cmp(n.cross.per_runner, n.overall.per_runner) : `<span class="muted small">${n.cross.runners ? "too few runners to tell" : "no runners yet"}</span>`) },
      ], bms.nicks, { noOwn: true }) + `<p class="help">"Against his usual" compares earnings per runner from this cross with all of the sire's (or the sons') runners. Three or more runners are needed before it says anything.</p>`;
    }
  }
  // ---- tendencies
  const groups = d.groups || [];
  const cols = groups.map((g) => g.m).concat([base]);
  const diff = (k, v, b, scale) => {
    if (!isNum(v) || !isNum(b)) return "";
    const dd = v - b;
    return Math.abs(dd) >= scale ? (dd > 0 ? "bl-up" : "bl-dn") : "";
  };
  // (invert: more of it is bad, like a negative trait, so it shows red)
  const row = (label, k, fmt, scale, needN, invert) => `<tr><td>${label}</td>${cols.map((m, i) => {
    const v = k(m), last = i === cols.length - 1, enough = !needN || (needN(m) || 0) >= 15;
    let c = !last && enough ? diff(label, v, k(base), scale) : "";
    if (invert && c) c = c === "bl-up" ? "bl-dn" : "bl-up";
    return `<td class="num ${c}">${isNum(v) ? fmt(v) : "—"}</td>`;
  }).join("")}</tr>`;
  const DN = { S: "Sprint", M: "Mile", I: "Intermediate", L: "Long", E: "Extended" };
  const sec = (t) => `<tr class="bl-sec"><td colspan="${cols.length + 1}">${t}</td></tr>`;
  // coat colours and traits worth a row: common in one of the groups (or overall), the ones that differ most first
  const tn = d.trait_names || {};
  // (only groups of 15 or more horses decide which rows are worth showing; then the commonest overall come first)
  const pickKeys = (field, minShare, limit) => {
    const big = groups.filter((g) => (g.m.n || 0) >= 15), keys = new Set();
    [base].concat(big.map((g) => g.m)).forEach((m) => Object.entries(m[field] || {}).forEach(([k, v]) => v >= minShare && keys.add(k)));
    const bs = (k) => (base[field] || {})[k] || 0;
    const spread = (k) => Math.max(0, ...big.map((g) => Math.abs(((g.m[field] || {})[k] || 0) - bs(k))));
    return [...keys].sort((a, b) => spread(b) - spread(a) || bs(b) - bs(a)).slice(0, limit).sort((a, b) => bs(b) - bs(a));
  };
  const colourKeys = pickKeys("colours", 0.05, 10), traitKeys = pickKeys("traits", 0.03, 12);
  const tend = groups.length ? `<div class="tbl-wrap"><table class="data nosort nocl bl-tend"><thead><tr><th></th>${groups.map((g) =>
      `<th class="num">${esc(g.label)}<div class="small muted" style="font-weight:400">${L.horse(g.who.id, g.who.name)}</div></th>`).join("")}<th class="num">All horses</th></tr></thead><tbody>
    ${row("Horses", (m) => m.n, fNum, Infinity)}
    ${row("Runners", (m) => m.runners, fNum, Infinity)}
    ${row("Winners (of runners)", (m) => m.win_pct, (v) => pctTxt(v), 0.1, (m) => m.runners)}
    ${row("Stakes winners (of runners)", (m) => m.stakes_pct, (v) => pctTxt(v, 1), 0.02, (m) => m.runners)}
    ${row("Earnings per runner", (m) => m.per_runner, fMoneyShort, Infinity)}
    ${sec("Distance preference")}
    ${["S", "M", "I", "L", "E"].map((k) => row(DN[k], (m) => (m.dist ? m.dist[k] : null), (v) => pctTxt(v), 0.12, (m) => m.dist_n)).join("")}
    ${colourKeys.length ? sec("Coat colour") + colourKeys.map((c) => row(esc(c), (m) => (m.colours || {})[c] || 0, (v) => pctTxt(v), 0.1, (m) => m.n)).join("") : ""}
    ${traitKeys.length ? sec("Traits") + traitKeys.map((t) => { const neg = ((tn[t] || {}).positive || 0) < 0;
      return row(`${esc((tn[t] || {}).name || "Trait " + t)}${neg ? ' <span class="muted small">(−)</span>' : ""}`, (m) => (m.traits || {})[t] || 0, (v) => pctTxt(v), 0.04, (m) => m.n, neg); }).join("") : ""}
    </tbody></table></div>` : '<div class="empty">Nothing to compare yet.</div>';
  const notes = groups.filter((g) => g.notes && g.notes.length).map((g) => `<li><b>${esc(g.label)}</b> (${esc(g.who.name)}): ${g.notes.map(esc).join("; ")}.</li>`).join("");
  const tendPanel = tend + (notes ? `<ul class="bl-notes">${notes}</ul>` : `<p class="help">Nothing stands out from all horses yet${groups.some((g) => (g.m.runners || 0) < 15) ? " (some groups are too small to tell)" : ""}.</p>`) +
    `<p class="help">Shares of each group. Green or red figures stand out from all horses. A group needs 15 or more horses (or runners) before it's compared. The female family used is the nearest mare whose family has 30 or more runners. Traits marked (−) are negative traits.</p>`;
  html += `<div class="grid cols-2" style="margin-top:12px">${panel(tipT(bms ? `Broodmare sire: ${esc(bms.horse.name)}` : "Broodmare sire", TIPS.bmspanel), bmsPanel, "The dam's sire")}
    ${panel(tipT("Tendencies", TIPS.tend), tendPanel, "What each side tends to produce, against all horses")}</div>`;
  // ---- female family
  if (fam && fam.line.length) {
    const famRec = (m) => `${fNum(m.n)} · ${fNum(m.runners)} ran · ${fNum(m.stakes_winners)} SW${m.g1_winners ? ` · ${fNum(m.g1_winners)} G1W` : ""}`;
    const line = table([
      { h: "", cls: "nowrap", f: (f) => `<b>${damWord(f.n)}</b>` },
      { h: "Mare", f: (f) => `${L.horse(f.id, f.name)}${f.sire ? ` <span class="muted small">by ${L.horse(f.sire_id, f.sire)}</span>` : ""}` },
      { h: "Born", cls: "num", f: (f) => yr(f.birth) },
      { h: "Own record", cls: "num", f: (f) => (f.starts ? `${f.wins}/${f.starts}${f.g1 ? ` · ${f.g1}× G1` : ""}` : "unraced") },
      { h: tipT("Her foals", "Her own foals: horses · how many raced · stakes winners (SW) · Group 1 winners (G1W)."), cls: "num", f: (f) => famRec(f.own) },
      { h: tipT("Her whole family", "Everything descended from this mare through her daughters (her foals, her daughters' foals, and so on): horses · how many raced · stakes winners · Group 1 winners."), cls: "num", f: (f) => famRec(f.family) },
      { h: "Family winners", cls: "num", f: (f) => (f.family.runners ? pctTxt(f.family.win_pct) : "—") },
      { h: "Family per runner", cls: "num", f: (f) => (f.family.runners ? fMoneyShort(f.family.per_runner) : "—") },
      { h: "Best of her family", f: (f) => (f.best ? `${L.horse(f.best.id, f.best.name)} <span class="muted small">${fMoneyShort(f.best.earnings)}${f.best.g1 ? ` · ${f.best.g1}× G1` : ""}</span>` : "—") },
    ], fam.line, { noOwn: true, rowClass: (f) => (fam.pick && f.id === fam.pick.id ? "bl-pick" : "") });
    const sw = fam.stakes.length ? `<h3 class="bl-sub">Stakes winners in the family of the ${damWord(fam.pick.n).toLowerCase()}, ${esc(fam.pick.name)}</h3>` + table([
      { h: "Horse", f: (r) => `${L.horse(r.id, r.name)} <a class="small" href="${pedHref(r.id)}">tree</a>` },
      { h: "Sex", f: (r) => sexMark(r.sex) }, { h: "Born", cls: "num", f: (r) => yr(r.birth) },
      { h: "Sire", f: (r) => L.horse(r.sire_id, r.sire) }, { h: "Dam", f: (r) => L.horse(r.dam_id, r.dam) },
      { h: "Record", cls: "num", f: (r) => (r.starts ? `${r.wins}/${r.starts}` : "unraced") }, { h: "G1", cls: "num", f: (r) => fNum(r.g1) },
      { h: "Earnings", cls: "num", f: (r) => fMoney(r.earnings) },
    ], fam.stakes, { noOwn: true }) : "";
    html += `<div style="margin-top:16px">${panel(tipT("Female family", TIPS.fam), line + `<p class="help">The ${sim ? "foal's" : "horse's"} dam, her dam and so on (the bottom line of the family tree). <b>Her whole family</b> is everything descended from that mare through her daughters: horses · runners · stakes winners (SW) · Group 1 winners. ${fam.line_total > fam.line.length ? `The line goes back ${fam.line_total} mares; the nearest ${fam.line.length} are shown. ` : ""}The highlighted mare's family is the one used for Tendencies.</p>` + sw,
      fam.taproot ? `Oldest recorded: ${L.horse(fam.taproot.id, fam.taproot.name)} (${yr(fam.taproot.birth)})` : "")}</div>`;
  }
  // ---- BMS through the pedigree, and how repeated ancestors come through
  const bl = d.bms_list || [];
  const bmsTbl = bl.length ? table([
    { h: tipT("Broodmare sire of", "The horse whose dam's father this is, with its place in the pedigree (S = sire, D = dam, read outwards)."), f: (r) => `<span class="bl-pos">${r.of_path}</span> ${who(r)}` },
    { h: "BMS", f: (r) => `<span class="bl-pos">${r.path}</span> ${L.horse(r.id, r.name)}${r.appears > 1 ? ` <span class="badge" title="Appears ${r.appears} times in the pedigree: ${r.places.join(", ")}">${r.appears}× in pedigree</span>` : ""}${r.bms_times > 1 ? ' <span class="badge good" title="Broodmare sire of more than one horse in this pedigree">repeats as BMS</span>' : ""}` },
    { h: "Gen", cls: "num", f: (r) => r.gen },
    { h: "His daughters' foals", cls: "num", f: (r) => (r.stats ? `${fNum(r.stats.runners)} ran · ${fNum(r.stats.winners)} won · ${fNum(r.stats.stakes_winners)} SW` : "—") },
    { h: "Per runner", cls: "num", f: (r) => (r.stats && r.stats.runners ? fMoneyShort(r.stats.earnings / r.stats.runners) : "—") },
  ], bl, { noOwn: true, rowClass: (r) => (r.appears > 1 || r.bms_times > 1 ? "bl-rep" : "") }) : '<div class="empty">No broodmare sires recorded.</div>';
  const reps = d.repeats || [];
  const viaTxt = (r) => r.via.map((v) => `${v.sim ? "the foal" : L.horse(v.id, v.name)}${sexMark(v.sex)}${v.times > 1 ? ` ×${v.times}` : ""}`).join(", ");
  const crosses = (r) => `${r.sire_side.length ? r.sire_side.join(",") : "–"} × ${r.dam_side.length ? r.dam_side.join(",") : "–"}`;
  const repTbl = reps.length ? table([
    { h: "Ancestor", f: (r) => `${L.horse(r.id, r.name)}${sexMark(r.sex)} <span class="muted small">${yr(r.birth)}</span>` },
    { h: tipT("Sire side × dam side", "The generations it appears in on each side (1 = parents, 2 = grandparents…). 3 × 4 means a great-grandparent on the sire's side and a great-great-grandparent on the dam's."), cls: "nowrap", f: (r) => `<span title="${esc(r.places.join(", "))}">${crosses(r)}</span>` },
    { h: tipT("Share", "How much of the pedigree this ancestor makes up: a parent is 50%, a grandparent 25%, and so on, added up for every appearance."), cls: "num", f: (r) => pctTxt(r.blood, r.blood >= 0.1 ? 1 : 2) },
    { h: tipT("Comes through", "The son (♂) or daughter (♀) of this ancestor that each appearance comes through."), f: viaTxt },
    { h: "", f: (r) => (r.note ? `<span class="small ${/mare/i.test(r.note) ? "bl-hl" : "muted"}">${esc(r.note)}</span>` : "") },
  ], reps, { noOwn: true }) : '<div class="empty">No ancestor appears twice in eight generations.</div>';
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel(tipT("Broodmare sires through the pedigree", TIPS.bmslist), bmsTbl + `<p class="help">The dam's sire of each horse in the first four generations. Positions read from the ${sim ? "foal" : "horse"} outwards (DS = dam's sire, SDS = sire's dam's sire). Highlighted rows repeat.</p>`, "To the 4th generation", "tall")}
    ${panel(tipT("How repeated ancestors come through", TIPS.reps), repTbl + `<p class="help">Eight generations. "Sire side × dam side" lists the generations it appears in on each side (1 = parents). Ancestors that only repeat because one of their offspring does are left out. A mare repeated through different offspring is a pattern breeders often look for.</p>`,
      d.repeats_total > reps.length ? `Top ${reps.length} of ${fNum(d.repeats_total)}` : "8 generations", "tall")}</div>`;
  return html;
}

// 8-16 generations: one row per generation listing every ancestor by position (D/S path)
const ANC_AUTO_GEN = 9;   // larger generations are built when you open them
let ANC_COLOURS = true;
try { ANC_COLOURS = localStorage.getItem("hrm.ancColours") !== "0"; } catch (e) { /* default on */ }
function ancestorGenerations() {
  const deep = PED.deep, nodes = deep.nodes, gens = [];
  let level = [[PED.horse.id, ""]];
  for (let g = 1; g <= deep.depth; g++) {
    const next = [];
    for (const [cid, path] of level) {
      const c = nodes[String(cid)];
      if (!c) continue;
      for (const [pid, l] of [[c.dam_id, "D"], [c.sire_id, "S"]]) if (pid && nodes[String(pid)]) next.push([pid, path + l]);
    }
    if (!next.length) break;
    gens.push(next);
    level = next;
  }
  return gens;
}
const PICK_COLOURS = ["#ffd54a", "#7fe0c4", "#ffa3c4", "#a9c8ff", "#ffbe7a", "#cdb4ff", "#b6e36b", "#ff8f8f"];
function pickColour(id) { return PED && PED.sel ? PED.sel.get(String(id)) : null; }
function ancItem(id, path) {
  const n = PED.deep.nodes[String(id)], t = PED.deep.times[String(id)], pc = pickColour(id);
  const tip = `${n.name} · born ${yr(n.birth)}${isNum(n.died) ? " · died " + yr(n.died) : ""} · ${n.starts ? `${n.wins}/${n.starts} wins` : "unraced"}${n.earnings ? " · " + fMoneyShort(n.earnings) : ""}${n.g1 ? ` · ${n.g1}× G1` : ""}${t > 1 ? ` · appears ${t} times` : ""}`;
  return `<span class="ai ${path.endsWith("D") ? "f" : "m"}${pc ? " hl" : ""}" data-id="${id}" ${pc ? `style="--hl:${pc}"` : ""} title="${esc(tip)}"><b>${path}:</b> ${isNum(n.died) && !/^†/.test(n.name) ? "† " : ""}<a href="${pedHref(id)}">${esc(n.name)}</a> ${yr(n.birth)}</span>`;
}
function genRowBody(g) {
  const list = PED.ancGens[g - 1];
  return PED.open.has(g) ? list.map(([id, p]) => ancItem(id, p)).join('<span class="sep">·</span> ')
    : `<span class="muted">${fNum(list.length)} ancestors hidden · </span><button class="linklike" data-gtg="${g}">expand</button>`;
}
function genHits(g) {
  if (!PED.sel || !PED.sel.size) return "";
  const n = PED.ancGens[g - 1].filter(([id]) => PED.sel.has(String(id))).length;
  return n ? `<div class="hits">${n} highlighted</div>` : "";
}
function drawGenRow(g) {
  const tg = $(`[data-gtg-btn="${g}"]`), body = $("#anc-gen-" + g), rc = $("#anc-rc-" + g);
  if (tg) tg.textContent = PED.open.has(g) ? "▾" : "▸";
  if (body) body.innerHTML = genRowBody(g);
  if (rc) rc.innerHTML = `${fNum(PED.ancGens[g - 1].length)} / ${fNum(2 ** g)}${genHits(g)}`;
}
function drawAncestorList() {
  const box = $("#anc-list");
  if (!box || !PED || !PED.deep) return;
  const gens = ancestorGenerations();
  PED.ancGens = gens;
  PED.open = PED.open || new Set(gens.map((_, i) => i + 1).filter((g) => g <= ANC_AUTO_GEN));
  PED.sel = PED.sel || new Map();
  const rows = gens.map((list, i) => {
    const g = i + 1;
    return `<tr><td class="g"><button class="gtg" data-gtg="${g}" data-gtg-btn="${g}" title="Hide or expand this generation">${PED.open.has(g) ? "▾" : "▸"}</button> ${g}</td>
      <td class="rc" id="anc-rc-${g}">${fNum(list.length)} / ${fNum(2 ** g)}${genHits(g)}</td><td class="al" id="anc-gen-${g}">${genRowBody(g)}</td></tr>`;
  }).join("");
  const short = gens.length < PED.deep.depth ? `<div class="help" style="margin-top:6px">The save only goes back ${gens.length} generations for this horse.</div>` : "";
  const total = gens.reduce((a, l) => a + l.length, 0);
  box.innerHTML = `<div class="anc-tools"><label><input type="checkbox" id="anc-col" ${ANC_COLOURS ? "checked" : ""}> Gender colours</label>
      <button class="btn" data-gtgall="1" title="${total > 5000 ? `Shows all ${fNum(total)} ancestors — can take a moment` : ""}">Expand all</button><button class="btn" data-gtgall="0">Hide all</button>
      <span class="grow"></span><span id="anc-legend" class="anc-legend"></span><button class="btn" id="anc-copy">Copy all</button><button class="btn" id="anc-copy-tsv">Copy for spreadsheet</button><span class="small muted" id="anc-copied"></span></div>
    <div class="tbl-wrap"><table class="anc-table ${ANC_COLOURS ? "colours" : ""} nosort"><thead><tr><th>Gen</th><th>Recorded</th><th>Ancestors</th></tr></thead><tbody>${rows}</tbody></table></div>${short}`;
  drawPickLegend();
}
function drawPickLegend() {
  const el = $("#anc-legend");
  if (!el || !PED.sel) return;
  el.innerHTML = [...PED.sel.entries()].map(([id, c]) => {
    const n = PED.deep.nodes[id]; const t = PED.deep.times[id] || 1;
    return `<span class="pk-chip" style="--hl:${c}">${esc(n ? n.name : id)} ×${t}</span>`;
  }).join("");
  const clr = $("#anc-clear"); if (clr) clr.hidden = !PED.sel.size;
}
function setPick(id, on) {
  id = String(id);
  if (on && !PED.sel.has(id)) {
    const used = new Set(PED.sel.values());
    PED.sel.set(id, PICK_COLOURS.find((c) => !used.has(c)) || PICK_COLOURS[PED.sel.size % PICK_COLOURS.length]);
  } else if (!on) PED.sel.delete(id);
  const c = PED.sel.get(id);
  $$(`.anc-table .ai[data-id="${id}"]`).forEach((el) => { el.classList.toggle("hl", !!c); if (c) el.style.setProperty("--hl", c); else el.style.removeProperty("--hl"); });
  $$(`.anc-pick[data-id="${id}"]`).forEach((cb) => { cb.checked = !!c; cb.parentNode.style.setProperty("--hl", c || "transparent"); });
  PED.ancGens.forEach((_, i) => { const rc = $("#anc-rc-" + (i + 1)); if (rc) rc.innerHTML = `${fNum(PED.ancGens[i].length)} / ${fNum(2 ** (i + 1))}${genHits(i + 1)}`; });
  drawPickLegend();
  const first = $(`.anc-table .ai[data-id="${id}"]`);
  if (on && first) first.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function copyText(txt, note) {
  const done = () => { const el = $("#anc-copied"); if (el) { el.textContent = note; setTimeout(() => (el.textContent = ""), 2500); } };
  const fallback = () => { const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done(); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, fallback); else fallback();
}
document.addEventListener("click", (e) => {
  const tg = e.target.closest("[data-gtg]");
  if (tg && PED && PED.ancGens) { const g = +tg.dataset.gtg; if (PED.open.has(g)) PED.open.delete(g); else PED.open.add(g); drawGenRow(g); return; }
  const ta = e.target.closest("[data-gtgall]");
  if (ta && PED && PED.ancGens) {
    PED.ancGens.forEach((_, i) => (ta.dataset.gtgall === "1" ? PED.open.add(i + 1) : PED.open.delete(i + 1)));
    PED.ancGens.forEach((_, i) => drawGenRow(i + 1));
    return;
  }
  if (e.target.id === "anc-clear" && PED && PED.sel) { [...PED.sel.keys()].forEach((id) => setPick(id, false)); return; }
  const t4 = e.target.closest("[data-tg4], [data-tg4all]");
  if (t4) {
    const tree = $("#tree4"); if (!tree) return;
    const hidden = new Set((tree.dataset.hide || "").split(",").filter(Boolean).map(Number));
    if (t4.dataset.tg4all !== undefined) { [1, 2, 3, 4].forEach((g) => (t4.dataset.tg4all === "1" ? hidden.delete(g) : hidden.add(g))); }
    else { const g = +t4.dataset.tg4; if (hidden.has(g)) hidden.delete(g); else hidden.add(g); }
    tree.dataset.hide = [...hidden].join(",");
    [1, 2, 3, 4].forEach((g) => tree.classList.toggle("hide-g" + g, hidden.has(g)));
    tree.style.gridTemplateColumns = [1, 2, 3, 4].map((g) => (hidden.has(g) ? "0px" : "minmax(0, 1fr)")).join(" ");
    tree.style.columnGap = hidden.size ? "6px" : "";
    const deepest = Math.max(0, ...[1, 2, 3, 4].filter((g) => !hidden.has(g)));
    tree.style.gridTemplateRows = `repeat(16, minmax(${{ 4: 34, 3: 18, 2: 10, 1: 6, 0: 0 }[deepest]}px, auto))`;
    tree.style.rowGap = deepest <= 2 ? "0px" : "";
    $$("[data-tg4]").forEach((b) => { const g = +b.dataset.tg4, on = !hidden.has(g); b.classList.toggle("off", !on); b.textContent = (on ? "▾ " : "▸ ") + b.textContent.slice(2); });
    let note = $("#tree4-note");
    if (hidden.size === 4) { if (!note) tree.insertAdjacentHTML("afterend", '<div id="tree4-note" class="empty">All generations hidden · click Expand all</div>'); }
    else if (note) note.remove();
    return;
  }
  if (e.target.id === "anc-copy" && PED && PED.ancGens) {
    const nm = (id) => { const n = PED.deep.nodes[String(id)]; return `${isNum(n.died) && !/^†/.test(n.name) ? "† " : ""}${n.name} ${yr(n.birth)}`; };
    copyText(`${PED.horse.name} — ${PED.deep.depth} generations\n` + PED.ancGens.map((l, i) => `Gen ${i + 1} (${l.length} / ${2 ** (i + 1)}): ` + l.map(([id, p]) => `${p}: ${nm(id)}`).join(" · ")).join("\n"),
      "Copied as text");
  }
  if (e.target.id === "anc-copy-tsv" && PED && PED.ancGens) {
    const lines = ["Gen\tPosition\tSex\tName\tBorn\tDied\tRecord\tEarnings\tHorse ID"];
    PED.ancGens.forEach((l, i) => l.forEach(([id, p]) => {
      const n = PED.deep.nodes[String(id)];
      lines.push([i + 1, p, p.endsWith("D") ? "Female" : "Male", n.name, yr(n.birth), isNum(n.died) ? yr(n.died) : "", n.starts ? `${n.wins}/${n.starts}` : "unraced", n.earnings || 0, id].join("\t"));
    }));
    copyText(lines.join("\n"), `Copied ${fNum(lines.length - 1)} rows — paste into a spreadsheet`);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.classList && e.target.classList.contains("anc-pick") && PED && PED.sel) { setPick(e.target.dataset.id, e.target.checked); return; }
  if (e.target.id !== "anc-col") return;
  ANC_COLOURS = e.target.checked;
  try { localStorage.setItem("hrm.ancColours", ANC_COLOURS ? "1" : "0"); } catch (err) { /* not remembered */ }
  const t = $(".anc-table"); if (t) t.classList.toggle("colours", ANC_COLOURS);
});

pedigreePage.after = (route) => {
  const id = route.parts[1], depth = pedGens(route.q || {});
  blWatch(`horse=${id}`);
  $$("[data-gens]", APP).forEach((b) => b.addEventListener("click", () => { APP.dataset.keep = "1"; go(PED_TAB ? ["horse", id, "pedigree"] : ["pedigree", id], { gens: b.dataset.gens }); }));
  fetch(`/api/coi/${id}?gens=${depth}`).then((r) => r.json()).then((j) => {
    const el = $("#coi-val");
    if (el && isNum(j.coi)) el.textContent = (100 * j.coi).toFixed(j.coi < 0.001 && j.coi > 0 ? 3 : 2) + "%";
  }).catch(() => { const el = $("#coi-val"); if (el) el.textContent = "—"; });
  if (!PED || !PED.deep) return;
  drawAncestorList();
  $$("[data-anc]", APP).forEach((b) => b.addEventListener("click", () => {
    $$("[data-anc]", APP).forEach((x) => x.classList.toggle("on", x === b));
    $("#anc-rep").hidden = b.dataset.anc !== "rep";
    $("#anc-all").hidden = b.dataset.anc !== "all";
  }));
};

// ------------------------------------------------------------------ v2: Horse table tab
// 16.21.4: a stable's horses as "Joined & left": when each came and went, how, and from or to where. One plain value per
// cell (no second lines, nothing cut short)
const MOVES_HOW = { bred: "Bred here", bought: "Bought", given: "Moved in" };
const MOVES_WENT = { sold: "Sold", given: "Moved", moved: "Moved", rehomed: "Rehomed", died: "Died" };
const MOVES_DASH = '<span class="muted">—</span>';
const MOVES_COLS = [
  { h: "Joined", cls: "num nowrap grp-start", f: (r) => { const w = r.with || {}; return isNum(w.joined) ? (w.approx ? `<span data-tip="No change of owner on record for this stable: this is its first race or year of costs with it">~${fDate(w.joined)}</span>` : fDate(w.joined)) : MOVES_DASH; } },
  { h: "How", cls: "nowrap", f: (r) => { const w = r.with || {}; return w.approx ? '<span class="muted">On record</span>' : esc(MOVES_HOW[w.how] || "—"); } },
  { h: "From", cls: "nowrap", f: (r) => { const w = r.with || {}; return w.from_id ? L.stable(w.from_id, w.from_name) : MOVES_DASH; } },
  { h: "Paid", cls: "num nowrap", f: (r) => { const w = r.with || {}; return w.price ? fMoneyShort(w.price) : MOVES_DASH; } },
  { h: "Left", cls: "num nowrap grp-start", f: (r) => { const w = r.with || {};
    if (!w.end) return '<span class="badge good">Still here</span>';
    const times = w.spells > 1 ? ` <span class="muted small" data-tip="It was with the stable ${w.spells} separate times: Joined is the first, Left the last">${w.spells}×</span>` : "";
    return isNum(w.left) ? `${w.approx && w.end !== "rehomed" ? "~" : ""}${fDate(w.left)}${times}` : MOVES_DASH; } },
  { h: "Went", cls: "nowrap", f: (r) => { const w = r.with || {}; return w.end ? esc(MOVES_WENT[w.end] || "Moved") : MOVES_DASH; } },
  { h: "To", cls: "nowrap", f: (r) => { const w = r.with || {};
    if (w.end === "rehomed") return w.rehomed_to ? esc(w.rehomed_to) : MOVES_DASH;
    return w.end && w.end !== "died" && w.to_id ? L.stable(w.to_id, w.to_name) : MOVES_DASH; } },
  { h: "Sold for", cls: "num nowrap", f: (r) => { const w = r.with || {}; return w.end === "sold" && w.sold_for ? fMoneyShort(w.sold_for) : MOVES_DASH; } },
];
async function horseTablePage(route) {
  const q = route.q, pid = q.sire || q.dam;
  const [pedRes, data] = await Promise.all([
    pid ? api("pedigree/" + pid).catch(() => null) : Promise.resolve(null),
    api("horse_table?" + new URLSearchParams(withSize(q))),
  ]);
  let chip = "";
  if (pid) {
    const nm = (pedRes && pedRes.horse && pedRes.horse.name) || ("#" + pid);
    chip = `<span class="chip">${q.sire ? "Sire" : "Dam"}: ${esc(nm)} <a href="${hashFor(["horse-table"], { ...q, sire: "", dam: "" })}" title="Remove">✕</a></span>`;
  }
  if (q.stable) chip += `<span class="chip">Stable #${esc(q.stable)} <a href="${hashFor(["horse-table"], { ...q, stable: "", ever: "" })}">✕</a></span>`;
  const ever = !!q.stable && q.ever === "1", moves = !!q.stable && q.view === "moves";
  const stableCol = { h: "Stable", sort: "stable", cls: "ell", f: (r) => (r.rehomed && !(r.stable_id > 0) ? `<span class="muted" data-tip="Rehomed ${fDate(r.rehomed)}${r.rehomed_to ? `: ${esc(r.rehomed_to)}` : ""}">Rehomed</span>` : L.stable(r.stable_id, r.stable)) };
  const baseCols = [
    { h: "Horse", sort: "name", f: (r) => `${horseThumb(r.id)}${L.horse(r.id, r.name)}${horseTagsHtml(r.id, true, r.auto)}` },
    { h: "Sex", sort: "gender", f: (r) => esc(r.gender) },
    { h: "Age", sort: "age", cls: "num", f: (r) => fNum(age(r.birth, r.died)) },
  ];
  return listPage({
    title: "Horse table", noun: "horses", endpoint: "horse_table", defaultSort: "earnings", data,
    // 16.9.6: these start hidden; tick them in Table ▾ → Columns to show them
    hideCols: ["Peak", "2nd", "3rd", "Last run", "Distance", "Condition", "Breeding ability", "Fans", "Fan level", "Sponsor", "Colour"],
    ascDefault: ["name", "gender", "stable", "sire", "dam", "earn_pct"], exportName: "horse_table", wide: true, rankCol: true,
    tableOpts: { tcls: "ranked ht-compact" },      // 16.13.3: tighter, so more of it fits
    intro: moves ? `${ever ? "Every horse this stable has ever had" : "The stable's horses now"}: when each joined and how (bred here, bought or moved in, and from where), and when it left, how and where to. The dates come from the game's record of every change of owner; ones marked ~ come from races or yearly costs, where no change of owner is on record.`
      : ever ? "Every horse this stable has ever had, including ones sold, moved, rehomed or that died: the Stable column shows where each is now. Switch to Joined & left to see when each came and went."
      : "Click any column heading to sort. Export CSV downloads every matching horse, not just this page.",
    filters: (q) => (q.stable ? viewSeg("ever", q, [["", "Horses now"], ["1", "All horses ever"]], "") + seg("view", q, [["", "Racing table"], ["moves", "Joined & left"]], "") : "") + searchBox(q, "Search horses") + searchBox(q, "Search stables", "stableq") + statusSeg("horse", q, ever ? "all" : "alive") +
      select("gender", q, [["", "Any sex"], ["Colt", "Colts"], ["Filly", "Fillies"], ["Stallion", "Stallions"], ["Mare", "Mares"], ["Gelding", "Geldings"]]) + roleFilters(q) +
      select("minstarts", q, [["", "Any starts"], ["1", "Raced"], ["5", "5+ starts"], ["10", "10+ starts"], ["20", "20+ starts"]]) +
      select("code", q, CODE_OPTS("Any code")) + select("stakes", q, [["", "Any class"], ["1", "Stakes winners only"]]) + select("tag", q, tagFilterOpts()) +
      rangeBox("Age", `<input type="number" min="0" data-q="agemin" value="${esc(q.agemin || "")}" placeholder="any" aria-label="Youngest age">`,
        `<input type="number" min="0" data-q="agemax" value="${esc(q.agemax || "")}" placeholder="any" aria-label="Oldest age">`) + chip,
    cols: moves ? baseCols.concat(MOVES_COLS) : baseCols.concat([stableCol,
      { h: "Sire", sort: "sire", cls: "ell", f: (r) => L.horse(r.sire_id, r.sire) },
      { h: "Dam", sort: "dam", cls: "ell", f: (r) => L.horse(r.dam_id, r.dam) },
      { h: "Rating", sort: "rating", cls: "num grp-start", f: (r) => fNum(r.rating) },
      { h: "Peak", sort: "peak", cls: "num", f: (r) => fNum(r.peak) },
      { h: '<span data-tip="The kinds of race it has run: flat, harness, steeplechase">Code</span>', cls: "grp-start", f: (r) => horseCodes(r.codes) },
      { h: "Starts", sort: "starts", cls: "num", f: (r) => fNum(r.starts) },
      { h: "Wins", sort: "wins", cls: "num", f: (r) => fNum(r.wins) },
      { h: "2nd", sort: "seconds", cls: "num", f: (r) => fNum(r.seconds) },
      { h: "3rd", sort: "thirds", cls: "num", f: (r) => fNum(r.thirds) },
      { h: "Win %", sort: "winpct", cls: "num", f: (r) => pct(r.wins, r.starts) },
      { h: "G1", sort: "g1", cls: "num grp-start", f: (r) => fNum(r.g1) },
      { h: "G2", sort: "g2", cls: "num", f: (r) => fNum(r.g2) },
      { h: "G3", sort: "g3", cls: "num", f: (r) => fNum(r.g3) },
      { h: "Listed", sort: "listed", cls: "num", f: (r) => fNum(r.listed) },
      { h: "Earnings", sort: "earnings", cls: "num grp-start", f: (r) => fMoney(r.earnings) },
      { h: "Value", sort: "value", cls: "num", f: (r) => fMoneyShort(r.value) },
      { h: "Form", f: (r) => esc(r.form || "") },
      { h: "Last run", sort: "last_run", cls: "num", f: (r) => fDate(r.last_run) },
      { h: "Distance", cls: "grp-start", f: (r) => esc({ S: "Sprint", M: "Mile", I: "Intermediate", L: "Long", E: "Extended" }[r.distance_pref] || r.distance_pref || "—") },
      { h: "Condition", sort: "condition", cls: "num", f: (r) => (isNum(r.condition) ? fNum(r.condition) + "%" : "—") },
      { h: "Breeding ability", sort: "breeding", cls: "num", f: (r) => fNum(r.breeding, 1) },
      { h: "Fans", sort: "fans", cls: "num grp-start", f: (r) => fShortN(r.fans) },
      { h: `<span data-tip="Best world fan ranking it has reached: Fan website (top 100), Supporters' club (top 50), Fan club trips (top 20), Superfans (top 10), No. 1">Fan level</span>`, f: (r) => { const st = fanStep(r.fan_band); if (!st) return '<span class="muted">—</span>'; const a = r.auto || {}, was = fanWas(st[0], a.rank, r.died); return esc(st[1]) + (was ? ` <span class="muted small" data-tip="It reached the top ${st[0]} but isn't there any more">(${was})</span>` : ""); } },
      { h: "Sponsor", sort: "sponsor_pay", f: (r) => (r.sponsor ? `${esc(r.sponsor)} <span class="muted small">${fMoneyShort(r.sponsor_pay)}/mo</span>` : '<span class="muted">—</span>') },
      { h: `<span data-tip="Where its career earnings rank among all horses, as the game works it out">Earn rank</span>`, sort: "earn_pct", cls: "num", f: (r) => (isNum(r.earn_pct) ? pctTop(r.earn_pct) : '<span class="muted">—</span>') },
      { h: `<span data-tip="How its family's earnings compare with other horses'">Pedigree</span>`, sort: "ped_pct", cls: "num", f: (r) => (isNum(r.ped_pct) ? pctBetter(r.ped_pct) : '<span class="muted">—</span>') },
      { h: "Colour", f: (r) => esc(r.color || "") },
    ]),
  }, route);
}

// ------------------------------------------------------------------ v2: Stable table tab
// ------------------------------------------------------------------ stable rankings: league tables like the game's own
// a country's flag from its two-letter code (drawn with the bundled flag font, since Windows has no flag emoji)
const flagOf = (iso2) => (/^[A-Za-z]{2}$/.test(iso2 || "") ? String.fromCodePoint(...[...iso2.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "");
const SR_MONEY = (k) => (r) => fMoney(r[k]);
const SR_N = (k) => (r) => fNum(r[k]);
const SR_TABS = [
  { k: "earnings", t: "Cash earnings", intro: (y) => `Prize money won by each stable's horses ${y ? "in " + y : "over all time"}, with their record.`, cols: [
    { h: "Prize money", sort: "prize", f: SR_MONEY("prize") }, { h: "Races", sort: "starts", f: SR_N("starts") }, { h: "Wins", sort: "wins", f: SR_N("wins") },
    { h: "Win %", sort: "winpct", f: (r) => (isNum(r.winpct) ? fNum(r.winpct, 0) + "%" : "—") }, { h: "Places", sort: "places", f: SR_N("places"), tip: "Finished 1st, 2nd or 3rd" },
    { h: "Group wins", sort: "group", f: (r) => (r.group ? `${fNum(r.group)} <span class="muted small">${[["G1", r.g1], ["G2", r.g2], ["G3", r.g3]].filter((x) => x[1]).map(([g, n]) => `${n}×${g}`).join(" ")}</span>` : "0") },
    { h: "Listed wins", sort: "listed", f: SR_N("listed") }] },
  { k: "times", t: "Times", intro: (y) => `Course records: the fastest winning time at each course, track and distance. <b>Held now</b> counts records nobody has beaten since; <b>Set</b> counts every record run ${y ? "in " + y : "over all time"}, including ones since broken.`, cols: [
    { h: "Records held", sort: "held", f: SR_N("held") }, { h: "Courses", sort: "courses", f: SR_N("courses"), tip: "Different racecourses where they hold a record" },
    { h: "Records set", sort: "set_count", f: SR_N("set_count") }, { h: "Latest record", sort: "last_set", f: (r) => (r.last_set ? fDate(r.last_set) : "—"), date: true }] },
  { k: "staff", t: "Staff", intro: () => "Everyone working for each stable now, by job, and what they're paid a year.", cols: [
    { h: "Staff", sort: "staff", f: SR_N("staff") }, { h: "Jockeys", sort: "jockeys", f: SR_N("jockeys") }, { h: "Trainers", sort: "trainers", f: SR_N("trainers"), tip: "Trainers and head trainers" },
    { h: "Managers", sort: "managers", f: SR_N("managers"), tip: "Managers and assistant managers" }, { h: "Stablehands", sort: "stablehands", f: SR_N("stablehands") },
    { h: "Scouts", sort: "scouts", f: SR_N("scouts") }, { h: "Wages a year", sort: "wages", f: SR_MONEY("wages") }] },
  { k: "prestige", t: "Prestige", intro: () => "Prestige now, and how each stable has moved up or down the prestige table since the year began.", cols: [
    { h: "Prestige", sort: "prestige", f: (r) => fNum(r.prestige, 0) },
    { h: "Since Jan 1", sort: "move", f: (r) => (!isNum(r.move) ? "—" : r.move > 0 ? `<span class="up">▲ ${fNum(r.move)}</span>` : r.move < 0 ? `<span class="down">▼ ${fNum(-r.move)}</span>` : `<span class="muted">–</span>`), tip: "Places gained or lost in the prestige table since the start of the year" },
    { h: "Rank on Jan 1", sort: "start_rank", f: SR_N("start_rank"), asc: true }, { h: "Gained this year", sort: "this_year", f: (r) => fNum(r.this_year, 0) },
    { h: "Fame", sort: "fame", f: (r) => fNum(r.fame, 0) }, { h: "Experience", sort: "experience", f: (r) => fNum(r.experience, 0) },
    { h: "Legacy", sort: "legacy", f: (r) => fNum(r.legacy, 0) }, { h: "Level", sort: "level", f: SR_N("level") }] },
  { k: "horses", t: "Horses", intro: () => "Horses each stable has now, by age at today's game date.", cols: [
    { h: "Horses", sort: "horses", f: SR_N("horses") }, { h: "Foals", sort: "foals", f: SR_N("foals"), tip: "Under a year old" }, { h: "Yearlings", sort: "yearlings", f: SR_N("yearlings") },
    { h: "2yo", sort: "two_yo", f: SR_N("two_yo") }, { h: "3yo+", sort: "older", f: SR_N("older") }, { h: "Mares in foal", sort: "in_foal", f: SR_N("in_foal") },
    { h: "At stud", sort: "at_stud", f: SR_N("at_stud") }, { h: "Avg rating", sort: "avg_rating", f: (r) => fNum(r.avg_rating, 0) },
    { h: "Top rating", sort: "top_rating", f: (r) => fNum(r.top_rating, 0) }, { h: "Horses' value", sort: "horses_value", f: SR_MONEY("horses_value") }] },
  { k: "traders", t: "Traders", intro: (y) => `Horses bought and sold ${y ? "in " + y : "over all time"}, at auction and privately, ranked by profit (sales less purchases).`, cols: [
    { h: "Profit", sort: "profit", f: (r) => `<span class="${(r.profit || 0) < 0 ? "down" : ""}">${fMoney(r.profit)}</span>` }, { h: "Sold", sort: "sold", f: SR_N("sold") },
    { h: "Sales", sort: "sales", f: SR_MONEY("sales") }, { h: "Bought", sort: "bought", f: SR_N("bought") }, { h: "Spent", sort: "spent", f: SR_MONEY("spent") }] },
  { k: "breeders", t: "Breeders", intro: () => "Every foal each stable has bred, and how they've done on the track (whoever owns them now).", cols: [
    { h: "Their earnings", sort: "earnings", f: SR_MONEY("earnings"), tip: "Career prize money of every horse the stable bred" }, { h: "Foals bred", sort: "foals", f: SR_N("foals") },
    { h: "Runners", sort: "runners", f: SR_N("runners") }, { h: "Winners", sort: "winners", f: SR_N("winners") },
    { h: "Stakes winners", sort: "stakes_winners", f: SR_N("stakes_winners") }, { h: "G1 winners", sort: "g1_winners", f: SR_N("g1_winners") }] },
  { k: "value", t: "Value", intro: () => "What each stable is worth: its market value (or what it owns less what it owes, if it has none), with horses, property (racecourses and auction houses), cash and loans from its latest monthly figures.", cols: [
    { h: "Value", sort: "value", f: (r) => `<span class="sr-val">${fMoney(r.value)}</span>` }, { h: "Horses", sort: "horses", f: SR_MONEY("horses") },
    { h: "Property", sort: "property", f: SR_MONEY("property") }, { h: "Cash", sort: "cash", f: (r) => `<span class="${(r.cash || 0) < 0 ? "down" : "sr-val"}">${fMoney(r.cash)}</span>` },
    { h: "Loans", sort: "loans", f: SR_MONEY("loans") }, { h: "Net worth", sort: "net_worth", f: SR_MONEY("net_worth"), tip: "What it owns less what it owes" }] },
];
const SR_YEAR_TABS = ["earnings", "times", "traders"];
async function stableRankingsPage(route) {
  const q = route.q, tab = SR_TABS.find((t) => t.k === q.tab) || SR_TABS[SR_TABS.length - 1];
  const d = await api("stable_rankings?" + new URLSearchParams(withSize({ ...q, tab: tab.k })));
  const blank = new Set(d.blank || []);
  const mine = new Set(((STATUS && STATUS.my_stables) || []).map((x) => x.id));
  const tabs = `<div class="sr-tabs" role="tablist">${SR_TABS.map((t) => `<a role="tab" class="${t.k === tab.k ? "on" : ""}" href="${hashFor(["stable-rankings"], { tab: t.k, q: q.q, mine: q.mine })}">${t.t}</a>`).join("")}</div>`;
  const years = SR_YEAR_TABS.includes(tab.k) ? select("year", { year: q.year !== undefined ? q.year : String(d.year || "all") }, yearOptions(d.years, "all"), "Which year") : "";
  const cols = [
    { h: "#", sort: "rank", cls: "num sr-rank", f: (r) => fNum(r.rank) },
    { h: "Stable", sort: "name", cls: "nowrap", f: (r) => `${L.stable(r.id, r.name)}${mine.has(r.id) ? ' <span class="badge good">You</span>' : ""}` },
    { h: "Owner", sort: "owner", f: (r) => (r.owner_id ? L.person(r.owner_id, r.owner) : "—") },
    ...tab.cols.filter((c) => !blank.has(c.sort)).map((c) => ({ h: c.tip ? `<span data-tip="${esc(c.tip)}">${c.h}</span>` : c.h, sort: c.sort, cls: c.date ? "nowrap" : "num", f: c.f })),
    { h: "Country", sort: "country", f: (r) => (r.country ? `<span class="flag" title="${esc(r.country)}">${flagOf(r.iso2)}</span> ${esc(r.country)}` : "—") },
  ];
  const yr = SR_YEAR_TABS.includes(tab.k) ? d.year : null;
  return `<div class="page-head"><div><h1>Stable rankings</h1><div class="sub">${esc(tab.t)} · ${fNum(d.total)} stables${yr ? " · " + yr : SR_YEAR_TABS.includes(tab.k) ? " · all time" : ""}</div></div></div>
    <section class="panel">${tabs}<div class="filters">${searchBox(q, "Search stables or owners")}${seg("mine", q, [["1", "Your stables"], ["", "All stables"]], "")}${years}</div>
    <div class="note-line">${tab.intro(yr)} Click a heading to sort; the rank stays by ${esc(tab.cols[0].h.toLowerCase())}.</div>
    ${table(cols, d.rows, { sort: q.sort || "rank", dir: q.dir || (["rank", "name", "owner", "country", "start_rank"].includes(q.sort || "rank") ? "asc" : "desc"),
      ascCols: ["rank", "name", "owner", "country", "start_rank"], rowClass: (r) => (mine.has(r.id) ? "me" : ""), empty: q.mine ? "None of your stables are open." : "No stables match.", tcls: "sr-table" })}
    ${pager(d)}</section>`;
}

async function stableTablePage(route) {
  let countries = [];
  return listPage({
    title: "Stable table", noun: "stables", endpoint: "stable_table", defaultSort: "prestige", ascDefault: ["name", "owner", "country"],
    exportName: "stable_table", wide: true, rankCol: true,
    intro: "Race figures cover every result recorded under each stable. Cash and net worth are from each stable's latest monthly report.",
    filters: (q, data) => searchBox(q, "Search stables") + statusSeg("stable", q, "active") +
      select("country", q, [["", "Any country"]].concat((data.countries || countries).map((c) => [c, c]))) +
      select("minhorses", q, [["", "Any size"], ["1", "1+ horses"], ["5", "5+ horses"], ["10", "10+ horses"], ["25", "25+ horses"], ["50", "50+ horses"]]),
    cols: [
      { h: "Stable", sort: "name", cls: "nowrap", f: (r) => `${L.stable(r.id, r.name)}${r.liquidated ? ' <span class="badge dead">Closed</span>' : ""}${r.id === (STATUS.player_stable || {}).id ? ' <span class="badge good">Yours</span>' : ""}` },
      { h: "Owner", sort: "owner", f: (r) => L.person(r.owner_id, r.owner) },
      { h: "Country", sort: "country", f: (r) => esc(r.country || "—") },
      { h: "Horses", sort: "horses", cls: "num grp-start", f: (r) => `<a href="#/horse-table?stable=${r.id}">${fNum(r.horses)}</a>` },
      { h: "Avg rating", sort: "avg_rating", cls: "num", f: (r) => fNum(r.avg_rating, 1) },
      { h: "Top rating", sort: "top_rating", cls: "num", f: (r) => fNum(r.top_rating) },
      { h: "Best horse", f: (r) => L.horse(r.top_horse_id, r.top_horse) },
      { h: "Horses' value", sort: "horses_value", cls: "num", f: (r) => fMoneyShort(r.horses_value) },
      { h: "Starts", sort: "starts", cls: "num grp-start", f: (r) => fNum(r.starts) },
      { h: "Wins", sort: "wins", cls: "num", f: (r) => fNum(r.wins) },
      { h: "2nds", sort: "seconds", cls: "num", f: (r) => fNum(r.seconds) },
      { h: "3rds", sort: "thirds", cls: "num", f: (r) => fNum(r.thirds) },
      { h: "Win %", sort: "winpct", cls: "num", f: (r) => pct(r.wins, r.starts) },
      { h: "G1", sort: "g1", cls: "num", f: (r) => fNum(r.g1) },
      { h: "G2", sort: "g2", cls: "num", f: (r) => fNum(r.g2) },
      { h: "G3", sort: "g3", cls: "num", f: (r) => fNum(r.g3) },
      { h: "Listed", sort: "listed", cls: "num", f: (r) => fNum(r.listed) },
      { h: "Stakes won", sort: "prize", cls: "num", f: (r) => fMoneyShort(r.prize) },
      { h: "Last runner", sort: "last_run", cls: "num", f: (r) => fDate(r.last_run) },
      { h: "Cash", sort: "cash", cls: "num grp-start", f: (r) => fMoneyShort(r.cash) },
      { h: "Net worth", sort: "net_worth", cls: "num", f: (r) => fMoneyShort(r.net_worth) },
      { h: "Share price", sort: "share_price", cls: "num", f: (r) => (isNum(r.share_price) ? fMoneyDp(r.share_price, 2) : "—") },
      { h: "Staff", sort: "staff", cls: "num grp-start", f: (r) => fNum(r.staff) },
      { h: "Courses", sort: "courses", cls: "num", f: (r) => fNum(r.courses) },
      { h: "Prestige", sort: "prestige", cls: "num", f: (r) => fNum(r.prestige, 1) },
      { h: "Level", sort: "level", cls: "num", f: (r) => fNum(r.level) },
      { h: "Founded", sort: "founded", cls: "num", f: (r) => yr(r.founded) },
    ],
  }, route);
}

// ------------------------------------------------------------------ 16.7.15: Auctions
const AUCTION_LINK = (id, name) => (id ? `<a href="#/auction/${id}">${esc(name || "Sale")}</a>` : esc(name || "—"));
const HOUSE_LINK = (id, name) => (id ? `<a href="#/auction-house/${id}">${esc(name || "Auction house")}</a>` : esc(name || "—"));
// commission: a fraction (0.045) or a percentage (4.5)
const fCommission = (v) => (isNum(v) && v > 0 ? `${fNum(v < 1 ? v * 100 : v, 1)}%` : "—");
// a sale's commission: set when it's held; before then, the auction house's usual rate
const saleCommission = (a) => (isNum(a.commission) && a.commission > 0 ? fCommission(a.commission) : isNum(a.house_commission) && a.house_commission > 0 ? `${fCommission(a.house_commission)}<span class="muted small"> usual</span>` : "—");
// who a sale is for: horse type, sex, breed, and the ages its birth dates allow on sale day
function saleRules(a) {
  const yrs = (t) => (isNum(t) && isNum(a.date) ? Math.floor((a.date - t) / (365.2425 * 86400)) : null);
  const oldest = yrs(a.born_from), youngest = yrs(a.born_to);
  const age = isNum(youngest) && isNum(oldest) ? (youngest === oldest ? `${youngest}yo` : `${youngest}–${oldest}yo`) : isNum(youngest) ? `${youngest}yo+` : isNum(oldest) ? `up to ${oldest}yo` : "";
  return [a.sex === "Female" ? "Fillies & mares" : a.sex === "Male" ? "Colts & stallions" : "", a.breed || "", age].filter(Boolean).join(" · ") || "Open to all";
}
const ageAt = (birth, when) => (isNum(birth) && isNum(when) ? `${Math.floor((when - birth) / (365.2425 * 86400))}yo` : "—");
async function auctionsPage(route) {
  const when = route.q.when || "upcoming", past = when !== "upcoming";
  return listPage({
    title: when === "past" ? "Past sales" : when === "all" ? "All sales" : "Upcoming sales", noun: "sales", endpoint: "auctions", defaultSort: "date", ascDefault: when === "upcoming" ? ["date", "name", "house", "type"] : ["name", "house", "type"],
    intro: when === "upcoming" ? "Sales still to come, soonest first. Click a sale for the horses entered, with their starting, reserve and buyout prices."
      : "Sales already held: click one for every horse, what it sold for, and who sold and bought it.",
    filters: (q, data) => viewSeg("when", q, [["upcoming", "Upcoming"], ["past", "Past"], ["all", "All"]], "upcoming") + searchBox(q, "Search sales or houses") +
      select("type", q, [["", "Any type"]].concat(((data && data.types) || []).map((t) => [t, t]))),
    cols: [
      { h: "Date", sort: "date", cls: "nowrap", f: (r) => fDate(r.date) },
      { h: "Sale", sort: "name", f: (r) => AUCTION_LINK(r.id, r.name) },
      { h: "Auction house", sort: "house", f: (r) => `${HOUSE_LINK(r.house_id, r.house)}${r.city ? `<div class="muted small">${esc(r.city)}, ${esc(r.country || "")}</div>` : ""}` },
      { h: "Type", sort: "type", f: (r) => esc(r.type || "—") },
      { h: "For", f: (r) => `<span class="small">${esc(saleRules(r))}</span>` },
      { h: "Horses", cls: "num", f: (r) => fNum(r.entries || 0) },
    ].concat(past ? [
      { h: "Sold", cls: "num", f: (r) => fNum(r.sold || 0) },
      { h: "Sales", cls: "num", f: (r) => (r.total ? fMoneyShort(r.total) : "—") },
      { h: "Top price", cls: "num", f: (r) => (r.top ? fMoneyShort(r.top) : "—") },
    ] : []).concat([
      { h: "Entry fee", sort: "entry", cls: "num", f: (r) => fMoney(r.entry) },
      { h: "Commission", sort: "commission", cls: "num", f: saleCommission },
    ]),
  }, route);
}
async function auctionPage(id) {
  const d = await api("auction/" + id);
  if (!d) return `<div class="err-box">That sale isn't in this database.</div>`;
  const a = d.auction, res = d.results || [], ent = d.entries || [], held = res.length > 0, sold = res.filter((r) => r.sold);
  const total = sold.reduce((x, r) => x + (r.price || 0), 0), cut = res.reduce((x, r) => x + (r.cut || 0), 0);
  let html = `<div class="page-head"><div><div class="crumb"><a href="#/auctions">Auctions</a></div><h1>${esc(a.name)}</h1>
    <div class="sub">${fDate(a.date)} · ${HOUSE_LINK(a.house_id, a.house)}${a.city ? ` · ${esc(a.city)}, ${esc(a.country || "")}` : ""}${a.owner_id ? ` · run by ${L.stable(a.owner_id, a.owner)}` : ""}</div></div></div>`;
  html += tiles([
    ["Type", esc(a.type || "—"), esc(saleRules(a))],
    held ? ["Sold", `${fNum(sold.length)} of ${fNum(res.length)}`, sold.length < res.length ? `${fNum(res.length - sold.length)} not sold` : "Every horse sold"] : ["Horses entered", fNum(ent.length), "So far"],
    held ? ["Sales", fMoneyShort(total), sold.length ? `average ${fMoneyShort(total / sold.length)}` : ""] : ["Total reserve", fMoneyShort(ent.reduce((x, r) => x + (r.reserve || 0), 0)), "Lowest prices the sellers will take"],
    held ? ["Top price", fMoneyShort(Math.max(0, ...sold.map((r) => r.price || 0))), sold[0] ? esc(sold[0].horse || "") : ""] : ["Highest starting price", fMoneyShort(Math.max(0, ...ent.map((r) => r.start || 0))), ent[0] ? esc(ent[0].horse || "") : ""],
    ["Entry fee", fMoney(a.entry), "Per horse"],
    held ? ["Auction house's cut", fMoneyShort(cut), fCommission(a.commission) + " commission"] : ["Commission", fCommission(a.commission > 0 ? a.commission : a.house_commission), a.commission > 0 ? "Of each sale" : "The house's usual rate, set on sale day"],
  ]);
  const horseCols = (when) => [
    { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) },
    { h: "Sex", f: (r) => esc(r.gender || "—") },
    { h: "Age", cls: "num", f: (r) => ageAt(r.birth, when) },
    { h: "Sire", f: (r) => L.horse(r.sire_id, r.sire) }, { h: "Dam", f: (r) => L.horse(r.dam_id, r.dam) },
    { h: "Rating", cls: "num", f: (r) => fNum(r.rating) },
    { h: "Earnings", cls: "num", f: (r) => fMoneyShort(r.earnings) },
  ];
  if (held) html += `<div style="margin-top:16px">${panel("Results", table(horseCols(a.date).concat([
    { h: "Price", cls: "num", f: (r) => `<b>${fMoney(r.price)}</b>` },
    { h: "Result", f: (r) => (r.sold ? (r.buyout && r.price >= r.buyout ? "Sold at buyout" : "Sold") : '<span class="muted">Not sold</span>') },
    { h: "Seller", f: (r) => L.stable(r.from_id, r.seller) },
    { h: "Buyer", f: (r) => (r.sold ? L.stable(r.to_id, r.buyer) : "—") },
    { h: "House's cut", cls: "num", f: (r) => fMoney(r.cut) },
  ]), res, { rowClass: (r) => (r.sold ? "" : "muted-row") }), "Highest price first")}</div>`;
  if (ent.length) html += `<div style="margin-top:16px">${panel(held ? "Entries" : "Horses entered", table(horseCols(a.date).concat([
    { h: "Value", cls: "num", f: (r) => fMoneyShort(r.value) },
    { h: "Stable now", cls: "ell", f: (r) => L.stable(r.stable_id, r.stable) },
    { h: "Starting price", cls: "num", f: (r) => fMoney(r.start) },
    { h: "Reserve", cls: "num", f: (r) => (r.reserve ? fMoney(r.reserve) : "—") },
    { h: "Buyout", cls: "num", f: (r) => (r.buyout ? fMoney(r.buyout) : "—") },
    { h: "Auto-bid", f: (r) => (r.autobid ? `${L.stable(r.autobid_stable_id, r.autobid_stable)} <span class="muted small">up to ${fMoneyShort(r.autobid_max)}</span>` : "—") },
  ]), ent), "Starting price: where bidding opens · reserve: the lowest the seller will take · buyout: buys it outright")}</div>`;
  if (!held && !ent.length) html += `<div style="margin-top:16px">${panel("Horses entered", '<div class="empty">No horses entered yet.</div>')}</div>`;
  return html;
}
// an auction house's heading and its tabs (Overview · Financials, 16.7.15)
function auctionHouseHead(d, on) {
  const h = d.house, id = h.auction_house_id;
  return `<div class="page-head"><div><div class="crumb"><a href="#/auction-houses">Auction houses</a></div><h1>${esc(h.auction_house_name)}${h.auction_house_for_sale ? ' <span class="badge warn">For sale</span>' : ""}</h1>
    <div class="sub">${d.city ? `${esc(d.city)}, ${esc(d.country || "")} · ` : ""}owned by ${L.stable(h.auction_house_owner_id, h.owner)}${isNum(h.auction_house_founding_date) ? ` · founded ${new Date(h.auction_house_founding_date * 1000).getUTCFullYear()}` : ""}</div></div>
    <a class="btn" href="#/auctions?when=all&q=${encodeURIComponent(h.auction_house_name)}">All its sales</a></div>
    <div class="subtabs"><a href="#/auction-house/${id}" class="${on === "overview" ? "on" : ""}">Overview</a><a href="#/auction-house/${id}/finances" class="${on === "finances" ? "on" : ""}">Financials</a></div>`;
}
// an auction house's Financials tab (16.7.15): the payment log, like a racecourse's
const AH_INCOME_COLOR = { "Sponsorship": "var(--viz-1)", "Commission on sales": "var(--viz-2)", "Entry fees": "var(--viz-3)", "Sponsor event bonuses": "var(--viz-4)" };
async function auctionHouseFinancePage(id) {
  const [d, f] = await Promise.all([api("auction_house/" + id), api("auction_house_finances/" + id)]);
  if (!d) return `<div class="err-box">That auction house isn't in this database.</div>`;
  const l = f.last12, p = f.prev12 || {}, cmp = p.complete;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const margin = (r) => (r.income ? r.profit / r.income : null), pctTxt = (x) => (isNum(x) ? `${Math.round(x * 100)}%` : "—");
  const sales = {};
  (d.years || []).forEach((y) => { sales[y.year] = y; });
  const salesNow = (d.past || []).filter((x) => x.date >= (GD() - 365 * 86400));
  let html = auctionHouseHead(d, "finances");
  html += tiles([
    ["Income", fMoneyShort(l.income), cmp ? deltaHtml(l.income, p.income) : "last 12 months"],
    ["Expenses", fMoneyShort(l.expenses), cmp ? deltaHtml(l.expenses, p.expenses, { lowerIsBetter: true }) : "running costs, tax and setting up sales"],
    ["Profit", `<span class="${l.profit >= 0 ? "up" : "dn"}">${fMoneyShort(l.profit)}</span>`, `${pctTxt(margin(l))} of income kept${cmp && p.profit ? " · " + deltaHtml(l.profit, p.profit) : ""}`],
    ["Commission on sales", fMoneyShort((l.income_cats || {})["Commission on sales"] || 0), `${fNum(salesNow.reduce((a, x) => a + (x.sold || 0), 0))} horses sold in ${fNum(salesNow.length)} sales`],
    ["Paid to its owner", fMoneyShort(l.dividends), l.capital ? `${fMoneyShort(l.capital)} put in by the owner` : "Dividends · last 12 months"],
    isNum(d.cash) ? ["Cash", fMoneyShort(d.cash), "Now"] : null,
  ]);
  if (!cmp && (p.income || p.expenses)) html += `<div class="stat-note" style="margin:-6px 0 12px">No comparison with the 12 months before: the game only keeps a yearly total for some of them.</div>`;
  const incRows = Object.entries(l.income_cats || {}).map(([k, v]) => ({ name: k, value: v, share: l.income ? v / l.income : null, color: AH_INCOME_COLOR[k] || "var(--viz-other)" }));
  const expRows = Object.entries(l.expense_cats || {}).map(([k, v]) => ({ name: k, value: v, share: l.expenses ? v / l.expenses : null, color: "var(--viz-2)" }));
  const split = splitBar(Object.keys(AH_INCOME_COLOR).concat(["Other"]).map((n) => ({ name: n, value: n === "Other" ? incRows.filter((r) => !AH_INCOME_COLOR[r.name]).reduce((a, r) => a + r.value, 0) : (l.income_cats || {})[n] || 0, color: AH_INCOME_COLOR[n] || "var(--viz-other)" })));
  html += `<div class="grid cols-2">${panel("Where the money comes from", split + meterList(incRows, { empty: "No income in the last 12 months." }), "Last 12 months")}
    ${panel("Where it goes", meterList(expRows, { empty: "No expenses in the last 12 months." }) + (l.dividends || l.capital ? `<div class="stat-note" style="margin-top:10px">Also ${l.dividends ? `${fMoney(l.dividends)} paid to its owner as dividends` : ""}${l.dividends && l.capital ? ", and " : ""}${l.capital ? `${fMoney(l.capital)} put in by its owner` : ""} (not counted as income or expenses).</div>` : ""), "Last 12 months")}</div>`;
  const ms = f.months12 || [];
  const short = ms.map((m) => `${MON[m.month - 1]} ${String(m.year).slice(2)}`), long = ms.map((m) => `${MONTHS_LONG[m.month - 1]} ${m.year}`);
  const ie = (rows) => [{ name: "Income", color: "var(--viz-1)", values: rows.map((r) => r.income) }, { name: "Expenses", color: "var(--viz-2)", values: rows.map((r) => r.expenses) }];
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel("Income and expenses, month by month", colChart({ labels: short, long, series: ie(ms), title: "Income and expenses by month" }), "Last 12 months")}
    ${panel("Profit, month by month", colChart({ labels: short, long, series: [{ name: "Profit", color: "var(--viz-1)", values: ms.map((m) => m.profit) }], signed: true, title: "Profit by month" }), "Above the line: made money · below: lost money")}</div>`;
  const stackCats = Object.keys(AH_INCOME_COLOR);
  html += `<div style="margin-top:16px">${panel("Income by type, month by month", colChart({ labels: short, long, stacked: true, total: "Total income", wide: true, title: "Income by type by month",
    series: stackCats.map((c) => ({ name: c, color: AH_INCOME_COLOR[c], values: ms.map((m) => (m.income_cats || {})[c] || 0) }))
      .concat([{ name: "Other", color: "var(--viz-other)", values: ms.map((m) => Object.entries(m.income_cats || {}).filter(([k]) => !AH_INCOME_COLOR[k]).reduce((a, [, v]) => a + v, 0)) }]) }) + table([
      { h: "Month", f: (m) => `<b>${MONTHS_LONG[m.month - 1]} ${m.year}</b>` },
      { h: "Income", cls: "num", f: (m) => fMoney(m.income) },
      { h: "Commission", cls: "num", f: (m) => fMoney((m.income_cats || {})["Commission on sales"] || 0) },
      { h: "Sponsorship", cls: "num", f: (m) => fMoney(((m.income_cats || {})["Sponsorship"] || 0) + ((m.income_cats || {})["Sponsor event bonuses"] || 0)) },
      { h: "Expenses", cls: "num", f: (m) => fMoney(m.expenses) },
      { h: "Profit", cls: "num", f: (m) => `<span class="${m.profit >= 0 ? "up" : "dn"}">${fMoney(m.profit)}</span>` },
      { h: "To its owner", cls: "num", f: (m) => (m.dividends ? fMoney(m.dividends) : '<span class="muted">—</span>') },
    ], ms.slice().reverse()), "By the month the money was paid")}</div>`;
  const ys = f.years || [], yl = ys.map((y) => String(y.year));
  if (ys.length) {
    html += `<div class="grid cols-2" style="margin-top:16px">
      ${panel("Income and expenses, year by year", colChart({ labels: yl, series: ie(ys), title: "Income and expenses by year" }), "Calendar years")}
      ${panel("Profit, year by year", colChart({ labels: yl, series: [{ name: "Profit", color: "var(--viz-1)", values: ys.map((y) => y.profit) }], signed: true, title: "Profit by year" }), "Above the line: made money · below: lost money")}</div>`;
    html += `<div style="margin-top:16px">${panel("Year by year", table([
      { h: "Year", f: (y) => `<b>${y.year}</b>${y.itemised ? "" : ' <span class="muted small" title="The game only keeps a yearly total of these payments">yearly total</span>'}` },
      { h: "Horses sold", cls: "num", f: (y) => fNum((sales[y.year] || {}).sold || 0) },
      { h: "Sales", cls: "num", f: (y) => fMoneyShort((sales[y.year] || {}).total || 0) },
      { h: "Income", cls: "num", f: (y) => fMoney(y.income) },
      { h: "Commission", cls: "num", f: (y) => (y.itemised ? fMoney((y.income_cats || {})["Commission on sales"] || 0) : '<span class="muted">—</span>') },
      { h: "Expenses", cls: "num", f: (y) => fMoney(y.expenses) },
      { h: "Profit", cls: "num", f: (y) => `<span class="${y.profit >= 0 ? "up" : "dn"}">${fMoney(y.profit)}</span>` },
      { h: "Margin", cls: "num", f: (y) => pctTxt(margin(y)) },
      { h: "Paid to its owner", cls: "num", f: (y) => (y.dividends ? fMoney(y.dividends) : '<span class="muted">—</span>') },
      { h: "Put in by its owner", cls: "num", f: (y) => (y.capital ? fMoney(y.capital) : '<span class="muted">—</span>') },
    ], ys.slice().reverse()), "Margin is the share of income kept as profit · years marked “yearly total” only have one total in the save")}</div>`;
    const itemYears = ys.filter((y) => y.itemised && (y.income || y.expenses)).slice(-6);
    if (itemYears.length) {
      const cats = (key) => [...new Set(itemYears.flatMap((y) => Object.keys(y[key])))];
      const rowsFor = (key, label) => cats(key).map((cat) => ({ cat, label, vals: itemYears.map((y) => y[key][cat] || 0) }));
      html += `<div style="margin-top:16px">${panel("By type, year by year", table([{ h: "", f: (r) => `${esc(r.cat)} <span class="muted small">${r.label.toLowerCase()}</span>` }]
        .concat(itemYears.map((y, k) => ({ h: String(y.year), cls: "num", f: (r) => (r.vals[k] ? fMoney(r.vals[k]) : '<span class="muted">—</span>') }))),
        rowsFor("income_cats", "Income").concat(rowsFor("expense_cats", "Expense"))), "The years the game keeps every payment for")}</div>`;
    }
  } else html += `<div style="margin-top:16px">${panel("Year by year", '<div class="empty">No money recorded for this auction house yet.</div>')}</div>`;
  return html;
}
async function auctionHousesPage(route) {
  return listPage({
    title: "Auction houses", noun: "auction houses", endpoint: "auction_houses", defaultSort: "turnover", ascDefault: ["name", "owner"], wide: true, rankCol: false,
    intro: "Every auction house, who owns it and how much it has sold. Click one for its sales and best prices.",
    filters: (q) => searchBox(q, "Search houses or owners") + select("forsale", q, [["", "Any"], ["1", "For sale"]]),
    cols: [
      { h: "Auction house", sort: "name", f: (r) => `${HOUSE_LINK(r.id, r.name)}${r.city ? `<div class="muted small">${esc(r.city)}, ${esc(r.country || "")}</div>` : ""}` },
      { h: "Owner", sort: "owner", f: (r) => L.stable(r.owner_id, r.owner) },
      { h: "Prestige", sort: "prestige", cls: "num", f: (r) => fNum(r.prestige, 0) },
      { h: "Fame", sort: "fame", cls: "num", f: (r) => fNum(r.fame, 0) },
      { h: "Commission", sort: "commission", cls: "num", f: (r) => fCommission(r.commission) },
      { h: "Capacity", sort: "capacity", cls: "num", f: (r) => fNum(r.capacity) },
      { h: "Condition", sort: "condition", cls: "num", f: (r) => (isNum(r.condition) ? fNum(r.condition, 0) + "%" : "—") },
      { h: "Horses sold", sort: "sold", cls: "num grp-start", f: (r) => fNum(r.sold || 0) },
      { h: "Sales", sort: "turnover", cls: "num", f: (r) => fMoneyShort(r.turnover) },
      { h: "Its cut", cls: "num", f: (r) => fMoneyShort(r.cut) },
      { h: "Founded", sort: "founded", cls: "num", f: (r) => (isNum(r.founded) ? new Date(r.founded * 1000).getUTCFullYear() : "—") },
      { h: "For sale", sort: "price", cls: "num", f: (r) => (r.for_sale ? `<span class="badge warn">${fMoneyShort(r.price)}</span>` : "—") },
    ],
  }, route);
}
async function auctionHousePage(id) {
  const d = await api("auction_house/" + id);
  if (!d) return `<div class="err-box">That auction house isn't in this database.</div>`;
  const h = d.house, yrs = d.years || [], soldN = yrs.reduce((a, y) => a + y.sold, 0), tot = yrs.reduce((a, y) => a + (y.total || 0), 0), cut = yrs.reduce((a, y) => a + (y.cut || 0), 0);
  let html = auctionHouseHead(d, "overview");
  html += tiles([
    ["Horses sold", fNum(soldN), `${fNum(d.past.length)} sales held · ${fNum(d.upcoming.length)} to come`],
    ["Sales", fMoneyShort(tot), soldN ? `average ${fMoneyShort(tot / soldN)}` : ""],
    ["Its cut", fMoneyShort(cut), `${fCommission(h.auction_house_commission_rate)} commission`],
    ["Prestige", fNum(h.auction_house_prestige, 0), `Fame ${fNum(h.auction_house_fame, 0)} · awareness ${fNum(h.auction_house_awareness, 0)}`],
    ["Capacity", fNum(h.auction_house_capacity), `Horses a sale · condition ${fNum(h.auction_house_condition, 0)}%`],
    isNum(d.cash) ? ["Cash", fMoneyShort(d.cash), h.auction_house_for_sale ? `For sale at ${fMoneyShort(h.auction_house_asking_price)}` : `Monthly dividend ${fMoneyShort(h.auction_house_monthly_dividend)}`] : null,
  ]);
  const up = d.upgrades || [];
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("How it's run", kv([
    ["Commission", fCommission(h.auction_house_commission_rate)], ["Maintenance budget", fMoney(h.auction_house_maintenance_budget) + " a month"],
    ["Marketing budget", fMoney(h.auction_house_marketing_budget) + " a month"], ["Monthly dividend", fMoney(h.auction_house_monthly_dividend)],
    ["Licence", `Tier ${fNum(h.auction_house_licence_tier)}${isNum(h.auction_house_licence_expires) && h.auction_house_licence_expires > 0 ? ` · expires ${fDate(h.auction_house_licence_expires)}` : ""}`],
    ["Standing", fNum(h.auction_house_standing, 0)], ["Last renovated", fDate(h.auction_house_renovation_date)],
  ]))}${panel("Upgrades", up.length ? `<div class="chips">${up.map((u) => `<span class="chip ${u.active ? "pos-1" : ""}" title="${u.active ? "Active" : "Not active"}${isNum(u.date) ? " · since " + esc(fDate(u.date)) : ""}">${esc(nice(u.key))}</span>`).join("")}</div>` : '<div class="empty">No upgrades.</div>',
    up.length ? `${fNum(up.filter((u) => u.active).length)} active` : "")}</div>`;
  if (yrs.length) html += `<div style="margin-top:16px">${panel("Sales each year", colChart({ labels: yrs.map((y) => String(y.year)), title: "Sales each year", wide: true, height: 200,
    series: [{ name: "Sales", color: "var(--viz-1)", values: yrs.map((y) => y.total || 0) }] }), `${fNum(soldN)} horses in ${fNum(yrs.length)} year${yrs.length === 1 ? "" : "s"}`)}</div>`;
  const saleCols = (past) => [
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Sale", f: (r) => AUCTION_LINK(r.id, r.name) }, { h: "Type", f: (r) => esc(r.type || "—") },
    { h: "Horses", cls: "num", f: (r) => fNum(r.entries || 0) },
  ].concat(past ? [{ h: "Sold", cls: "num", f: (r) => fNum(r.sold || 0) }, { h: "Sales", cls: "num", f: (r) => fMoneyShort(r.total) }, { h: "Top price", cls: "num", f: (r) => fMoneyShort(r.top) }]
    : [{ h: "Entry fee", cls: "num", f: (r) => fMoney(r.entry) }]);
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Coming up", table(saleCols(false), d.upcoming, { empty: "No sales coming up." }))}
    ${panel("Held", table(saleCols(true), d.past, { empty: "No sales held yet." }), d.past.length ? `${fNum(d.past.length)} sales` : "", "tall")}</div>`;
  html += `<div style="margin-top:16px">${panel("Best prices", table([
    { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "Price", cls: "num", f: (r) => `<b>${fMoney(r.price)}</b>` },
    { h: "Sale", f: (r) => AUCTION_LINK(r.sale_id, r.sale) }, { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) },
    { h: "Seller", f: (r) => L.stable(r.from_id, r.seller) }, { h: "Buyer", f: (r) => L.stable(r.to_id, r.buyer) },
  ], d.top_sales, { empty: "Nothing sold yet." }), "The 25 highest prices here")}</div>`;
  return html;
}
// ------------------------------------------------------------------ 16.7.15: a stable's Auctions and Share offerings tabs
async function stableAuctionsPage(route) {
  const id = route.parts[1];
  const [d, a] = await Promise.all([api("stable/" + id), api("stable_auctions/" + id)]);
  const soldOk = a.sold.filter((r) => r.sold), sTot = soldOk.reduce((x, r) => x + (r.price || 0), 0), bTot = a.bought.reduce((x, r) => x + (r.price || 0), 0);
  let html = stableHead(d, "auctions");
  html += tiles([
    ["Auction houses", fNum(a.houses.length), a.houses.length ? `${fMoneyShort(a.houses.reduce((x, h) => x + (h.turnover || 0), 0))} sold through them` : "None owned"],
    ["Entered in sales", fNum(a.entries.length), a.entries.length ? `next ${fDate(a.entries[0].date)}` : "Nothing coming up"],
    ["Sold at auction", fNum(soldOk.length), `${fMoneyShort(sTot)}${a.sold.length > soldOk.length ? ` · ${fNum(a.sold.length - soldOk.length)} not sold` : ""}`],
    ["Bought at auction", fNum(a.bought.length), fMoneyShort(bTot)],
    ["Net from auctions", fMoneyShort(sTot - bTot), "Sales less purchases"],
  ]);
  if (a.houses.length) html += `<div style="margin-top:16px">${panel("Auction houses it owns", table([
    { h: "Auction house", f: (r) => `${HOUSE_LINK(r.id, r.name)}${r.city ? `<div class="muted small">${esc(r.city)}, ${esc(r.country || "")}</div>` : ""}` },
    { h: "Prestige", cls: "num", f: (r) => fNum(r.prestige, 0) }, { h: "Commission", cls: "num", f: (r) => fCommission(r.commission) },
    { h: "Capacity", cls: "num", f: (r) => fNum(r.capacity) }, { h: "Horses sold", cls: "num", f: (r) => fNum(r.sold || 0) },
    { h: "Sales", cls: "num", f: (r) => fMoneyShort(r.turnover) }, { h: "Its cut", cls: "num", f: (r) => fMoneyShort(r.cut) },
    { h: "For sale", cls: "num", f: (r) => (r.for_sale ? fMoneyShort(r.price) : "—") },
  ], a.houses))}</div>`;
  if (a.entries.length) html += `<div style="margin-top:16px">${panel("Horses entered in sales coming up", table([
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "Sex", f: (r) => esc(r.gender || "") },
    { h: "Age", cls: "num", f: (r) => ageAt(r.birth, r.date) }, { h: "Sale", f: (r) => AUCTION_LINK(r.sale_id, r.sale) }, { h: "Auction house", f: (r) => HOUSE_LINK(r.house_id, r.house) },
    { h: "Starting price", cls: "num", f: (r) => fMoney(r.start) }, { h: "Reserve", cls: "num", f: (r) => (r.reserve ? fMoney(r.reserve) : "—") }, { h: "Buyout", cls: "num", f: (r) => (r.buyout ? fMoney(r.buyout) : "—") },
  ], a.entries))}</div>`;
  const histCols = (other) => [
    { h: "Date", cls: "nowrap", f: (r) => fDate(r.date) }, { h: "Horse", f: (r) => L.horse(r.horse_id, r.horse) }, { h: "Sex", f: (r) => esc(r.gender || "") },
    { h: "Age", cls: "num", f: (r) => ageAt(r.birth, r.date) }, { h: "Sale", f: (r) => AUCTION_LINK(r.sale_id, r.sale) },
    { h: "Price", cls: "num", f: (r) => (r.sold === false ? '<span class="muted">Not sold</span>' : `<b>${fMoney(r.price)}</b>`) },
    other === "buyer" ? { h: "Bought by", f: (r) => (r.sold === false ? "—" : L.stable(r.to_id, r.buyer)) } : { h: "Sold by", f: (r) => L.stable(r.from_id, r.seller) },
  ];
  const nH = (n) => (n ? `${fNum(n)} horse${n === 1 ? "" : "s"}` : "");
  html += `<div class="grid cols-2" style="margin-top:16px">${panel("Sold at auction", table(histCols("buyer"), a.sold, { empty: "Nothing sold at auction." }), nH(a.sold.length), "tall")}
    ${panel("Bought at auction", table(histCols("seller"), a.bought, { empty: "Nothing bought at auction." }), nH(a.bought.length), "tall")}</div>`;
  return html;
}
// 16.8.2: who owns the stable beside everything it owns (other stables' shares, racecourses, auction houses), each with its share:
// the top of the Ownership & shares tab
function stableOwnershipRow(d) {
  const s = d.stable;
  let html = "";
  const KIND = { stable: "Stable", course: "Racecourse", house: "Auction house" };
  const hold = d.holdings || [];
  const holdLink = (r) => (r.kind === "stable" ? L.stable(r.id, r.name) : r.kind === "course" ? L.course(r.id, r.name) : `<a href="#/auction-house/${r.id}">${esc(r.name)}</a>`);
  const kinds = [...new Set(hold.map((r) => r.kind))];
  html += `<div class="grid cols-2">${panel("Owners", table([
      { h: "Shareholder", f: (r) => (r.kind === "stable" ? `${L.stable(r.id, r.name)} <span class="badge">Stable</span>` : L.person(r.id, r.name)) }, { h: "Shares", cls: "num", f: (r) => fNum(r.shares) },
      { h: "Stake", cls: "num", f: (r) => (s.stable_total_shares ? ((100 * r.shares) / s.stable_total_shares).toFixed(1) + "%" : "—") },
    ], d.investors, { empty: "No shareholders.", noOwn: true }), "Its top shareholders")}
    ${panel("What it owns", hold.length ? table([
      { h: "Type", f: (r) => `<span class="badge">${KIND[r.kind]}</span>` },
      { h: "Name", f: (r) => `${holdLink(r)}${r.closed ? ` <span class="badge dead">${r.kind === "stable" ? "Closed" : "Demolished"}</span>` : ""}` },
      { h: "Owned", cls: "num", f: (r) => (isNum(r.pct) ? `${fNum(r.pct, r.pct >= 99.95 || r.pct < 0.005 ? 0 : r.pct < 10 ? 2 : 1)}%` : "—") },
      { h: "Shares", cls: "num", f: (r) => (r.kind === "stable" ? fNum(r.shares) : '<span class="muted">—</span>') },
      { h: "Since", cls: "nowrap", f: (r) => (r.since ? fDate(r.since) : '<span class="muted">—</span>') },
    ], hold, { noOwn: true }) : '<div class="empty">It doesn\'t own any stables, racecourses or auction houses.</div>',
      hold.length ? `<span title="Racecourses and auction houses are owned whole; stables by the shares held">${kinds.map((k) => `${fNum(hold.filter((r) => r.kind === k).length)} ${KIND[k].toLowerCase()}${hold.filter((r) => r.kind === k).length === 1 ? "" : "s"}`).join(" · ")}</span>` : "")}</div>`;
  return html;
}
async function stableSharesPage(route) {
  const id = route.parts[1];
  const [d, sh] = await Promise.all([api("stable/" + id), api("stable_shares/" + id)]);
  const of = sh.offerings || [], ofs = sh.offers || [];
  const raised = (o) => (o.claimed || 0) * (o.claim_price || o.price || 0) + (o.market || 0) * (o.price || 0);
  const open = of.filter((o) => o.status === "open");
  let html = stableHead(d, "shares") + stableOwnershipRow(d);
  html += `<h3 style="margin:18px 0 8px">Its shares</h3>` + tiles([
    ["Share offerings", fNum(of.length), open.length ? `${fNum(open.length)} open now` : "None open now"],
    ["Shares offered", fNum(of.reduce((a, o) => a + (o.offered || 0), 0)), "In all its offerings"],
    ["Raised", fMoneyShort(of.filter((o) => o.status !== "open").reduce((a, o) => a + raised(o), 0)), "From offerings that have closed"],
    ["Investor offers", fNum(ofs.length), ofs.length ? `${fNum(ofs.filter((o) => o.status === "accepted").length)} accepted` : ""],
  ]);
  const typeName = (t) => ({ ipo: "Listing (IPO)", secondary: "New shares" })[t] || nice(t);
  html += `<div style="margin-top:16px">${panel("Share offerings", table([
    { h: "Opened", cls: "nowrap", f: (o) => fDate(o.created) },
    { h: "Kind", f: (o) => esc(typeName(o.type)) },
    { h: "Status", f: (o) => (o.status === "open" ? '<span class="badge warn">Open</span>' : esc(nice(o.status))) },
    { h: "Shares offered", cls: "num", f: (o) => fNum(o.offered) },
    { h: "Price a share", cls: "num", f: (o) => fMoneyDp(o.price, 2) },
    { h: "Holders' price", cls: "num", f: (o) => (o.claim_price ? fMoneyDp(o.claim_price, 2) : "—") },
    { h: "Deadline", cls: "nowrap", f: (o) => fDate(o.deadline) },
    { h: "Taken by holders", cls: "num", f: (o) => fNum(o.claimed || 0) },
    { h: "Sold on the market", cls: "num", f: (o) => fNum(o.market || 0) },
    { h: "Raised", cls: "num", f: (o) => (o.status === "open" ? '<span class="muted">—</span>' : fMoneyShort(raised(o))) },
  ], of, { empty: "No share offerings." }), "Holders' price: what existing shareholders pay to keep their share of the stable")}</div>`;
  const rights = of.flatMap((o) => (o.rights || []).map((r) => ({ ...r, created: o.created, type: o.type })));
  if (rights.length) html += `<div style="margin-top:16px">${panel("Who could buy in", table([
    { h: "Offering", cls: "nowrap", f: (r) => `${fDate(r.created)} <span class="muted small">${esc(typeName(r.type))}</span>` },
    { h: "Shareholder", f: (r) => L.person(r.person_id, r.person) },
    { h: "Held through", f: (r) => (r.holder_id ? L.stable(r.holder_id, r.holder) : '<span class="muted">Personally</span>') },
    { h: "Could take", cls: "num", f: (r) => fNum(r.entitled) },
    { h: "Took", cls: "num", f: (r) => fNum(r.claimed || 0) },
    { h: "Answer", f: (r) => (r.response === "claimed" ? "Took them" : r.response === "declined" ? '<span class="muted">Declined</span>' : esc(nice(r.response || "—"))) },
  ], rights), "Existing shareholders' right to buy new shares in proportion to what they hold", "tall")}</div>`;
  if (ofs.length) html += `<div style="margin-top:16px">${panel("Investor offers", table([
    { h: "Date", cls: "nowrap", f: (o) => fDate(o.date) },
    { h: "Investor", f: (o) => L.person(o.person_id, o.person) },
    { h: "Wants to", f: (o) => (o.type === "buy" ? "Buy" : o.type === "sell" ? "Sell" : esc(nice(o.type))) },
    { h: "Shares", cls: "num", f: (o) => fNum(o.shares) },
    { h: "Price a share", cls: "num", f: (o) => fMoneyDp(o.price, 2) },
    { h: "Total", cls: "num", f: (o) => fMoney(o.total) },
    { h: "Through", f: (o) => (o.holder_id ? L.stable(o.holder_id, o.holder) : '<span class="muted">Personally</span>') },
    { h: "Answer", f: (o) => (o.status === "accepted" ? '<span class="badge good">Accepted</span>' : esc(nice(o.status))) },
  ], ofs), "Offers from investors to buy (or sell) the stable's shares", "tall")}</div>`;
  return html;
}
// ------------------------------------------------------------------ 16.7.15: People → Lifestyle assets
const ASSET_ICON = { house: "🏠", yacht: "🛥️", car: "🚗", watch: "⌚", jewelry: "💎", collectible: "🏺", art: "🖼️", private_plane: "✈️", island: "🏝️", pet: "🐾" };
const assetCat = (c) => `${ASSET_ICON[c] ? ASSET_ICON[c] + " " : ""}${esc(nice(c || ""))}`;
async function assetsPage(route) {
  const cat = route.q.view === "catalogue";
  return listPage({
    title: "Lifestyle assets", noun: cat ? "items" : "assets", endpoint: "assets", defaultSort: cat ? "value" : "price", ascDefault: ["name", "category", "owner"],
    intro: cat ? "Everything there is to buy, from cottages to a private island, and how many of each people own."
      : "The houses, yachts, cars, watches, jewellery and other things people in the world own, with what they paid and what each costs to keep.",
    filters: (q, data) => viewSeg("view", q, [["", "Owned"], ["catalogue", "Catalogue"]], "") + searchBox(q, cat ? "Search items" : "Search items or owners") +
      select("category", q, [["", "Any kind"]].concat(((data && data.categories) || []).map((c) => [c, nice(c)]))) + (cat ? "" : select("forsale", q, [["", "Any"], ["1", "For sale"]])),
    cols: cat ? [
      { h: "Item", sort: "name", f: (r) => `<span data-tip="${esc(r.about || "")}"><b>${esc(nice(r.name))}</b></span>` },
      { h: "Kind", sort: "category", f: (r) => assetCat(r.category) },
      { h: "Tier", sort: "tier", cls: "num", f: (r) => fNum(r.tier) },
      { h: "Rarity", f: (r) => esc(nice(r.rarity || "")) },
      { h: "Price", sort: "value", cls: "num", f: (r) => fMoney(r.value) },
      { h: "Upkeep a year", sort: "upkeep", cls: "num", f: (r) => fMoney(r.upkeep) },
      { h: "Prestige", sort: "prestige", cls: "num", f: (r) => fNum(r.prestige, 0) },
      { h: "Where", f: (r) => (r.city ? `${esc(r.city)}, ${esc(r.country || "")}` : '<span class="muted">Anywhere</span>') },
      { h: "Owned", sort: "owned", cls: "num", f: (r) => (r.owned ? `<a href="#/assets?q=${encodeURIComponent(r.name)}">${fNum(r.owned)}</a>` : "0") },
    ] : [
      { h: "Item", sort: "name", f: (r) => `<span data-tip="${esc(r.about || "")}"><b>${esc(r.custom || nice(r.name))}</b></span>${r.custom ? `<div class="muted small">${esc(nice(r.name))}</div>` : ""}` },
      { h: "Kind", sort: "category", f: (r) => assetCat(r.category) },
      { h: "Owner", sort: "owner", f: (r) => (r.owner_type === "person" ? L.person(r.owner_id, r.owner) : esc(r.owner || "—")) },
      { h: "Bought", sort: "date", cls: "nowrap", f: (r) => fDate(r.date) },
      { h: "Paid", sort: "price", cls: "num", f: (r) => fMoney(r.price) },
      { h: "Price now", sort: "value", cls: "num", f: (r) => fMoney(r.value) },
      { h: "Upkeep a year", sort: "upkeep", cls: "num", f: (r) => fMoney(r.upkeep) },
      { h: "Where", f: (r) => (r.city ? `${esc(r.city)}, ${esc(r.country || "")}` : "—") },
      { h: "Home", f: (r) => (r.home ? '<span class="badge good">Main home</span>' : "") },
      { h: "For sale", f: (r) => (r.for_sale ? '<span class="badge warn">For sale</span>' : "") },
    ],
  }, route);
}

// ------------------------------------------------------------------ global search
const searchInput = $("#search"), searchBoxEl = $("#search-results");
let searchSel = -1;
function closeSearch() { searchBoxEl.classList.remove("open"); searchSel = -1; }
const runSearch = debounce(async () => {
  const v = searchInput.value.trim();
  if (v.length < 2 || !STATUS || !STATUS.loaded) return closeSearch();
  try {
    const d = await api("search?q=" + encodeURIComponent(v));
    if (searchInput.value.trim() !== v) return;
    searchBoxEl.innerHTML = d.results.length ? d.results.map((r) =>
      `<a href="#/${r.type}/${r.id}${r.note ? "/fans" : ""}"${r.note ? ' class="sr-note"' : ""}><span>${esc(r.name)}</span><span class="kind">${r.note ? "" : (r.type === "course" ? "racecourse" : r.type)}${r.extra ? (r.note ? "" : " · ") + esc(r.extra) : ""}</span></a>`).join("")
      : `<div class="empty" style="padding:10px 12px">No matches</div>`;
    searchBoxEl.classList.add("open"); searchSel = -1;
  } catch (e) { closeSearch(); }
}, 250);
searchInput.addEventListener("input", runSearch);
searchInput.addEventListener("keydown", (e) => {
  const items = $$("a", searchBoxEl);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!items.length) return;
    searchSel = (searchSel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((a, i) => a.classList.toggle("sel", i === searchSel));
  } else if (e.key === "Enter") {
    const a = items[searchSel >= 0 ? searchSel : 0];
    if (a) { location.hash = a.getAttribute("href"); searchInput.value = ""; searchInput.blur(); closeSearch(); }
  } else if (e.key === "Escape") { closeSearch(); searchInput.blur(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) closeSearch();
  else if (e.target.closest(".search-results a")) { searchInput.value = ""; closeSearch(); }
});

// ------------------------------------------------------------------ load new database
function openLoad(resume) {
  if ($("#load-ov")) return;
  const last = STATUS && STATUS.last_path;
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.id = "load-ov";
  ov.innerHTML = `<div class="modal"><h2>Load a new database</h2>
    <p class="muted">Loading a newer <code>database.db</code> updates the stored data: records in the new file replace the older versions, and history the game has deleted since (old results, transactions, news…) is kept. The stored data stays as it is until the new file has been checked.</p>
    <div class="warn">Save your game first so the newest information is in the file.</div>
    <div id="load-form">
      <h3>Load into</h3>
      <div class="load-into"><label><input type="radio" name="load-into" value="cur" checked> This database: <b>${esc((STATUS && STATUS.db && STATUS.db.name) || "current")}</b></label>
        <label><input type="radio" name="load-into" value="new"> A new database named <input type="text" id="load-newname" placeholder="e.g. Second career" style="width:220px"></label></div>
      <p class="help">Use a new database for a different save, so each save keeps its own history. You can switch between them on the <a href="#/databases" onclick="document.getElementById('load-ov').remove()">Database</a> page.</p>
      <h3>From its location on this computer (recommended)</h3>
      <div class="row"><input type="text" id="load-path" value="${esc(last || "")}" placeholder="${pathHint("database.db")}"><button class="btn primary" id="load-path-btn">Load</button></div>
      <p class="help">Paste the full path to <code>database.db</code>, or to the folder it's in. It's remembered, so next time you can just press Load. To get the path in File Explorer, hold Shift, right-click the file and choose “Copy as path”.</p>
      <div class="or">or</div>
      <h3>Choose the file</h3>
      <input type="file" id="load-file" accept=".db,.sqlite,.sqlite3,application/octet-stream">
      <p class="help">Use this if you don't know where the file is. A 1 GB file takes a little longer this way.</p>
      <label class="small" style="display:block;margin-top:12px"><input type="checkbox" id="load-fresh"> Start fresh: throw away the stored data, including records kept from earlier loads, and keep only this file</label>
    </div>
    <div id="load-confirm" style="display:none"></div>
    <div id="load-progress" style="display:none"><div class="progress"><div id="load-bar"></div></div><div id="load-step" class="muted"></div></div>
    <div id="load-err"></div>
    <div style="text-align:right;margin-top:14px"><button class="btn" id="load-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  const showErr = (m) => { $("#load-err").innerHTML = m ? `<div class="err">${esc(m)}</div>` : ""; };
  const busy = (on) => { $("#load-form").style.display = on ? "none" : ""; $("#load-progress").style.display = on ? "" : "none"; };
  const setP = (pct, step) => { $("#load-bar").style.width = pct + "%"; if (step) $("#load-step").textContent = step; };
  $("#load-close").onclick = () => ov.remove();
  const newDbName = () => {
    const pick = document.querySelector('input[name="load-into"]:checked');
    if (!pick || pick.value !== "new") return "";
    const n = $("#load-newname").value.trim();
    if (!n) { showErr("Type a name for the new database."); $("#load-newname").focus(); return false; }
    return n;
  };
  $("#load-newname").addEventListener("focus", () => { document.querySelector('input[name="load-into"][value="new"]').checked = true; });
  const poll = async () => {
    const s = await (await fetch("/api/import/progress")).json();
    setP(s.pct, s.step + "…");
    if (s.state === "running") return setTimeout(poll, 700);
    if (s.state === "error") { busy(false); showErr(s.error); return; }
    if (s.state === "confirm" && s.confirm) {
      $("#load-progress").style.display = "none";
      const box = $("#load-confirm");
      box.style.display = "";
      box.innerHTML = `<div class="warn"><b>${esc(s.confirm.message)}</b><br>What would you like to do?</div>
        <div style="display:grid;gap:8px">${s.confirm.options.map(([code, label], i) =>
          `<button class="btn ${i === 0 && code !== "cancel" ? "primary" : ""}" data-decision="${code}" style="text-align:left">${esc(label)}</button>`).join("")}</div>`;
      $$("[data-decision]", box).forEach((b) => (b.onclick = async () => {
        const decision = b.dataset.decision;
        const r = await fetch("/api/import/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) });
        box.style.display = "none"; box.innerHTML = "";
        if (decision === "cancel" && resume === true) { ov.remove(); return; }   // asked after an automatic load: nothing else to do here
        if (decision === "cancel" || !r.ok) { busy(false); if (!r.ok) showErr((await r.json()).error); return; }
        $("#load-progress").style.display = ""; setP(0, "Continuing…"); poll();
      }));
      return;
    }
    if (s.state !== "done") { busy(false); return; }
    const res = s.result || {};
    const how = res.mode === "fresh" ? "Loaded as a fresh start." : res.mode === "merge_old" ? "Added the records the stored data was missing." : "Updated with the newer save.";
    setP(100, `Done. ${how}${res.kept ? ` Kept ${fNum(res.kept)} older records the new file no longer has.` : ""}`);
    clearDataCaches();
    HORSE_PICS = null; HORSE_PICS_DB = null; HORSE_PICS_PROM = null;
    await refreshStatus();
    setTimeout(() => { ov.remove(); if (location.hash === "#/databases") location.hash = "#/"; else render(); }, res.kept ? 2600 : 900);
  };
  $("#load-path-btn").onclick = async () => {
    showErr("");
    const path = $("#load-path").value.trim();
    if (!path) return showErr("Paste the path to database.db first.");
    const nd = newDbName();
    if (nd === false) return;
    const r = await fetch("/api/import/path", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, fresh: $("#load-fresh").checked, new_db: nd || undefined }) });
    const j = await r.json();
    if (!r.ok) return showErr(j.error);
    busy(true); setP(0, "Starting…"); poll();
  };
  $("#load-file").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const nd = newDbName();
    if (nd === false) { e.target.value = ""; return; }
    showErr(""); busy(true); setP(0, "Sending the file to the viewer…");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/import/upload");
    xhr.setRequestHeader("X-Filename", encodeURIComponent(f.name));
    if ($("#load-fresh").checked) xhr.setRequestHeader("X-Fresh", "1");
    if (nd) xhr.setRequestHeader("X-New-Db", encodeURIComponent(nd));
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) setP(Math.round((40 * ev.loaded) / ev.total), `Sending the file to the viewer… ${Math.round((100 * ev.loaded) / ev.total)}%`); };
    xhr.onload = () => {
      let j = {}; try { j = JSON.parse(xhr.responseText); } catch (er) { /* ignore */ }
      if (xhr.status >= 300) { busy(false); showErr(j.error || "Upload failed."); return; }
      poll();
    };
    xhr.onerror = () => { busy(false); showErr("The upload failed. Is the viewer window still open?"); };
    xhr.send(f);
  };
  if (resume === true) { busy(true); setP(0, "Your save needs a decision"); poll(); }
}
window.openLoad = openLoad;
$("#load-btn").addEventListener("click", () => openLoad());

// ------------------------------------------------------------------ table text size
const TS_SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20];
const TS_DEFAULT = 13;
function getTableSize() {
  try { const v = parseFloat(localStorage.getItem("hrm.tableTextSize")); return TS_SIZES.includes(v) ? v : TS_DEFAULT; } catch (e) { return TS_DEFAULT; }
}
function setTableSize(v) {
  document.documentElement.style.setProperty("--tf", v + "px");
  if ($("#ts-val")) {
    $("#ts-val").textContent = v + "px";
    $("#ts-down").disabled = v <= TS_SIZES[0];
    $("#ts-up").disabled = v >= TS_SIZES[TS_SIZES.length - 1];
    $("#ts-reset").disabled = v === TS_DEFAULT;
  }
  try { localStorage.setItem("hrm.tableTextSize", String(v)); } catch (e) { /* not saved, still applied */ }
}
function stepTableSize(dir) {
  const cur = getTableSize(), i = TS_SIZES.indexOf(cur);
  setTableSize(TS_SIZES[Math.max(0, Math.min(TS_SIZES.length - 1, i + dir))]);
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("#ts-down, #ts-up, #ts-reset");
  if (!t) return;
  if (t.id === "ts-down") stepTableSize(-1); else if (t.id === "ts-up") stepTableSize(1); else setTableSize(TS_DEFAULT);
});
setTableSize(getTableSize());

// ------------------------------------------------------------------ viewer updates
function toggleHoverCards() {
  HOVER_CARDS = !HOVER_CARDS;
  try { localStorage.setItem("hrm.hoverCards", HOVER_CARDS ? "1" : "0"); } catch (e) { /* session only */ }
  hideCard(); renderFooter();
}
window.toggleHoverCards = toggleHoverCards;
function renderFooter() {
  const a = (STATUS && STATUS.app) || {};
  $("#foot").innerHTML = a.version ? `<a href="#/versions" title="Versions and what changed">HRM Viewer version ${esc(a.version)}</a> · <a href="#/versions">Versions &amp; changes</a>
    · <a href="#/settings">Settings</a>` : "";
}
function updateBanner() {
  const lu = STATUS && STATUS.app && STATUS.app.last_update;
  if (!lu || !lu.at || Date.now() / 1000 - lu.at > 3 * 86400) return "";
  try { if (localStorage.getItem("hrm.updateSeen") === String(lu.at)) return ""; } catch (e) { /* show it */ }
  return `<div class="banner ${lu.ok ? "" : "bad"}" id="upd-banner"><span>${lu.ok ? "✓ " : "⚠ "}${esc(lu.message)}</span>
    <button class="btn" onclick="try{localStorage.setItem('hrm.updateSeen','${lu.at}')}catch(e){};this.parentNode.remove()">OK</button></div>`;
}
async function waitForVersion(target, setMsg) {
  const start = Date.now();
  await new Promise((r) => setTimeout(r, 1500));
  while (Date.now() - start < 90000) {
    try {
      const s = await (await fetch("/api/status", { cache: "no-store" })).json();
      if (s.app && s.app.version === target) { location.reload(); return; }
      if (s.app && s.app.last_update && s.app.last_update.ok === false && s.app.last_update.at * 1000 > start) { location.reload(); return; }
    } catch (e) { /* still restarting */ }
    setMsg("Restarting the viewer…");
    await new Promise((r) => setTimeout(r, 1000));
  }
  setMsg("The viewer is taking a while to restart. Check its window, then refresh this page.");
}
// the install-an-update steps: drawn in the pop-up window (footer, Versions page) and on the Settings page, so both are the same
function updateIntro() {
  const a = (STATUS && STATUS.app) || {};
  return `<p class="muted">You have version <b>${esc(a.version || "?")}</b>. Updates only replace the viewer's program files: your stored data,
    load history and settings are never touched. The current version is backed up first, and if a new version doesn't start, the viewer puts the old one back by itself.</p>`;
}
function openUpdate(rollback, backupName) {
  $("#upd-ov") && $("#upd-ov").remove();
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.id = "upd-ov";
  ov.innerHTML = `<div class="modal"><h2>${rollback ? "Go back to the previous version" : "Install an update"}</h2>${updateIntro()}
    <div class="upd-box"></div>
    <div style="text-align:right;margin-top:14px"><button class="btn" id="upd-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  $("#upd-close").onclick = () => ov.remove();
  drawUpdate($(".upd-box", ov), rollback, backupName);
}
function drawUpdate(box, rollback, backupName) {
  const a = (STATUS && STATUS.app) || {};
  const back = (a.backups || []).find((b) => b.name === backupName) || (a.backups || [])[0];
  box.innerHTML = `<div class="upd-body"></div><div class="upd-err"></div>`;
  const body = $(".upd-body", box);
  const err = (m) => ($(".upd-err", box).innerHTML = m ? `<div class="err">${esc(m)}</div>` : "");
  const working = (m) => { body.innerHTML = `<div class="progress"><div style="width:100%;animation:none"></div></div><div class="muted">${esc(m)}</div>`; };
  const after = (j) => {
    if (j.restarting) { working("Installed. Restarting the viewer…"); waitForVersion(j.version, (m) => working(m)); }
    else working("Installed. Close HRM Viewer and open it again to finish.");
  };
  if (rollback) {
    if (!back) { body.innerHTML = '<div class="empty">There is no earlier version to go back to.</div>'; return; }
    body.innerHTML = `<div class="upd-info">Go back to version <b>${esc(back.version)}</b>, backed up ${DTF_NZ_STD.format(new Date(back.made * 1000))}.
      Your current version (${esc(a.version)}) is saved first, so you can come back to it from the Versions page.</div>
      <button class="btn primary upd-go">Go back to version ${esc(back.version)}</button>`;
    $(".upd-go", body).onclick = async () => {
      err(""); working("Putting the previous version back…");
      const r = await fetch("/api/update/rollback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: back.name }) }); const j = await r.json();
      if (!r.ok) { err(j.error); body.innerHTML = ""; return; }
      after(j);
    };
    return;
  }
  body.innerHTML = `<h3>Choose the update file</h3><input type="file" class="upd-file" accept=".zip">
    <p class="help">It's the <code>HRM-Viewer-update-…zip</code> file. There's no need to unzip it.</p>`;
  $(".upd-file", body).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    err("");
    const buf = await f.arrayBuffer();
    const r = await fetch("/api/update?check=1", { method: "POST", body: buf }); const j = await r.json();
    if (!r.ok) { err(j.error); return; }
    body.innerHTML = `<div class="upd-info">Install version <b>${esc(j.version)}</b> (you have ${esc(j.current)}).
      ${j.older ? "<br><b>This is an older version than the one you have.</b>" : j.same ? "<br>This is the version you already have; installing it again is harmless." : ""}
      ${j.notes ? `<div class="notes">${esc(j.notes)}</div>` : ""}</div>
      <button class="btn primary upd-go">Install version ${esc(j.version)}</button>`;
    $(".upd-go", body).onclick = async () => {
      err(""); working("Installing…");
      const r2 = await fetch("/api/update", { method: "POST", body: buf }); const j2 = await r2.json();
      if (!r2.ok) { err(j2.error); body.innerHTML = ""; return; }
      after(j2);
    };
  };
}
window.openUpdate = openUpdate;
// every "Install an update" button and link (Settings, the bottom of the page, Versions & changes) opens this one pop-up
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-open-update]");
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  openUpdate();
}, true);

// ------------------------------------------------------------------ versions page
async function versionsPage() {
  const a = (STATUS && STATUS.app) || {};
  let log = [];
  try { log = await (await fetch("/changelog.json", { cache: "no-store" })).json(); } catch (e) { /* show the rest */ }
  const backups = a.backups || [];
  const lu = a.last_update;
  const cur = version_tuple(a.version);
  let html = settingsTabs("versions") + `<div class="page-head"><div><h1>Versions</h1><div class="sub">You have HRM Viewer version <b>${esc(a.version || "?")}</b>
    ${lu && lu.ok ? ` · last change ${DTF_NZ_DT.format(new Date(lu.at * 1000))}` : ""}</div></div>
    <button class="btn primary" data-open-update>Install an update</button></div>`;
  html += settingsBlock("App", "New versions of HRM Viewer and how they're installed. Earlier versions and every change are listed below.", appSettings());
  html += panel("Go back to an earlier version", backups.length ? table([
    { h: "Version", f: (b) => `<b>${esc(b.version)}</b>` },
    { h: "Saved", cls: "nowrap", f: (b) => DTF_NZ_DT.format(new Date(b.made * 1000)) },
    { h: "", f: (b) => `<button class="btn" data-back="${esc(b.name)}">Go back to version ${esc(b.version)}</button>` },
  ], backups) : '<div class="empty">No earlier versions are saved yet. One is saved automatically each time you install an update.</div>',
    "Earlier versions saved when you installed updates · your data isn't affected");
  html += `<div style="margin-top:16px">` + panel("What changed in each version", log.length ? `<div class="changelog">${log.map((v) => {
    const vt = version_tuple(v.version);
    const tag = cmpVer(vt, cur) === 0 ? '<span class="badge good">Installed</span>' : cmpVer(vt, cur) > 0 ? '<span class="badge listed">Newer</span>' : "";
    return `<div class="cl-item ${cmpVer(vt, cur) === 0 ? "cl-cur" : ""}"><div class="cl-head"><b>Version ${esc(v.version)}</b> <span>${esc(v.title || "")}</span> ${tag}
      <span class="muted small">${esc(v.date ? DTF_NZ_DATE_UTC.format(new Date(v.date + "T00:00:00Z")) : "")}</span></div>
      <ul>${(v.changes || []).map((c) => `<li>${esc(c).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</li>`).join("")}</ul></div>`;
  }).join("")}</div>` : '<div class="empty">No change list found.</div>') + `</div>`;
  return html;
}
versionsPage.after = () => {
  wireAppSettings();
  $$("[data-back]", APP).forEach((b) => b.addEventListener("click", () => openUpdate(true, b.dataset.back)));
};
function version_tuple(v) { return String(v || "0").split(".").map((x) => parseInt(x, 10) || 0); }
function cmpVer(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }

// ------------------------------------------------------------------ automatic updates: watch for new data
let AUTO_LAST = null, AUTO_TIMER = null;
let LOAD_ASKED = null;   // the automatic load whose question was already shown (closing it doesn't bring it back)
async function autoPoll(soon) {
  clearTimeout(AUTO_TIMER);
  if (document.hidden) return;
  let a = null;
  try { a = await (await fetch("/api/auto")).json(); } catch (e) { /* viewer not reachable */ }
  if (a) {
    const ind = $("#auto-ind");
    if (ind) {
      const on = a.settings && a.settings.enabled;
      ind.hidden = !on && a.state !== "updating";
      ind.className = "auto-ind " + (a.state || "");
      ind.title = on ? `Automatic updates on · ${a.message || ""}` : "";
      ind.innerHTML = a.state === "updating" || a.job === "running" && a.running ? '<span class="spin"></span> Updating' : "● Auto";
    }
    if (AUTO_LAST && a.db === AUTO_LAST.db && a.loaded_at && a.loaded_at !== AUTO_LAST.loaded_at && !$("#load-ov") && !window.UPD_BUSY) {
      clearDataCaches();
      await refreshStatus();
      $("#db-banner").insertAdjacentHTML("afterbegin", `<div class="banner" id="auto-banner"><span>✓ Updated from your save — game date <b>${fDate(a.game_date)}</b>.</span>
        <span><button class="btn primary" onclick="document.getElementById('auto-banner').remove();render()">Show the new data</button>
        <button class="btn" onclick="this.closest('.banner').remove()">Later</button></span></div>`);
      if ($("#auto-box")) drawAutoBox();
    }
    AUTO_LAST = a;
    // an automatic load found a different player or save: show the question
    if (a.job === "confirm" && a.job_auto && !$("#load-ov") && LOAD_ASKED !== a.job_started) { LOAD_ASKED = a.job_started; openLoad(true); }
  }
  const fast = a && (a.state === "updating" || a.state === "waiting" || a.running);
  AUTO_TIMER = setTimeout(autoPoll, soon || fast ? 2500 : 10000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && STATUS) autoPoll(); });
document.addEventListener("click", (e) => { if (e.target.closest("#auto-ind")) location.hash = "#/databases"; });

// ------------------------------------------------------------------ export any table to CSV
function tableToCsv(tbl) {
  const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
  return "\ufeff" + tableMatrix(tbl).map((r) => r.map(q).join(",")).join("\r\n");
}
function csvName(tbl) {
  const p = tbl.closest(".panel"), h2 = p && p.querySelector(".panel-head h2"), h1 = $("#app h1");
  const name = [h1 && h1.innerText, h2 && h2.innerText].filter(Boolean).join(" - ") || "table";
  return name.replace(/[\\/:*?"<>|▾▸]+/g, "").replace(/\s+/g, " ").trim().slice(0, 90) + ".csv";
}
// one export button per table: in the panel's heading when the panel holds just that table, otherwise just above it.
// List pages already have "Export CSV" at the top (every matching row), so their table doesn't get a second one.
const ICON_DL = `<svg class="ic-dl" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8m0 0L4.8 6.8M8 10l3.2-3.2M3 13h10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function addCsvButtons(root) {
  const pageExport = root.querySelector("a.btn-csv[href^='/api/export/']");
  for (const tbl of root.querySelectorAll("table.data:not([data-csv]), table.raw-grid:not([data-csv])")) {
    tbl.dataset.csv = "1";
    if (!tbl.tHead || !tbl.tHead.rows.length) continue;
    if (tbl.parentElement.closest("table")) continue;      // a small table folded out inside another table's row
    const own = tbl.parentElement;
    const wrap = own && own.matches(".tbl-wrap, .wide-wrap, .grid-scroll") ? own : tbl;
    if (wrap.previousElementSibling && wrap.previousElementSibling.classList.contains("csv-bar")) continue;
    const paged = !!(wrap.parentNode && wrap.parentNode.querySelector(":scope > .pager"));
    const nRows = tbl.tBodies[0] ? [...tbl.tBodies[0].rows].filter((r) => !(r.cells.length === 1 && r.cells[0].colSpan > 1)).length : 0;
    // long tables scroll inside themselves with the headings kept in view
    if (wrap.classList.contains("tbl-wrap") && nRows > 30 && !tbl.closest(".panel.tall, .rpanel, .hcard")) wrap.classList.add("long");
    if (paged && pageExport) continue;
    const btn = document.createElement("button");
    btn.className = "btn btn-csv sm"; btn.type = "button";
    btn._tbl = tbl;
    btn.innerHTML = ICON_DL + "CSV";
    btn.dataset.tip = paged ? "Download the rows on this page as a spreadsheet (CSV) file" : "Download this table as you see it (its columns and filtered rows) as a spreadsheet (CSV) file";
    btn.onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([tableToCsv(tbl)], { type: "text/csv;charset=utf-8" }));
      a.download = csvName(tbl); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    // a quick filter for tables with plenty of rows (not those with their own filters)
    let tool = btn;
    if (nRows >= 25 && tbl.classList.contains("data") && !tbl.matches(".nofilter, .fin-detail, .hm-table, .fc-table, .fy, .fd-pay")) {
      tool = document.createElement("span");
      tool.className = "tbl-tools";
      tool.innerHTML = `<span class="tf"><input type="search" class="tbl-filter" placeholder="Search this table" aria-label="Search this table"><span class="tf-n muted small"></span></span>`;
      tool.querySelector("input")._tbl = tbl;
      tool.appendChild(btn);
    }
    const panel = tbl.closest(".panel"), head = panel && panel.querySelector(":scope > .panel-head");
    const alone = panel && [...panel.querySelectorAll("table.data, table.raw-grid")].filter((t) => !t.parentElement.closest("table")).length === 1;
    const prev = wrap.previousElementSibling;
    const intoHead = (h) => {   // the panel's heading row, on the right
      let right = h.querySelector(":scope > .ph-right");
      if (!right) {
        right = document.createElement("div"); right.className = "ph-right";
        const note = h.querySelector(":scope > .note"); if (note) right.appendChild(note);
        h.appendChild(right);
      }
      right.appendChild(tool);
    };
    if (head && alone && !head.querySelector(".btn-csv")) { intoHead(head); continue; }
    if (prev && prev.classList.contains("panel-head") && !prev.querySelector(".btn-csv")) { intoHead(prev); continue; }
    if (prev && (/^H[2-4]$/.test(prev.tagName) || prev.classList.contains("rp-h")) && !prev.querySelector(".btn-csv")) {   // on the table's own heading line
      prev.classList.add("csv-h"); prev.appendChild(tool);
      continue;
    }
    const bar = document.createElement("div");
    bar.className = "csv-bar"; bar.appendChild(tool);
    wrap.parentNode.insertBefore(bar, wrap);
  }
}
// sortable column headings can be reached with Tab and sorted with Enter or Space
function markSortable(root) {
  for (const tbl of root.querySelectorAll("table.data:not([data-kb])")) {
    tbl.dataset.kb = "1";
    if (!tbl.tHead || !tbl.tHead.rows.length) continue;
    const row = tbl.tHead.rows[tbl.tHead.rows.length - 1];
    for (const th of row.cells) {
      const server = th.hasAttribute("data-sort"), client = !tbl.classList.contains("nosort") && th.colSpan === 1 && th.textContent.trim();
      if (!server && !client) continue;
      th.tabIndex = 0;
      if (th.classList.contains("sorted")) th.setAttribute("aria-sort", /▲/.test(th.textContent) ? "ascending" : "descending");
    }
  }
}
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("table.data > thead th[tabindex]")) { e.preventDefault(); e.target.click(); }
});
let APP_ENH_PENDING = false;
const APP_MO = new MutationObserver((records) => {
  for (const rec of records) {
    const t = rec.target;
    if (!t || t instanceof SVGElement || (t.closest && t.closest("svg, .ch-hover, .vz-tip"))) continue;
    for (const n of rec.addedNodes) {
      if (n.nodeType === 1 && !(n instanceof SVGElement) && !n.classList.contains("vz-tip") && !n.classList.contains("ch-hover")) {
        if (!APP_ENH_PENDING) {
          APP_ENH_PENDING = true;
          queueMicrotask(() => {
            APP_ENH_PENDING = false;
            addCsvButtons(APP); markSortable(APP); clEnhance(APP); clCatchUp(APP);
            APP.querySelectorAll(".tr-filter:not([data-on])").forEach((b) => { b.dataset.on = "1"; trFilterApply(b); });
            APP_MO.takeRecords();
          });
        }
        return;
      }
    }
  }
});
APP_MO.observe(APP, { childList: true, subtree: true });

// ------------------------------------------------------------------ 16.8: move and resize the columns of any table
// Drag a column heading sideways to move the column; drag the edge of a heading to make it wider or narrower (double-click
// the edge for its natural width). Each table remembers its own layout, and the sort you last picked, in this browser:
// the same table on every horse, race or racecourse shares one layout. "Reset columns" by the table puts it back.
const CL_STORE = "hrm.colLayouts";
let CL_CACHE = null;
function clAll() {
  if (CL_CACHE !== null) return CL_CACHE;
  try { CL_CACHE = JSON.parse(localStorage.getItem(CL_STORE) || "{}") || {}; } catch (e) { CL_CACHE = {}; }
  return CL_CACHE;
}
function clWrite(all) {
  CL_CACHE = all;
  try { localStorage.setItem(CL_STORE, JSON.stringify(all)); } catch (e) { /* this visit only */ }
}
function clHeadRow(tbl) { return tbl.tHead && tbl.tHead.rows.length ? tbl.tHead.rows[tbl.tHead.rows.length - 1] : null; }
function clLabel(th) {
  const c = th.cloneNode(true);
  c.querySelectorAll(".sarr, .cl-rs, .cl-mbtn").forEach((x) => x.remove());
  return c.textContent.replace(/[▲▼]/g, "").replace(/\s+/g, " ").trim();
}
function clGet(tbl) { return (tbl.dataset.clk && clAll()[tbl.dataset.clk]) || clDefaults(tbl); }
// a table's standard layout before you change it: some columns start hidden (data-cl-hide, 16.9.6)
function clDefaults(tbl) {
  const want = tbl.dataset.clHide ? tbl.dataset.clHide.split("|") : [];
  if (!want.length || !tbl.dataset.clMove) return {};
  const ids = new Set(clIds(tbl));
  const h = want.filter((id) => ids.has(id));
  return h.length && h.length < ids.size ? { h } : {};
}
function clRemember(tbl, patch) {
  if (!tbl.dataset.clk) return;
  const all = clAll(), cur = Object.assign({}, all[tbl.dataset.clk] || clDefaults(tbl));
  for (const [k, v] of Object.entries(patch)) { if (v === undefined || (typeof v === "object" && v && !Array.isArray(v) && !Object.keys(v).length)) delete cur[k]; else cur[k] = v; }
  if (Object.keys(cur).length) all[tbl.dataset.clk] = Object.assign(cur, { t: Date.now() }); else delete all[tbl.dataset.clk];
  // keep the most recent 400 layouts
  const keys = Object.keys(all);
  if (keys.length > 400) keys.sort((a, b) => (all[a].t || 0) - (all[b].t || 0)).slice(0, keys.length - 400).forEach((k) => delete all[k]);
  clWrite(all);
  clResetShow(tbl);
}
// can the columns be moved? Not when headings span several columns or cells span several rows
function clMovable(tbl, n) {
  for (const sec of [tbl.tHead, ...tbl.tBodies, tbl.tFoot]) {
    if (!sec) continue;
    for (const tr of sec.rows) {
      if (sec === tbl.tHead && tr !== clHeadRow(tbl)) return false;
      const fold = sec !== tbl.tHead && tr.cells.length === 1 && tr.cells[0].colSpan > 1;
      if (fold) continue;
      if (tr.cells.length !== n) return false;
      for (const c of tr.cells) if (c.colSpan > 1 || c.rowSpan > 1) return false;
    }
  }
  return true;
}
function clOrderRows(tbl, ids) {
  const row = clHeadRow(tbl), cur = [...row.cells].map((th) => th.dataset.cid);
  const perm = ids.map((id) => cur.indexOf(id));
  if (perm.some((i) => i < 0) || perm.every((i, k) => i === k)) return;
  for (const sec of [tbl.tHead, ...tbl.tBodies, tbl.tFoot]) {
    if (!sec) continue;
    for (const tr of sec.rows) {
      if (tr.cells.length !== cur.length) continue;
      const cells = [...tr.cells];
      perm.forEach((i) => tr.appendChild(cells[i]));
      tr._clOk = true;
    }
  }
  tbl.classList.toggle("cl-moved", ids.some((id, i) => id !== tbl._clOrig[i]));
}
// rows a page adds to a table later ("show more", a filter redrawing the rows) come in the usual column order: put them in yours
function clCatchUp(root) {
  for (const tbl of root.querySelectorAll("table.data.cl-moved")) {
    const row = clHeadRow(tbl), cur = [...row.cells].map((th) => th.dataset.cid), perm = cur.map((id) => tbl._clOrig.indexOf(id));
    for (const sec of [...tbl.tBodies, tbl.tFoot]) {
      if (!sec) continue;
      for (const tr of sec.rows) {
        if (tr._clOk || tr.cells.length !== cur.length) continue;
        const cells = [...tr.cells];
        perm.forEach((i) => tr.appendChild(cells[i]));
        tr._clOk = true;
      }
    }
  }
}
function clUnfreeze(tbl) {
  const cg = tbl.querySelector(":scope > colgroup.cl-cg");
  if (cg) cg.remove();
  tbl.classList.remove("cl-fixed"); tbl.style.width = ""; tbl.style.minWidth = "";
}
// fix every column at its current (or saved) width so one can be dragged without the others jumping
function clFreeze(tbl, widths) {
  const row = clHeadRow(tbl);
  const hid = new Set(tbl.dataset.clMove ? clGet(tbl).h || [] : []);
  if (!tbl.getBoundingClientRect().width) return false;      // not on screen: nothing to measure
  const ws = [...row.cells].map((th) => (hid.has(th.dataset.cid) ? 0 : Math.max(36, Math.round((widths && widths[th.dataset.cid]) || th.getBoundingClientRect().width))));
  if (!ws.some((w) => w > 36)) return false;
  clUnfreeze(tbl);
  const cg = document.createElement("colgroup");
  cg.className = "cl-cg";
  ws.forEach((w) => { const c = document.createElement("col"); c.style.width = w + "px"; cg.appendChild(c); });
  tbl.insertBefore(cg, tbl.firstChild);
  tbl.classList.add("cl-fixed");
  tbl.style.minWidth = "0"; tbl.style.width = ws.reduce((a, b) => a + b, 0) + "px";
  return true;
}
function clApply(tbl) {
  const L = clGet(tbl), row = clHeadRow(tbl);
  clUnfreeze(tbl);
  const ids = [...row.cells].map((th) => th.dataset.cid);
  if (L.o && tbl.dataset.clMove) {
    const want = L.o.filter((id) => ids.includes(id));
    ids.forEach((id, i) => { if (!want.includes(id)) want.splice(Math.min(i, want.length), 0, id); });      // columns new since it was saved
    clOrderRows(tbl, want);
  }
  if (L.w && Object.keys(L.w).some((id) => ids.includes(id))) {
    if (!tbl.getBoundingClientRect().width) { CL_RO.observe(tbl); return; }      // not on screen yet (a closed tab): when it shows
    // natural widths first, then the ones you set
    const nat = {};
    [...row.cells].forEach((th) => { nat[th.dataset.cid] = th.getBoundingClientRect().width; });
    clFreeze(tbl, Object.assign(nat, L.w));
  }
}
const CL_RO = new ResizeObserver((list) => {
  for (const en of list) {
    if (!en.contentRect.width) continue;
    CL_RO.unobserve(en.target);
    if (!en.target.classList.contains("cl-fixed")) clApply(en.target);
  }
});
function clEnhance(root) {
  for (const tbl of root.querySelectorAll("table.data:not([data-cl])")) {
    tbl.dataset.cl = "1";
    const row = clHeadRow(tbl);
    if (!row || row.cells.length < 2 || tbl.parentElement.closest("table") || tbl.classList.contains("nocl")) continue;
    if (tbl.querySelector(":scope > colgroup:not(.cl-cg)")) continue;      // tables that set their own column widths
    const seen = {};
    const ids = [...row.cells].map((th, i) => {
      let id = th.dataset.cid || clLabel(th) || "#" + i;      // a page can name a column that changes its heading (a session's date)
      if (seen[id]) id += "~" + ++seen[id]; else seen[id] = 1;
      th.dataset.cid = id;
      return id;
    });
    tbl.dataset.clk = (location.hash.split("?")[0] || "#/").replace(/\/-?\d+(?=\/|$)/g, "/:id") + "|" + ids.join("|");
    tbl._clOrig = ids.slice();
    if (clMovable(tbl, ids.length)) { tbl.dataset.clMove = "1"; tbl.classList.add("cl-move"); }
    for (const th of row.cells) {
      if (th.querySelector(":scope > .cl-rs")) continue;
      const h = document.createElement("span");
      h.className = "cl-rs"; h.title = "Drag to resize · double-click for its natural width";
      th.appendChild(h);
    }
    const L = clGet(tbl);
    if (L.o || L.w || L.h) clApply(tbl);
    clResetShow(tbl);
    clTools(tbl);
    clStyleApply(tbl);
    // the sort, filters, groups, pinned rows, totals and colour scales you last picked (16.9)
    if (clNeedsRefresh(L)) clRefresh(tbl);
  }
}
// "Reset columns" beside the table's CSV button, while its layout has been changed
function clResetShow(tbl) {
  let b = tbl._clReset;
  const L = clAll()[tbl.dataset.clk] || {}, on = Object.keys(L).some((k) => k !== "t");     // (only once you've changed it)
  if (!b && on) {
    b = document.createElement("button");
    b.type = "button"; b.className = "btn sm cl-reset";
    b.textContent = "Reset table";
    b.dataset.tip = "Put this table back as standard: its columns, sort, filters, groups, totals and colours";
    b.onclick = () => { const all = clAll(); delete all[tbl.dataset.clk]; clWrite(all); render(); };
    tbl._clReset = b;
    const csv = [...document.querySelectorAll(".btn-csv")].find((x) => x._tbl === tbl);
    const wrap = tbl.closest(".tbl-wrap, .wide-wrap, .grid-scroll") || tbl;
    if (csv) csv.parentNode.insertBefore(b, csv);
    else { const bar = document.createElement("div"); bar.className = "csv-bar"; bar.appendChild(b); wrap.parentNode.insertBefore(bar, wrap); }
  }
  if (b) b.hidden = !on;
}
// dragging: a heading's edge resizes; the heading itself moves the column
let CL_DRAG = null, CL_EAT_CLICK = false;
document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const rs = e.target.closest && e.target.closest("table.data .cl-rs");
  const th = e.target.closest && e.target.closest("table.data > thead th[data-cid]");
  if (!th) return;
  const tbl = th.closest("table");
  if (rs) {
    e.preventDefault(); e.stopPropagation();
    if (!tbl.classList.contains("cl-fixed") && !clFreeze(tbl)) return;
    const i = [...th.parentNode.cells].indexOf(th), col = tbl.querySelector(":scope > colgroup.cl-cg").children[i];
    CL_DRAG = { kind: "size", tbl, th, col, x: e.clientX, w: parseFloat(col.style.width), tw: parseFloat(tbl.style.width) };
    document.body.classList.add("cl-sizing");
    return;
  }
  if (!tbl.dataset.clMove || e.target.closest("a, button, input, select, label")) return;
  CL_DRAG = { kind: "move-wait", tbl, th, x: e.clientX, y: e.clientY };
}, true);
document.addEventListener("pointermove", (e) => {
  const d = CL_DRAG;
  if (!d) return;
  if (d.kind === "size") {
    const w = Math.max(36, Math.round(d.w + e.clientX - d.x));
    d.col.style.width = w + "px"; d.tbl.style.width = d.tw + (w - d.w) + "px"; d.nw = w;
    return;
  }
  if (d.kind === "move-wait") {
    if (Math.abs(e.clientX - d.x) < 8 || Math.abs(e.clientX - d.x) < Math.abs(e.clientY - d.y)) return;
    d.kind = "move";
    try { window.getSelection().removeAllRanges(); } catch (er) { /* none */ }
    d.th.classList.add("cl-dragging");
    document.body.classList.add("cl-moving");
    d.mark = document.createElement("div"); d.mark.className = "cl-mark"; document.body.appendChild(d.mark);
    d.ghost = document.createElement("div"); d.ghost.className = "cl-ghost"; d.ghost.textContent = clLabel(d.th) || "Column"; document.body.appendChild(d.ghost);
  }
  if (d.kind === "move") {
    const cells = [...d.th.parentNode.cells];
    let at = cells.length;
    for (let i = 0; i < cells.length; i++) { const r = cells[i].getBoundingClientRect(); if (e.clientX < r.left + r.width / 2) { at = i; break; } }
    d.at = at;
    const ref = cells[Math.min(at, cells.length - 1)].getBoundingClientRect(), tr = d.tbl.getBoundingClientRect();
    const x = at < cells.length ? ref.left : ref.right;
    Object.assign(d.mark.style, { left: x - 1 + "px", top: Math.max(0, tr.top) + "px", height: Math.min(window.innerHeight, tr.bottom) - Math.max(0, tr.top) + "px" });
    Object.assign(d.ghost.style, { left: e.clientX + 12 + "px", top: e.clientY + 8 + "px" });
    // scroll a wide table sideways near its edges
    const wrap = d.tbl.closest(".wide-wrap, .tbl-wrap, .grid-scroll");
    if (wrap) { const wr = wrap.getBoundingClientRect(); if (e.clientX > wr.right - 40) wrap.scrollLeft += 18; else if (e.clientX < wr.left + 40) wrap.scrollLeft -= 18; }
  }
});
document.addEventListener("pointerup", () => {
  const d = CL_DRAG;
  CL_DRAG = null;
  if (!d) return;
  document.body.classList.remove("cl-sizing", "cl-moving");
  if (d.kind === "size") {
    CL_EAT_CLICK = true; setTimeout(() => (CL_EAT_CLICK = false), 0);
    if (d.nw) { const w = Object.assign({}, clGet(d.tbl).w || {}); w[d.th.dataset.cid] = d.nw; clRemember(d.tbl, { w }); clStyleApply(d.tbl); }
    return;
  }
  if (d.kind !== "move") return;
  d.th.classList.remove("cl-dragging"); d.mark.remove(); d.ghost.remove();
  CL_EAT_CLICK = true; setTimeout(() => (CL_EAT_CLICK = false), 0);
  const row = d.th.parentNode, ids = [...row.cells].map((x) => x.dataset.cid), from = ids.indexOf(d.th.dataset.cid);
  let to = d.at === undefined ? from : d.at;
  if (to > from) to--;
  if (to === from) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  const frozen = d.tbl.classList.contains("cl-fixed");
  const widths = {}; if (frozen) [...row.cells].forEach((th, i) => { widths[th.dataset.cid] = parseFloat(d.tbl.querySelector(":scope > colgroup.cl-cg").children[i].style.width); });
  clUnfreeze(d.tbl);
  clOrderRows(d.tbl, ids);
  if (frozen) clFreeze(d.tbl, widths);
  clRemember(d.tbl, { o: ids });
  clStyleApply(d.tbl);
});
document.addEventListener("click", (e) => { if (CL_EAT_CLICK && e.target.closest("thead")) { e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener("dblclick", (e) => {
  const rs = e.target.closest && e.target.closest("table.data .cl-rs");
  if (!rs) return;
  const th = rs.closest("th"), tbl = th.closest("table"), w = Object.assign({}, clGet(tbl).w || {});
  delete w[th.dataset.cid];
  clRemember(tbl, { w });
  clApply(tbl);
});
// quick filter: hide rows that don't contain the text (a row's fold-out goes with it); Esc clears
function filterTable(inp) {
  const tbl = inp._tbl, q = inp.value.trim().toLowerCase();
  if (!tbl || !tbl.tBodies[0]) return;
  if (tbl.dataset.clk && !clPaged(tbl)) { tbl._q = q; tbl._qInp = inp; clRefresh(tbl); return; }
  const rows = [...tbl.tBodies[0].rows];
  const ops = [];
  let shown = 0, total = 0, keep = true;
  for (const tr of rows) {
    const fold = tr.cells.length === 1 && tr.cells[0].colSpan > 1;
    if (fold) { if (!keep) ops.push([tr, true, true]); continue; }
    total++;
    keep = !q || (tr.textContent || "").toLowerCase().includes(q);
    ops.push([tr, false, !keep]);
    if (keep) shown++;
  }
  for (const [tr, fold, hide] of ops) {
    if (fold) tr.hidden = true;
    else tr.classList.toggle("tf-out", hide);
  }
  tbl.classList.toggle("filtering", !!q);
  inp.parentNode.querySelector(".tf-n").textContent = q ? `${fNum(shown)} of ${fNum(total)}` : "";
}
const filterTableDebounced = debounce(filterTable, 100);
document.addEventListener("input", (e) => { if (e.target.classList && e.target.classList.contains("tbl-filter")) filterTableDebounced(e.target); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target.classList && e.target.classList.contains("tbl-filter")) { e.target.value = ""; filterTable(e.target); } });

// ------------------------------------------------------------------ awards (season awards; Group and Listed race wins are left out)
async function awardsPage(q) {
  const d = await api("awards");
  const view = q.view || "years", grp = q.group || "all";
  const mine = new Set(((STATUS && STATUS.my_stables) || []).map((x) => x.id));
  const meId = (STATUS && STATUS.player || {}).id;
  const linkFor = (x) => (x.etype === "horse" ? L.horse(x.eid, x.name) : x.etype === "person" ? L.person(x.eid, x.name) : L.stable(x.eid, x.name));
  const isMine = (x) => (x.etype === "person" && x.eid === meId) || (x.etype === "stable" && mine.has(x.eid)) || (x.stable_id && mine.has(x.stable_id) && x.etype === "horse");
  const tabs = `<div class="filters">${viewSeg("view", q, [["years", "Year by year"], ["winners", "Most awards"]], "years")}
    ${view === "years" ? select("group", q, [["all", "Any award"]].concat(d.groups.map((g) => [g.key, g.title]))) : ""}
    <span class="help">Season awards only — Group 1, 2, 3 and Listed race wins are not included. Your own wins are highlighted.</span></div>`;
  let html = `<div class="page-head"><div><h1>Awards</h1><div class="sub">Winners of the season awards, year on year${d.years.length ? ` · ${d.years[d.years.length - 1]}–${d.years[0]}` : ""}</div></div></div>`;
  html += `<section class="panel">${tabs}`;
  if (!d.groups.length) return html + `<div class="empty">No awards in this database.</div></section>`;
  if (view === "winners") {
    html += table([
      { h: "#", cls: "num", f: (x) => fNum(d.winners.indexOf(x) + 1) },
      { h: "Winner", f: (x) => `${linkFor({ etype: x.etype, eid: x.id, name: x.name })} <span class="muted small">${x.etype}</span>` },
      { h: "Awards won", cls: "num", f: (x) => `<b>${fNum(x.wins)}</b>` },
      { h: "Which", f: (x) => x.awards.map(([n, c]) => `${esc(n)}${c > 1 ? ` ×${c}` : ""}`).join(" · ") },
      { h: "Years", f: (x) => esc(x.years.join(", ")) },
    ], d.winners.slice(0, 300), { rowClass: (x) => (isMine({ etype: x.etype, eid: x.id }) ? "me" : "") });
    return html + `<div class="help">Counts first places only (Hall of Fame nominations and Worst Horse of the Year aren't counted).</div></section>`;
  }
  html += `</section>`;
  for (const g of d.groups.filter((g) => grp === "all" || g.key === grp)) {
    const ys = d.years.filter((y) => g.awards.some((a) => a.years[String(y)]));
    const multi = g.key === "hof";
    const cell = (a, y) => {
      const list = a.years[String(y)] || [];
      if (!list.length) return '<span class="muted">—</span>';
      if (multi) return list.map((x) => `<div class="aw ${isMine(x) ? "aw-me" : ""}" title="${esc(x.description || "")}">${linkFor(x)}</div>`).join("");
      const w = list.find((x) => (x.rank || 1) === 1) || list[0];
      const rest = list.filter((x) => x !== w);
      const tip = [w.description, ...rest.map((x) => `${ord(x.rank)}: ${x.name}${x.value ? " (" + fMoneyShort(x.value) + ")" : ""}`)].filter(Boolean).join("\n");
      return `<div class="aw ${isMine(w) ? "aw-me" : ""}" title="${esc(tip)}">${linkFor(w)}
        <div class="aw-sub">${w.stable ? esc(w.stable) : ""}${w.value ? `${w.stable ? " · " : ""}${fMoneyShort(w.value)}` : ""}${rest.length ? ` · <span class="muted">+${rest.length} runner${rest.length > 1 ? "s" : ""}-up</span>` : ""}</div></div>`;
    };
    html += `<div style="margin-top:16px">` + panel(g.title, table([{ h: "Award", cls: "nowrap", f: (a) => `<b>${esc(a.label)}</b>` }]
      .concat(ys.map((y) => ({ h: String(y), f: (a) => cell(a, y) }))), g.awards, { wide: ys.length > 5 }),
      g.key === "hof" ? "Inductees and nominees each year" : "Hover a winner for the award details and runners-up") + `</div>`;
  }
  return html;
}

// ------------------------------------------------------------------ dark mode
// Builds the dark version of every rule in app.css that uses a light colour: backgrounds become dark,
// dark text becomes light, light borders become dim. Done once when the page loads, so new styles follow automatically.
function hexRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, sat, l];
}
function hslRgb(h, sat, l) {
  if (!sat) return [l, l, l].map((v) => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}
function darkColour(rgb, a, kind) {
  let [h, sat, l] = rgbHsl(...rgb);
  if (kind === "bg") {
    if (l >= 0.85) { l = 0.11 + (1 - l) * 0.9; sat = Math.min(sat, 0.3); }
    else if (l >= 0.6) { l = 0.2 + (0.85 - l) * 0.3; sat *= 0.7; }
    else return null;
  } else if (kind === "fg") {
    if (l < 0.4) l = 0.9 - l * 0.5;
    else if (l < 0.62) l = Math.max(l, 0.7);
    else return null;
  } else {
    if (l >= 0.7) { l = 0.24 + (1 - l) * 0.3; sat = Math.min(sat, 0.3); }
    else return null;
  }
  const [r, g, b] = hslRgb(h, sat, l);
  return a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`;
}
function darkValue(val, kind) {
  let changed = false;
  let out = val.replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(([^)]+)\)/g, (m, inner) => {
    let rgb, a = 1;
    if (m[0] === "#") rgb = hexRgb(m);
    else { const p = inner.split(/[ ,/]+/).filter(Boolean).map(Number); rgb = p.slice(0, 3); if (p.length > 3) a = p[3]; }
    const d = darkColour(rgb, a, kind);
    if (!d) return m;
    changed = true; return d;
  });
  if (kind === "fg" && /var\(--navy\)/.test(out)) { out = out.replace(/var\(--navy\)/g, "#d6e4ff"); changed = true; }
  return changed ? out : null;
}
function darkRules(rules) {
  let css = "";
  for (const r of rules) {
    if (r.type === CSSRule.MEDIA_RULE) { const inner = darkRules(r.cssRules); if (inner) css += `@media ${r.conditionText || r.media.mediaText} {${inner}}\n`; continue; }
    if (r.type !== CSSRule.STYLE_RULE || !r.selectorText || r.selectorText.startsWith("html.dark")) continue;
    let decl = "";
    for (let i = 0; i < r.style.length; i++) {
      const prop = r.style[i];
      if (prop.startsWith("--")) continue;
      const kind = /^background/.test(prop) ? "bg" : prop === "color" || prop === "fill" || prop === "caret-color" ? "fg" : /^(border|outline|box-shadow|stroke|text-decoration)/.test(prop) ? "line" : null;
      if (!kind) continue;
      const v = darkValue(r.style.getPropertyValue(prop), kind);
      if (v) decl += `${prop}: ${v}${r.style.getPropertyPriority(prop) ? " !important" : ""}; `;
    }
    if (!decl) continue;
    const sel = r.selectorText.split(",").map((x) => {
      x = x.trim();
      if (x.startsWith(":root")) return "html.dark";
      if (/^html\b/.test(x)) return x.replace(/^html/, "html.dark");
      return "html.dark " + x;
    }).join(", ");
    css += `${sel} { ${decl}}\n`;
  }
  return css;
}
function buildDarkCss() {
  if ($("#dark-css")) return;
  let css = "";
  for (const sh of document.styleSheets) {
    if (!sh.href || !/\/app\.css/.test(sh.href)) continue;
    try { css += darkRules(sh.cssRules); } catch (e) { /* not readable */ }
  }
  const st = document.createElement("style");
  st.id = "dark-css"; st.textContent = css;
  document.head.appendChild(st);
}
function themeMode() { try { return localStorage.getItem("hrm.theme") || "light"; } catch (e) { return "light"; } }
function applyTheme(mode) {
  const dark = mode === "dark" || (mode === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) buildDarkCss();
  const darkSt = $("#dark-css");
  if (darkSt) darkSt.disabled = !dark;
  document.documentElement.classList.toggle("dark", dark);
  if (window.hrmColours) window.hrmColours();   // each mode has its own custom colours
  if ($("#colour-box")) drawColours();
  // charts pick their line colours for the mode when drawn, so redraw any on screen
  $$(".chartbox").forEach((b) => { if (CHARTS[b.id]) b.innerHTML = chartInner(b.id); });
}
// ------------------------------------------------------------------ your own colours (Settings > Colours), one set for light mode and one for dark
const COLOUR_KEYS = [["accent", "Accent", "Buttons, links, selected tabs", "--blue"], ["header", "Top bar", "The bar across the top", "--header"],
  ["heading", "Headings", "Big numbers and section titles", "--heading"], ["bg", "Page background", "Behind the cards", "--bg"],
  ["panel", "Cards", "Panels, tables and menus", "--panel"], ["line", "Lines", "Borders and table lines", "--line"], ["win", "Winning rows", "Rows for wins", "--win"]];
const COLOUR_PRESETS = {
  light: [["Standard", {}], ["Racing green", { accent: "#1f7a4d", header: "#0f3b2a", heading: "#0f3b2a" }], ["Royal purple", { accent: "#6b46c1", header: "#2d1b5e", heading: "#2d1b5e" }],
    ["Crimson", { accent: "#b91c1c", header: "#3b0a0a", heading: "#5a1010" }], ["Ocean", { accent: "#0e7490", header: "#073a4b", heading: "#073a4b" }],
    ["Warm", { accent: "#c2410c", header: "#3a2414", heading: "#3a2414", bg: "#f4efe7" }], ["Light top bar", { header: "#ffffff", bg: "#eef1f5" }]],
  dark: [["Standard", {}], ["Racing green", { accent: "#4cc38a", header: "#0c2a1e", heading: "#c9f0dc" }], ["Royal purple", { accent: "#a78bfa", header: "#1f1340", heading: "#e4dcff" }],
    ["Crimson", { accent: "#ff6b6b", header: "#2a0c0c", heading: "#ffd9d9" }], ["Ocean", { accent: "#38bdf8", header: "#06283a", heading: "#d3f1ff" }],
    ["Warm", { accent: "#fb923c", header: "#2a1a0e", heading: "#ffe6cf" }], ["Black", { header: "#000000", bg: "#000000", panel: "#0d0f14", line: "#1f2430" }]],
};
function colourMode() { return document.documentElement.classList.contains("dark") ? "dark" : "light"; }
function getColours() { try { return JSON.parse(localStorage.getItem("hrm.colours") || "{}"); } catch (e) { return {}; } }
function setColours(mode, c) {
  const all = getColours();
  if (c && Object.keys(c).length) all[mode] = c; else delete all[mode];
  try { localStorage.setItem("hrm.colours", JSON.stringify(all)); } catch (e) { /* this session only */ }
  if (window.hrmColours) window.hrmColours();
}
// the colour now in use, as #rrggbb (for the colour pickers)
function cssHexMap(vars) {
  const rootCs = getComputedStyle(document.documentElement);
  const out = {}, unresolved = [];
  const toHex = (s) => {
    s = s.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) return "#" + s.slice(1).split("").map((c) => c + c).join("").toLowerCase();
    const m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
    if (m) return "#" + m.slice(1, 4).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("");
    return null;
  };
  for (const v of vars) {
    let val = rootCs.getPropertyValue(v).trim(), guard = 4;
    while (guard-- > 0 && /^var\(\s*(--[^),\s]+)/.test(val)) val = rootCs.getPropertyValue(RegExp.$1).trim();
    const hex = toHex(val);
    if (hex) out[v] = hex; else unresolved.push(v);
  }
  if (unresolved.length) {
    const frag = document.createDocumentFragment();
    const probes = unresolved.map((v) => { const sp = document.createElement("span"); sp.style.display = "none"; sp.style.color = `var(${v})`; frag.appendChild(sp); return [v, sp]; });
    document.body.appendChild(frag);
    for (const [v, sp] of probes) {
      const m = getComputedStyle(sp).color.match(/\d+(\.\d+)?/g) || [0, 0, 0];
      out[v] = "#" + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("");
    }
    for (const [, sp] of probes) sp.remove();
  }
  return out;
}
function drawColours() {
  const box = $("#colour-box");
  if (!box) return;
  const mode = colourMode(), mine = getColours()[mode] || {};
  const needVars = COLOUR_KEYS.filter(([k]) => !mine[k]).map(([, , , v]) => v);
  const hexes = needVars.length ? cssHexMap(needVars) : {};
  box.innerHTML = `<div class="muted small">Changing the colours for <span class="colour-mode">${mode === "dark" ? "dark" : "light"} mode</span>${mode === "dark" ? " · switch to Light above to change those" : " · switch to Dark above to change those"}. Changes show straight away.</div>
    <div class="colour-presets">${COLOUR_PRESETS[mode].map(([name, p], i) => {
      const sw = ["accent", "header", "heading"].map((k) => p[k] || (k === "accent" ? (mode === "dark" ? "#4d8dff" : "#1d63d6") : k === "header" ? "#0a1a3b" : mode === "dark" ? "#d6e4ff" : "#0a1a3b"));
      return `<button data-colpreset="${i}" data-tip="Use the ${esc(name)} colours"><span class="sw">${sw.map((c) => `<i style="background:${c}"></i>`).join("")}</span>${esc(name)}</button>`; }).join("")}</div>
    <div class="colour-grid">${COLOUR_KEYS.map(([k, label, hint, v]) => `<label class="${mine[k] ? "set" : ""}" data-tip="${esc(hint)}"><input type="color" data-colour="${k}" value="${mine[k] || hexes[v]}"><span class="cn">${label}</span><button class="cx" data-colreset="${k}" title="Back to standard">✕</button></label>`).join("")}</div>
    <div style="margin-top:8px"><button class="btn sm" data-colreset="all">Reset ${mode} colours</button></div>`;
}
document.addEventListener("input", (e) => {
  const i = e.target.closest("[data-colour]");
  if (!i) return;
  const mode = colourMode(), c = { ...(getColours()[mode] || {}) };
  c[i.dataset.colour] = i.value;
  setColours(mode, c);
  i.closest("label").classList.add("set");
});
document.addEventListener("click", (e) => {
  const p = e.target.closest("[data-colpreset]"), r = e.target.closest("[data-colreset]");
  if (!p && !r) return;
  e.preventDefault();
  const mode = colourMode();
  if (p) setColours(mode, { ...COLOUR_PRESETS[mode][+p.dataset.colpreset][1] });
  else if (r.dataset.colreset === "all") setColours(mode, {});
  else { const c = { ...(getColours()[mode] || {}) }; delete c[r.dataset.colreset]; setColours(mode, c); }
  drawColours();
});
function setTheme(mode) { try { localStorage.setItem("hrm.theme", mode); } catch (e) { /* this session only */ } applyTheme(mode); }
if (window.matchMedia) matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(themeMode()));
applyTheme(themeMode());

// ------------------------------------------------------------------ fonts
const SYSTEM_FONTS = ["Segoe UI", "Aptos", "Calibri", "Cambria", "Candara", "Consolas", "Constantia", "Corbel", "Arial", "Arial Narrow", "Verdana", "Tahoma",
  "Trebuchet MS", "Georgia", "Times New Roman", "Palatino Linotype", "Book Antiqua", "Century Gothic", "Franklin Gothic Medium", "Garamond",
  "Lucida Sans Unicode", "Bahnschrift", "Sitka Text", "Gill Sans MT", "Rockwell", "Leelawadee UI", "Nirmala UI", "Ebrima", "Segoe Print",
  "Comic Sans MS", "Courier New", "Lucida Console", "Impact"];
const FONT_DEFAULT = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
const FONT_CATS = { sans: "Clean (sans-serif)", condensed: "Narrow", serif: "Serif", mono: "Monospaced", display: "Display & fun", system: "On your computer" };
let FONT_LIST = null;
function fontStack(name, cat) {
  const tail = cat === "serif" ? "Georgia, serif" : cat === "mono" ? "Consolas, monospace" : "system-ui, Arial, sans-serif";
  return `"${name}", ${tail}`;
}
function currentFontName() { try { const f = localStorage.getItem("hrm.font"); return f ? f.split(",")[0].replace(/"/g, "").trim() : "Segoe UI"; } catch (e) { return "Segoe UI"; } }
function setFont(name, cat) {
  const v = name === "Segoe UI" ? FONT_DEFAULT : fontStack(name, cat);
  document.documentElement.style.setProperty("--font", v);
  try { if (name === "Segoe UI") localStorage.removeItem("hrm.font"); else localStorage.setItem("hrm.font", v); } catch (e) { /* this session only */ }
}

// ------------------------------------------------------------------ dropdown with styled items (fonts and colours)
function ddRender(box, cfg) {
  if (box._ddIo) { box._ddIo.disconnect(); box._ddIo = null; }
  const cur = cfg.current();
  const curItem = cfg.groups.flatMap((g) => g.items).find((x) => x.value === cur) || cfg.groups[0].items[0];
  const curStyle = curItem.style || (curItem.lazyFont ? `font-family:${esc(curItem.lazyFont)}` : "");
  box.innerHTML = `<button type="button" class="dd-btn"><span class="dd-cur" style="${curStyle}">${curItem.swatch || ""}${esc(curItem.label)}</span><span class="dd-car">▾</span></button>
    <div class="dd-pop" hidden>${cfg.search ? `<input type="search" class="dd-q" placeholder="${esc(cfg.search)}">` : ""}<div class="dd-list"></div></div>`;
  const pop = box.querySelector(".dd-pop"), list = box.querySelector(".dd-list"), q = box.querySelector(".dd-q");
  let drawn = false;
  const observeFonts = () => {
    if (box._ddIo) { box._ddIo.disconnect(); box._ddIo = null; }
    const items = list.querySelectorAll("[data-font-preview]");
    if (!items.length) return;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const el = en.target;
        el.style.fontFamily = el.dataset.fontPreview;
        el.removeAttribute("data-font-preview");
        io.unobserve(el);
      }
    }, { root: list, rootMargin: "120px 0px" });
    for (const el of items) io.observe(el);
    box._ddIo = io;
  };
  const draw = () => {
    drawn = true;
    const f = q ? q.value.trim().toLowerCase() : "";
    list.innerHTML = cfg.groups.map((g) => {
      const items = g.items.filter((x) => !f || x.label.toLowerCase().includes(f));
      return items.length ? `${g.title ? `<div class="dd-h">${esc(g.title)}</div>` : ""}${items.map((x) => `<button type="button" class="dd-item ${x.value === cur ? "on" : ""}" data-v="${esc(x.value)}"${x.style ? ` style="${x.style}"` : ""}${x.lazyFont ? ` data-font-preview="${esc(x.lazyFont)}"` : ""}>
        ${x.swatch || ""}<span>${esc(x.label)}</span>${x.sub ? `<span class="dd-sub">${esc(x.sub)}</span>` : ""}</button>`).join("")}` : "";
    }).join("") || '<div class="empty">Nothing matches.</div>';
    if (!pop.hidden) observeFonts();
  };
  if (q) q.oninput = draw;
  box.querySelector(".dd-btn").onclick = () => {
    $$(".dd-pop").forEach((p) => { if (p !== pop) p.hidden = true; });
    pop.hidden = !pop.hidden;
    if (!pop.hidden) {
      if (!drawn) draw();
      else observeFonts();
      if (q) q.focus();
      const on = list.querySelector(".on");
      if (on) on.scrollIntoView({ block: "center" });
    }
  };
  list.onclick = (e) => { const it = e.target.closest(".dd-item"); if (!it) return; cfg.onPick(it.dataset.v); ddRender(box, cfg); };
}
document.addEventListener("click", (e) => { if (!e.target.closest(".dd")) $$(".dd-pop").forEach((p) => (p.hidden = true)); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $$(".dd-pop").forEach((p) => (p.hidden = true)); });

const INK_COLOURS = [["", "Standard", null, null], ["black", "Black", "#000000", "#ffffff"], ["charcoal", "Charcoal", "#2b2f36", "#e8e8e8"],
  ["slate", "Slate", "#3d4a5c", "#c8d3e3"], ["navy", "Navy", "#0a1a3b", "#c9d8ff"], ["blue", "Royal blue", "#1d4fae", "#9cc0ff"],
  ["teal", "Teal", "#0f5f5c", "#8fe0d8"], ["green", "Forest green", "#1f5e33", "#9fe0b0"], ["olive", "Olive", "#4d5a1e", "#d3df9a"],
  ["brown", "Brown", "#5a3a1e", "#e8c9a8"], ["burgundy", "Burgundy", "#6e1630", "#f3a9bf"], ["plum", "Plum", "#4f2a6e", "#d6b8f2"], ["crimson", "Crimson", "#a3141c", "#ff9e9e"]];
function inkColour() { try { return localStorage.getItem("hrm.ink") || ""; } catch (e) { return ""; } }
function applyInk(k) {
  const c = INK_COLOURS.find((x) => x[0] === k);
  let st = $("#ink-css");
  if (!st) { st = document.createElement("style"); st.id = "ink-css"; document.head.appendChild(st); }
  st.textContent = c && c[2] ? `html:not(.dark) { --ink: ${c[2]}; } html.dark { --ink: ${c[3]}; }` : "";
}
function setInk(k) { try { if (k) localStorage.setItem("hrm.ink", k); else localStorage.removeItem("hrm.ink"); } catch (e) { /* this session only */ } applyInk(k); }
applyInk(inkColour());
async function drawFontDropdowns() {
  const fb = $("#font-dd"), ib = $("#ink-dd");
  if (!FONT_LIST) { try { FONT_LIST = await (await fetch("/fonts.json")).json(); } catch (e) { FONT_LIST = []; } }
  const fontItem = (x) => ({ value: x.name, label: x.name, lazyFont: fontStack(x.name, x.cat), sub: x.cat === "system" ? "on your computer" : "" });
  const groups = [{ title: "", items: [{ value: "Segoe UI", label: "Standard (Segoe UI)", lazyFont: FONT_DEFAULT }] }].concat(
    Object.entries(FONT_CATS).map(([k, t]) => ({ title: t, items: (k === "system" ? SYSTEM_FONTS.filter((n) => n !== "Segoe UI").map((n) => ({ name: n, cat: "system" })) : FONT_LIST.filter((x) => x.cat === k)).map(fontItem) })));
  if (fb) ddRender(fb, { current: currentFontName, groups, search: `Search ${FONT_LIST.length + SYSTEM_FONTS.length} fonts`,
    onPick: (v) => { const f = FONT_LIST.find((x) => x.name === v); setFont(v, f ? f.cat : "system"); } });
  const dark = document.documentElement.classList.contains("dark");
  if (ib) ddRender(ib, { current: inkColour, groups: [{ title: "", items: INK_COLOURS.map(([k, t, l, d]) => ({ value: k, label: t,
    style: l ? `color:${dark ? d : l}` : "", swatch: `<i class="dd-sw" style="background:${l ? (dark ? d : l) : "var(--ink)"}"></i>` })) }], onPick: setInk });
}

// ------------------------------------------------------------------ settings
function settingsTabs(on) {
  // the order asked for in 16.8: General, Database, Versions & changes, Tags, Shortcuts, All tables, Custom tables
  const T = [["settings", "#/settings", "General"], ["databases", "#/databases", "Database"], ["versions", "#/versions", "Versions &amp; changes"], ["tags", "#/tags", "Tags"],
    ["shortcuts", "#/shortcuts", "Shortcuts"], ["tables", "#/tables", "All tables"], ["custom", "#/custom-tables", "Custom tables"]];
  return `<div class="subtabs">${T.map(([k, h, n]) => `<a href="${h}" class="${on === k ? "on" : ""}">${n}</a>`).join("")}</div>`;
}
// Settings → General, laid out again in 16.7.11: one column of sections with a menu beside it to jump between them,
// short descriptions (the longer explanations are behind "More about this"), and each section says where it's kept
const SET_SECTIONS = [["stable", "Your stable"], ["look", "Look"], ["numbers", "Numbers, dates & units"], ["pages", "Pages & tables"], ["pictures", "Horse pictures"], ["season", "Racing season"], ["reset", "Reset"]];
// Settings → General → Numbers, dates & units (16.7.13)
function numbersSection() {
  const mine = fmtStored(), following = mine.follow && GAMEFMT && GAMEFMT.found, v = FMT, dis = following ? "disabled" : "";
  const pick = (key, opts) => `<div class="theme-pick fmt-pick" data-fmt="${key}">${opts.map(([val, t]) =>
    `<button data-v="${esc(String(val))}" class="${String(v[key]) === String(val) ? "on" : ""}" ${dis}>${t}</button>`).join("")}</div>`;
  const sel = (key, opts) => `<select data-fmt-sel="${key}" ${dis}>${opts.map(([val, t]) => `<option value="${esc(String(val))}" ${String(v[key]) === String(val) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const curs = CURRENCIES.length ? CURRENCIES : Object.keys(FX_DEFAULT).map((c) => ({ code: c, symbol: c === "USD" ? "$" : c }));
  const rate = fxRate(), custom = mine.rates && isNum(+mine.rates[v.currency]) && +mine.rates[v.currency] > 0;
  const sample = `${fMoney(1234567)} · ${fMoneyShort(1234567)} · odds ${fOdds(2.5)} · ${fDateTime(1539441000)} · ${fDist(1400)} · ${fHeight(163)} · ${fWeight(480)} · ${fTemp(18)} · ${fMargin(0.3, 1400, 82)} behind · ${fDays(45)}`;
  const followRow = setRow("Follow the game's settings", GAMEFMT && GAMEFMT.found
    ? `Uses the currency, number, date and unit settings from the game's <code>settings.json</code>, so the viewer shows things the way the game does. It picks up changes the next time a save loads.`
    : `The game's <code>settings.json</code> wasn't found. The viewer looks for it a level or two above the Saves folder of the save it follows (set under Settings → Database), and in the game's usual data folder.`,
    `<label class="switch"><input type="checkbox" id="set-fmt-follow" ${mine.follow ? "checked" : ""}><span></span></label>`,
    GAMEFMT && GAMEFMT.found ? `Reading <code>${esc(GAMEFMT.path)}</code>.` : "");
  return setSection("numbers", "Numbers, dates & units", "Currency, numbers, odds, dates, times and units, the same choices as the game's own settings.", "browser", [
    followRow,
    following ? `<div class="set-h set-foot">These follow the game. Change them in the game, or switch off <b>Follow the game's settings</b> to choose your own here.</div>` : "",
    `<div class="fmt-sample"><span class="muted small">Looks like:</span> ${sample}</div>`,
    `<h3 class="set-sub">Money &amp; numbers</h3>`,
    setRow("Currency", "Amounts are converted from the save's US dollars at the rate below.",
      sel("currency", curs.map((c) => [c.code, `${c.code} · ${c.symbol}${c.country ? " · " + c.country : ""}`]))),
    setRow("Exchange rate", v.currency === "USD" ? "Amounts are shown as the save keeps them." : `How many ${esc(v.currency)} one US dollar buys. The game converts with rates of its own that the save doesn't keep: to match it exactly, compare one amount in the game and set the rate here.`,
      v.currency === "USD" ? "" : `<span class="fx-box">1 USD = <input type="number" id="set-fx" step="any" min="0" value="${rate}"> ${esc(v.currency)}${custom ? ` <button class="btn sm" id="set-fx-reset">Use ${FX_DEFAULT[v.currency] ? fNum(FX_DEFAULT[v.currency], 2) : "1"}</button>` : ""}</span>`),
    setRow("Number format", "Which marks separate thousands and decimals, and whether big amounts are shortened (1.2M) or written out.",
      pick("number", [["POINT_SHORT", "1.2M"], ["COMMA_SHORT", "1,2M"], ["POINT_FULL", "1,234"], ["COMMA_FULL", "1.234"]])),
    setRow("Currency symbol position", "", pick("symbolPos", [["LEFT", "$1"], ["LEFT_SPACE", "$ 1"], ["RIGHT", "1$"], ["RIGHT_SPACE", "1 $"], ["NONE", "1"]])),
    setRow("Currency decimal places", "For shortened amounts.", pick("moneyDp", [[0, "1M"], [1, "1.2M"], [2, "1.23M"]])),
    setRow("Odds", "Decimal, fractional, American, or the chance as a percentage.", pick("odds", [["DECIMAL", "2.50"], ["FRACTIONAL", "3/2"], ["AMERICAN", "+150"], ["PERCENT", "40%"]])),
    setRow("Fraction format", "For margins in lengths.", pick("fractions", [[false, "1 7/8"], [true, "1⅞"]])),
    `<h3 class="set-sub">Dates &amp; times</h3>`,
    setRow("Date format", "", sel("date", [["D_MON_YYYY", "31 Jan 2024"], ["DD-MM-YYYY", "31/01/2024"], ["MM-DD-YYYY", "01/31/2024"], ["YYYY-MM-DD", "2024/01/31"]])),
    setRow("Date separator", "For the number formats above.", pick("sep", [["/", "/"], [".", "."], ["-", "-"]])),
    setRow("Relative date unit", "How spans like “days since last start” are counted.", pick("rel", [["auto", "Auto"], ["weeks", "Weeks"], ["days", "Days"]])),
    setRow("Time format", "", pick("time", [["24", "09:05 / 14:30"], ["12", "9:05 am / 2:30 pm"]])),
    `<h3 class="set-sub">Units</h3>`,
    setRow("Lengths", "Race distances, sections and speeds.", pick("length", [["METRIC", "Metric"], ["IMPERIAL", "Imperial"]])),
    v.length === "IMPERIAL" ? setRow("Imperial distances", "", sel("impDist", [["MILES_FURLONGS_YARDS", "Miles, furlongs & yards (1m 2f 30y)"], ["FURLONGS", "Furlongs (7.0f)"], ["YARDS", "Yards (1,531 yd)"]])) : "",
    setRow("Horse height", "", pick("height", [["METERS", "Meters"], ["CENTIMETRES", "Centimetres"], ["HANDS", "Hands"], ["FEET_INCHES", "Feet & inches"]])),
    setRow("Race distance difference", "How far each runner finished behind the winner.", pick("margin", [["LENGTHS", "Lengths"], ["DISTANCE", "Units"], ["SECONDS", "Seconds"]])),
    setRow("Weight", "", pick("weight", [["KILOGRAM", "kg"], ["POUND", "lbs"], ["STONE", "st"]])),
    setRow("Temperature", "", pick("temp", [["CELSIUS", "°C"], ["FAHRENHEIT", "°F"], ["KELVIN", "K"], ["RANKINE", "°Ra"]])),
  ].join(""));
}
function wireNumbersSection() {
  const redraw = () => { CARD_CACHE.clear(); const y = window.scrollY; APP.dataset.keep = "1"; render().then(() => window.scrollTo(0, y)); refreshStatus(); };
  const f = $("#set-fmt-follow");
  if (f) f.onchange = () => { saveFmt({ follow: f.checked }); redraw(); };
  $$("[data-fmt] button", APP).forEach((b) => (b.onclick = () => {
    const key = b.closest("[data-fmt]").dataset.fmt, raw = b.dataset.v;
    saveFmt({ [key]: key === "moneyDp" ? +raw : key === "fractions" ? raw === "true" : raw }); redraw();
  }));
  $$("[data-fmt-sel]", APP).forEach((el) => (el.onchange = () => { saveFmt({ [el.dataset.fmtSel]: el.value }); redraw(); }));
  const fx = $("#set-fx");
  if (fx) fx.onchange = () => { const r = +fx.value; if (r > 0) { const m = fmtStored(); saveFmt({ rates: { ...(m.rates || {}), [FMT.currency]: r } }); redraw(); } };
  const fr = $("#set-fx-reset");
  if (fr) fr.onclick = () => { const m = fmtStored(), rates = { ...(m.rates || {}) }; delete rates[FMT.currency]; saveFmt({ rates }); redraw(); };
}
const setRow = (title, help, control, more) => `<div class="set-row"><div class="set-txt"><div class="set-t">${title}</div><div class="set-h">${help}</div>${more
  ? `<details class="set-more"><summary>More about this</summary><div class="set-h">${more}</div></details>` : ""}</div><div class="set-c">${control}</div></div>`;
const setSection = (k, title, about, where, body, cls = "") => `<section class="panel set-sec${cls ? " " + cls : ""}" id="set-${k}"><div class="set-sec-head"><div><h2>${title}</h2><div class="set-about">${about}</div></div>
  <span class="set-where" data-tip="${where === "browser" ? "Kept in this browser on this computer" : "Kept by the viewer, whichever browser or window you use"}">${where === "browser" ? "This browser" : "Whole viewer"}</span></div>${body}</section>`;
// 16.7.11: the save-file, stored-data and app settings live at the top of the Databases and Versions & changes tabs,
// in a block headed "Settings" so it's clear they're settings and not part of the list below
const settingsBlock = (title, about, sections) => `<div class="set-block"><div class="set-block-h"><span class="set-block-ic">${icon("cog")}</span>
  <div><div class="set-block-k">Settings</div><h2>${title}</h2><div class="set-about">${about}</div></div></div><div class="set-main">${sections}</div></div>`;
function saveFileSettings() {
  return setSection("save", "Your save file", "The game save you're looking at, and keeping it up to date as you play.", "viewer", [
    setRow("Open database", `<b>${esc((STATUS && STATUS.db && STATUS.db.name) || "—")}</b>${STATUS && STATUS.meta && STATUS.meta.game_date ? ` · game date ${fDate(STATUS.meta.game_date)}` : ""}`,
      `<a class="btn" href="#databases-list" data-set-scroll="db-list">See all databases</a>`),
    setRow("Load a newer save", "Bring in a newer database.db yourself, or load one as a new database.", `<button class="btn" onclick="openLoad()">Load database</button>`),
    `<h3 class="set-sub">Follow the game as you play</h3><div id="auto-box"><div class="muted">Loading…</div></div>`,
  ].join("")) + setSection("storage", "Stored data", "Ways to make the viewer's copy of your save take less space. They all start off.", "viewer", `<div id="compact-box">${compactBox()}</div>`);
}
function wireSaveFileSettings() {
  drawAutoBox();
  wireCompact();
  $$("[data-set-scroll]", APP).forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const el = $("#" + a.dataset.setScroll); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 110, behavior: "smooth" }); }));
}
function appSettings() {
  const a = (STATUS && STATUS.app) || {};
  return setSection("app", "HRM Viewer app", "New versions, installing an update, the desktop app and the Quick Guide.", "viewer", [
    setRow("New versions", `You have HRM Viewer <b>${esc(a.version || "")}</b>. New versions come from GitHub: the viewer checks for them, offers to install them, and can go back to an earlier one. (This is separate from loading your save.)`, `<div id="gh-box" class="gh-box"><span class="muted small">Checking…</span></div>`),
    setRow("Install from a file", "Install an HRM-Viewer-update zip you've downloaded. Your data isn't touched.", `<button class="btn" data-open-update>Install an update</button>`),
    STATUS && STATUS.desktop && STATUS.platform === "mac"
      ? setRow("Desktop app", "You're using the HRM Viewer app. Keep it in Applications and drag it to the Dock to open it like any other app.", "", "Your data is kept in Library/Application Support/HRM Viewer, so it stays when you replace the app with a newer one.")
      : STATUS && STATUS.desktop && STATUS.platform === "linux"
      ? setRow("Desktop app", "You're using the HRM Viewer app. Add it to your applications menu to open it like any other program.", `<button class="btn" id="set-shortcut">Add to menu</button>`)
      : STATUS && STATUS.desktop
      ? setRow("Desktop app", "You're using the HRM Viewer app. Add it to your desktop and Start menu to open it like any other program.", `<button class="btn" id="set-shortcut">Add shortcuts</button>`)
      : STATUS && STATUS.has_exe
        ? setRow("Desktop app", "HRM Viewer can open in its own window instead of the browser: close this, then double-click <b>HRM Viewer.exe</b> in the viewer's folder.", "")
        : "",
    STATUS && STATUS.desktop && STATUS.platform === "linux" && !STATUS.windowed
      ? setRow("Stop the viewer", `HRM Viewer is running in your browser because it couldn't open its own window${STATUS.window_problem ? `: <b>${esc(STATUS.window_problem)}</b>` : ""}. Closing the browser tab leaves it running; stop it here when you're done.`, `<button class="btn" id="set-stop">Stop the viewer</button>`,
        "To get its own window it needs WebKitGTK (the package is usually called <code>libwebkit2gtk-4.1</code> or <code>webkit2gtk-4.1</code>; version 4.0 works too).")
      : "",
    setRow("Quick Guide", "How to use the main features, as a PDF. It's updated with every version.",
      `<span style="display:inline-flex;gap:8px"><button class="btn" data-guide>Open the guide</button><a class="btn" href="/quick-guide.pdf" download="HRM Viewer - Quick Guide.pdf">Download PDF</a></span>`),
  ].join(""));
}
function wireAppSettings() {
  drawGithubBox();
  const stopBtn = $("#set-stop");
  if (stopBtn) stopBtn.onclick = async () => {
    await fetch("/api/quit", { method: "POST" }).catch(() => {});
    APP.innerHTML = `<div class="welcome"><h1>HRM Viewer has stopped</h1><p>You can close this tab. Open HRM Viewer again to carry on.</p></div>`;
  };
  const sc = $("#set-shortcut");
  if (sc) sc.onclick = async () => {
    const label = sc.textContent;
    sc.disabled = true; sc.textContent = "Adding…";
    const r = await fetch("/api/desktop/shortcut", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    sc.textContent = r.ok ? "✓ Added" : label; sc.disabled = r.ok;
    if (!r.ok) sc.insertAdjacentHTML("afterend", `<div class="err" style="margin-top:6px">${esc(j.error || "Couldn't add the shortcuts.")}</div>`);
  };
}
// 16.18: Settings → Horse pictures: where the game's exported pictures are, and what came in
function gameImagesShow(r, did) {
  const box = $("#set-gi-status"), sw = $("#set-gi");
  if (!box) return;
  if (sw) sw.checked = !!r.enabled;
  const list = (xs) => xs.slice(0, 8).map((x) => L.horse(x.id, x.name)).join(", ") + (xs.length > 8 ? ` and ${fNum(xs.length - 8)} more` : "");
  const lines = [];
  if (!r.dir) lines.push("The game's <b>horse_images</b> folder wasn't found yet. Export a stable's horse pictures in the game and it will be picked up.");
  else {
    lines.push(`Folder: <code>${esc(r.dir)}</code> · ${fNum(r.files)} picture${r.files === 1 ? "" : "s"}`);
    if (did) {
      if (r.added.length) lines.push(`Brought in: ${list(r.added)}.`);
      if (r.updated.length) lines.push(`Newer pictures of: ${list(r.updated)}.`);
      if (!r.added.length && !r.updated.length) lines.push("Nothing new: every picture is already in its horse's gallery.");
    } else {
      const waiting = r.added.length + r.updated.length;
      lines.push(waiting ? `${fNum(waiting)} waiting to come in: ${list(r.added.concat(r.updated))}.` : `${fNum(r.already)} already in their horses' galleries.`);
    }
    if (r.mismatch.length) lines.push(`Left alone, the name doesn't match the horse with that number (from another save?): ${r.mismatch.slice(0, 6).map((x) => `${esc(x.file)} (number ${x.id} is ${esc(x.horse)})`).join(", ")}${r.mismatch.length > 6 ? "…" : ""}.`);
    if (r.unknown.length) lines.push(`No horse with that number in this save: ${r.unknown.slice(0, 6).map(esc).join(", ")}${r.unknown.length > 6 ? "…" : ""}.`);
  }
  box.innerHTML = lines.join("<br>") + (r.dir ? ` <div style="margin-top:6px"><button class="btn sm" id="set-gi-run">Bring them in now</button></div>` : "");
}
async function gameImagesStatus() {
  if (!$("#set-gi-status")) return;
  try { gameImagesShow(await (await fetch("/api/game_images")).json()); } catch (e) { $("#set-gi-status").textContent = "Couldn't check the game's pictures."; }
}
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#set-gi-run")) return;
  const r = await (await fetch("/api/game_images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run: true }) })).json();
  await loadHorsePics(true);
  apiCacheClear(); CARD_CACHE.clear();
  gameImagesShow(r, true);
});
document.addEventListener("change", async (e) => {
  if (e.target.id !== "set-gi") return;
  const r = await (await fetch("/api/game_images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: e.target.checked }) })).json();
  if (e.target.checked) { await loadHorsePics(true); apiCacheClear(); CARD_CACHE.clear(); }
  gameImagesShow(r, e.target.checked);
});
// 16.18: Settings → Horse pictures → Store pictures smaller
const fKB = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${fNum(Math.round(b / 1024))} KB`;
let SQZ_POLL = null;
function squeezeShow(r) {
  const box = $("#set-sqz-status"), sel = $("#set-sqz");
  if (!box) return;
  if (sel) sel.value = r.mode;
  const lines = [`${fNum(r.files)} stored picture${r.files === 1 ? "" : "s"}, ${fKB(r.bytes)} in all.` + (r.saved ? ` Packing has saved ${fKB(r.saved)} so far (${fNum(r.packed)} picture${r.packed === 1 ? "" : "s"}).` : "")];
  if (r.queued) lines.push(`<span class="spin"></span> Packing ${fNum(r.queued)} more…`);
  else if (r.mode !== "off" && r.png_todo) lines.push(`${fNum(r.png_todo)} PNG picture${r.png_todo === 1 ? "" : "s"} not packed yet. <button class="btn sm" id="set-sqz-run">Compress stored pictures</button>`);
  else if (r.mode !== "off" && r.files) lines.push("Every stored picture is packed.");
  box.innerHTML = lines.join("<br>");
  clearTimeout(SQZ_POLL);
  if (r.queued) SQZ_POLL = setTimeout(squeezeStatus, 1500);
}
async function squeezeStatus() {
  if (!$("#set-sqz-status")) return;
  try { squeezeShow(await (await fetch("/api/image_compress")).json()); } catch (e) { $("#set-sqz-status").textContent = "Couldn't add up the stored pictures."; }
}
async function squeezePost(body) {
  try { squeezeShow(await (await fetch("/api/image_compress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json()); }
  catch (e) { toast("The viewer couldn't be reached."); }
}
document.addEventListener("click", (e) => { if (e.target.closest("#set-sqz-run")) squeezePost({ run: true }); });
document.addEventListener("change", (e) => { if (e.target.id === "set-sqz") squeezePost({ mode: e.target.value }); });
function settingsPage() {
  const ms = (STATUS && STATUS.my_stables) || [], cur = myStableId();
  const sw = (id, on) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span></span></label>`;
  const row = setRow;
  const cr = chartDefaultRange();
  const nav = `<nav class="set-nav" aria-label="Settings sections">${SET_SECTIONS.map(([k, t]) => `<a href="#/settings?s=${k}" data-set-jump="${k}">${t}</a>`).join("")}</nav>`;
  const secs = [];
  secs.push(setSection("stable", "Your stable", "Which of your stables the left menu opens.", "browser", ms.length ? [
    row("Main stable", "Opened by “Your stables” and “Your horses” in the left menu.",
      `<select id="set-stable">${ms.map((x) => `<option value="${x.id}" ${String(x.id) === String(cur) ? "selected" : ""}>${esc(x.name)} — ${esc(x.role)}</option>`).join("")}</select>`),
    `<div class="set-h set-foot">${ms.length} stable${ms.length === 1 ? "" : "s"} you manage, own or hold shares in. Use ◀ ▶ at the top of their pages to move between them.</div>`,
  ].join("") : '<div class="empty">No stables found for your player in this database.</div>'));
  secs.push(setSection("look", "Look", "Light or dark, text size, font and colours.", "browser", [
    row("Appearance", "Light, dark, or the same as Windows.",
      `<div class="theme-pick">${[["light", "Light"], ["dark", "Dark"], ["auto", "Match Windows"]].map(([k, t]) => `<button data-theme="${k}" class="${themeMode() === k ? "on" : ""}">${t}</button>`).join("")}</div>`),
    row("Text size", "Makes all text bigger or smaller, from 8px to 20px.",
      `<div class="tsize"><button id="ts-down" aria-label="Smaller text">A−</button><span class="val" id="ts-val"></span><button id="ts-up" aria-label="Larger text">A+</button><button id="ts-reset" class="reset">Reset</button></div>`),
    row("Font", "The typeface used everywhere. Each one is shown in its own style.", `<div id="font-dd" class="dd"></div>`),
    row("Font colour", "The colour of the main text. Dark mode uses a lighter version of it.", `<div id="ink-dd" class="dd"></div>`),
    `<div class="set-row set-colours"><div class="set-txt"><div class="set-t">Colours</div><div class="set-h">Pick a colour theme, or your own colours. Light and dark mode each keep their own.</div></div>
      <details class="set-fold"><summary class="btn">Change colours</summary><div id="colour-box" class="colour-box"></div></details></div>`,
  ].join(""), "has-dd"));
  secs.push(numbersSection());
  secs.push(setSection("pages", "Pages & tables", "How menus, tables, charts and hover cards behave.", "browser", [
    row("Side menu", "Full, icons only, or hidden. The ☰ button at the top left does the same.",
      `<select id="set-side"><option value="full">Full</option><option value="mini">Icons only</option><option value="hidden">Hidden</option></select>`),
    row("Rows per page", "How many rows long tables show at once. You can also change it under any table.",
      `<select id="set-rows"><option value="">Standard (50, or 100 for All tables)</option>${PAGE_SIZES.map((n) => `<option value="${n}" ${prefPageSize() === n ? "selected" : ""}>${fNum(n)}</option>`).join("")}</select>`),
    row("Tables", "Drag a heading to move a column or its edge to resize it; ⋮ on a heading sorts, filters, groups, colours, pins or hides that column, and Table ▾ has columns, totals, compact rows, saved views, copy and Excel. Each table remembers how you leave it.",
      `<span class="muted small" id="set-cl-n">${(() => { const n = Object.keys(clAll()).length; return n ? `${fNum(n)} table${n === 1 ? "" : "s"} laid out your way` : "All tables as standard"; })()}</span> <button class="btn sm" id="set-cl-reset" ${Object.keys(clAll()).length ? "" : "disabled"}>Reset all tables</button>`),
    row("Charts open showing", "The time range charts start on. Each chart still has its own range buttons.",
      `<select id="set-range"><option value="all" ${cr === "all" ? "selected" : ""}>All of the history</option>
        <optgroup label="Years">${RANGES.filter((r) => r[0].endsWith("y")).map((r) => `<option value="${r[0]}" ${r[0] === cr ? "selected" : ""}>Last ${r[1]}</option>`).join("")}</optgroup>
        <optgroup label="Months">${RANGES.filter((r) => r[0].endsWith("m")).map((r) => `<option value="${r[0]}" ${r[0] === cr ? "selected" : ""}>Last ${r[1]}</option>`).join("")}</optgroup></select>`),
    row("Hover cards", "A quick summary when you point at a horse, person, stable, race or racecourse.", sw("set-cards", HOVER_CARDS)),
    row("Pedigree gender colours", "Dams in orange and sires in teal in the long family-tree lists.", sw("set-pedcol", ANC_COLOURS)),
  ].join("")));
  // 16.18: the pictures the game exports to its horse_images folder ("86938_Bella_Mystery.png") go to their horses
  secs.push(setSection("pictures", "Horse pictures", "Pictures of your horses exported from the game.", "viewer", [
    row("Use the game's pictures", "When you export a stable's horse pictures in the game, each new one goes into that horse's gallery here. It becomes the profile photo (the one on its page and in the paper) only if the horse doesn't have one yet; a profile photo it already has stays. Pictures the game saves again unchanged are left alone. The number in the file name is the horse; its name must match, so pictures from another save are left alone.",
      `<label class="switch"><input type="checkbox" id="set-gi"><span></span></label>`),
    `<div id="set-gi-status" class="set-h set-foot">Looking for the game's pictures…</div>`,
    row("Store pictures smaller", "PNG pictures are packed tighter after they come in. Smaller keeps a picture's 256 commonest colours and moves the odd rare edge pixel to the nearest one, so it looks the same at about half the size (the game's pictures go from about 26 KB to 15 KB). Exact packs every pixel as it is (about a tenth smaller). JPG photos are left as they are.",
      `<select id="set-sqz"><option value="smaller">Smaller (looks the same)</option><option value="lossless">Exact (every pixel kept)</option><option value="off">Off</option></select>`),
    `<div id="set-sqz-status" class="set-h set-foot">Adding up the stored pictures…</div>`,
  ].join("")));
  setTimeout(gameImagesStatus, 30);
  setTimeout(squeezeStatus, 40);
  secs.push(setSection("season", "Racing season", "When your season starts. Jockey season and Concepts use it.", "browser", [
    row("Season starts on", "Choose 1 January for calendar years. Seasons that cross the new year show like 2018/19.",
      (() => { const [m, d] = seasonStart().split("-").map(Number); return `<span class="season-pick"><select id="set-season-d" aria-label="Day">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === d ? "selected" : ""}>${i + 1}</option>`).join("")}</select>
        <select id="set-season-m" aria-label="Month">${MONTHS_LONG.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? "selected" : ""}>${n}</option>`).join("")}</select></span>`; })()),
    row("Race series keep their own season", "On: each series in Concepts runs from its first race to its last. Off: series follow your season.",
      sw("set-season-series", seriesOwnSeason()), "Handy when a series doesn't fit your season, like a Northern Hemisphere series that runs April to October."),
  ].join("")));
  secs.push(setSection("reset", "Reset", "Put the settings on this page back to how they started.", "browser",
    row("Reset settings", "Puts your main stable, look, pages &amp; tables and racing season settings back to how they started.", `<button class="btn" id="set-reset">Reset settings</button>`,
      "Your data, favourites and shortcuts aren't touched, and nor are the save file, stored data and app settings (on the Database and Versions &amp; changes tabs).")));
  return settingsTabs("settings") + `<div class="page-head"><div><h1>Settings</h1><div class="sub">Changes are saved as soon as you make them. Save file and stored data settings are on the
    <a href="#/databases">Database</a> tab; app updates are on <a href="#/versions">Versions &amp; changes</a>.</div></div></div>
    <div class="set-layout">${nav}<div class="set-main">${secs.join("")}</div></div>`;
}
// ------------------------------------------------------------------ Settings → Stored data: compacting (16.7)
const fSize = (b) => (isNum(b) && b > 0 ? (b >= 1000 * (1 << 20) ? (b / (1 << 30)).toFixed(2) + " GB" : Math.round(b / (1 << 20)) + " MB") : "—");
function compactBox() {
  const c = (STATUS && STATUS.compact) || {}, m = (STATUS && STATUS.meta) || {}, last = m.compact;
  const sw = (id, on, dis) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""} ${dis ? "disabled" : ""}><span></span></label>`;
  const row = setRow;
  return [
    row("Compact stored data", `Drops the parts of each save the viewer never shows, so the stored copy is smaller. Loading takes a little longer. <b>What's dropped can't be brought back.</b>`,
      sw("set-compact", c.on),
      `Each time a save is loaded it drops the game's rating history and race replays, its <i>Yearly Summary</i> story entries and their hidden data, and other people's horses' raw race positions once their sectional times are worked out (the sectionals are kept). It also rebuilds the biggest tables without a duplicate copy of their ID index, and leaves out the columns and tables no page reads (who-knows-whom and the city distance table, and a few unused columns of payments, race results, stat snapshots, story entries and illnesses). Older records the game has since deleted only exist in your stored copy, which is why what's dropped can't come back.`),
    row(`Yearly totals after ${c.rollup_years || 5} years`, `Other people's history from more than ${c.rollup_years || 5} years before the game year is kept as yearly totals instead of every payment, so the stored data stops growing with each year you play and loads stay quicker. Off to begin with, and needs Compact stored data on. <b>The detail it replaces can't be brought back.</b>`,
      sw("set-compact-rollup", c.rollup, !c.on),
      `Payments become one line a year for each payer, payee and kind of payment (one-offs like a race prize or a horse sale stay as they are), a stable's monthly figures one line a year, and horses' stat and value history and stables' valuations the year's last one. So pages about other people show those years as yearly totals, and their month-by-month charts and tables start ${c.rollup_years || 5} years back. Your stables, your family and the horses you've raced, bred, ridden or traded (and their parents) keep everything. Switching it on doesn't change anything straight away: it's done on the next load (or with Compact now), and from then on once each game year, the first time a year falls behind the cut-off${m.rollup && m.rollup.cut ? `; it now covers the years before <b>${new Date(m.rollup.cut * 1000).getUTCFullYear()}</b>` : ""}.`),
    // hidden from Settings in 16.7.11 (it still works): shown only while it's on, so it can be switched off
    c.thin ? row("Also thin other horses' charts", `Other people's horses keep one chart point per quarter instead of every one. Needs Compact stored data on.`,
      sw("set-compact-thin", c.thin, !c.on),
      `Applies to stat and value history. Your stables' horses, horses you've ridden, bred or traded, their parents and your family are never thinned.`) : "",
    c.disk_available ? row("Compress on disk", `Windows keeps the stored copy compressed on your drive, so it takes about half the space. Nothing is removed.${STATUS && STATUS.compressing ? " <b>Compressing now…</b>" : ""}`,
      sw("set-compact-disk", c.disk),
      `The same as ticking <i>Compress contents to save disk space</i> on the folder; it works on NTFS drives (most Windows drives). Each load compresses the new copy before it's used, so loading takes a little longer (about 10 seconds per GB) and you can keep using the viewer meanwhile. Switching it on compresses what's stored now, and pages are slow for those few seconds.`) : "",
    row("Size", `${STATUS && STATUS.db_size ? `The stored data is <b>${fSize(STATUS.db_size)}</b>${STATUS.db_disk && STATUS.db_disk < STATUS.db_size * 0.97 ? `, taking <b>${fSize(STATUS.db_disk)}</b> on disk` : ""}.` : "No data stored yet."}${last ? ` Last compacted ${fDate(last.at)}: ${fSize(last.before)} → ${fSize(last.after)}.` : ""}
      Compacting happens on the next load, or now with <b>Compact now</b>.`,
      `<button class="btn" id="compact-run" ${c.on && STATUS && STATUS.db_size ? "" : "disabled"}>Compact now</button>`,
      "Compact now needs free disk space about the size of the stored data while it runs."),
  ].join("") + `<div id="compact-msg" class="small"></div>`;
}
function wireCompact() {
  const box = $("#compact-box");
  if (!box) return;
  const set = async (body) => {
    const r = await fetch("/api/compact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (STATUS) STATUS.compact = await r.json();
    box.innerHTML = compactBox(); wireCompact();
  };
  $("#set-compact").onchange = (e) => set({ on: e.target.checked });
  if ($("#set-compact-thin")) $("#set-compact-thin").onchange = (e) => set({ thin: e.target.checked });
  if ($("#set-compact-rollup")) $("#set-compact-rollup").onchange = (e) => set({ rollup: e.target.checked });
  if ($("#set-compact-disk")) $("#set-compact-disk").onchange = (e) => {
    set({ disk: e.target.checked });
    // Windows works on the file in the background: show the new size on disk once it has had a moment
    setTimeout(async () => { try { STATUS = await (await fetch("/api/status")).json(); const b = $("#compact-box"); if (b) { b.innerHTML = compactBox(); wireCompact(); } } catch (err) { /* next visit */ } }, 20000);
  };
  $("#compact-run").onclick = async () => {
    const r = await fetch("/api/compact/run", { method: "POST" });
    const j = await r.json();
    if (!r.ok) { $("#compact-msg").innerHTML = `<div class="err">${esc(j.error || "Couldn't start.")}</div>`; return; }
    openLoad(true);
  };
}
// how long the last load took, step by step (16.7.2)
const fSecs = (x) => (!isNum(x) ? "—" : x < 60 ? `${x < 10 ? x.toFixed(1) : Math.round(x)} s` : `${Math.floor(x / 60)} min ${Math.round(x % 60)} s`);
function lastLoadHtml(l, compressing) {
  if (!l || !isNum(l.took)) return "";
  const kind = l.mode === "compact" ? "Last Compact now" : "Last update";
  const steps = (l.steps || []).filter((x) => x[1] >= 0.5 && !/^(Starting|Saving|Loaded)$/.test(x[0]));
  const comp = l.compress && isNum(l.compress_took) ? ` (${fSecs(l.compress_took)} of it compressing on disk)` : "";
  // the sizes at the end (16.7.6): the save file that was loaded, and the stored copy it made (and its space on disk if compressed)
  const sizes = [isNum(l.save_size) ? `save file ${fSize(l.save_size)}` : "",
    isNum(l.size) ? `stored data ${fSize(l.size)}${isNum(l.disk_size) && l.disk_size < l.size * 0.97 ? ` (${fSize(l.disk_size)} on disk)` : ""}` : ""].filter(Boolean).join(" · ");
  return `<br>${kind}: ${DTF_NZ_STD.format(new Date(l.at * 1000))} · <b>took ${fSecs(l.took)}</b>${comp}${sizes ? ` · ${sizes}` : ""}
    ${steps.length ? `<details class="small"><summary>Time per step</summary>${steps.map(([n, t]) => `${esc(n)}: ${fSecs(t)}`).join("<br>")}</details>` : ""}`;
}
async function drawAutoBox() {
  const box = $("#auto-box");
  if (!box) return;
  const a = await (await fetch("/api/auto")).json();
  if (!box.isConnected) return;   // you've moved on to another page meanwhile
  const st = a.settings || {};
  const opt = (v, list) => list.map(([x, t]) => `<option value="${x}" ${+v === x ? "selected" : ""}>${t}</option>`).join("");
  const stateTxt = { off: "Off", current: "Up to date", waiting: "Change seen", updating: "Updating…", skipped: "Not loaded", error: "Problem", nofile: "No file to watch" }[a.state] || "";
  box.innerHTML = setRow("Load new saves automatically", "When the game saves, the viewer loads the new save by itself. Only for this same save, never an older file or a different career.",
      `<label class="switch"><input type="checkbox" id="auto-on" ${st.enabled ? "checked" : ""}><span></span></label>`,
      "It watches the <b>database.db</b> this database was loaded from, waits until the game has finished writing it, then loads it the normal way (newest wins, history kept).") +
    `<div class="set-row set-wide"><div class="set-txt" style="flex:1"><div class="set-t">Save file to follow</div><div class="set-h">${a.path ? `<code>${esc(a.path)}</code>${a.exists ? (a.file_mtime ? ` · last changed ${DTF_NZ_STD.format(new Date(a.file_mtime * 1000))}` : "") : ' · <b class="bad-t">not found</b>'}` : "None yet. Enter the path to the game's database.db below."}</div>
        <div class="row-f"><input type="text" id="auto-path" value="${esc(a.path || "")}" placeholder="${pathHint("database.db")}" style="flex:1;min-width:280px">
          <button class="btn primary" id="auto-path-go">Follow this file</button><button class="btn" id="auto-check" ${a.path && a.exists ? "" : "disabled"}>Check now</button></div>
        <div class="set-h">The full path to the game's <code>database.db</code>, or the folder it's in. In File Explorer, hold Shift, right-click the file and choose “Copy as path”.</div>
        <div id="auto-path-msg"></div></div></div>` +
    setRow("Wait after the file changes", "So a save that's still being written isn't loaded half-way.",
      `<select id="auto-quiet">${opt(st.quiet, [[15, "15 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]])}</select>`) +
    setRow("At most one update every", "Spaces updates out if the game saves very often.",
      `<select id="auto-gap">${opt(st.min_gap, [[60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"], [600, "10 minutes"], [1800, "30 minutes"], [3600, "1 hour"]])}</select>`) +
    setRow("Status", `<span class="auto-pill ${esc(a.state)}">${stateTxt}</span> ${esc(a.message || "")}
      ${a.last_result && a.last_result.ok ? `<br>Last automatic update: ${DTF_NZ_STD.format(new Date(a.last_result.at * 1000))} · game date ${fDate(a.last_result.game_date)}` : ""}
      ${lastLoadHtml(a.last_load, a.compressing)}`, "");
  const post = async (url, body) => { await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }); setTimeout(drawAutoBox, 600); autoPoll(true); };
  $("#auto-on").onchange = (e) => post("/api/auto", { enabled: e.target.checked });
  $("#auto-quiet").onchange = (e) => post("/api/auto", { quiet: +e.target.value });
  $("#auto-gap").onchange = (e) => post("/api/auto", { min_gap: +e.target.value });
  $("#auto-check").onclick = () => post("/api/auto/check");
  $("#auto-path-go").onclick = async () => {
    const path = $("#auto-path").value.trim();
    if (!path) return;
    const r = await fetch("/api/auto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#auto-path-msg").innerHTML = `<div class="err">${esc(j.error || "Couldn't watch that file.")}</div>`; return; }
    await refreshStatus(); autoPoll(true);
    setTimeout(async () => { await drawAutoBox(); const m = $("#auto-path-msg"); if (m) m.innerHTML = '<div class="ok-t">✓ Now following that file.</div>'; }, 700);
  };
}
settingsPage.after = (route) => {
  // the menu beside the sections: jump to one, and light up the one you're reading
  const jump = (k, smooth) => { const el = $("#set-" + k); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 110, behavior: smooth ? "smooth" : "auto" }); };
  $$("[data-set-jump]", APP).forEach((l) => l.addEventListener("click", (e) => { e.preventDefault(); jump(l.dataset.setJump, true); }));
  const navLinks = $$("[data-set-jump]", APP);
  const mark = () => {
    if (!navLinks.length || !navLinks[0].isConnected) return window.removeEventListener("scroll", mark);
    let on = SET_SECTIONS[0][0];
    for (const [k] of SET_SECTIONS) { const el = $("#set-" + k); if (el && el.getBoundingClientRect().top < 160) on = k; }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = SET_SECTIONS[SET_SECTIONS.length - 1][0];
    navLinks.forEach((l) => l.classList.toggle("on", l.dataset.setJump === on));
  };
  if (!PAGE_AC) PAGE_AC = new AbortController();
  window.addEventListener("scroll", mark, { passive: true, signal: PAGE_AC.signal }); mark();
  if (route && route.q && route.q.s) setTimeout(() => jump(route.q.s), 60);
  wireNumbersSection();
  drawColours();
  setTableSize(getTableSize());
  drawFontDropdowns();
  $$("[data-theme]", APP).forEach((b) => (b.onclick = () => { setTheme(b.dataset.theme); $$("[data-theme]", APP).forEach((x) => x.classList.toggle("on", x === b)); drawFontDropdowns(); }));
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this session only */ } };
  $("#set-cards").onchange = (e) => { HOVER_CARDS = e.target.checked; save("hrm.hoverCards", HOVER_CARDS ? "1" : "0"); hideCard(); };
  $("#set-pedcol").onchange = (e) => { ANC_COLOURS = e.target.checked; save("hrm.ancColours", ANC_COLOURS ? "1" : "0"); };
  $("#set-range").onchange = (e) => { CHART_RANGE_CACHE = e.target.value; save("hrm.chartRange", e.target.value); };
  const saveSeason = () => { const v = String($("#set-season-m").value).padStart(2, "0") + "-" + String($("#set-season-d").value).padStart(2, "0"); SEASON_CACHE = v; save("hrm.season", v); };
  $("#set-season-m").onchange = saveSeason;
  $("#set-season-d").onchange = saveSeason;
  $("#set-season-series").onchange = (e) => { SEASON_SERIES_CACHE = e.target.checked; save("hrm.seasonSeries", e.target.checked ? "1" : "0"); };
  $("#set-side").value = sideMenuMode();
  $("#set-cl-reset").onclick = () => { clWrite({}); $("#set-cl-n").textContent = "All tables as standard"; $("#set-cl-reset").disabled = true; toast("✓ Every table is back to standard (saved views are kept)."); };
  $("#set-rows").onchange = (e) => { if (e.target.value) save("hrm.pageSize", e.target.value); else { try { localStorage.removeItem("hrm.pageSize"); } catch (er) { /* none */ } } };
  $("#set-side").onchange = (e) => setSideMenu(e.target.value);
  const st = $("#set-stable");
  if (st) st.onchange = () => { setMyStable(st.value); renderSidebar(); };
  $("#set-reset").onclick = () => {
    try { Object.keys(localStorage).filter((k) => k.startsWith("hrm.") && !k.startsWith("hrm.favs:") && k !== "hrm.keys").forEach((k) => localStorage.removeItem(k)); } catch (e) { /* nothing stored */ }
    CL_CACHE = null; SEASON_CACHE = null; SEASON_SERIES_CACHE = null; CHART_RANGE_CACHE = null;
    applyFmt(); CARD_CACHE.clear();
    HOVER_CARDS = true; ANC_COLOURS = true; setTableSize(TS_DEFAULT); setSideMenu("full"); setTheme("light"); setFont("Segoe UI", "system"); setInk(""); renderSidebar(); render();
  };
};

// ------------------------------------------------------------------ databases (several saves)
async function databasesPage() {
  const d = await (await fetch("/api/dbs")).json();
  const leg = d.list.find((x) => x.legacy);
  const mb = (b) => (b ? (b >= 1 << 30 ? (b / (1 << 30)).toFixed(2) + " GB" : Math.round(b / (1 << 20)) + " MB") : "—");
  let html = settingsTabs("databases") + `<div class="page-head"><div><h1>Database</h1><div class="sub">Keep several saves side by side and switch between them. Each one is stored and updated separately.</div></div>
    <button class="btn primary" onclick="openLoad()">Load a database</button></div>`;
  html += settingsBlock("Save file & stored data", "How the open database follows the game, and how its stored copy is kept. Your databases are listed below.", saveFileSettings());
  if (leg) {
    const suggest = leg.player ? `${leg.player}` : "My save";
    html += panel("Move your stored data into the new structure", `<p>Your data from earlier versions is still stored the old way (<code>data\\current.db</code>).
      Moving it gives it its own folder and name, next to any other databases. It's moved, not copied, so it's instant and uses no extra space. Nothing in it changes.</p>
      <div class="row-f"><label>Name <input type="text" id="mig-name" value="${esc(suggest)}" style="width:260px"></label>
      <button class="btn sm primary" id="mig-go">Move it into the new structure</button><span id="mig-msg" class="small"></span></div>`, "", "hl-panel");
    html += `<div style="height:16px"></div>`;
  }
  const rows = d.list.map((x) => `<tr class="${x.active ? "me" : ""}">
      <td><b class="dbname" data-id="${x.id}">${esc(x.name)}</b> ${x.active ? '<span class="badge good">Open now</span>' : ""}${x.legacy ? ' <span class="badge">Old layout</span>' : ""}
        ${x.loaded ? "" : '<span class="badge">Empty</span>'}</td>
      <td>${esc(x.player || "—")}${(x.players || []).filter((p) => p !== x.player).length ? `<div class="muted small">before: ${(x.players || []).filter((p) => p !== x.player).map(esc).join(", ")}</div>` : ""}</td><td class="nowrap">${x.game_date ? fDate(x.game_date) : "—"}</td>
      <td class="num">${mb(x.size)}</td><td class="nowrap">${x.loaded_at ? fDate(x.loaded_at) : "—"}</td><td class="num">${fNum(x.loads)}</td>
      <td class="nowrap db-acts">${x.active ? "" : `<button class="btn sm primary" data-dbopen="${x.id}">Open</button>`}
        ${x.legacy ? "" : `<button class="btn sm" data-dbrename="${x.id}">Rename</button>`}
        ${x.active ? "" : `<button class="btn sm danger" data-dbdel="${x.id}">Delete</button>`}</td></tr>`).join("");
  html += `<div id="db-list"></div>` + panel("Your databases", `<div class="tbl-wrap"><table class="data"><thead><tr><th>Name</th><th>Player</th><th>Game date</th><th class="num">Size</th>
      <th>Last loaded</th><th class="num">Loads</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div id="db-msg" class="small" style="margin-top:8px"></div>`,
    `Stored in <code>${esc(d.folder)}${d.folder.includes("\\") ? "\\" : "/"}databases</code>`);
  html += `<div class="grid cols-2" style="margin-top:16px">
    ${panel("Add a new database", `<p class="muted">Load a game save as a separate database, e.g. another career. Your other databases aren't touched.</p>
      <p><button class="btn sm primary" onclick="openLoad(); setTimeout(() => { const r = document.querySelector('input[name=load-into][value=new]'); if (r) { r.checked = true; document.getElementById('load-newname').focus(); } }, 50)">Load a save as a new database</button></p>`)}
    ${panel("Bring in databases from another HRM Viewer folder", `<p class="muted">If you kept an older copy of the viewer (for example a folder you unzipped before), you can bring its stored data in here as a separate database.</p>
      <div class="row-f"><input type="text" id="imp-path" placeholder="${pathHint("Downloads/HRM Viewer", true)}" style="flex:1;min-width:260px"></div>
      <div class="row-f"><label>Name <input type="text" id="imp-name" placeholder="optional — uses the player's name" style="width:240px"></label>
        <label><input type="checkbox" id="imp-move"> Move instead of copy (frees the space in the old folder)</label></div>
      <div class="row-f"><button class="btn sm primary" id="imp-go">Bring it in</button><span id="imp-msg" class="small"></span></div>
      <p class="help">Paste the path of the other viewer's folder (the one with HRM Viewer.exe), its <code>data</code> folder, or a <code>current.db</code> file. A game <code>database.db</code> works too — it's loaded as a new database.</p>`)}</div>`;
  html += `<div id="db-progress" class="overlay" hidden><div class="modal"><h2 id="dbp-title">Working…</h2><div class="progress"><div id="dbp-bar"></div></div><div id="dbp-step" class="muted"></div><div id="dbp-err"></div>
    <div style="text-align:right;margin-top:12px"><button class="btn" id="dbp-close" hidden>Close</button></div></div></div>`;
  return html;
}
async function dbJobWait(title) {
  const box = $("#db-progress");
  box.hidden = false; $("#dbp-title").textContent = title; $("#dbp-err").innerHTML = ""; $("#dbp-close").hidden = true;
  for (;;) {
    const s = await (await fetch("/api/import/progress")).json();
    $("#dbp-bar").style.width = (s.pct || 0) + "%"; $("#dbp-step").textContent = (s.step || "") + (s.state === "running" ? "…" : "");
    if (s.state === "running") { await new Promise((r) => setTimeout(r, 600)); continue; }
    if (s.state === "error") { $("#dbp-err").innerHTML = `<div class="err">${esc(s.error)}</div>`; $("#dbp-close").hidden = false; $("#dbp-close").onclick = () => (box.hidden = true); return false; }
    return true;
  }
}
async function dbPost(action, body) {
  const r = await fetch("/api/dbs/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}
async function afterDbChange(goHome) {
  clearDataCaches();
  HORSE_PICS = null; HORSE_PICS_DB = null; HORSE_PICS_PROM = null;
  FAVS_CACHE = null;
  const picsP = loadHorsePics(true, true);
  await refreshStatus();
  if (goHome) location.hash = "#/"; else render();
  picsP.catch(() => {});
}
databasesPage.after = () => {
  wireSaveFileSettings();
  const msg = (t, bad) => { const el = $("#db-msg"); if (el) el.innerHTML = t ? `<span class="${bad ? "bad-t" : ""}">${esc(t)}</span>` : ""; };
  const mig = $("#mig-go");
  if (mig) mig.onclick = async () => {
    mig.disabled = true; $("#mig-msg").textContent = "Moving…";
    try {
      const favs = (() => { try { return localStorage.getItem("hrm.favs:" + dbKeyId()); } catch (e) { return null; } })();
      await dbPost("migrate", { name: $("#mig-name").value.trim() }); await afterDbChange(false);
      if (favs && dbKeyId() !== "_legacy") { try { if (!localStorage.getItem("hrm.favs:" + dbKeyId())) { localStorage.setItem("hrm.favs:" + dbKeyId(), favs); FAVS_CACHE = null; } } catch (e) { /* not kept */ } renderSidebar(); favSync(); }
    }
    catch (e) { $("#mig-msg").innerHTML = `<span class="bad-t">${esc(e.message)}</span>`; mig.disabled = false; }
  };
  $$("[data-dbopen]", APP).forEach((b) => (b.onclick = async () => {
    try { await dbPost("switch", { id: b.dataset.dbopen }); if (await dbJobWait("Opening database")) await afterDbChange(true); }
    catch (e) { msg(e.message, true); }
  }));
  $$("[data-dbrename]", APP).forEach((b) => (b.onclick = () => {
    const nm = $(`.dbname[data-id="${b.dataset.dbrename}"]`);
    const cur = nm.textContent;
    nm.innerHTML = `<input type="text" value="${esc(cur)}" style="width:220px"> <button class="btn primary">Save</button>`;
    const inp = nm.querySelector("input"); inp.focus(); inp.select();
    const save = async () => { try { await dbPost("rename", { id: b.dataset.dbrename, name: inp.value.trim() }); await afterDbChange(false); } catch (e) { msg(e.message, true); } };
    nm.querySelector("button").onclick = save;
    inp.onkeydown = (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") render(); };
  }));
  $$("[data-dbdel]", APP).forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Click again to delete for good"; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete"; } }, 4000); return; }
    try { await dbPost("delete", { id: b.dataset.dbdel }); await afterDbChange(false); } catch (e) { msg(e.message, true); }
  }));
  const imp = $("#imp-go");
  if (imp) imp.onclick = async () => {
    $("#imp-msg").textContent = "";
    const path = $("#imp-path").value.trim();
    if (!path) { $("#imp-msg").innerHTML = '<span class="bad-t">Paste a folder or file path first.</span>'; return; }
    try {
      const j = await dbPost("import", { path, name: $("#imp-name").value.trim(), move: $("#imp-move").checked });
      if (await dbJobWait(j.kind === "save" ? "Loading the save into a new database" : "Bringing in the database")) await afterDbChange(true);
    } catch (e) { $("#imp-msg").innerHTML = `<span class="bad-t">${esc(e.message)}</span>`; }
  };
};

// ------------------------------------------------------------------ start
bindRunnerToggles(APP);
async function refreshStatus() {
  const [st] = await Promise.all([
    api("status", { noAbort: true }).catch(() => null),
    loadGameFmt(),
    loadNotes(),
  ]);
  STATUS = st;
  STATUS_VER++;
  if (HORSE_PICS && HORSE_PICS_DB === null) HORSE_PICS_DB = (STATUS && STATUS.db && STATUS.db.id) || "";
  if (!STATUS || !STATUS.loaded) NOTES = { tags: [], items: {} };
  const m = (STATUS && STATUS.meta) || {};
  const dbn = STATUS && STATUS.db ? STATUS.db.name : "";
  $("#gamedate").innerHTML = STATUS ? `<span class="dbn">${esc(dbn || "Database")} ▾</span><b>${STATUS.loaded ? "Game date " + fDate(m.game_date) : "Empty"}</b>` : "";
  drawDbBanner();
  renderFooter();
  renderSidebar();
  if (STATUS && STATUS.job && STATUS.job.state === "running" && !$("#load-ov")) { /* an import started elsewhere; leave it */ }
}
// the old-layout banner hides on the Databases page; that's all that changes between pages, so no need to ask the viewer again (16.9.1)
function drawDbBanner() {
  const el = $("#db-banner");
  if (!el) return;
  const want = !!(STATUS && STATUS.legacy && location.hash !== "#/databases");
  const has = el.querySelector("#legacy-banner");
  if (want && !has) el.insertAdjacentHTML("beforeend", `<div class="banner" id="legacy-banner"><span>Version 7.9 can keep several databases. Your stored data is still in the old layout:
    move it into the new structure so it gets its own name next to any other saves.</span><a class="btn primary" href="#/databases">Move it now</a></div>`);
  else if (!want && has) has.remove();
  missingBanner(el);
}
// 16.13: a save from an older version of the game lacks some of what the viewer shows. It still loads (those figures are blank);
// this says so once per load, with the list behind "What's missing". Hide keeps it closed until the next load.
function missingBanner(el) {
  const m = STATUS && STATUS.meta && STATUS.meta.missing, key = "hrm.missingHidden";
  const id = String((STATUS && STATUS.meta && STATUS.meta.loaded_at) || "");
  let hidden = false;
  try { hidden = localStorage.getItem(key) === id; } catch (e) { /* this page only */ }
  const want = !!(m && m.count && STATUS.loaded && !hidden && location.hash !== "#/databases");
  const has = el.querySelector("#missing-banner");
  if (!want) { if (has) has.remove(); return; }
  if (has) return;
  const nt = (m.tables || []).length;
  el.insertAdjacentHTML("beforeend", `<div class="banner warn" id="missing-banner"><span>⚠ <b>Some data is missing.</b> This save is from an older version of Horse Racing Manager, so ${fNum(m.count)} of the things the viewer shows aren't in it${nt ? ` (${fNum(nt)} whole section${nt === 1 ? "" : "s"})` : ""}. Everything else works; those figures are left blank.</span>
    <span style="white-space:nowrap"><button class="btn" data-missing-show>What's missing</button> <button class="btn" data-missing-hide title="Hide until a save is loaded again">Hide</button></span></div>`);
  const b = el.querySelector("#missing-banner");
  b.querySelector("[data-missing-hide]").addEventListener("click", () => { try { localStorage.setItem(key, id); } catch (e) { /* this page only */ } b.remove(); });
  b.querySelector("[data-missing-show]").addEventListener("click", () => missingDetails(m));
}
function missingDetails(m) {
  const ov = document.createElement("div");
  ov.className = "overlay";
  const tabs = (m.tables || []).map((t) => `<li><b>${esc(t.label)}</b> <span class="muted">— the whole section</span></li>`).join("");
  const cols = (m.columns || []).map((t) => `<li><b>${esc(t.label)}</b>: ${t.fields.map((f) => `<span title="${esc(f.column)}">${esc(f.label)}</span>`).join(", ")}</li>`).join("");
  ov.innerHTML = `<div class="modal missing-modal"><div class="ch-mhead"><h2>What's missing from this save</h2><button class="btn" data-missing-close>Close</button></div>
    <p class="muted">Your save is from an older version of the game, which didn't record these. The viewer loads without them and leaves them blank (a dash, or 0).
    Loading a save from the current version of the game fills them in.</p><ul class="missing-list">${tabs}${cols}</ul></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (ev) => { if (ev.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", (ev) => { if (ev.target === ov || ev.target.closest("[data-missing-close]")) close(); });
}
window.addEventListener("hashchange", () => { render(); drawDbBanner(); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
(async () => {
  loadHorsePics(true, true).catch(() => {});
  await refreshStatus();
  autoPoll();
  if (!STATUS) { APP.innerHTML = `<div class="err-box">Can't reach the viewer. Make sure its window is still open, then refresh this page.</div>`; return; }
  render();
  setTimeout(offerLinuxMenu, 2500);
})();


// ------------------------------------------------------------------ Mac and Linux
// an example path in the style of this computer (for the "type a path" boxes)
function pathHint(tail, dir) {
  const p = (STATUS && STATUS.platform) || "windows";
  if (p === "mac") return dir ? "/Users/you/" + tail : "/Users/you/…/" + tail;
  if (p === "linux") return dir ? "/home/you/" + tail : "/home/you/…/" + tail;
  return dir ? "C:\\Users\\you\\" + tail.replace(/\//g, "\\") : "C:\\Users\\you\\...\\" + tail;
}
// a short message in the corner, with an optional button
function toast(html, action, ms = 6000) {
  let box = document.getElementById("toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = `<span>${html}</span>`;
  if (action) { const b = document.createElement("button"); b.className = "btn sm"; b.textContent = action[0]; b.onclick = () => { action[1](); t.remove(); }; t.appendChild(b); }
  box.appendChild(t);
  setTimeout(() => t.classList.add("out"), ms);
  setTimeout(() => t.remove(), ms + 600);
  return t;
}
// In the app's own window on Mac and Linux the web view can't download files or open new windows by itself,
// so the viewer does it: downloads go to your Downloads folder, outside links open in your browser.
const nativeWindow = () => !!(STATUS && STATUS.windowed);
async function nativeSave(a) {
  const t = toast("Saving…");
  try {
    const r = await fetch(a.href);
    if (!r.ok) throw new Error("the file couldn't be made (" + r.status + ")");
    let name = a.getAttribute("download");
    if (!name) {
      const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
      name = m ? decodeURIComponent(m[1]) : decodeURIComponent((a.pathname || "").split("/").pop() || "download");
    }
    const res = await (await fetch("/api/desktop/save?name=" + encodeURIComponent(name), { method: "POST", body: await r.blob() })).json();
    t.remove();
    if (res.error) throw new Error(res.error);
    const shown = res.path.split(/[\\/]/).pop();
    toast(`Saved to Downloads: <b>${esc(shown)}</b>`, [STATUS.platform === "mac" ? "Show in Finder" : "Show in folder",
      () => fetch("/api/desktop/reveal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: res.path }) })]);
  } catch (err) {
    t.remove();
    toast(`Couldn't save the file: ${esc(err.message)}`);
  }
}
document.addEventListener("click", (e) => {
  if (!nativeWindow() || e.defaultPrevented) return;
  const a = e.target.closest && e.target.closest("a[href]");
  if (!a) return;
  if (a.hasAttribute("download")) { e.preventDefault(); e.stopPropagation(); nativeSave(a); return; }
  const outside = /^https?:/i.test(a.href) && new URL(a.href).origin !== location.origin;
  if (outside) {
    e.preventDefault(); e.stopPropagation();
    fetch("/api/desktop/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: a.href }) });
  }
}, true);
// Linux: offer once to add HRM Viewer to the applications menu (the Windows app asks the same about shortcuts)
function offerLinuxMenu() {
  if (!STATUS || !STATUS.desktop || STATUS.platform !== "linux") return;
  try { if (localStorage.getItem("hrm.menuAsked")) return; localStorage.setItem("hrm.menuAsked", "1"); } catch (e) { return; }
  toast("Add HRM Viewer to your applications menu, so you can open it like any other program?", ["Add to menu", async () => {
    const r = await fetch("/api/desktop/shortcut", { method: "POST" });
    toast(r.ok ? "Added. HRM Viewer is in your applications menu." : "Couldn't add it. You can try again in Settings.");
  }], 20000);
}

// 16.7.16: section menus on long tabs (Training & plans): scroll to the section without changing the page's address
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("[data-jump]");
  if (!a) return;
  e.preventDefault();
  const el = document.getElementById(a.dataset.jump);
  if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
});


// ------------------------------------------------------------------ 16.7.17: two buttons in the header, beside the search box:
// "Update data" loads the newest save from the game's database.db straight away (like Databases → Check now), and
// "Update app" checks GitHub for a new version of the viewer and installs it
var UPD_BUSY = false;      // var: the automatic watcher above reads it
function updButtons() {
  const d = $("#upd-data"), a = $("#upd-app"), im = $("#upd-img");
  if (im && !im.disabled) im.innerHTML = `${icon("picture")}<span>Update images</span>`;
  if (d && !UPD_BUSY) d.innerHTML = `${icon("refresh")}<span>Update data</span>`;
  if (a) {
    const newer = GH && GH.newer;
    a.classList.toggle("has-new", !!newer);
    a.innerHTML = `${icon("update")}<span>${newer ? `Update app <b>${esc(GH.latest)}</b>` : "Update app"}</span>`;
    a.title = newer ? `HRM Viewer ${GH.latest} is available (you have ${GH.current}). Click to install it.` : "Check for a new version of HRM Viewer";
  }
}
async function updData() {
  const btn = $("#upd-data");
  if (UPD_BUSY || !btn) return;
  UPD_BUSY = true; btn.disabled = true;
  const say = (t) => { btn.innerHTML = `<span class="spin"></span><span>${t}</span>`; };
  say("Checking…");
  const done = () => { UPD_BUSY = false; btn.disabled = false; updButtons(); };
  let a;
  try {
    a = await (await fetch("/api/auto/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wait: true }) })).json();
  } catch (e) { done(); return toast("The viewer couldn't be reached."); }
  if (a.state === "nofile" || !a.path || !a.exists) {
    done();
    return toast("The viewer doesn't know where this save's <b>database.db</b> is. Load it once from the game's folder, or set the file under Settings → Database.", ["Load new database", () => openLoad()], 9000);
  }
  if (a.state === "current" && !a.running) { done(); return toast(`✓ Already up to date: the save hasn't changed since it was loaded (game date <b>${fDate(a.game_date)}</b>).`); }
  if (a.state === "skipped") { done(); autoPoll(true); return toast(esc(a.message || "The save wasn't loaded.")); }
  if (a.state === "waiting" && !a.running) { done(); return toast(esc(a.message || "Try again in a moment.")); }
  // loading: follow it until it's finished, then show the new data
  const before = (AUTO_LAST && AUTO_LAST.loaded_at) || a.loaded_at;
  say("Updating…");
  for (let i = 0; i < 1800; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    try { a = await (await fetch("/api/auto")).json(); } catch (e) { continue; }
    if (a.job === "confirm") { done(); autoPoll(true); return; }      // a question about the save: the load window asks it
    if (!a.running && a.state !== "updating") break;
  }
  done();
  if (a.state === "error") return toast(esc(a.message || "The update failed."), ["Database", () => (location.hash = "#/databases")], 9000);
  AUTO_LAST = a;      // so the automatic watcher doesn't show its own "updated" bar as well
  clearDataCaches();
  await refreshStatus();
  render();
  toast(a.loaded_at !== before ? `✓ Updated from your save: game date <b>${fDate(a.game_date)}</b>.` : "✓ Up to date.");
}
async function updApp() {
  const btn = $("#upd-app");
  if (GH && GH.newer) return githubInstall("");
  btn.disabled = true; btn.innerHTML = `<span class="spin"></span><span>Checking…</span>`;
  await githubCheck(true);
  btn.disabled = false; updButtons();
  if (!GH) return toast("GitHub couldn't be reached. Check your internet connection and try again.");
  if (GH.newer) return toast(`HRM Viewer <b>${esc(GH.latest)}</b> is available.`, ["Install now", () => githubInstall("")], 10000);
  toast(`✓ You have the latest version (${esc(GH.current)}).`);
}
// 16.18: "Update images" brings in the horse pictures the game has exported to its horse_images folder now
async function updImages() {
  const btn = $("#upd-img");
  if (!btn || btn.disabled) return;
  btn.disabled = true; btn.innerHTML = `<span class="spin"></span><span>Checking…</span>`;
  let r;
  try { r = await (await fetch("/api/game_images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run: true }) })).json(); }
  catch (e) { r = null; }
  btn.disabled = false; updButtons();
  if (!r) return toast("The viewer couldn't be reached.");
  if (!r.dir) return toast("The game's <b>horse_images</b> folder wasn't found. Export a stable's horse pictures in the game first.", ["Settings", () => (location.hash = "#/settings?s=pictures")], 9000);
  const n = (r.added || []).length + (r.updated || []).length;
  const names = (xs) => xs.slice(0, 4).map((x) => esc(x.name)).join(", ") + (xs.length > 4 ? ` and ${fNum(xs.length - 4)} more` : "");
  const left = (r.mismatch || []).length + (r.unknown || []).length;
  if (n) {
    await loadHorsePics(true); apiCacheClear(); CARD_CACHE.clear(); render();
    toast(`✓ ${fNum(n)} new picture${n === 1 ? "" : "s"} added to the gallery: ${names((r.added || []).concat(r.updated || []))}.` + (left ? ` ${fNum(left)} left alone.` : ""), left ? ["Details", () => (location.hash = "#/settings?s=pictures")] : null, 8000);
  } else toast(`✓ Up to date: ${fNum(r.files)} picture${r.files === 1 ? "" : "s"} in the game's folder, all already in place.` + (left ? ` ${fNum(left)} left alone (name or number doesn't match this save).` : ""), left ? ["Details", () => (location.hash = "#/settings?s=pictures")] : null, 7000);
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#upd-data")) { e.preventDefault(); updData(); }
  else if (e.target.closest("#upd-app")) { e.preventDefault(); updApp(); }
  else if (e.target.closest("#upd-img")) { e.preventDefault(); updImages(); }
});
updButtons();

// ------------------------------------------------------------------ 16.8: Settings → Custom tables
// Build your own tables: pick what each row is (a horse, a race run, a sale…), the columns, filters and sort, and save it.
// Saved tables are kept with the viewer's settings (config.json), so they work with every database.
let CT = null;      // { tables, sources }
async function ctLoad(force) {
  if (!CT || force) CT = await (await fetch("/api/custom_tables")).json();
  return CT;
}
async function ctStore(tables) {
  const r = await fetch("/api/custom_tables", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tables }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Couldn't save.");
  CT.tables = j.tables;
  apiCacheClear();
  return j.tables;
}
const ctSrc = (k) => (CT && CT.sources.find((s) => s.key === k)) || null;
const ctField = (src, k) => (src && src.fields.find((f) => f.key === k)) || null;
const CT_NUMERIC = ["int", "num", "money", "pct", "pct100", "dist", "racetime", "odds", "speed", "height", "weight"];
const CT_LINKED = { horse: "horse", stable: "stable", person: "person", course: "course", race: "race" };
function ctCell(kind, v) {
  if (Array.isArray(v)) {
    const [name, id] = v;
    if (name == null || name === "") return '<span class="muted">—</span>';
    if (CT_LINKED[kind] && id != null) return L[CT_LINKED[kind]](id, name);
    if (kind === "auction" && id != null) return `<a href="#/auction/${id}">${esc(name)}</a>`;
    if (kind === "house" && id != null) return `<a href="#/auction-house/${id}">${esc(name)}</a>`;
    return esc(name);
  }
  if (v == null || v === "") return '<span class="muted">—</span>';
  switch (kind) {
    case "date": return fDate(v);
    case "money": return fMoney(v);
    case "int": return fNum(v);
    case "num": return fNum(v, Math.abs(v) < 100 && v % 1 ? 1 : 0);
    case "pct": return `${fNum(v * 100, 1)}%`;
    case "pct100": return `${fNum(v, 0)}%`;
    case "dist": return fDist(v);
    case "racetime": return fTime(v);
    case "odds": return fOdds(v);
    case "speed": return fSpeed(v * 3.6);
    case "height": return fHeight(v);
    case "weight": return fWeight(v);
    case "bool": return v ? "✓" : '<span class="muted">—</span>';
    case "grade": return grade(v);
    default: return esc(v);
  }
}
function ctTable(res, sortable) {
  const cols = res.cols.map((c, i) => ({
    h: esc(c.label), cls: CT_NUMERIC.includes(c.kind) || c.kind === "date" || c.kind === "bool" ? "num" : "", sort: sortable ? c.key : undefined,
    f: (r) => ctCell(c.kind, r.v[i]),
  }));
  const si = res.cols.findIndex((c) => c.kind === "stable");
  const rows = res.rows.map((v) => {
    const r = { v };
    if (si >= 0 && Array.isArray(v[si])) r.stable_id = v[si][1];
    return r;
  });
  return table(cols, rows, { empty: "No rows match.", sort: res.sort && res.sort[0], dir: res.sort && res.sort[1], ascCols: res.cols.filter((c) => !CT_NUMERIC.includes(c.kind) || c.kind === "racetime").map((c) => c.key), wide: res.cols.length > 8 });
}
function ctDefQuery(def, extra) {
  return "custom_table?" + new URLSearchParams(Object.assign({ def: JSON.stringify(def) }, extra || {}));
}
// ready-made tables to start from
const CT_STARTERS = [
  { name: "Your horses' trials, first to last", source: "trials", cols: ["date", "horse", "course", "track", "distance", "time", "speed", "jockey"], filters: [{ f: "stable", op: "yours" }], sort: ["date", "asc"] },
  { name: "Group 1 winners", source: "results", cols: ["date", "race", "course", "distance", "horse", "jockey", "trainer", "time", "prize"], filters: [{ f: "grade", op: "is", v: "G1" }, { f: "pos", op: "eq", v: 1 }], sort: ["date", "desc"] },
  { name: "Top jockeys", source: "people", cols: ["name", "age", "employer", "j_starts", "j_wins", "j_pct", "j_money", "j_skill"], filters: [{ f: "j_starts", op: "ge", v: 50 }], sort: ["j_wins", "desc"] },
  { name: "Biggest auction sales", source: "sales", cols: ["date", "horse", "age", "sale", "house", "price", "seller", "buyer"], filters: [{ f: "sold", op: "yes" }], sort: ["price", "desc"] },
  { name: "Your racehorses", source: "horses", cols: ["name", "age", "sex", "starts", "wins", "seconds", "thirds", "prize", "rating", "last_run"], filters: [{ f: "stable", op: "yours" }, { f: "alive", op: "yes" }], sort: ["rating", "desc"] },
];
const ctOwnIds = () => [...ownedSet()].join(",");
// what the server is sent: "your stables" gets the ids, and typed values become the stored units
function ctForServer(def) {
  const src = ctSrc(def.source);
  return Object.assign({}, def, {
    filters: (def.filters || []).map((x) => {
      const f = ctField(src, x.f);
      if (!f) return x;
      if (x.op === "yours") return Object.assign({}, x, { v: ctOwnIds() });
      let v = x.v;
      if (v === "" || v == null || !["eq", "ne", "gt", "ge", "lt", "le", "on"].includes(x.op)) return x;
      if (f.kind === "date") { const t = Date.parse(v + "T00:00:00Z"); v = isNaN(t) ? null : t / 1000 + (x.op === "le" ? 86399 : x.op === "gt" ? 86399 : 0); }
      else if (f.kind === "money") v = +v / fxRate();
      else if (f.kind === "pct") v = +v / 100;
      else if (f.kind === "speed") v = +v / 3.6;
      else v = +v;
      return Object.assign({}, x, { v });
    }),
  });
}
async function customTablesPage(route) {
  await ctLoad(false);
  const id = route.parts[1], sub = route.parts[2];
  if (id === "new" || sub === "edit") return ctBuilderPage(route);
  if (id) return ctViewPage(route);
  const list = CT.tables || [];
  let html = settingsTabs("custom") + `<div class="page-head"><div><h1>Custom tables</h1><div class="sub">Build your own tables: choose what each row is, the columns, filters and sort, then save it to come back to.
    They're kept with your settings, so they work with every database.</div></div><a class="btn primary" href="#/custom-tables/new">New table</a></div>`;
  html += panel("Your tables", list.length ? `<div class="ct-list">${list.map((t) => {
    const s = ctSrc(t.source);
    return `<a class="ct-card" href="#/custom-tables/${t.id}"><b>${esc(t.name)}</b><span class="small muted">${esc(s ? s.label : t.source)} · ${fNum((t.cols || []).length)} column${(t.cols || []).length === 1 ? "" : "s"}${(t.filters || []).length ? ` · ${fNum(t.filters.length)} filter${t.filters.length === 1 ? "" : "s"}` : ""}</span>${t.about ? `<span class="small">${esc(t.about)}</span>` : ""}</a>`;
  }).join("")}</div>` : '<div class="empty">No tables yet. Start a new one, or from one of the ideas below.</div>');
  html += `<div style="margin-top:16px">${panel("Ideas to start from", `<div class="ct-list">${CT_STARTERS.map((t, i) => `<a class="ct-card ghost" href="#/custom-tables/new?starter=${i}"><b>${esc(t.name)}</b><span class="small muted">${esc(ctSrc(t.source).label)}</span></a>`).join("")}</div>`, "Opens the table builder with it filled in; change anything before you save")}</div>`;
  return html;
}
async function ctViewPage(route) {
  const t = (CT.tables || []).find((x) => x.id === route.parts[1]);
  if (!t) return settingsTabs("custom") + `<div class="err-box">That table isn't saved any more. <a href="#/custom-tables">All custom tables</a></div>`;
  const q = route.q || {};
  const def = ctForServer(Object.assign({}, t, q.sort ? { sort: [q.sort, q.dir || "desc"] } : {}));
  const res = await api(ctDefQuery(def, { page: q.page || 1, size: q.size || t.size || 100 }));
  const s = ctSrc(t.source);
  return settingsTabs("custom") + `<div class="page-head"><div><div class="crumb"><a href="#/custom-tables">Custom tables</a></div><h1>${esc(t.name)}</h1>
    <div class="sub">${esc(t.about || (s ? s.about : ""))} ${fNum(res.total)} row${res.total === 1 ? "" : "s"}.</div></div>
    <div style="display:flex;gap:8px"><a class="btn" href="#/custom-tables/${t.id}/edit">Edit table</a></div></div>
    <section class="panel">${res.error ? `<div class="err-box">${esc(res.error)}</div>` : ctTable(res, true) + pager(res)}</section>`;
}
async function ctBuilderPage(route) {
  const editing = route.parts[2] === "edit" ? (CT.tables || []).find((x) => x.id === route.parts[1]) : null;
  const st = route.q && route.q.starter !== undefined ? CT_STARTERS[+route.q.starter] : null;
  const src0 = (editing && editing.source) || (st && st.source) || "horses";
  const s0 = ctSrc(src0);
  CT_DRAFT = JSON.parse(JSON.stringify(editing || st || { name: "", source: src0, cols: s0.default.slice(), filters: [], sort: s0.sort.slice(), size: 100 }));
  if (!CT_DRAFT.size) CT_DRAFT.size = 100;
  if (!CT_DRAFT.sort) CT_DRAFT.sort = s0.sort.slice();
  CT_DRAFT._editing = editing ? editing.id : null;
  return settingsTabs("custom") + `<div class="page-head"><div><div class="crumb"><a href="#/custom-tables">Custom tables</a></div><h1>${editing ? "Edit table" : "New table"}</h1>
    <div class="sub">Choose what each row is, then the columns, any filters and the order. The preview updates as you go.</div></div></div>
    <div class="ct-builder"><div class="ct-side" id="ct-side"></div><div class="ct-main"><section class="panel"><div class="panel-head"><h2>Preview</h2><span class="note" id="ct-count"></span></div><div id="ct-prev"><div class="loading">Loading…</div></div></section></div></div>`;
}
customTablesPage.after = (route) => { if ($("#ct-side")) { ctSide(); ctPreview(); } };
let CT_DRAFT = null, CT_PREV_SEQ = 0;
function ctOps(kind) {
  if (kind === "bool") return [["yes", "is yes"], ["no", "is no"]];
  if (kind === "date") return [["ge", "on or after"], ["le", "on or before"], ["on", "on"], ["empty", "is empty"], ["notempty", "isn't empty"]];
  if (CT_NUMERIC.includes(kind)) return [["ge", "at least"], ["le", "at most"], ["gt", "more than"], ["lt", "less than"], ["eq", "equals"], ["ne", "isn't"], ["empty", "is empty"], ["notempty", "isn't empty"]];
  const o = [["has", "contains"], ["is", "is"], ["isnot", "isn't"], ["nothas", "doesn't contain"], ["empty", "is empty"], ["notempty", "isn't empty"]];
  if (kind === "stable") o.unshift(["yours", "is one of yours"]);
  return o;
}
const CT_UNIT = { money: () => curSymbol(), pct: () => "%", pct100: () => "%", dist: () => "m", racetime: () => "seconds", speed: () => "km/h", height: () => "cm", weight: () => "kg" };
function ctFieldSelect(src, cur, exclude, attr) {
  const groups = [];
  src.fields.forEach((f) => { if (exclude && exclude.includes(f.key) && f.key !== cur) return; let g = groups.find((x) => x[0] === f.group); if (!g) groups.push((g = [f.group, []])); g[1].push(f); });
  return `<select ${attr}>${cur ? "" : '<option value="">Choose…</option>'}${groups.map(([g, fs]) => `<optgroup label="${esc(g)}">${fs.map((f) => `<option value="${f.key}" ${f.key === cur ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</optgroup>`).join("")}</select>`;
}
function ctSide() {
  const d = CT_DRAFT, src = ctSrc(d.source);
  const box = $("#ct-side");
  box.innerHTML = `<section class="panel ct-form">
    <label class="ct-l">Name<input type="text" id="ct-name" value="${esc(d.name || "")}" placeholder="My table" maxlength="80"></label>
    <label class="ct-l">Each row is<select id="ct-src">${CT.sources.map((s) => `<option value="${s.key}" ${s.key === d.source ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>
      <span class="small muted">${esc(src.about)}</span></label>
    <div class="ct-l">Columns <span class="small muted">in this order</span>
      <ol class="ct-cols">${d.cols.map((k, i) => { const f = ctField(src, k); return f ? `<li><span>${esc(f.label)}</span><span class="ct-acts">
        <button class="btn sm" data-ctup="${i}" ${i ? "" : "disabled"} title="Move up">↑</button><button class="btn sm" data-ctdn="${i}" ${i < d.cols.length - 1 ? "" : "disabled"} title="Move down">↓</button><button class="btn sm" data-ctrm="${i}" title="Remove">✕</button></span></li>` : ""; }).join("")}</ol>
      ${ctFieldSelect(src, "", d.cols, 'id="ct-add"').replace("Choose…", "Add a column…")}</div>
    <div class="ct-l">Filters <span class="small muted">rows must match all of them</span>
      <div class="ct-filters">${(d.filters || []).map((x, i) => {
        const f = ctField(src, x.f), ops = f ? ctOps(f.kind) : [], noVal = ["empty", "notempty", "yes", "no", "yours"].includes(x.op);
        const unit = f && CT_UNIT[f.kind] ? CT_UNIT[f.kind]() : "";
        return `<div class="ct-f" data-i="${i}">${ctFieldSelect(src, x.f, null, `data-ctf="${i}"`)}
          <select data-cto="${i}">${ops.map(([k, n]) => `<option value="${k}" ${k === x.op ? "selected" : ""}>${n}</option>`).join("")}</select>
          ${noVal ? "<span></span>" : `<input data-ctv="${i}" type="${f && f.kind === "date" ? "date" : f && CT_NUMERIC.includes(f.kind) ? "number" : "text"}" step="any" value="${esc(x.v ?? "")}" placeholder="${unit ? esc(unit) : "value"}">`}
          <button class="btn sm" data-ctfx="${i}" title="Remove this filter">✕</button></div>`;
      }).join("")}</div>
      <button class="btn sm" id="ct-addf">+ Add a filter</button></div>
    <div class="ct-l">Sort by<div class="ct-row">${ctFieldSelect(src, d.sort[0], null, 'id="ct-sort"')}<select id="ct-dir"><option value="desc" ${d.sort[1] === "desc" ? "selected" : ""}>Biggest / newest first</option><option value="asc" ${d.sort[1] === "asc" ? "selected" : ""}>Smallest / oldest first</option></select></div></div>
    <label class="ct-l">Rows per page<select id="ct-size">${[25, 50, 100, 250, 500, 1000, 2500, 5000].map((n) => `<option ${+d.size === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="ct-l">Description <span class="small muted">optional</span><input type="text" id="ct-about" value="${esc(d.about || "")}" maxlength="300"></label>
    <div class="ct-btns"><button class="btn primary" id="ct-save">${d._editing ? "Save changes" : "Save table"}</button><a class="btn" href="${d._editing ? "#/custom-tables/" + d._editing : "#/custom-tables"}">Cancel</a>
      ${d._editing ? `<span class="grow"></span><button class="btn" id="ct-dup">Duplicate</button><button class="btn danger" id="ct-del">Delete</button>` : ""}</div></section>`;
  const redo = (prev = true) => { ctSide(); if (prev) ctPreview(); };
  $("#ct-name").oninput = (e) => (d.name = e.target.value);
  $("#ct-about").oninput = (e) => (d.about = e.target.value);
  $("#ct-src").onchange = (e) => { const s = ctSrc(e.target.value); Object.assign(d, { source: s.key, cols: s.default.slice(), filters: [], sort: s.sort.slice() }); redo(); };
  $("#ct-add").onchange = (e) => { if (e.target.value) { d.cols.push(e.target.value); redo(); } };
  $("#ct-sort").onchange = (e) => { d.sort[0] = e.target.value; ctPreview(); };
  $("#ct-dir").onchange = (e) => { d.sort[1] = e.target.value; ctPreview(); };
  $("#ct-size").onchange = (e) => { d.size = +e.target.value; ctPreview(); };
  $("#ct-addf").onclick = () => { const f = src.fields.find((x) => !d.filters.some((y) => y.f === x.key)) || src.fields[0]; d.filters.push({ f: f.key, op: ctOps(f.kind)[0][0], v: "" }); redo(false); };
  box.querySelectorAll("[data-ctup]").forEach((b) => (b.onclick = () => { const i = +b.dataset.ctup; [d.cols[i - 1], d.cols[i]] = [d.cols[i], d.cols[i - 1]]; redo(); }));
  box.querySelectorAll("[data-ctdn]").forEach((b) => (b.onclick = () => { const i = +b.dataset.ctdn; [d.cols[i + 1], d.cols[i]] = [d.cols[i], d.cols[i + 1]]; redo(); }));
  box.querySelectorAll("[data-ctrm]").forEach((b) => (b.onclick = () => { if (d.cols.length > 1) { d.cols.splice(+b.dataset.ctrm, 1); redo(); } }));
  box.querySelectorAll("[data-ctf]").forEach((el) => (el.onchange = () => { const x = d.filters[+el.dataset.ctf], f = ctField(src, el.value); x.f = el.value; x.op = ctOps(f.kind)[0][0]; x.v = ""; redo(); }));
  box.querySelectorAll("[data-cto]").forEach((el) => (el.onchange = () => { d.filters[+el.dataset.cto].op = el.value; redo(); }));
  box.querySelectorAll("[data-ctv]").forEach((el) => (el.oninput = debounce(() => { d.filters[+el.dataset.ctv].v = el.value; ctPreview(); }, 400)));
  box.querySelectorAll("[data-ctfx]").forEach((b) => (b.onclick = () => { d.filters.splice(+b.dataset.ctfx, 1); redo(); }));
  $("#ct-save").onclick = async () => {
    const t = { id: d._editing || "t" + Date.now().toString(36), name: (d.name || "").trim() || "My table", about: (d.about || "").trim(), source: d.source, cols: d.cols, filters: d.filters, sort: d.sort, size: d.size };
    const list = (CT.tables || []).slice(), at = list.findIndex((x) => x.id === t.id);
    if (at >= 0) list[at] = t; else list.push(t);
    try { await ctStore(list); location.hash = "#/custom-tables/" + t.id; toast(`✓ Saved “${esc(t.name)}”.`); } catch (e) { toast(esc(e.message)); }
  };
  if (d._editing) {
    $("#ct-dup").onclick = async () => {
      const t = Object.assign(JSON.parse(JSON.stringify(CT.tables.find((x) => x.id === d._editing))), { id: "t" + Date.now().toString(36) });
      t.name = t.name + " (copy)";
      await ctStore((CT.tables || []).concat([t])); location.hash = "#/custom-tables/" + t.id + "/edit";
    };
    $("#ct-del").onclick = async () => {
      const b = $("#ct-del");
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Click again to delete"; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete"; } }, 4000); return; }
      await ctStore((CT.tables || []).filter((x) => x.id !== d._editing)); location.hash = "#/custom-tables"; toast("Table deleted.");
    };
  }
}
async function ctPreview() {
  const seq = ++CT_PREV_SEQ, box = $("#ct-prev");
  if (!box) return;
  box.classList.add("dim");
  try {
    const res = await api(ctDefQuery(ctForServer(CT_DRAFT), { page: 1, size: Math.min(CT_DRAFT.size || 100, 100) }));
    if (seq !== CT_PREV_SEQ || !box.isConnected) return;
    box.innerHTML = res.error ? `<div class="err-box">${esc(res.error)}</div>` : ctTable(res, false);
    $("#ct-count").textContent = res.error ? "" : `${fNum(res.total)} row${res.total === 1 ? "" : "s"}${res.total > res.rows.length ? ` · first ${fNum(res.rows.length)} shown` : ""}`;
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (seq === CT_PREV_SEQ && box.isConnected) box.innerHTML = `<div class="err-box">${esc(e.message)}</div>`;
  }
  box.classList.remove("dim");
}

// ------------------------------------------------------------------ 16.9: table tools
// Every table the viewer can rearrange gets a ⋮ menu on each heading (sort, then-by, filter, group, colour scale, pin, hide)
// and a "Table" menu beside its CSV button (columns, totals row, compact rows, pinned rows, saved views, copy, Excel, reset).
// Everything is kept with the table's layout (see clRemember). Tables that load a page at a time from the viewer (lists with
// a pager, or headings that sort on the server) keep the column options that only change how they look.
let CL_UID = 0;
const CL_STYLE = new Map();      // table uid → its <style> (hidden and pinned columns)
const CL_VIEWS = "hrm.colViews";
function clViewsAll() { try { return JSON.parse(localStorage.getItem(CL_VIEWS) || "{}") || {}; } catch (e) { return {}; } }
function clViewsWrite(v) { try { localStorage.setItem(CL_VIEWS, JSON.stringify(v)); } catch (e) { /* this visit only */ } }
const clIds = (tbl) => [...clHeadRow(tbl).cells].map((th) => th.dataset.cid);
const clIsFold = (tr) => tr.cells.length === 1 && tr.cells[0].colSpan > 1;
function clPaged(tbl) {
  if (tbl._paged !== undefined) return tbl._paged;
  const wrap = tbl.closest(".tbl-wrap, .wide-wrap, .grid-scroll") || tbl;
  return (tbl._paged = !!(wrap.parentNode && wrap.parentNode.querySelector(":scope > .pager")) || !!clHeadRow(tbl).querySelector("[data-sort]"));
}
// the sort as a list of {id, dir} (16.8 kept a single one)
function clSorts(L) { return !L.s ? [] : Array.isArray(L.s) ? L.s : [L.s]; }
function clLabelOf(tbl, id) { const th = [...clHeadRow(tbl).cells].find((x) => x.dataset.cid === id); return th ? clLabel(th) || "this column" : id; }

// ---- numbers in cells: what you see (the first line of the cell), in the units shown
function clFirstLine(td) {
  if (!td) return "";
  let t = "";
  if (td.childElementCount) {
    for (let n = td.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && (n.tagName === "DIV" || n.tagName === "BR" || n.tagName === "P" || n.tagName === "UL" || n.tagName === "OL" || n.tagName === "TABLE")) {
        if (t.trim()) break;
        if (n.tagName === "BR") continue;
        t = n.textContent || "";
        if (t.trim()) break;
        continue;
      }
      t += n.textContent || "";
    }
  } else {
    t = td.textContent || "";
  }
  if (t.indexOf("\n") >= 0) t = t.split("\n").find((x) => x.trim()) || "";
  return t.replace(/[▲▼▸▾]/g, "").trim();
}
// a number from text: dates (as ms), race times (seconds), money and amounts with K/M/B, percentages, distances…
function clNum(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim().replace(/^~/, "");
  if (!t || /^[—–-]$/.test(t)) return null;
  let m = t.match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/);
  if (m && m[2] in MON) return { v: Date.UTC(+m[3], MON[m[2]], +m[1]), date: true };
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { v: Date.UTC(+m[1], +m[2] - 1, +m[3]), date: true };
  m = t.match(/^(\d+):(\d{2}(?:\.\d+)?)/);
  if (m) return { v: +m[1] * 60 + +m[2], time: true };
  if (/^\d+\s?[-–]\s?\d/.test(t)) return null;      // a record or a range (3-1-0, 1,000–1,200 m), not one number
  m = t.match(FMT_CL_NUM_RE);
  if (!m) return null;
  const neg = /[-−]/.test(m[1] + m[2]);
  const n = parseFloat(m[3].split(FMT_GRP).join("").replace(/[\s  ]/g, "").replace(FMT_DEC, "."));
  if (!isFinite(n)) return null;
  return { v: (neg ? -1 : 1) * n * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[4] || "").toUpperCase()] || 1) };
}
// write a number the way a column shows its numbers (its currency, unit, K/M/B, decimals, race times, dates)
function clFmtLike(samples, v, avg) {
  if (!isNum(v)) return "—";
  const s = samples.find((x) => clNum(x)) || "";
  const p = clNum(s) || {};
  if (p.date) return fDate(v / 1000);
  if (p.time) {
    const dp = ((s.match(/:\d{2}\.(\d+)/) || [])[1] || "").length;
    const mm = Math.floor(v / 60), ss = v - mm * 60;
    return `${mm}:${ss.toFixed(dp).padStart(dp ? dp + 3 : 2, "0")}`;
  }
  const dec = FMT_DEC, reNum = FMT_CL_LIKE_RE;
  const m = s.match(reNum);
  const pre = m ? m[2] : "", short = samples.some((x) => { const y = x.match(reNum); return y && y[6]; });
  let suf = m ? (m[6] ? "" : m[5]) + m[7].replace(/\s*·.*$/, "") : "";
  if (/^(st|nd|rd|th)\b/.test(suf)) suf = "";      // places: an average place is just a number
  const dps = samples.map((x) => { const y = x.match(reNum); if (!y || y[6]) return 0; const q = y[4].split(dec)[1]; return q ? q.replace(/\D/g, "").length : 0; });
  const trim = (t) => (t.includes(dec) ? t.replace(/0+$/, "").replace(FMT_CL_DEC_END_RE, "") : t);
  let body;
  if (short) {
    const a = Math.abs(v), u = a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "K"] : [1, ""];
    body = trim(numFmt(u[0] === 1 ? 0 : 2).format(a / u[0])) + u[1];
  } else {
    const dp = Math.min(3, Math.max(arrMax(dps), avg && !pre ? 1 : 0));
    body = numFmt(dp).format(Math.abs(v));
  }
  return `${v < 0 ? "−" : ""}${pre}${body}${suf.length < 14 ? suf : ""}`;
}
// one column's values for the visible rows: what's shown in each cell, as numbers where they are numbers
function clColValues(tbl, i, trs) {
  const texts = [], nums = [];
  let isDate = false, isTime = false;
  for (const tr of trs) {
    const t = clFirstLine(tr.cells[i]);
    texts.push(t);
    const n = clNum(t);
    if (n) { nums.push(n.v); if (n.date) isDate = true; if (n.time) isTime = true; }
  }
  const filled = texts.filter((t) => t && !/^[—–-]$/.test(t)).length;
  return { texts, nums, numeric: filled > 0 && nums.length >= filled * 0.8, isDate, isTime };
}
const CL_STATS = { sum: "Sum", avg: "Average", min: "Lowest", max: "Highest" };
function clStat(nums, how) {
  if (!nums.length) return null;
  if (how === "sum") return nums.reduce((a, b) => a + b, 0);
  if (how === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (how === "min") return arrMin(nums);
  return arrMax(nums);
}
// a row's key, to pin it: the first link in it (a horse, a race…) or its first cell
function clRowKey(tr) {
  const a = tr.querySelector("a[href^='#/']");
  return a ? a.getAttribute("href") : "t:" + clFirstLine(tr.cells[0]).slice(0, 80);
}

// ---- the whole table, worked out again: filters and the quick search, the sort (one column or more), groups, pinned rows,
// the totals row and colour scales
function clRefresh(tbl) {
  const tb = tbl.tBodies[0], head = clHeadRow(tbl);
  if (!tb || !head || !tbl.dataset.clk) return;
  const L = clGet(tbl), ids = clIds(tbl), n = ids.length, paged = clPaged(tbl);
  tbl.querySelectorAll("tr.cl-gen").forEach((r) => r.remove());
  // rows, each with the fold-out rows that belong to it, and (16.24.2) the rows under it marked data-cl-child (a category's
  // types, each with its own fold-out rows): they move with it and are sorted among themselves
  const ents = [];
  for (const tr of [...tb.rows]) {
    const p = ents[ents.length - 1];
    if (clIsFold(tr) && p) { (p.k.length ? p.k[p.k.length - 1].f : p.f).push(tr); continue; }
    if (tr._ci === undefined) tr._ci = (tbl._ciN = (tbl._ciN || 0) + 1);
    if (tr.dataset.clChild !== undefined && p) { p.k.push({ tr, f: [] }); continue; }
    ents.push({ tr, f: [], k: [] });
  }
  const col = (id) => ids.indexOf(id);
  const F = paged ? {} : L.f || {}, q = (tbl._q || "").toLowerCase();
  const pass = (e) => {
    if (q && !(e.tr.textContent || "").toLowerCase().includes(q)) return false;
    for (const [id, f] of Object.entries(F)) {
      const i = col(id);
      if (i < 0) continue;
      const t = clFirstLine(e.tr.cells[i]);
      if (f.t === "v") { if (!f.vals.includes(t || "—")) return false; }
      else if (f.t === "s") { if (!t.toLowerCase().includes(String(f.q || "").toLowerCase())) return false; }
      else if (f.t === "n") {
        const v = clNum(t);
        if (!v) return false;
        if (isNum(f.lo) && v.v < f.lo) return false;
        if (isNum(f.hi) && v.v > f.hi) return false;
      }
    }
    return true;
  };
  ents.forEach((e) => (e.ok = pass(e)));
  // the sort: each column numeric or text, as the 16.8 sort worked it out (data-sv first)
  const specs = paged ? [] : clSorts(L).filter((s) => col(s.id) >= 0);
  const keyCache = new Map();
  const keysOf = (list, id) => {
    const i = col(id);
    const ks = list.map((e) => { const td = e.tr.cells[i]; return !td ? { k: null } : td.dataset.sv !== undefined ? (td.dataset.sv === "" ? { k: null } : { k: +td.dataset.sv, num: true }) : sortKey(clFirstLine(td)); });
    const ne = ks.filter((x) => x.k !== null), numeric = ne.length && ne.filter((x) => x.num).length >= ne.length * 0.6;
    const vals = ks.map((x) => (numeric ? (x.num ? x.k : isNum(x.n2) ? x.n2 : null) : x.k === null ? null : String(x.k)));
    return { vals, numeric };
  };
  const keysFor = (id) => {
    if (!keyCache.has(id)) keyCache.set(id, keysOf(ents, id));
    return keyCache.get(id);
  };
  const cmpBy = (id, dir, list) => {
    const { vals, numeric } = list ? keysOf(list, id) : keysFor(id);
    return (a, b) => {
      const va = vals[a.ix], vb = vals[b.ix];
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = numeric ? va - vb : NUM_COLLATOR.compare(va, vb);
      return dir === "asc" ? c : -c;
    };
  };
  ents.forEach((e, ix) => (e.ix = ix));
  const g = !paged && L.g && col(L.g) >= 0 ? L.g : null;
  const cmps = [];
  if (g) cmps.push(cmpBy(g, (specs.find((s) => s.id === g) || {}).dir || "asc"));
  specs.forEach((s) => cmps.push(cmpBy(s.id, s.dir)));
  const pins = new Set(paged ? [] : L.pr || []);
  ents.forEach((e) => (e.pin = pins.size && pins.has(clRowKey(e.tr))));
  ents.sort((a, b) => {
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    for (const c of cmps) { const r = c(a, b); if (r) return r; }
    return a.tr._ci - b.tr._ci;
  });
  ents.forEach((e) => {
    if (e.k.length < 2) return;
    e.k.forEach((k, ix) => (k.ix = ix));
    const kc = specs.map((sp) => cmpBy(sp.id, sp.dir, e.k));
    e.k.sort((a, b) => { for (const c of kc) { const r = c(a, b); if (r) return r; } return a.tr._ci - b.tr._ci; });
  });
  // headings: ▲▼ with the order when sorting by more than one column
  [...head.cells].forEach((th) => {
    th.querySelectorAll(".sarr").forEach((x) => x.remove());
    if (th.hasAttribute("data-sort")) return;
    delete th.dataset.cdir; th.removeAttribute("aria-sort");
    const k = specs.findIndex((s) => s.id === th.dataset.cid);
    if (k >= 0) {
      th.dataset.cdir = specs[k].dir;
      th.setAttribute("aria-sort", specs[k].dir === "asc" ? "ascending" : "descending");
      th.insertAdjacentHTML("beforeend", `<span class="sarr"> ${specs[k].dir === "asc" ? "▲" : "▼"}${specs.length > 1 ? `<sup>${k + 1}</sup>` : ""}</span>`);
    }
    th.classList.toggle("cf-on", !!F[th.dataset.cid]);
    th.classList.toggle("cl-grouped", th.dataset.cid === g);
  });
  // put the rows back in order, with group headings (and subtotals) and the rows filtered out at the end
  const shown = ents.filter((e) => e.ok), gone = ents.filter((e) => !e.ok);
  const mk = (cls, html) => { const tr = document.createElement("tr"); tr.className = "cl-gen " + cls; tr._clOk = true; tr.innerHTML = html; return tr; };
  const how = !paged && L.tot ? L.tot : null;
  const numericCols = new Map();
  const colInfo = (i) => { if (!numericCols.has(i)) numericCols.set(i, clColValues(tbl, i, shown.map((e) => e.tr))); return numericCols.get(i); };
  const statRow = (cls, trs, label) => {
    const cells = ids.map((id, i) => {
      const info = clColValues(tbl, i, trs), all = colInfo(i);
      if (!all.numeric || !info.nums.length) return "<td></td>";
      if (all.isDate && (how === "sum" || how === "avg")) return "<td></td>";
      return `<td class="num"><b>${esc(clFmtLike(all.texts.filter(Boolean).slice(0, 30), clStat(info.nums, how), how === "avg"))}</b></td>`;
    });
    const lab = ids.findIndex((id, i) => !colInfo(i).numeric && !clHidden(tbl, id));
    const at = lab >= 0 ? lab : ids.findIndex((id) => !clHidden(tbl, id));
    if (at >= 0) cells[at] = `<td class="cl-totlab">${label}</td>`;
    return mk(cls, cells.join(""));
  };
  const frag = document.createDocumentFragment();
  let lastG, pinnedDone = false;
  const gi = g ? col(g) : -1, collapsed = tbl._gc || (tbl._gc = new Set());
  const groupMembers = new Map();
  if (g) shown.forEach((e) => { if (e.pin) return; const k = clFirstLine(e.tr.cells[gi]) || "—"; if (!groupMembers.has(k)) groupMembers.set(k, []); groupMembers.get(k).push(e.tr); });
  shown.forEach((e) => {
    if (g && !e.pin) {
      const k = clFirstLine(e.tr.cells[gi]) || "—";
      if (k !== lastG) {
        if (lastG !== undefined && how) frag.appendChild(statRow("cl-sub", groupMembers.get(lastG), `${CL_STATS[how]} · ${esc(lastG)}`));
        lastG = k;
        const ms = groupMembers.get(k);
        frag.appendChild(mk("cl-grph", `<td colspan="${n}"><button type="button" class="cl-gtog" data-clg="${esc(k)}">${collapsed.has(k) ? "▸" : "▾"}</button> <span class="muted">${esc(clLabelOf(tbl, g))}:</span> <b>${esc(k)}</b> <span class="muted small">· ${fNum(ms.length)} row${ms.length === 1 ? "" : "s"}</span></td>`));
      }
    } else if (pins.size && !e.pin && !pinnedDone) { pinnedDone = true; }
    const hide = g && !e.pin && collapsed.has(clFirstLine(e.tr.cells[gi]) || "—");
    e.tr.classList.remove("cf-out", "tf-out");
    e.tr.classList.toggle("cl-gcol", !!hide);
    e.tr.classList.toggle("cl-pinned", !!e.pin);
    frag.appendChild(e.tr);
    e.f.forEach((f) => { f.classList.toggle("cl-gcol", !!hide); f.classList.remove("cf-out"); frag.appendChild(f); });
    e.k.forEach((k) => [k.tr, ...k.f].forEach((f) => { f.classList.toggle("cl-gcol", !!hide); f.classList.remove("cf-out"); frag.appendChild(f); }));
  });
  if (g && lastG !== undefined && how) frag.appendChild(statRow("cl-sub", groupMembers.get(lastG), `${CL_STATS[how]} · ${esc(lastG)}`));
  const lastPin = shown.filter((e) => e.pin).pop();
  ents.forEach((e) => e.tr.classList.remove("cl-pinlast"));
  if (lastPin && shown.some((e) => !e.pin)) lastPin.tr.classList.add("cl-pinlast");
  gone.forEach((e) => { e.tr.classList.add("cf-out"); e.tr.classList.remove("cl-pinned"); frag.appendChild(e.tr); [...e.f, ...e.k.flatMap((k) => [k.tr, ...k.f])].forEach((f) => { f.classList.add("cf-out"); frag.appendChild(f); }); });
  tb.appendChild(frag);
  // "show latest" lists: the first few rows stay visible after sorting
  const box = tbl.closest(".expand");
  if (box) {
    if (tbl._expN === undefined) tbl._expN = ents.filter((e) => !e.tr.classList.contains("more-row")).length;
    const rows = [...tb.rows].filter((r) => !r.classList.contains("cl-gen") && !r.classList.contains("cf-out") && !clIsFold(r));
    rows.forEach((r, i) => r.classList.toggle("more-row", i >= tbl._expN));
  }
  const rp = tbl.closest(".rpanel");
  if (rp && rp.querySelector("[data-morerun]") && [...tb.rows].some((r) => r.classList.contains("more-run"))) {
    [...tb.rows].filter((r) => !r.classList.contains("cl-gen")).forEach((r, i) => { r.classList.toggle("more-run", i >= 6); r.hidden = i >= 6; });
  }
  // the totals row
  if (how && shown.length) {
    let tf = tbl.tFoot;
    if (!tf) { tf = tbl.createTFoot(); tf.classList.add("cl-gen-foot"); }
    tf.appendChild(statRow("cl-tot", shown.map((e) => e.tr), `<select class="cl-totsel" aria-label="Totals row">${Object.entries(CL_STATS).map(([k, v]) => `<option value="${k}" ${k === how ? "selected" : ""}>${v}</option>`).join("")}</select> <span class="muted small">of ${fNum(shown.length)} row${shown.length === 1 ? "" : "s"}</span>`));
  }
  // colour scales: green for the best of the rows shown, through to orange for the worst
  tbl.querySelectorAll("td[data-clc]").forEach((td) => { td.style.backgroundColor = ""; td.removeAttribute("data-clc"); });
  for (const [id, dir] of Object.entries(L.c || {})) {
    const i = col(id);
    if (i < 0) continue;
    const vals = shown.map((e) => { const x = clNum(clFirstLine(e.tr.cells[i])); return x ? x.v : null; });
    const ok = vals.filter(isNum);
    if (ok.length < 2) continue;
    const lo = arrMin(ok), hi = arrMax(ok);
    if (hi === lo) continue;
    shown.forEach((e, k) => {
      if (!isNum(vals[k])) return;
      let f = (vals[k] - lo) / (hi - lo);
      if (dir === "lo") f = 1 - f;
      const td = e.tr.cells[i];
      // orange (worst) → pale → green (best)
      const c = f >= 0.5 ? `rgba(46,170,110,${((f - 0.5) * 2 * 0.42 + 0.04).toFixed(3)})` : `rgba(240,140,50,${((0.5 - f) * 2 * 0.42 + 0.04).toFixed(3)})`;
      td.style.backgroundColor = c; td.dataset.clc = "1";
    });
  }
  // the quick search's count
  const inp = tbl._qInp;
  if (inp) { const nEl = inp.parentNode.querySelector(".tf-n"); if (nEl) nEl.textContent = q || Object.keys(F).length ? `${fNum(shown.length)} of ${fNum(ents.length)}` : ""; }
  tbl.classList.toggle("filtering", !!q || Object.keys(F).length > 0);
  clFiltNote(tbl, shown.length, ents.length);
}
// "Filtered: 12 of 80 rows · Clear filters" above a table with column filters
function clFiltNote(tbl, shown, all) {
  const L = clGet(tbl), F = clPaged(tbl) ? {} : L.f || {}, nF = Object.keys(F).length;
  const wrap = tbl.closest(".tbl-wrap, .wide-wrap, .grid-scroll") || tbl;
  let note = wrap.previousElementSibling && wrap.previousElementSibling.classList.contains("cl-fnote") ? wrap.previousElementSibling : null;
  if (!nF) { if (note) note.remove(); return; }
  if (!note) { note = document.createElement("div"); note.className = "cl-fnote"; wrap.parentNode.insertBefore(note, wrap); }
  note._tbl = tbl;
  note.innerHTML = `<span>Showing <b>${fNum(shown)}</b> of ${fNum(all)} rows · filtered by ${Object.keys(F).map((id) => `<button type="button" class="cl-fchip" data-clfx="${esc(id)}" title="Remove this filter">${esc(clLabelOf(tbl, id))} ✕</button>`).join(" ")}</span>
    <button type="button" class="btn sm" data-clfx="*">Clear filters</button>`;
}
function clHidden(tbl, id) { return (clGet(tbl).h || []).includes(id); }
// hidden and pinned columns, with a style of the table's own (they follow the columns' current order)
function clStyleApply(tbl) {
  if (!tbl._uid) { tbl._uid = ++CL_UID; tbl.classList.add("clt-" + tbl._uid); }
  for (const [u, st] of CL_STYLE) if (!st._tbl.isConnected) { st.remove(); CL_STYLE.delete(u); }
  let st = CL_STYLE.get(tbl._uid);
  const L = clGet(tbl), ids = clIds(tbl), canMove = !!tbl.dataset.clMove;
  const hid = canMove ? (L.h || []).filter((id) => ids.includes(id)) : [];
  const pin = canMove ? (L.pin || []).filter((id) => ids.includes(id) && !hid.includes(id)) : [];
  const sel = (k) => `.clt-${tbl._uid} > thead > tr:last-child > :nth-child(${k}), .clt-${tbl._uid} > tbody > tr > :nth-child(${k}):not([colspan]), .clt-${tbl._uid} > tfoot > tr > :nth-child(${k}):not([colspan])`;
  let css = hid.map((id) => `${sel(ids.indexOf(id) + 1)} { display: none; }`).join("\n");
  // pinned columns stay on the left while a wide table scrolls sideways
  if (pin.length) {
    const head = clHeadRow(tbl);
    let left = 0;
    ids.forEach((id, i) => {
      if (!pin.includes(id)) return;
      css += `\n${sel(i + 1)} { position: sticky; left: ${left}px; z-index: 2; background: var(--panel); box-shadow: inset -1px 0 0 var(--line); }`;
      left += head.cells[i].getBoundingClientRect().width || 120;
    });
  }
  if (!css) { if (st) { st.remove(); CL_STYLE.delete(tbl._uid); } }
  else {
    if (!st) { st = document.createElement("style"); st._tbl = tbl; document.head.appendChild(st); CL_STYLE.set(tbl._uid, st); }
    st.textContent = css;
  }
  tbl.classList.toggle("cl-compact", !!L.dens);
}
let CL_RESIZE_RAF = 0;
window.addEventListener("resize", () => {
  if (CL_RESIZE_RAF) return;
  CL_RESIZE_RAF = requestAnimationFrame(() => {
    CL_RESIZE_RAF = 0;
    for (const st of CL_STYLE.values()) if (st._tbl.isConnected && (clGet(st._tbl).pin || []).length) clStyleApply(st._tbl);
  });
});
// after anything changes: save it, then lay the table out again
function clSet(tbl, patch, opts) {
  clRemember(tbl, patch);
  if (opts && opts.order) { clUnfreeze(tbl); clApply(tbl); }
  clStyleApply(tbl);
  if (!clPaged(tbl) || "c" in patch) clRefresh(tbl);
  clMenuClose();
}
function clNeedsRefresh(L) { return !!(clSorts(L).length || (L.f && Object.keys(L.f).length) || L.g || L.tot || (L.c && Object.keys(L.c).length) || (L.pr && L.pr.length)); }

// ---- the menus
let CL_MENU = null;
function clMenuClose() { if (CL_MENU) { CL_MENU.remove(); CL_MENU = null; } }
function clMenuOpen(anchor, html, tbl, ctx) {
  clMenuClose();
  const m = document.createElement("div");
  m.className = "cl-menu"; m.innerHTML = html; m._tbl = tbl; m._ctx = ctx || {};
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  let x = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w)), y = r.bottom + 4;
  if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 4);
  Object.assign(m.style, { left: x + "px", top: y + "px" });
  CL_MENU = m;
  const f = m.querySelector("input:not([type=checkbox]), select"); if (f && ctx && ctx.focus) f.focus();
  return m;
}
document.addEventListener("pointerdown", (e) => { if (CL_MENU && !e.target.closest(".cl-menu, .cl-mbtn, .cl-tbtn")) clMenuClose(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && CL_MENU) clMenuClose(); });
window.addEventListener("hashchange", clMenuClose);
const clItem = (act, label, opts = {}) => `<button type="button" class="cl-mi${opts.on ? " on" : ""}" data-clact="${act}" ${opts.v !== undefined ? `data-v="${esc(opts.v)}"` : ""} ${opts.off ? `disabled title="${esc(opts.off)}"` : ""}>${label}</button>`;
const CL_PAGED_NOTE = "This table loads a page at a time, so the viewer can't filter, group or total it here: use the filters above it";
// a column's menu
function clColMenu(btn) {
  const th = btn.closest("th"), tbl = th.closest("table"), id = th.dataset.cid, L = clGet(tbl), paged = clPaged(tbl), ids = clIds(tbl), i = ids.indexOf(id);
  const rows = [...tbl.tBodies[0].rows].filter((r) => !clIsFold(r) && !r.classList.contains("cl-gen"));
  const info = clColValues(tbl, i, rows), specs = clSorts(L), f = (L.f || {})[id], canMove = !!tbl.dataset.clMove;
  const sortI = specs.findIndex((s) => s.id === id), server = th.hasAttribute("data-sort");
  const off = paged ? CL_PAGED_NOTE : "";
  let html = `<div class="cl-mh">${esc(clLabel(th) || "Column")}</div>`;
  if (!server) {
    html += clItem("sort", `▲ Sort ${info.numeric ? (info.isDate ? "oldest first" : info.isTime ? "fastest first" : "smallest first") : "A to Z"}`, { v: "asc", on: specs.length === 1 && sortI === 0 && specs[0].dir === "asc" })
      + clItem("sort", `▼ Sort ${info.numeric ? (info.isDate ? "newest first" : info.isTime ? "slowest first" : "biggest first") : "Z to A"}`, { v: "desc", on: specs.length === 1 && sortI === 0 && specs[0].dir === "desc" });
    if (specs.length && !(specs.length === 1 && sortI === 0)) html += clItem("then", sortI >= 0 ? "Remove from the sort" : `Then by this ${info.numeric ? "(▼)" : "(▲)"}<span class="cl-k">Shift-click a heading</span>`, { v: sortI >= 0 ? "x" : info.numeric ? "desc" : "asc" });
    html += "<hr>";
  }
  // filter
  html += `<div class="cl-sec"><div class="cl-st">Filter</div>`;
  if (paged) html += `<div class="small muted">${CL_PAGED_NOTE}.</div>`;
  else if (info.numeric) {
    const vals = info.nums.slice().sort((a, b) => a - b), ex = info.texts.find(Boolean) || "";
    html += `<div class="cl-frow"><input type="text" data-clf="lo" placeholder="From ${esc(vals.length ? clFmtLike([ex], vals[0]) : "")}" value="${f && isNum(f.lo) ? esc(clFmtLike([ex], f.lo)) : ""}"><span class="muted small">to</span>
      <input type="text" data-clf="hi" placeholder="${esc(vals.length ? clFmtLike([ex], vals[vals.length - 1]) : "")}" value="${f && isNum(f.hi) ? esc(clFmtLike([ex], f.hi)) : ""}"></div>
      <div class="small muted">${info.isDate ? "Dates like 1 Jan 2018" : info.isTime ? "Times like 2:01.5" : "Type it as the table shows it, e.g. " + esc(ex || "100")}</div>
      <div class="cl-frow">${clItem("fnum", "Apply")}${f ? clItem("fclear", "Clear") : ""}</div>`;
  } else {
    const counts = new Map();
    info.texts.forEach((t) => counts.set(t || "—", (counts.get(t || "—") || 0) + 1));
    const vals = [...counts.entries()].sort((a, b) => NUM_COLLATOR.compare(a[0], b[0]));
    const pick = f && f.t === "v" ? new Set(f.vals) : null;
    if (vals.length <= 300) {
      html += `<input type="search" class="cl-fq" placeholder="Find a value" aria-label="Find a value">
        <div class="cl-vals">${vals.map(([v, c]) => `<label><input type="checkbox" data-clv="${esc(v)}" ${!pick || pick.has(v) ? "checked" : ""}> <span>${esc(v)}</span> <span class="muted small">${fNum(c)}</span></label>`).join("")}</div>
        <div class="cl-frow">${clItem("fall", "All")}${clItem("fnone", "None")}<span class="grow"></span>${clItem("fvals", "Apply")}</div>`;
    } else {
      html += `<div class="cl-frow"><input type="text" data-clf="q" placeholder="Contains…" value="${f && f.t === "s" ? esc(f.q) : ""}">${clItem("fstr", "Apply")}</div>`;
    }
    if (f) html += clItem("fclear", "Clear this filter");
  }
  html += `</div><hr>`;
  html += clItem("group", L.g === id ? "Stop grouping" : "Group rows by this column", { off, v: L.g === id ? "" : id });
  if (info.numeric) {
    const c = (L.c || {})[id];
    html += `<div class="cl-sec"><div class="cl-st">Colour scale</div><div class="cl-frow">${clItem("colour", "Off", { v: "", on: !c })}${clItem("colour", info.isTime ? "Faster is better" : "Higher is better", { v: "hi", on: c === "hi" && !info.isTime || c === "lo" && info.isTime })}${clItem("colour", info.isTime ? "Slower is better" : "Lower is better", { v: "lo", on: c === "lo" && !info.isTime || c === "hi" && info.isTime })}</div></div>`;
  }
  html += "<hr>";
  if (canMove) {
    html += clItem("pin", (L.pin || []).includes(id) ? "Unpin from the left" : "Pin to the left", { v: (L.pin || []).includes(id) ? "0" : "1" });
    html += clItem("hide", "Hide this column", { off: ids.filter((x) => !(L.h || []).includes(x)).length <= 1 ? "One column has to stay" : "" });
  }
  html += clItem("fit", "Natural width");
  clMenuOpen(btn, html, tbl, { id, numeric: info.numeric, isTime: info.isTime, ex: info.texts.find(Boolean) || "" });
}
// the table's menu (beside its CSV button)
function clTableMenu(btn) {
  const tbl = btn._tbl, L = clGet(tbl), paged = clPaged(tbl), ids = clIds(tbl), canMove = !!tbl.dataset.clMove, off = paged ? CL_PAGED_NOTE : "";
  const views = clViewsAll()[tbl.dataset.clk] || {};
  let html = `<div class="cl-mh">Table</div>`;
  if (canMove) html += `<div class="cl-sec"><div class="cl-st">Columns <span class="muted small">untick to hide</span></div><div class="cl-vals cl-cols">${ids.map((id) =>
    `<label><input type="checkbox" data-clcol="${esc(id)}" ${(L.h || []).includes(id) ? "" : "checked"}> <span>${esc(clLabelOf(tbl, id) || id)}</span>${(L.pin || []).includes(id) ? ' <span class="muted small">pinned</span>' : ""}</label>`).join("")}</div></div><hr>`;
  html += `<div class="cl-sec"><div class="cl-st">Totals row</div><div class="cl-frow">${clItem("tot", "Off", { v: "", on: !L.tot, off })}${Object.entries(CL_STATS).map(([k, v]) => clItem("tot", v, { v: k, on: L.tot === k, off })).join("")}</div></div>`;
  html += clItem("dens", L.dens ? "✓ Compact rows" : "Compact rows");
  html += clItem("unpinrows", (L.pr || []).length ? `Unpin ${fNum(L.pr.length)} pinned row${L.pr.length === 1 ? "" : "s"}` : "Pin rows: right-click a row", { off: (L.pr || []).length && !paged ? "" : paged ? off : "Right-click a row to keep it at the top" });
  html += `<hr><div class="cl-sec"><div class="cl-st">Saved views</div>${Object.keys(views).length ? `<div class="cl-views">${Object.keys(views).map((v) => `<span class="cl-view">${clItem("view", esc(v), { v })}<button type="button" class="cl-vdel" data-clact="vdel" data-v="${esc(v)}" title="Delete this view">✕</button></span>`).join("")}</div>` : '<div class="small muted">None yet</div>'}
    <div class="cl-frow"><input type="text" data-clvname placeholder="Name this view" maxlength="40">${clItem("vsave", "Save")}</div></div><hr>`;
  html += clItem("copy", "Copy the table <span class=\"cl-k\">to paste into a spreadsheet</span>") + clItem("xlsx", "Download as Excel (.xlsx)") + clItem("reset", "Reset the table", { off: Object.keys(L).filter((k) => k !== "t").length ? "" : "It's already as standard" });
  clMenuOpen(btn, html, tbl, {});
}
// a row's menu (right-click): pin it to the top
document.addEventListener("contextmenu", (e) => {
  const tr = e.target.closest && e.target.closest("table.data[data-clk] > tbody > tr");
  if (!tr || clIsFold(tr) || tr.classList.contains("cl-gen") || e.target.closest("a, input, select, button")) return;
  const tbl = tr.closest("table");
  if (clPaged(tbl)) return;
  e.preventDefault();
  const pinned = (clGet(tbl).pr || []).includes(clRowKey(tr));
  const a = document.createElement("span");
  Object.assign(a.style, { position: "fixed", left: e.clientX + "px", top: e.clientY + "px", width: "1px", height: "1px" });
  document.body.appendChild(a);
  clMenuOpen(a, clItem(pinned ? "rowunpin" : "rowpin", pinned ? "Unpin this row" : "📌 Pin this row to the top"), tbl, { row: clRowKey(tr) });
  a.remove();
});
// the ⋮ is caught before the heading's own click (which may sort on the server)
document.addEventListener("click", (e) => {
  const mb = e.target.closest && e.target.closest(".cl-mbtn");
  if (!mb) return;
  e.preventDefault(); e.stopPropagation();
  if (CL_MENU && CL_MENU._ctx.btn === mb) return clMenuClose();
  clColMenu(mb); CL_MENU._ctx.btn = mb;
}, true);
document.addEventListener("click", (e) => {
  const tb = e.target.closest(".cl-tbtn");
  if (tb) { e.preventDefault(); if (CL_MENU && CL_MENU._ctx.btn === tb) return clMenuClose(); clTableMenu(tb); CL_MENU._ctx.btn = tb; return; }
  const gt = e.target.closest(".cl-gtog");
  if (gt) { const tbl = gt.closest("table"), k = gt.dataset.clg, s = tbl._gc || (tbl._gc = new Set()); if (s.has(k)) s.delete(k); else s.add(k); clRefresh(tbl); return; }
  const fx = e.target.closest("[data-clfx]");
  if (fx) { const note = fx.closest(".cl-fnote"), tbl = note && note._tbl; if (!tbl) return; const f = Object.assign({}, clGet(tbl).f || {}); if (fx.dataset.clfx === "*") clSet(tbl, { f: undefined }); else { delete f[fx.dataset.clfx]; clSet(tbl, { f }); } return; }
  const it = e.target.closest(".cl-menu [data-clact]");
  if (!it || !CL_MENU) return;
  const m = CL_MENU, tbl = m._tbl, ctx = m._ctx, L = clGet(tbl), act = it.dataset.clact, v = it.dataset.v;
  const id = ctx.id;
  switch (act) {
    case "sort": return clSet(tbl, { s: [{ id, dir: v }] });
    case "then": { let s = clSorts(L).filter((x) => x.id !== id); if (v !== "x") s = s.concat([{ id, dir: v }]); return clSet(tbl, { s: s.length ? s : undefined }); }
    case "fnum": {
      const lo = clNum(m.querySelector("[data-clf=lo]").value), hi = clNum(m.querySelector("[data-clf=hi]").value);
      const f = Object.assign({}, L.f || {});
      if (!lo && !hi) delete f[id]; else f[id] = { t: "n", lo: lo ? lo.v : null, hi: hi ? hi.v : null };
      return clSet(tbl, { f });
    }
    case "fstr": { const q = m.querySelector("[data-clf=q]").value.trim(), f = Object.assign({}, L.f || {}); if (q) f[id] = { t: "s", q }; else delete f[id]; return clSet(tbl, { f }); }
    case "fall": case "fnone": m.querySelectorAll("[data-clv]").forEach((c) => { if (!c.closest("label").hidden) c.checked = act === "fall"; }); return;
    case "fvals": {
      const all = [...m.querySelectorAll("[data-clv]")], on = all.filter((c) => c.checked).map((c) => c.dataset.clv), f = Object.assign({}, L.f || {});
      if (on.length === all.length) delete f[id]; else f[id] = { t: "v", vals: on };
      return clSet(tbl, { f });
    }
    case "fclear": { const f = Object.assign({}, L.f || {}); delete f[id]; return clSet(tbl, { f }); }
    case "group": return clSet(tbl, { g: v || undefined });
    case "colour": {
      const c = Object.assign({}, L.c || {});
      // for times the faster (smaller) one is better: "hi" means higher is better
      const want = v === "" ? null : ctx.isTime ? (v === "hi" ? "lo" : "hi") : v;
      if (want) c[id] = want; else delete c[id];
      return clSet(tbl, { c });
    }
    case "pin": {
      let pin = (L.pin || []).filter((x) => x !== id);
      if (v === "1") {
        pin.push(id);
        // pinned columns go first, in the order they were pinned
        const ids = clIds(tbl), order = pin.concat(ids.filter((x) => !pin.includes(x)));
        return clSet(tbl, { pin, o: order }, { order: true });
      }
      return clSet(tbl, { pin: pin.length ? pin : undefined });
    }
    case "hide": return clSet(tbl, { h: (L.h || []).concat([id]) }, { order: true });
    case "fit": { const w = Object.assign({}, L.w || {}); delete w[id]; return clSet(tbl, { w }, { order: true }); }
    case "tot": return clSet(tbl, { tot: v || undefined });
    case "dens": return clSet(tbl, { dens: L.dens ? undefined : 1 });
    case "unpinrows": return clSet(tbl, { pr: undefined });
    case "rowpin": return clSet(tbl, { pr: (L.pr || []).concat([ctx.row]).slice(-50) });
    case "rowunpin": return clSet(tbl, { pr: (L.pr || []).filter((x) => x !== ctx.row) });
    case "vsave": {
      const name = m.querySelector("[data-clvname]").value.trim();
      if (!name) return m.querySelector("[data-clvname]").focus();
      const all = clViewsAll(), cur = Object.assign({}, L); delete cur.t;
      all[tbl.dataset.clk] = Object.assign(all[tbl.dataset.clk] || {}, { [name]: cur });
      clViewsWrite(all); clMenuClose(); toast(`✓ Saved the view “${esc(name)}”.`); return;
    }
    case "view": {
      const view = (clViewsAll()[tbl.dataset.clk] || {})[v];
      if (!view) return;
      const all = clAll(); all[tbl.dataset.clk] = Object.assign({}, view, { t: Date.now() }); clWrite(all);
      clMenuClose(); render(); return;
    }
    case "vdel": { const all = clViewsAll(); if (all[tbl.dataset.clk]) { delete all[tbl.dataset.clk][v]; if (!Object.keys(all[tbl.dataset.clk]).length) delete all[tbl.dataset.clk]; } clViewsWrite(all); clTableMenu(m._ctx.btn || tbl._clTBtn); return; }
    case "copy": {
      const tsv = tableMatrix(tbl).map((r) => r.map((c) => String(c).replace(/[\t\n]/g, " ")).join("\t")).join("\n");
      const done = () => { clMenuClose(); toast("✓ Copied: paste it into a spreadsheet."); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tsv).then(done, () => { clCopyFallback(tsv); done(); });
      else { clCopyFallback(tsv); done(); }
      return;
    }
    case "xlsx": {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(xlsxBlob(tableMatrix(tbl), csvName(tbl).replace(/\.csv$/, "").slice(0, 31)));
      a.download = csvName(tbl).replace(/\.csv$/, ".xlsx"); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000); clMenuClose(); return;
    }
    case "reset": { const all = clAll(); delete all[tbl.dataset.clk]; clWrite(all); clMenuClose(); render(); return; }
  }
});
document.addEventListener("change", (e) => {
  const c = e.target.closest && e.target.closest(".cl-menu [data-clcol]");
  if (c) {
    const m = CL_MENU, tbl = m._tbl, L = clGet(tbl);
    let h = (L.h || []).filter((x) => x !== c.dataset.clcol);
    if (!c.checked) h.push(c.dataset.clcol);
    if (h.length >= clIds(tbl).length) { c.checked = true; return toast("One column has to stay."); }
    clRemember(tbl, { h: h.length ? h : undefined }); clUnfreeze(tbl); clApply(tbl); clStyleApply(tbl); clRefresh(tbl);
    return;
  }
  const ts = e.target.closest && e.target.closest("select.cl-totsel");
  if (ts) clSet(ts.closest("table"), { tot: ts.value });
});
document.addEventListener("input", (e) => {
  const q = e.target.closest && e.target.closest(".cl-menu .cl-fq");
  if (!q) return;
  const t = q.value.trim().toLowerCase();
  CL_MENU.querySelectorAll(".cl-vals label").forEach((l) => (l.hidden = !!t && !l.textContent.toLowerCase().includes(t)));
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !CL_MENU || !e.target.closest(".cl-menu")) return;
  const b = CL_MENU.querySelector(e.target.matches("[data-clvname]") ? "[data-clact=vsave]" : "[data-clact=fnum], [data-clact=fstr], [data-clact=fvals]");
  if (b) { e.preventDefault(); b.click(); }
});
function clCopyFallback(text) {
  const t = document.createElement("textarea");
  t.value = text; Object.assign(t.style, { position: "fixed", left: "-9999px" });
  document.body.appendChild(t); t.select();
  try { document.execCommand("copy"); } catch (e) { /* nothing to do */ }
  t.remove();
}
// the table as rows of values, as shown: hidden columns, filtered-out rows and the viewer's own rows left out
function tableMatrix(tbl) {
  const clean = (el) => (el.offsetParent !== null ? el.innerText : el.textContent).replace(/[▲▼▸▾⤓⋮]/g, "").replace(/\s*\n\s*(of \d)/g, " $1").replace(/\s*\n\s*/g, " · ").replace(/\s+/g, " ").trim();
  const hr = tbl.tHead.rows, hid = new Set(clGet(tbl).h || []);
  const hcells = [...hr[hr.length - 1].cells];
  let head = hcells.map((c) => { const x = c.cloneNode(true); x.querySelectorAll(".cl-mbtn, .sarr, .cl-rs").forEach((y) => y.remove()); return clean(x); });
  if (hr.length > 1) {
    const grp = [];
    for (const c of hr[0].cells) for (let i = 0; i < (c.colSpan || 1); i++) grp.push(c.textContent.trim());
    head = head.map((h, i) => (grp[i] && h ? `${grp[i]} ${h}` : h));
  }
  const keep = head.map((h, i) => h !== "" && !(hcells[i].dataset.cid && hid.has(hcells[i].dataset.cid) && tbl.dataset.clMove));
  const out = [head.filter((_, i) => keep[i])];
  const trs = [...tbl.tBodies].filter((tb) => !tb.hidden).flatMap((tb) => [...tb.rows]);
  for (const tr of trs) {
    if (clIsFold(tr) || tr.classList.contains("cl-gen") || tr.classList.contains("cf-out") || tr.classList.contains("tf-out")) continue;
    out.push([...tr.cells].filter((_, i) => keep[i]).map((td) => (td.dataset.csv !== undefined ? td.dataset.csv : clean(td))));
  }
  return out;
}
// a small Excel file (one sheet): numbers as numbers, the rest as text
function xlsxBlob(rows, sheet) {
  const X = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const data = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = colName(ci) + (ri + 1), s = String(v ?? "");
    return ri && /^-?\d+(\.\d+)?$/.test(s) && s.length < 16 ? `<c r="${ref}"><v>${s}</v></c>` : `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${X(s)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${X((sheet || "Sheet1").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1")}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${data}</sheetData></worksheet>`,
  };
  return new Blob([zipStore(files)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
// a zip file without compression (enough for a spreadsheet)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const [name, text] of Object.entries(files)) {
    const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)]);
    parts.push(local, nb, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
    off += local.length + nb.length + data.length;
  }
  const cdLen = central.reduce((a, b) => a + b.length, 0), n = Object.keys(files).length;
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(n), ...u16(n), ...u32(cdLen), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...central, end]);
}
// the ⋮ on each heading, and the Table button beside the CSV button
function clTools(tbl) {
  for (const th of clHeadRow(tbl).cells) {
    if (th.querySelector(":scope > .cl-mbtn")) continue;
    const b = document.createElement("button");
    b.type = "button"; b.className = "cl-mbtn"; b.setAttribute("aria-label", "Column options"); b.title = "Sort, filter, group, colour, pin or hide this column";
    b.textContent = "⋮";
    th.appendChild(b);
  }
  if (tbl._clTBtn) return;
  const t = document.createElement("button");
  t.type = "button"; t.className = "btn sm cl-tbtn"; t._tbl = tbl;
  t.innerHTML = "Table ▾"; t.dataset.tip = "Columns, totals, compact rows, pinned rows, saved views, copy and Excel";
  tbl._clTBtn = t;
  const csv = [...document.querySelectorAll(".btn-csv")].find((x) => x._tbl === tbl);
  const reset = tbl._clReset;
  const wrap = tbl.closest(".tbl-wrap, .wide-wrap, .grid-scroll") || tbl;
  if (csv) csv.parentNode.insertBefore(t, csv);
  else if (reset) reset.parentNode.insertBefore(t, reset.nextSibling);
  else { const bar = document.createElement("div"); bar.className = "csv-bar"; bar.appendChild(t); wrap.parentNode.insertBefore(bar, wrap); }
}
