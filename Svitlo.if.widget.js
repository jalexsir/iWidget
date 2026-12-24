// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: bolt;
// Ivano-Frankivsk outage widget (Scriptable, standalone)
// Data: official Prykarpattiaoblenergo API behind https://svitlo.oe.if.ua (GET /schedule-by-queue).
// Файл складається з чотирьох блоків: 1) ЗМІННІ, 2) ЛОГІКА, 3) ДИЗАЙН, 4) ЗАПУСК.

// ====================================================================================================
// БЛОК 1. ЗМІННІ І НАЛАШТУВАННЯ
// Тут усе, що можна міняти: група, ключ тривог, перемикачі, кольори, розміри. Логіки й малювання тут немає.
// ====================================================================================================

// ---------- Колір оформлення ----------
// Колір шапки та кубиків "світло є" на шкалі. Порожньо "" = стандартний жовтий.
// Вкажіть код кольору, напр. "34C759" (зелений) або "#0A84FF" (синій), і він замінить жовтий.
const THEME_COLOR = "";

// ---------- Група (черга) ----------
// Формат "черга.підчерга", наприклад "4.2". Свою чергу можна дізнатися на svitlo.oe.if.ua.
// Значення за замовчуванням немає: поки група не вказана, віджет показує підказку.
// Достатньо вписати чергу в поле Parameter налаштувань віджета (Edit Widget). Воно має пріоритет над цим значенням.
const GROUP = ""; // <-- ТУТ ВКАЗАТИ СВОЮ ГРУПУ, наприклад "4.2". Поки порожньо, віджет не працює.
const LOCAL_SETTINGS = {group: GROUP};

// ---------- Перемикачі ----------
const GLASS_STYLE = true;
const NOTIFICATIONS = true; // push alert when today's schedule changes or tomorrow's schedule appears/changes
const REMINDERS = true; // local reminders shortly before the power goes off and before it comes back
const REMINDER_MINUTES = 15; // how many minutes before the change the reminder is delivered
const NOTES_STYLE = true; // white/dark "Notes" background with a yellow header band and hairline dividers

// ---------- Тривоги (Ukraine Alarm) ----------
// Сюди вручну вписати свій ключ авторизації Ukraine Alarm (API key). Без ключа тривоги не перевіряються.
const ALERTS_API_KEY = ""; // <-- ТУТ ВКАЗАТИ КЛЮЧ Ukraine Alarm (або в Parameter віджета після групи: "4.2 КЛЮЧ"; Parameter має пріоритет)
const ALERTS_REGION_ID = "632"; // id регіону в Ukraine Alarm
const ALERTS_URL = "https://api.ukrainealarm.com/api/v3/alerts/" + ALERTS_REGION_ID;
// Колір основних цифр часу: Red = червоний, Yellow = жовтий
const ALERT_COLORS = {red: "FF3B30", yellow: "FFD60A"};
// Band icon per alert level: red = white rocket on a red badge, yellow = dark drone on a yellow badge.
const ALERT_STYLES = {
  red: {kind: "rocket", color: "CC2B2B", caption: "Ракетна небезпека!"},
  yellow: {kind: "drone", color: "0A0A0A", caption: "Дронова небезпека!"}
};
// Tuning switch: "red" / "yellow" draws that icon all the time; null = real behaviour (only while the API reports an alert).
const ALERT_PREVIEW = null;
const ALERT_REFRESH_WINDOW = 2 * 60000; // alerts: the next refresh is requested at a random moment within this window (ms)

// ---------- Місто і джерела даних ----------
const CITY_FULL = "Івано-Франківськ";
const CITY_SHORT = "Франківськ";
const API_URL = "https://be-svitlo.oe.if.ua/schedule-by-queue";
const SITE_URL = "https://svitlo.oe.if.ua/";

// ---------- Кольори станів і назви ----------
const COLORS = {on: "55D6A0", off: "FF7979", possible: "F5C66B", unknown: "64748B"};
const LABELS = {on: "Заживлено", off: "Відключення", possible: "Можливо заживлено", unknown: "Немає даних"};
const DAY_COLORS = {on:"FFD60A", off:"000000", possible:"CFB879", unknown:"707986"}; // colors of the squares on the timeline
const themeHex = /^#?[0-9a-fA-F]{6}$/.test(String(THEME_COLOR).trim()) ? String(THEME_COLOR).trim().replace("#", "") : "";
// Mixes a hex color toward another (amount 0..1), used to build the header gradient from one color.
function mixHex(from, to, amount) {
  const ch = (hex, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return [0, 1, 2].map(i => Math.round(ch(from, i) + (ch(to, i) - ch(from, i)) * amount).toString(16).padStart(2, "0")).join("").toUpperCase();
}
if (themeHex) DAY_COLORS.on = themeHex;

// ---------- Розміри і кольори шкали ----------
// Current-time marker: thin red vertical line exactly as tall as the squares of the bar.
const MARKER = {color: "E5484D", width: 5, overhang: 0}; // overhang 0: the line stays exactly within the height of the squares
const BAR_INSET = 4;
const SIDE_PADDING = 12; // horizontal padding of the medium widget (was 16)
const LABEL_HEIGHT = 22; // room for an outage-length label right above the bar
const MARKER_HEADROOM = LABEL_HEIGHT - BAR_INSET; // free space above the bar: just the label lane, the marker never goes above the bar
const PLAIN_HEADROOM = MARKER_HEADROOM;
const LABEL_COLOR = "E5484D";
const RULER_HEIGHT = 6; // height of the ruler part under the bar (the hour digits sit right below it)
const RULER_COLOR = config.runsInApp && Device.isUsingDarkAppearance() ? "D0D6E2" : "8A91A0";
const TIME_FONT_SIZE = 29; // font size of the main time digits in the middle
const HEADLINE_DROP = 2; // the "Відключення триває…" line is lowered by this many points (other rows are compensated)
const BAND_EXTRA_TOP = 3; // the yellow band is this much taller at the top (points); the gap below it shrinks by the same amount (max 3)
const CHART_LIFT = 5; // the whole chart block sits this many points higher, closer to the main time

// ====================================================================================================
// БЛОК 2. ЛОГІКА
// Дані, розрахунки, кеш, тривоги, сповіщення. Нічого не малює.
// ====================================================================================================

// ---------- Час і дати (київський час) ----------
function kyivParts(value) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(value));
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return {date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`,
    slot: Number(p.hour) * 2 + Math.floor(Number(p.minute) / 30)};
}

function kyivTimestamp(date, time) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall)) throw new Error("Invalid date/time");
  let result = wall;
  for (let i = 0; i < 2; i++) {
    const p = kyivParts(result);
    result += wall - Date.parse(`${p.date}T${p.time}:00Z`);
  }
  return result;
}

function shiftDate(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function apiTime(value) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(String(value || "").trim());
  if (!m) return null;
  return {date: `${m[3]}-${m[2]}-${m[1]}`, time: m[4] ? `${m[4].padStart(2, "0")}:${m[5]}` : "00:00"};
}

function clockMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!m) throw new Error("Unknown interval time");
  return Number(m[1]) * 60 + Number(m[2]);
}

function clock(slot) {
  return `${String(Math.floor(slot / 2)).padStart(2, "0")}:${slot % 2 ? "30" : "00"}`;
}

// ---------- Дані розкладу: запит, розбір, кеш ----------
function userError(message) {
  const error = new Error(message);
  error.userMessage = message;
  return error;
}

function plain(html) {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ").trim();
}

// The API lists only outage intervals for the queue; every other half-hour is power on.
function parseApi(json, queue, now) {
  if (!Array.isArray(json)) throw new Error("Schedule format changed");
  const days = [];
  for (const item of json) {
    const when = apiTime(item && item.eventDate);
    if (!when || !item.queues || typeof item.queues !== "object") continue;
    const cells = Array(48).fill("on");
    for (const part of item.queues[queue] || []) {
      const from = clockMinutes(part.from);
      let to = clockMinutes(part.to);
      if (to <= from) to = 1440;
      // status 1 = outage; any other value is shown as "possible" until its meaning is confirmed.
      const state = part.status === 1 ? "off" : "possible";
      if (part.status !== 1) console.log(`Unknown interval status: ${part.status}`);
      for (let slot = Math.floor(from / 30); slot < Math.min(48, Math.ceil(to / 30)); slot++) {
        if (!(state === "possible" && cells[slot] === "off")) cells[slot] = state;
      }
    }
    const published = apiTime(item.scheduleApprovedSince) || apiTime(item.createdAt);
    const sourceAt = published ? Math.min(now, kyivTimestamp(published.date, published.time)) : now;
    days.push({date: when.date, cells, emergency: false, source: "official", sourceAt});
  }
  return {queue, days};
}

function validCache(data, group, now) {
  return data && data.queue === group && ["official", "community"].includes(data.source)
    && /^\d{4}-\d{2}-\d{2}$/.test(data.date) && typeof data.emergency === "boolean"
    && Number.isFinite(Date.parse(`${data.date}T12:00:00Z`))
    && new Date(`${data.date}T12:00:00Z`).toISOString().slice(0,10) === data.date
    && Number.isFinite(data.checkedAt) && Number.isFinite(data.sourceAt)
    && data.checkedAt <= now + 300000 && data.sourceAt <= now + 300000 && now - data.checkedAt < 86400000
    && Array.isArray(data.cells) && data.cells.length === 48
    && data.cells.every(s => Object.prototype.hasOwnProperty.call(COLORS, s));
}

async function fetchApi(queue) {
  const request = new Request(`${API_URL}?queue=${encodeURIComponent(queue)}`);
  request.timeoutInterval = 10;
  request.headers = {
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://svitlo.oe.if.ua",
    "Referer": SITE_URL,
    "User-Agent": "Mozilla/5.0",
    "Cache-Control": "no-cache"
  };
  const json = await request.loadJSON();
  const code = request.response && request.response.statusCode;
  if (code !== 200) throw new Error(`HTTP ${code}`);
  return json;
}

async function getSchedule(queue, now) {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), `ivano-frankivsk-widget-${queue}.json`);
  let cached = null;
  try {
    if (fm.fileExists(path)) {
      const saved = JSON.parse(fm.readString(path));
      if (validCache(saved, queue, now)) {
        cached = saved;
        const tomorrow = cached.tomorrow && {...cached.tomorrow, queue};
        if (tomorrow && (!validCache(tomorrow, queue, now) || tomorrow.date !== shiftDate(cached.date, 1))) delete cached.tomorrow;
        else if (tomorrow && tomorrow.date === kyivParts(now).date) cached = tomorrow;
      }
    }
  } catch (e) { console.log(`Cache read: ${e.message}`); }
  const today = kyivParts(now).date;
  let result;
  try {
    let json;
    try { json = await fetchApi(queue); }
    catch (first) { console.log(`Schedule source, retry after: ${first.message}`); json = await fetchApi(queue); } // one quick retry
    result = parseApi(json, queue, now);
  } catch (e) {
    console.log(`Schedule source: ${e.message}`);
    if (e.userMessage) throw e;
    return cached ? {...cached, cached: true} : null;
  }
  const checkedAt = Date.now();
  const todayDay = result.days.find(d => d.date === today);
  const tomorrowDay = result.days.find(d => d.date === shiftDate(today, 1));
  // A missing day means "not published", never "power on".
  const base = todayDay || {date: today, cells: Array(48).fill("unknown"), emergency: false, source: "official", sourceAt: now};
  const data = {...base, queue, checkedAt};
  if (tomorrowDay) data.tomorrow = {...tomorrowDay, queue, checkedAt};
  // Remember today's total outage hours between refreshes to detect a schedule change.
  if (todayDay) {
    const hours = todayDay.cells.filter(s => s === "off").length / 2;
    const hoursPath = fm.joinPath(fm.documentsDirectory(), `ivano-frankivsk-widget-${queue}-hours.json`);
    let track = null;
    try { if (fm.fileExists(hoursPath)) track = JSON.parse(fm.readString(hoursPath)); }
    catch (e) { console.log(`Hours read: ${e.message}`); }
    const fmt = n => String(n).replace(".", ",");
    const alerts = [];
    const prevTomorrow = track && track.tomorrow;
    const first = !track || !Number.isFinite(track.hours);
    if (first) track = {date: today, hours};
    else if (track.date !== today) {
      // New day: compare with what was already published for it yesterday.
      track = {date: today, hours: prevTomorrow && prevTomorrow.date === today ? prevTomorrow.hours : hours};
    }
    if (track.hours !== hours) {
      const note = cached && cached.date === today ? outageChangeNote(cached.cells, todayDay.cells, now) : "";
      alerts.push({title: "Графік відключень змінено", body: (note ? note + "\n" : "") + `Сьогодні було ${fmt(track.hours)}г, стало ${fmt(hours)}г без світла`});
      track = {date: today, hours, from: track.hours, changedAt: checkedAt};
    }
    // Tomorrow's schedule: notify when it appears or when its total changes. The first run only records a baseline.
    if (tomorrowDay) {
      const tomorrowHours = tomorrowDay.cells.filter(s => s === "off").length / 2;
      if (!first) {
        if (!prevTomorrow || prevTomorrow.date !== tomorrowDay.date)
          alerts.push({title: "⚡️ З'явився графік на завтра", body: tomorrowHours === 0 ? "Завтра без відключень 🎉" : `Завтра ${fmt(tomorrowHours)}г без світла`});
        else if (prevTomorrow.hours !== tomorrowHours)
          alerts.push({title: "⚡️ Графік на завтра змінено", body: `Завтра було ${fmt(prevTomorrow.hours)}г, стало ${fmt(tomorrowHours)}г без світла`});
      }
      track.tomorrow = {date: tomorrowDay.date, hours: tomorrowHours};
    } else if (prevTomorrow && prevTomorrow.date > today) track.tomorrow = prevTomorrow;
    try { fm.writeString(hoursPath, JSON.stringify(track)); }
    catch (e) { console.log(`Hours write: ${e.message}`); }
    // Notifications go out after the state is saved, so a second refresh does not repeat them.
    if (NOTIFICATIONS) for (const alert of alerts) await notify(alert.title, alert.body);
    if (Number.isFinite(track.from)) data.hoursChange = {from: track.from, at: track.changedAt};
  }
  try { fm.writeString(path, JSON.stringify(data)); }
  catch (e) { console.log(`Cache write: ${e.message}`); }
  return data;
}

function nextDayCells(data) {
  const day = data && data.tomorrow;
  return day && !day.emergency && day.date === shiftDate(data.date, 1)
    && Array.isArray(day.cells) && day.cells.length === 48
    && day.cells.every(s => Object.prototype.hasOwnProperty.call(COLORS,s)) ? day.cells : null;
}

function scheduleQuality(data) {
  if (!nextDayCells(data)) return data;
  const day = data.tomorrow;
  return {...data, cached:!!(data.cached || day.cached),
    sourceAt:Math.min(data.sourceAt,day.sourceAt), checkedAt:Math.min(data.checkedAt,day.checkedAt)};
}


// ---------- Тривоги (Ukraine Alarm) ----------
// Rules:
// - Only alerts of type "AIR" count. No AIR alert (e.g. "activeAlerts": []) = no alarm.
// - An AIR alert is checked by its level: Yellow -> drone danger, Red -> missile danger; both at once -> missile (red wins).
// - "since" is the createdAt time of the alert level that is shown ("Оголошено 17:43").
// - The last successful answer is stored on disk. It is reused ONLY after an HTTP 429 (or while waiting out the
//   1-request-per-minute limit) and only if it reported an alarm and is not older than ALERT_STALE_MS (5 minutes).
//   Any other failure (other HTTP code, network error) or an older record means: no alarm. A later Red replaces an earlier Yellow.
// - The API allows 1 request per minute; a 429 says how long to wait, and the widget asks iOS to refresh then.
// Returns {level: "red" | "yellow" | null, since: ISO string | "", retryAt: ms | 0, error: false}.
async function fetchAlertLevel(now = Date.now(), apiKey = ALERTS_API_KEY) {
  if (!apiKey) return {level: null, since: "", retryAt: 0, error: false};
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), `ukrainealarm-${ALERTS_REGION_ID}.json`);
  let state = {level: null, since: "", okAt: 0, nextAllowedAt: 0, lastRequestAt: 0};
  try { if (fm.fileExists(path)) state = {...state, ...JSON.parse(fm.readString(path))}; } catch (e) {}
  const save = () => { try { fm.writeString(path, JSON.stringify(state)); } catch (e) {} };
  const ALERT_STALE_MS = 5 * 60000;
  // Last known alarm, only while it is fresh enough; otherwise "no alarm".
  const last = (retryAt = 0) => {
    const fresh = state.level && state.okAt && now - state.okAt <= ALERT_STALE_MS;
    return {level: fresh ? state.level : null, since: fresh ? state.since || "" : "", retryAt, error: false};
  };
  const waitUntil = Math.max(state.nextAllowedAt || 0, (state.lastRequestAt || 0) + 60000);
  if (now < waitUntil) return last(waitUntil + 1000);
  state.lastRequestAt = now;
  try {
    const request = new Request(ALERTS_URL);
    request.timeoutInterval = 5;
    request.headers = {"Authorization": apiKey, "Accept": "application/json"};
    const text = await request.loadString();
    const code = request.response && request.response.statusCode;
    if (code === 429) {
      const seconds = parseInt((String(text).match(/(\d+)\s*second/i) || [])[1], 10);
      state.nextAllowedAt = now + ((Number.isFinite(seconds) ? seconds : 60) + 2) * 1000;
      save();
      console.log(`Alerts: 429, next request after ${new Date(state.nextAllowedAt).toISOString()}`);
      return last(state.nextAllowedAt);
    }
    console.log(`Alerts: region ${ALERTS_REGION_ID}, HTTP ${code}, ${String(text).replace(/\s+/g, " ").slice(0, 400)}`);
    if (code !== 200) { save(); console.log(`Alerts: HTTP ${code}, treating as no alarm`); return {level: null, since: "", retryAt: 0, error: false}; }
    const json = JSON.parse(text);
    if (!json || typeof json !== "object") { save(); return {level: null, since: "", retryAt: 0, error: false}; }
    // Collect every AIR alert with its levels: [{level, createdAt}].
    const found = [];
    (Array.isArray(json) ? json : [json]).forEach(region => (region && region.activeAlerts || []).forEach(alert => {
      if (!alert || !/^air$/i.test(String(alert.type || ""))) return;
      const levels = Array.isArray(alert.activeAlertLevels) ? alert.activeAlertLevels : [];
      // An AIR alert without level information is treated as red.
      if (!levels.length) found.push({level: "red", createdAt: alert.lastUpdate || ""});
      levels.forEach(l => found.push({level: String(l && l.alertLevel || "").toLowerCase(), createdAt: (l && l.createdAt) || alert.lastUpdate || ""}));
    }));
    console.log(`Alerts: ${JSON.stringify(found)}`);
    const level = found.some(f => f.level === "red") ? "red" : found.some(f => f.level === "yellow") ? "yellow" : null;
    // The time of the shown level (the earliest one if several alerts carry the same level).
    const times = found.filter(f => f.level === level && Number.isFinite(Date.parse(f.createdAt))).map(f => Date.parse(f.createdAt));
    state.level = level;
    state.since = level && times.length ? new Date(Math.min(...times)).toISOString() : "";
    state.okAt = now;
    state.nextAllowedAt = 0;
    save();
    return {level: state.level, since: state.since, retryAt: 0, error: false};
  } catch (e) { console.log(`Alerts: ${e.message}`); save(); return {level: null, since: "", retryAt: 0, error: false}; }
}

// ---------- Сповіщення ----------
// If the schedule changed while an outage is going on, a note for the start of the notification:
// - the power comes back earlier than planned: "⚡️ Світло невдовзі буде повернено в ЧАС";
// - the outage got longer: "⚡❌ Відключення подовжено на ТРИВАЛІСТЬ (до ЧАС)".
// Returns "" when no outage is in progress (by the old schedule) or its end did not change.
function outageChangeNote(oldCells, newCells, now) {
  if (!Array.isArray(oldCells) || oldCells.length !== 48 || !Array.isArray(newCells) || newCells.length !== 48) return "";
  const slot = kyivParts(now).slot;
  if (oldCells[slot] !== "off") return "";
  const endOf = cells => { let i = slot; while (i < 48 && cells[i] === "off") i++; return i; };
  const oldEnd = endOf(oldCells), newEnd = endOf(newCells);
  if (newEnd < oldEnd) return `⚡️ Світло невдовзі буде повернено в ${newEnd === slot ? kyivParts(now).time : clock(newEnd % 48)}`;
  if (newEnd > oldEnd) return `⚡❌ Відключення подовжено на ${durationText((newEnd - oldEnd) * 30)} (до ${clock(newEnd % 48)})`;
  return "";
}

async function notify(title, body) {
  try {
    const n = new Notification();
    n.title = title;
    n.body = body;
    n.sound = "default";
    n.openURL = SITE_URL;
    await n.schedule();
  } catch (e) { console.log(`Notification: ${e.message}`); }
}

// Reminders: REMINDER_MINUTES before every power-off and every power-on in today's and tomorrow's schedule a local
// notification is scheduled for that exact time (iOS delivers it even when the widget is not running).
// Every refresh re-plans them: stale ones (an old schedule) are removed, the others keep their fixed identifier.
async function scheduleReminders(data, queue, now) {
  const prefix = `svitlo-if-reminder-${queue}-`;
  const tomorrow = nextDayCells(data);
  const cells = data.cells.concat(tomorrow || []);
  const planned = [];
  for (let i = 1; i < cells.length; i++) {
    const before = cells[i - 1], after = cells[i];
    if ((before === "off") === (after === "off")) continue;
    const at = kyivTimestamp(i >= 48 ? shiftDate(data.date, 1) : data.date, clock(i % 48));
    const fireAt = at - REMINDER_MINUTES * 60000;
    if (fireAt <= now + 30000) continue;
    const time = clock(i % 48);
    planned.push(after === "off"
      ? {id: prefix + at, date: new Date(fireAt), title: `⚡❌ Відключення за ${REMINDER_MINUTES} хв`, body: `Світло зникне о ${time}`}
      : {id: prefix + at, date: new Date(fireAt), title: "⚡️ Світло повертається", body: `Світло увімкнуть через ${REMINDER_MINUTES} хвилин, о ${time}`});
  }
  try {
    const pending = await Notification.allPending();
    const keep = new Set(planned.map(x => x.id));
    const stale = pending.map(n => n.identifier).filter(id => id && id.startsWith(prefix) && !keep.has(id));
    if (stale.length) await Notification.removePending(stale);
    for (const item of planned) {
      const n = new Notification();
      n.identifier = item.id;
      n.title = item.title;
      n.body = item.body;
      n.sound = "default";
      n.openURL = SITE_URL;
      n.setTriggerDate(item.date);
      await n.schedule();
    }
  } catch (e) { console.log(`Reminders: ${e.message}`); }
}

// ---------- Модель розкладу: періоди, події, підписи ----------
function periods(cells) {
  const out = [];
  for (let i = 0; i < cells.length;) {
    const start = i, state = cells[i++];
    while (i < cells.length && cells[i] === state) i++;
    out.push({start, end: i, state});
  }
  return out;
}

function scheduleView(cells, slot) {
  const state = cells[slot];
  const remaining = periods(cells).filter(x => x.end > slot);
  const current = remaining[0];
  const future = remaining.slice(1);
  const possible = remaining.find(x => x.state === "possible");
  const following = possible ? `${clock(possible.start)}–${clock(possible.end)} · можливе світло` : "";
  if (state === "unknown") return {state, headline:"Графік відсутній", value:"Немає даних", detail:"Перевірте пізніше", following, noSchedule:true};
  if (state === "on") {
    const next = future[0];
    if (!next) return {state, headline:"До кінця дня", value:"Без відключень", detail:"", following, clearToday:true};
    const headlines = {off:"Наступне відключення", possible:"Невизначений період", unknown:"Дані відсутні з"};
    return {state, headline:headlines[next.state], value:clock(next.start), detail:`до ${clock(next.end)}`, following};
  }
  // An unknown interval interrupts any prediction of restoration beyond it.
  const next = future.find(x => x.state === "on" || x.state === "unknown");
  if (next) return {state, headline:next.state === "on" ? "Планове заживлення" : "Дані відсутні з",
    value:clock(next.start), detail:state === "off" ? `відключено до ${clock(current.end)}` : "", following};
  return {state, headline:state === "off" ? "Відключення" : "Час заживлення",
    value:state === "off" && current.end === 48 ? "До 24:00" : "Невідомо", detail:"Далі немає прогнозу", following};
}

function durationText(totalMinutes) {
  const h = Math.floor(totalMinutes / 60), m = totalMinutes % 60;
  return [h ? `${h}г` : "", m || !h ? `${m}хв` : ""].filter(Boolean).join(" ");
}

function eventView(cells, slot, tomorrow = null, nowMinutes = NaN) {
  const view = scheduleView(cells, slot);
  const ranges = periods(tomorrow ? cells.concat(tomorrow) : cells);
  const current = ranges.findIndex(p => p.start <= slot && p.end > slot);
  const index = view.state === "unknown" ? -1 : view.state === "on" ? current + 1 : current;
  const primary = ranges[index];
  const following = primary && primary.state !== "unknown" ? ranges[index + 1] : null;
  const labels = {on:"заживлення", off:"відключення", possible:"можливе заживлення", unknown:"немає даних"};
  let headline = view.state === "off" ? "Відключення триває" : view.state === "possible" ? "Невизначений період" : view.headline;
  if (tomorrow && primary) {
    if (view.state === "on") headline = {off:"Наступне відключення",possible:"Невизначений період",unknown:"Дані відсутні з"}[primary.state] || headline;
    headline += primary.start >= 48 ? " завтра" : primary.end > 48 ? " до завтра" : "";
  }
  // "Наступне відключення через 1г 30хв": time left until the next outage starts.
  if (view.state === "on" && primary && primary.state === "off" && Number.isFinite(nowMinutes)) {
    const left = primary.start * 30 - nowMinutes;
    // The day word ("завтра") comes first, then the countdown: "Наступне відключення завтра ~ через 7г 19хв".
    if (left > 0 && headline.startsWith("Наступне відключення")) headline += ` ~ через ${durationText(left)}`;
  }
  // While the power is off: "Відключення триває (залишилось ~ 1г 20хв)", counted down to the planned end of the outage.
  if (view.state === "off" && primary && Number.isFinite(nowMinutes)) {
    const left = primary.end * 30 - nowMinutes;
    if (left > 0) headline += ` (залишилось ~ ${durationText(left)})`;
  }
  const rangeClock = end => clock(end > 48 ? end % 48 || 48 : end);
  const followingDay = following && following.start >= 48 ? " завтра" : following && following.end > 48 ? " до завтра" : "";
  return {...view, headline, minutes: primary ? (primary.end - primary.start) * 30 : null, value:primary ? clock(primary.start % 48) : view.value,
    detail:primary ? rangeClock(primary.end) : view.detail,
    following:following ? `Потім ${clock(following.start % 48)} – ${rangeClock(following.end)}${followingDay} · ${labels[following.state]}` : ""};
}

// Outage length labels: "30хв" under an hour, otherwise "1г" / "3,5г", centered over each dark block.
function formatOutageLength(minutes) {
  return minutes < 60 ? `${minutes}хв` : `${String(minutes / 60).replace(".", ",")}г`;
}

function outageLabels(cells) {
  return periods(cells).filter(r => r.state === "off").map(r => {
    const minutes = (r.end - r.start) * 30;
    const text = formatOutageLength(minutes);
    const cx = (timelineX(r.start / 48) + timelineX(r.end / 48)) / 2;
    return {text, cx, half: text.length * 4.8 + 1};
  });
}

function timelineX(fraction, width = 600) {
  return width * (10 + fraction * 580) / 600;
}

function timeMarkerX(time) {
  const [hour, minute] = time.split(":").map(Number);
  return timelineX((hour + minute / 60) / 24);
}

function nextRefreshAt(data, now) {
  const current = kyivParts(now);
  const midnight = kyivTimestamp(shiftDate(current.date, 1), "00:00");
  if (!data || data.date !== current.date || data.emergency) return midnight;
  // Walk real half-hour boundaries so the refresh also follows clock changes in Kyiv.
  const halfHour = 30 * 60000;
  const state = data.cells[current.slot];
  for (let boundary = (Math.floor(now / halfHour) + 1) * halfHour; boundary < midnight; boundary += halfHour) {
    if (data.cells[kyivParts(boundary).slot] !== state) return boundary;
  }
  return midnight;
}

function lockScreenSchedule(cells, time, tomorrow = null) {
  const [hour, minute] = time.split(":").map(Number);
  const now = hour * 60 + minute, start = hour * 60 - 60, end = start + 360;
  const ranges = periods(tomorrow ? cells.concat(tomorrow) : cells).map(p => ({...p, start:p.start * 30, end:p.end * 30}));
  const current = ranges.find(p => p.start <= now && p.end > now);
  const next = current && current.state !== "unknown" ? ranges.find(p => p.start === current.end) : null;
  const coverage = [{start:-60,end:0,state:"unknown"}, ...ranges, {start:tomorrow ? 2880 : 1440,end:3240,state:"unknown"}];
  const segments = coverage.filter(p => p.end > start && p.start < end)
    .map(p => ({state:p.state, start:Math.max(start,p.start), end:Math.min(end,p.end)}));
  return {now, start, end, current, next, segments, marker:(now - start) / 360};
}

function lockScreenTarget(data, now) {
  const current = kyivParts(now), state = data.cells[current.slot];
  if (state === "unknown") return null;
  const tomorrow = nextDayCells(data), nextDate = shiftDate(data.date, 1);
  const end = kyivTimestamp(shiftDate(data.date, tomorrow ? 2 : 1), "00:00");
  const wanted = state === "on" ? "off" : "on", halfHour = 30 * 60000;
  let target = null;
  // Walk real boundaries so repeated/skipped Kyiv hours agree with the state shown at that instant.
  for (let at = (Math.floor(now / halfHour) + 1) * halfHour; at < end; at += halfHour) {
    const p = kyivParts(at);
    const cells = p.date === data.date ? data.cells : p.date === nextDate ? tomorrow : null;
    if (!cells || cells[p.slot] === "unknown") return target;
    if (target && cells[p.slot] !== wanted) return {...target, endAt:at, endTime:p.time};
    if (!target && cells[p.slot] === wanted) target = {at, time:p.time, state:wanted, endAt:null, endTime:null};
  }
  if (!tomorrow && target?.state === "off") return {...target, throughMidnight:true};
  return target;
}

// ====================================================================================================
// БЛОК 3. ДИЗАЙН
// Усе, що малює віджет: шкала, значки, розкладка, шрифти, кольори. Дані тут не завантажуються.
// ====================================================================================================

// ---------- Допоміжне: тема, текст, час перевірки ----------
function themeColor(light, dark) {
  return Color.dynamic(new Color(light), new Color(dark));
}

let systemTimeFormatter;

function displayTimes(value) {
  if (!/\b(?:[01]\d|2[0-4]):[0-5]\d\b/.test(value)) return value;
  if (!systemTimeFormatter) {
    systemTimeFormatter = new DateFormatter();
    systemTimeFormatter.useNoDateStyle();
    systemTimeFormatter.useShortTimeStyle();
  }
  return value.replace(/\b([01]\d|2[0-4]):([0-5]\d)\b/g, (_, hour, minute) => {
    // Format Kyiv clock components, without converting them to the phone's timezone.
    const wall = new Date(2000, 0, 15, Number(hour), Number(minute));
    return systemTimeFormatter.string(wall).replace(/[\u00a0\u202f]/g, " ");
  });
}

function addText(container, value, size, color, bold = false, heavy = false) {
  let displayed = displayTimes(value);
  if (displayed.length > 30) displayed = displayed.replace(" · можливе світло", " · можливо");
  if (size >= 29 && displayed.length > 5) size = Math.min(size, 31);
  if (size === 20 && displayed.length > 8) size = 16;
  const text = container.addText(displayed);
  text.font = heavy ? Font.boldSystemFont(size) : bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  text.textColor = color;
  text.lineLimit = 1;
  text.minimumScaleFactor = 0.8;
  return text;
}

function addCenteredText(stack, value, size, color, bold = false) {
  const row = stack.addStack();
  row.addSpacer();
  const text = addText(row, value, size, color, bold);
  row.addSpacer();
  return text;
}

function addCheckedTime(container, checkedAt, color) {
  const row = container.addStack();
  row.centerAlignContent();
  row.spacing = 3;
  const symbol = SFSymbol.named("arrow.clockwise");
  if (symbol) {
    const icon = row.addImage(symbol.image);
    icon.imageSize = new Size(9, 9);
    icon.tintColor = color;
  } else addText(row, "↻", 10, color);
  addText(row, kyivParts(checkedAt).time, 9, color);
}

// Draws one chart's outage-length labels and day title into ctx; yOffset is the chart's top in points.
// The labels are drawn white on a transparent layer at the exact on-screen size (1:1, so the text stays sharp)
// and tinted at render time with the same color as the secondary text of the widget.
function drawChartLabels(ctx, cells, headroom, scale, title, yOffset = 0) {
  ctx.setFont(Font.systemFont(9));
  ctx.setTextAlignedCenter();
  ctx.setTextColor(new Color("FFFFFF"));
  const laneHeight = LABEL_HEIGHT * scale;
  const top = yOffset + (BAR_INSET + headroom) * scale - laneHeight; // the label sits right above the bar
  const labels = outageLabels(cells);
  for (const l of labels) ctx.drawTextInRect(l.text, new Rect((l.cx - 40) * scale, top, 80 * scale, laneHeight));
  // Day title ("Сьогодні" / "Завтра") on the same layer, so it shares font, size and color with the outage labels.
  // It is dropped when an outage label would run into it.
  if (title && (!labels.length || Math.min(...labels.map(l => l.cx - l.half)) > title.length * 9 + 8)) {
    ctx.setTextAlignedLeft();
    ctx.drawTextInRect(title, new Rect(0, top, Math.max(120, title.length * 8) * scale, laneHeight));
  }
  // A layer with nothing drawn on it (no outages and no title) makes getImage() return null, which crashed the widget.
  // One almost invisible pixel keeps the image valid.
  ctx.setFillColor(new Color("FFFFFF", 0.01));
  ctx.fillRect(new Rect(0, 0, 1, 1));
}
function timelineLabelsLayer(graphic, cells, headroom, width, title = "") {
  const scale = width / 600;
  const ctx = new DrawContext();
  ctx.size = new Size(width, width * graphic.size.height / graphic.size.width);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  drawChartLabels(ctx, cells, headroom, scale, title);
  return ctx.getImage();
}
// Hour digits (00 ... 24), each centred under its tick (kept inside the image at both ends). Drawn white and tinted by the caller.
function axisDigitsLayer(width, height, size, labels) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFont(Font.systemFont(size));
  ctx.setTextAlignedCenter();
  ctx.setTextColor(new Color("FFFFFF"));
  labels.forEach((text, i) => {
    const half = text.length * size * 0.31 + 1;
    const x = Math.min(Math.max(timelineX(i * 3 / 24, width), half), width - half);
    ctx.drawTextInRect(text, new Rect(x - 30, 0, 60, height));
  });
  return ctx.getImage();
}
function addTintedLayer(frame, image, color) {
  if (!image) return; // an empty layer (no outage labels, no title) comes back as null: nothing to draw, nothing to crash
  const layer = frame.addImage(image);
  layer.resizable = true;
  layer.imageSize = frame.size;
  layer.tintColor = color;
  // Fill (not fit): if iOS squeezes the frame vertically by a fraction of a point, a "fit" layer would also shrink horizontally
  // and the labels would drift away from their blocks; "fill" keeps the horizontal scale exactly equal to the bar's.
  layer.applyFillingContentMode();
}
function addLabelsLayer(frame, graphic, cells, headroom, color, title = "") {
  addTintedLayer(frame, timelineLabelsLayer(graphic, cells, headroom, frame.size.width, title), color);
}

function glassReflections(width, height) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  // Neutral transparent highlights work with both dynamic background palettes.
  for (let i = 40; i > 0; i--) {
    const scale = i / 40;
    ctx.setFillColor(new Color("FFFFFF", 0.007));
    ctx.fillEllipse(new Rect(width * (0.2 - scale * 0.75), -height * (0.22 + scale * 0.6), width * scale * 1.5, height * scale * 1.2));
    ctx.setFillColor(new Color("DCEAFF", 0.004));
    ctx.fillEllipse(new Rect(width * (1 - scale * 0.7), height * (1.22 - scale * 0.5), width * scale * 1.4, height * scale));
  }
  return ctx.getImage();
}

// ---------- Шкала (таймлайн): кубики, риски, маркер ----------
function timeline(cells, headroom = 0, options = {}) {
  const ctx = new DrawContext();
  const barHeight = 12, inset = BAR_INSET + headroom;
  const barImageHeight = barHeight + BAR_INSET * 2 + headroom;
  // options.ruler: the hour ruler is drawn in the same image under the bar, so every tick is one piece (no seam between two images).
  ctx.size = new Size(600, barImageHeight + (options.ruler ? RULER_HEIGHT : 0));
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  // Pixel-style bar: one square per half-hour slot, with a small gap between squares.
  const cell = (timelineX(1) - timelineX(0)) / 48, gap = 1, side = Math.min(barHeight, cell - gap);
  const radius = 2.5;
  const y = inset; // squares sit on the bar's top edge, where the marker tip touches
  for (let i = 0; i < 48; i++) {
    const x = timelineX(i / 48) + gap / 2;
    // Glass tile: base color, soft white gloss on the upper half, thin light rim.
    const base = new Path();
    base.addRoundedRect(new Rect(x, y, side, side), radius, radius);
    ctx.addPath(base);
    ctx.setFillColor(new Color(DAY_COLORS[cells[i]]));
    ctx.fillPath();
    const gloss = new Path();
    gloss.addRoundedRect(new Rect(x + 0.8, y + 0.8, side - 1.6, side * 0.42), radius - 1, radius - 1);
    ctx.addPath(gloss);
    ctx.setFillColor(new Color("FFFFFF", 0.3));
    ctx.fillPath();
    const rim = new Path();
    rim.addRoundedRect(new Rect(x + 0.3, y + 0.3, side - 0.6, side - 0.6), radius, radius);
    ctx.addPath(rim);
    ctx.setStrokeColor(new Color("FFFFFF", 0.4));
    ctx.setLineWidth(0.6);
    ctx.strokePath();
  }
  if (options.ticks) {
    // Numbered ticks (every 3 hours) start 2 units under the squares; with the ruler they run down to its bottom as one piece.
    // The other hours get a thinner, shorter tick that starts right at the bottom edge of the bar image.
    ctx.setFillColor(new Color(RULER_COLOR));
    const from = inset + side + 2, to = options.ruler ? barImageHeight + RULER_HEIGHT - 2.5 : inset + barHeight + BAR_INSET;
    for (let hour = 0; hour <= 24; hour += 3) ctx.fillRect(new Rect(timelineX(hour / 24) - 1, from, 2, to - from));
    if (options.ruler) {
      for (let hour = 0; hour <= 24; hour++) {
        if (hour % 3) ctx.fillRect(new Rect(timelineX(hour / 24) - 0.75, barImageHeight, 1.5, 4));
      }
    }
  }
  return ctx.getImage();
}

function timelineRuler() {
  const ctx = new DrawContext();
  ctx.size = new Size(600, 10);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFillColor(new Color(RULER_COLOR));
  for (let hour = 0; hour <= 24; hour++) {
    const x = timelineX(hour / 24);
    // Every 3 hours: the regular tick under a number; the other hours get a thinner, shorter tick without a number.
    if (hour % 3 === 0) ctx.fillRect(new Rect(x - 1, 0, 2, 7));
    else ctx.fillRect(new Rect(x - 0.75, 2, 1.5, 3));
  }
  return ctx.getImage();
}

function timelineGraphic(cells, time, title = "") {
  return timeline(cells, MARKER_HEADROOM, {title, ticks: true, ruler: true});
}

function timelineMarker(graphic, time, color = MARKER.color) {
  const ctx = new DrawContext();
  const height = 600 * graphic.size.height / graphic.size.width;
  ctx.size = new Size(600, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const x = timeMarkerX(time);
  const barTop = MARKER_HEADROOM + BAR_INSET; // top edge of the bar
  const squareSide = (timelineX(1) - timelineX(0)) / 48 - 1; // matches the tile size in timeline()
  const line = new Path();
  line.addRoundedRect(new Rect(x - MARKER.width / 2, barTop, MARKER.width, squareSide + MARKER.overhang), 1.5, 1.5);
  ctx.addPath(line);
  ctx.setFillColor(new Color(color));
  ctx.fillPath();
  return ctx.getImage();
}

// ---------- Кругова шкала (мале віджет) ----------
function dialPoint(size, slot, offset = 0) {
  const side = Math.min(size.width, size.height);
  // shortcut: calibrated to the mirrored 177 pt square, taper the reduction on narrower screens.
  const inset = 8 + Math.min(9, Math.max(0, Math.round((side - 141) / 4)));
  const radius = side / 2 - inset + offset;
  const angle = slot / 48 * 2 * Math.PI;
  return new Point(size.width / 2 + Math.sin(angle) * radius, size.height / 2 - Math.cos(angle) * radius);
}

function scheduleDial(cells, size) {
  const ctx = new DrawContext();
  ctx.size = size;
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setLineWidth(4.5);
  for (const {start, end, state} of periods(cells)) {
    const arc = new Path();
    arc.move(dialPoint(size, start));
    for (let slot = start + 0.5; slot <= end; slot += 0.5) arc.addLine(dialPoint(size, slot));
    ctx.addPath(arc);
    ctx.setStrokeColor(new Color(DAY_COLORS[state]));
    ctx.strokePath();
  }
  return ctx.getImage();
}

function addDialContent(dial, time) {
  const {width, height} = dial.size;
  const [hour, minute] = time.split(":").map(Number);
  const slot = hour * 2 + minute / 30;
  const center = dialPoint(dial.size, slot);
  const markerSize = 10;
  const x = center.x - markerSize / 2;
  const y = center.y - markerSize / 2;
  const ctx = new DrawContext();
  ctx.size = new Size(markerSize, markerSize);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const start = dialPoint(dial.size, slot, -3.5);
  const end = dialPoint(dial.size, slot, 3.5);
  const hand = new Path();
  hand.move(new Point(start.x - x, start.y - y));
  hand.addLine(new Point(end.x - x, end.y - y));
  ctx.setStrokeColor(new Color("FFFFFF"));
  ctx.setLineWidth(1.8);
  ctx.addPath(hand);
  ctx.strokePath();

  // Keep the tinted image in a margin around the native text so the theme can update it.
  const verticalMargin = (height - 96) / 2;
  const vertical = y + markerSize <= verticalMargin || y >= height - verticalMargin;
  const first = vertical ? center.y < height / 2 : center.x < width / 2;
  const margin = vertical ? verticalMargin : Math.ceil(Math.max(19, first ? x + markerSize : width - x));
  if (vertical) dial.layoutVertically();
  const marginSize = vertical ? new Size(width, margin) : new Size(margin, height);
  const before = dial.addStack();
  before.size = marginSize;
  const content = dial.addStack();
  content.layoutVertically();
  content.size = vertical ? new Size(width, height - 2 * margin) : new Size(width - 2 * margin, height);
  const after = dial.addStack();
  after.size = marginSize;

  (first ? after : before).addSpacer();
  const edge = first ? before : after;
  const left = x - (!vertical && !first ? width - margin : 0);
  const top = y - (vertical && !first ? height - margin : 0);
  edge.setPadding(top, left, Math.max(0, marginSize.height - top - markerSize), Math.max(0, marginSize.width - left - markerSize));
  const marker = edge.addImage(ctx.getImage());
  marker.imageSize = ctx.size;
  marker.tintColor = themeColor("181B23", "FFFFFF");
  return content;
}

// ---------- Значки: тривоги, світлодіод, статус живлення ----------
// Rocket icon: a white ballistic missile (long pointed nose, separate body, small tail fins, exhaust flame) on a solid red
// round badge, with the nose to the upper right. `hex` is the badge colour.
function rocketImage(hex) {
  const ctx = new DrawContext();
  ctx.size = new Size(100, 100);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFillColor(new Color(hex));
  ctx.fillEllipse(new Rect(2, 2, 96, 96));
  ctx.setFillColor(new Color("FFFFFF"));
  // Drawn upright in local units (nose up), then rotated 45deg clockwise (same direction as the drone) around the badge centre.
  const k = 0.88, ang = 45 * Math.PI / 180, c = Math.cos(ang), sn = Math.sin(ang);
  const P = (x, y) => { const dy = y - 4; return new Point(50 + (x * c - dy * sn) * k, 50 + (x * sn + dy * c) * k); };
  const fill = path => { ctx.addPath(path); ctx.fillPath(); };
  const nose = new Path();
  nose.move(P(0, -38));
  nose.addQuadCurve(P(7, -6), P(5.5, -24));
  nose.addLine(P(-7, -6));
  nose.addQuadCurve(P(0, -38), P(-5.5, -24));
  nose.closeSubpath();
  fill(nose);
  const body = new Path();
  body.move(P(-7, -3.5));
  body.addLine(P(7, -3.5));
  body.addLine(P(7.5, 28));
  body.addLine(P(-7.5, 28));
  body.closeSubpath();
  fill(body);
  [-1, 1].forEach(side => {
    const fin = new Path();
    fin.move(P(side * 7, 19));
    fin.addLine(P(side * 12.5, 25));
    fin.addLine(P(side * 12.5, 31));
    fin.addLine(P(side * 7, 31));
    fin.closeSubpath();
    fill(fin);
  });
  const skirt = new Path();
  skirt.move(P(-8.5, 28));
  skirt.addLine(P(8.5, 28));
  skirt.addLine(P(8, 32));
  skirt.addLine(P(-8, 32));
  skirt.closeSubpath();
  fill(skirt);
  ctx.setFillColor(new Color("FFFFFF", 0.85));
  const flame = new Path();
  flame.move(P(-5, 34));
  flame.addLine(P(5, 34));
  flame.addLine(P(2, 46));
  flame.addLine(P(-2, 46));
  flame.closeSubpath();
  fill(flame);
  return ctx.getImage();
}

// Drone icon: a yellow delta-wing drone (top view) on a solid black round badge. `hex` is the badge colour.
function droneImage(hex, droneHex = "FFD60A") {
  const ctx = new DrawContext();
  ctx.size = new Size(100, 100);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFillColor(new Color(hex));
  ctx.fillEllipse(new Rect(2, 2, 96, 96));
  ctx.setFillColor(new Color(droneHex));
  // Silhouette coordinates come from a 465x505 reference picture; T() scales and centres it in the badge.
  const s = 0.134; // the drone keeps its absolute size while the badge (drawn 19pt instead of 17pt) grows
  const turn = 45 * Math.PI / 180, tc = Math.cos(turn), ts = Math.sin(turn); // rotated 45deg clockwise
  const T = (x, y) => {
    const dx = (x - 232) * s, dy = (y - 221) * s;
    // + (70.75, -71.1) * s moves the bounding box of the rotated drone to the centre of the badge
    return new Point(50 + dx * tc - dy * ts + 70.75 * s, 50 + dx * ts + dy * tc - 71.1 * s);
  };
  const fuselage = new Path(); // nose: an ellipse approximated by a polygon so it can be rotated
  for (let i = 0; i < 28; i++) {
    const a = i / 28 * 2 * Math.PI;
    const point = T(232 + Math.cos(a) * 20, 100 + Math.sin(a) * 62);
    if (i) fuselage.addLine(point); else fuselage.move(point);
  }
  fuselage.closeSubpath();
  ctx.addPath(fuselage);
  ctx.fillPath();
  const wing = new Path();
  wing.move(T(232, 125));
  wing.addLine(T(455, 325));
  wing.addLine(T(455, 385));
  wing.addLine(T(272, 385));
  wing.addLine(T(272, 365));
  wing.addQuadCurve(T(254, 360), T(266, 346));
  wing.addLine(T(252, 365));
  wing.addLine(T(252, 403));
  wing.addLine(T(213, 403));
  wing.addLine(T(213, 365));
  wing.addQuadCurve(T(198, 365), T(210, 346));
  wing.addLine(T(194, 365));
  wing.addLine(T(194, 385));
  wing.addLine(T(10, 385));
  wing.addLine(T(10, 325));
  wing.closeSubpath();
  ctx.addPath(wing);
  ctx.fillPath();
  return ctx.getImage();
}

// Random embroidery-like ornament (vyshyvanka): 5 rows of pixel tiles, mirror-symmetric, built from symmetric motifs
// separated by a one-tile gap with a single stitch. Drawn white; the tiles have the glossy look of the timeline (brighter upper part).
function embroideryImage(pitch) {
  const motifs = [
    ["..#..", ".#.#.", "#...#", ".#.#.", "..#.."], // rhombus outline
    ["..#..", ".###.", "#####", ".###.", "..#.."], // solid rhombus
    ["..#..", "..#..", "#####", "..#..", "..#.."], // cross
    ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"], // X
    ["#.#.#", ".###.", "##.##", ".###.", "#.#.#"], // star
    ["#####", "#...#", "#.#.#", "#...#", "#####"], // square
    [".#.#.", "#####", ".#.#.", "#####", ".#.#."], // lattice
  ];
  const pick = () => motifs[Math.floor(Math.random() * motifs.length)];
  const side = [pick(), pick()]; // left to right: outer, inner; the centre motif is the third; the right side mirrors the left
  const centre = pick();
  const sequence = [side[0], side[1], centre, side[1], side[0]];
  const rows = ["", "", "", "", ""];
  const margin = 1;
  rows.forEach((_, r) => {
    let line = ".".repeat(margin);
    sequence.forEach((m, i) => {
      line += m[r];
      if (i < sequence.length - 1) line += r === 2 ? "#" : "."; // a single stitch between the motifs
    });
    rows[r] = line + ".".repeat(margin);
  });
  const columns = rows[0].length, cell = pitch, gap = Math.max(0.6, pitch * 0.16), tile = cell - gap;
  const ctx = new DrawContext();
  ctx.size = new Size(columns * cell, rows.length * cell);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  rows.forEach((line, r) => [...line].forEach((ch, c) => {
    if (ch !== "#") return;
    const x = c * cell + gap / 2, y = r * cell + gap / 2, radius = tile * 0.22;
    const base = new Path();
    base.addRoundedRect(new Rect(x, y, tile, tile), radius, radius);
    ctx.addPath(base);
    ctx.setFillColor(new Color("FFFFFF", 0.82));
    ctx.fillPath();
    const gloss = new Path();
    gloss.addRoundedRect(new Rect(x + tile * 0.1, y + tile * 0.1, tile * 0.8, tile * 0.4), radius * 0.6, radius * 0.6);
    ctx.addPath(gloss);
    ctx.setFillColor(new Color("FFFFFF", 1));
    ctx.fillPath();
  }));
  return ctx.getImage();
}

// Round indicator LED: a soft glow around a bright core with a small highlight.
function ledImage(state, size) {
  const colors = {on: "34D058", off: "FF3B30", possible: "FFB020", unknown: "8E8E93"};
  const lit = state === "on" || state === "off";
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const c = size / 2, color = colors[state] || colors.unknown;
  const disc = (r, fill, alpha) => {
    ctx.setFillColor(new Color(fill, alpha));
    ctx.fillEllipse(new Rect(c - r, c - r, r * 2, r * 2));
  };
  if (lit) { disc(c, color, 0.18); disc(c * 0.82, color, 0.28); } // glow
  disc(c * 0.6, "1B1B1B", 1);                                      // dark rim
  disc(c * 0.5, color, 1);                                         // core
  ctx.setFillColor(new Color("FFFFFF", lit ? 0.8 : 0.35));          // small highlight, upper left
  ctx.fillEllipse(new Rect(c - c * 0.36, c - c * 0.36, c * 0.28, c * 0.28));
  return ctx.getImage();
}

function addPowerBadge(row, state, color, small = false, fontSize = 0) {
  const names = small ? {on:"Є", off:"Немає", possible:"Можливо", unknown:"Невідомо"}
    : {on:"Є світло", off:"Відсутнє", possible:"Зараз буде", unknown:"Немає даних"};
  const badge = row.addStack();
  badge.centerAlignContent();
  badge.spacing = fontSize ? 3 : 5;
  const symbol = SFSymbol.named({on:"bolt.fill", off:"bolt.slash.fill", possible:"bolt.fill", unknown:"questionmark.circle"}[state]);
  if (symbol) {
    const icon = badge.addImage(symbol.image);
    icon.imageSize = fontSize ? new Size(fontSize * 0.85, fontSize) : small ? new Size(10, 13) : new Size(12, 14);
    icon.tintColor = color;
  }
  addText(badge, names[state], fontSize || (small ? 13 : 14), color, true);
}

// ---------- Віджет екрана блокування ----------
function lockScreenAxis(minute) {
  const hour = (Math.floor(minute / 60) + 24) % 24;
  const label = displayTimes(`${String(hour).padStart(2,"0")}:00`).match(/\p{Number}+/u)?.[0] || String(hour);
  return label;
}

function lockScreenStrip(model, width) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, 14);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  // Alpha and patterns survive monochrome tint; all geometry shares the same time scale.
  const insetAt = x => 3.5 - Math.sqrt(Math.max(0, 3.5 ** 2 - (Math.min(x, width - x, 3.5) - 3.5) ** 2));
  for (const segment of model.segments) {
    if (segment.state !== "on" && segment.state !== "off") continue;
    const left = (segment.start - model.start) / 360 * width;
    const right = (segment.end - model.start) / 360 * width;
    ctx.setFillColor(new Color("FFFFFF", segment.state === "on" ? 0.9 : 0.25));
    if (left >= 3.5 && right <= width - 3.5) {
      ctx.fillRect(new Rect(left, 4, right - left, 7));
      continue;
    }
    // Fill each solid span once; adjacent half-point rectangles leave seams on iPhone.
    const xs = [left];
    for (const start of [0, width - 3.5]) {
      for (let i = 0; i <= 12; i++) {
        const x = start + 3.5 * i / 12;
        if (x > left && x < right) xs.push(x);
      }
    }
    xs.push(right);
    const path = new Path();
    path.move(new Point(left, 4 + insetAt(left)));
    for (const x of xs.slice(1)) path.addLine(new Point(x, 4 + insetAt(x)));
    for (const x of xs.slice().reverse()) path.addLine(new Point(x, 11 - insetAt(x)));
    path.closeSubpath();
    ctx.addPath(path);
    ctx.fillPath();
  }
  for (let x = 0; x < width; x += 0.5) {
    const minute = model.start + (x + 0.25) / width * 360;
    const state = model.segments.find(p => p.start <= minute && p.end > minute).state;
    if (state === "on" || state === "off") continue;
    const inset = insetAt(x + 0.25);
    ctx.setFillColor(new Color("FFFFFF", state === "possible" ? 0.8 : 0.35));
    for (let y = 0; y < 7; y++) {
      const top = Math.max(y,inset), bottom = Math.min(y + 1,7 - inset);
      const visible = state === "possible" ? (x + y * 0.5) % 3 < 1 : x % 4 < 1 && y >= 2 && y < 5;
      if (visible && bottom > top) ctx.fillRect(new Rect(x, 4 + top, 0.5, bottom - top));
    }
  }
  const marker = model.marker * width;
  ctx.setFillColor(new Color("FFFFFF"));
  ctx.fillRect(new Rect(marker - 0.75, 1, 1.5, 13));
  ctx.fillEllipse(new Rect(marker - 1.5, 0, 3, 3));
  return ctx.getImage();
}

function addLockScreenTime(container, time, ink) {
  const row = container.addStack();
  row.size = new Size(60, 0);
  row.centerAlignContent();
  // One text element lets the whole clock scale; separate AM/PM siblings truncated its digits on iPhone.
  const text = row.addText(displayTimes(time || "—"));
  text.font = Font.semiboldSystemFont(16);
  text.textColor = ink;
  text.lineLimit = 1;
  text.minimumScaleFactor = 0.65;
  text.centerAlignText();
}

function addLockScreenSchedule(widget, data, p, checked, ink, now) {
  const model = lockScreenSchedule(data.cells, p.time, nextDayCells(data));
  const clearToday = scheduleView(data.cells, p.slot).clearToday;
  const target = clearToday ? null : lockScreenTarget(data, now);
  const endTime = target?.throughMidnight ? "00:00" : target?.endTime;
  const frame = widget.addStack();
  frame.addSpacer();
  const content = frame.addStack();
  content.layoutVertically();
  // shortcut: 150pt fits the compact accessory; recalibrate if native device evidence shows clipping.
  const width = 150;
  content.size = new Size(width, 0);
  frame.addSpacer();
  const event = content.addStack();
  event.centerAlignContent();
  const iconFrame = event.addStack();
  iconFrame.size = new Size(16, 0);
  const symbol = SFSymbol.named(target ? target.state === "on" ? "bolt" : "bolt.slash" : clearToday ? "bolt" : "questionmark.circle");
  if (symbol) {
    const icon = iconFrame.addImage(symbol.image);
    icon.imageSize = new Size(16, 20);
    icon.tintColor = ink;
    icon.applyFittingContentMode();
  } else addText(iconFrame, target ? target.state === "on" ? "+" : "−" : clearToday ? "+" : "?", 14, ink);
  event.addSpacer(4);
  if (target) {
    addLockScreenTime(event, target.time, ink);
    const separator = event.addStack();
    separator.size = new Size(10, 0);
    addText(separator, " – ", 12, ink);
    addLockScreenTime(event, endTime, ink);
  } else if (clearToday) {
    const message = event.addStack();
    message.layoutVertically();
    addText(message, "Без відключень", 12, ink, true);
    addText(message, "до кінця дня", 9, ink);
    event.addSpacer();
  } else {
    addText(event, "Час невідомий", 12, ink);
  }
  const notices = checked.split(" · ").slice(1);
  if (!symbol && target) notices.unshift(target.state === "on" ? "Заживлення" : "Відключення");
  if (target && !endTime) notices.push("кінець невідомий");
  event.size = new Size(width, notices.length && !clearToday ? 22 : 26);
  if (notices.length) addText(content, notices.join(" · "), 8, ink);
  content.addSpacer(notices.length ? clearToday ? 1 : 5 : 7);
  const strip = content.addImage(lockScreenStrip(model, width));
  strip.imageSize = new Size(width,14);
  strip.tintColor = ink;
  strip.applyFittingContentMode();
  const axis = content.addStack();
  [model.start, model.start + 180, model.end].forEach((minute,index) => {
    const cell = axis.addStack();
    cell.size = new Size(width / 3, 0);
    if (index) cell.addSpacer();
    addText(cell, lockScreenAxis(minute), 12, ink);
    if (index !== 2) cell.addSpacer();
  });
}

function makeLockScreenWidget(data, group, now, error, family) {
  if (data) data = scheduleQuality(data);
  const widget = new ListWidget();
  const ink = new Color("FFFFFF");
  widget.refreshAfterDate = new Date(nextRefreshAt(error ? null : data, now));
  widget.url = `scriptable:///run?scriptName=${encodeURIComponent(Script.name())}`;
  const p = kyivParts(now);
  const usable = data && data.date === p.date && !error;
  const state = usable && !data.emergency ? data.cells[p.slot] : "unknown";
  const names = {on:"Є світло", off:"Відсутнє", possible:"Зараз буде", unknown:"Немає даних"};
  const status = error ? (error.includes("групу") ? "Перевірте групу" : "Немає даних") : !usable ? "Немає графіка" : data.emergency ? "Аварійні відключення" : names[state];
  let detail = error || (!usable ? "Оновіть у Scriptable" : data.emergency ? "Час заживлення невідомий" : "Далі немає даних");
  let nextTime = "";
  if (usable && !data.emergency && state !== "unknown") {
    const next = lockScreenSchedule(data.cells, p.time, nextDayCells(data)).next;
    if (next) {
      nextTime = clock(next.start / 30 % 48) + (next.start >= 1440 ? " завтра" : "");
      detail = `${{on:"Заживлення з", off:"Відключення о", possible:"Можливе заживлення з", unknown:"Немає даних з"}[next.state]} ${nextTime}`;
    } else if (state === "on") detail = "За графіком до кінця доби";
  }
  const checked = usable ? `↻ ${kyivParts(data.checkedAt).time}` : "";
  if (family === "accessoryInline") {
    // Inline accessories accept a single text element; keep all essential meaning in it.
    addText(widget, `${group} · ${status}${nextTime ? ` · зміна ${nextTime}` : ""}`, 12, ink);
    return widget;
  }
  widget.setPadding(2, 3, 2, 3);
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const shortStatus = state === "possible" && usable && !data.emergency ? "Можливо" : status;
    const line = (text, size, bold = false) => addText(widget, text, size, ink, bold).centerAlignText();
    widget.addSpacer();
    line(shortStatus, 9, true);
    line(nextTime ? nextTime.includes("завтра") ? "Завтра о" : "Зміна о" : "Графік", 8);
    line(nextTime.replace(" завтра", "") || "—", 14, true);
    line(`черга ${group}`, 8);
    widget.addSpacer();
    return widget;
  }
  if (usable && !data.emergency) {
    // Move 3pt from bottom padding to the pre-strip gap, preserving the time row's position.
    widget.setPadding(2, 3, 7, 3);
    // The six-hour window advances on the hour even when the scheduled state is unchanged.
    widget.refreshAfterDate = new Date(Math.min(widget.refreshAfterDate.getTime(), (Math.floor(now / 3600000) + 1) * 3600000));
    addLockScreenSchedule(widget, data, p, checked, ink, now);
    return widget;
  }
  addText(widget, CITY_SHORT, 10, ink);
  addText(widget, status, 13, ink, true);
  addText(widget, detail, 10, ink);
  if (checked) addText(widget, checked, 9, ink);
  return widget;
}

// ---------- Головний віджет (малий, середній, великий) ----------
function homeWidgetSize(requestedWidth) {
  let screenWidth = 0;
  try {
    const screen = Device.screenSize();
    screenWidth = Math.min(screen.width, screen.height);
  } catch (_) {}
  // shortcut: standard-screen profiles estimate drawing bounds; calibrate Zoom/large-icon layouts on device.
  const profiles = {320:[292,141],375:[329,155],390:[338,158],393:[338,158],402:[344,162],414:[360,169],428:[364,170],430:[364,170],440:[378,530/3]};
  const known = profiles[screenWidth];
  const fallbackWidth = screenWidth > 0 ? Math.min(378, Math.max(240, screenWidth - 64)) : 378;
  const size = known || [fallbackWidth, Math.min(530/3, (fallbackWidth - 16) / 2)];
  // Old installers sent 378 on every phone. Treat that value as automatic sizing.
  const custom = Number.isFinite(requestedWidth) && requestedWidth >= 300 && requestedWidth <= 500 && requestedWidth !== 378;
  const width = custom ? (screenWidth > 0 ? Math.min(requestedWidth, size[0]) : requestedWidth) : size[0];
  return {width, height:custom && !screenWidth ? (Math.abs(width - 378) < 2 ? 530/3 : 170) : size[1]};
}

function addDivider(parent) {
  // Hairline between sections, inset from both sides like separators between notes.
  const row = parent.addStack();
  row.setPadding(0, SIDE_PADDING, 0, SIDE_PADDING);
  const line = row.addStack();
  line.size = new Size(0, 0.7);
  line.backgroundColor = themeColor("D1D1D6", "454547");
  line.addSpacer();
}

function makeWidget(data, group, now, error = "", settings = {}) {
  if (["accessoryRectangular", "accessoryInline", "accessoryCircular"].includes(config.widgetFamily)) {
    return makeLockScreenWidget(data, group, now, error, config.widgetFamily);
  }
  if (data) data = scheduleQuality(data);
  const host = new ListWidget();
  const widget = host.addStack();
  widget.layoutVertically();
  const dimensions = homeWidgetSize(settings.widgetWidth);
  const small = config.widgetFamily === "small";
  const surfaceHeight = dimensions.height;
  const surfaceWidth = small ? surfaceHeight : dimensions.width;
  // Notes style fills the whole widget height so no white strip is left above the yellow band.
  widget.size = NOTES_STYLE && !small ? new Size(0, 0) : new Size(0, surfaceHeight);
  const compact = surfaceWidth < 350;
  const verticalInset = compact ? 4 : 0;
  const timeGap = compact ? 4 : 8;
  host.setPadding(0, 0, 0, 0);
  const ink = themeColor("181B23", "F6F7FB");
  const muted = themeColor(GLASS_STYLE ? "525E70" : "5D6370", "B5BDCD");
  const amber = themeColor("916214", "CFB879");
  const red = themeColor("A95E64", "DC8587");
  const green = themeColor("487E64", "72C69B");
  const gradient = new LinearGradient();
  gradient.colors = GLASS_STYLE
    ? [themeColor("F5F8FC", "202F38"), themeColor("E8EEF5", "111925"), themeColor("E1E8F1", "0B121C"), themeColor("DCE4EE", "202D40")]
    : [themeColor("FFFFFF", "202020"), themeColor("F6F6F6", "161616"), themeColor("F0F0F0", "0B0B0B")];
  gradient.locations = GLASS_STYLE ? [0, 0.3, 0.65, 1] : [0, 0.5, 1];
  gradient.startPoint = new Point(GLASS_STYLE ? 0 : 0.5, 0);
  gradient.endPoint = new Point(GLASS_STYLE ? 1 : 0.5, 1);
  if (NOTES_STYLE) {
    // Dark mode copies the Notes widget body: a soft vertical gradient from 323234 to 28282A (sampled from a screenshot).
    // The yellow band covers the top part, so the gradient starts at 30% of the height.
    const notesGradient = new LinearGradient();
    notesGradient.colors = [themeColor("FFFFFF", "323234"), themeColor("FFFFFF", "28282A")];
    notesGradient.locations = [0.3, 1];
    notesGradient.startPoint = new Point(0.5, 0);
    notesGradient.endPoint = new Point(0.5, 1);
    host.backgroundGradient = notesGradient;
  } else host.backgroundGradient = gradient;
  if (GLASS_STYLE && !NOTES_STYLE) {
    widget.cornerRadius = 26;
    widget.backgroundImage = glassReflections(surfaceWidth, surfaceHeight);
  }
  host.refreshAfterDate = new Date(nextRefreshAt(error ? null : data, now));
  host.url = `scriptable:///run?scriptName=${encodeURIComponent(Script.name())}`;
  const p = kyivParts(now);
  const usable = data && data.date === p.date && !error;
  const nextCells = usable && !data.emergency ? nextDayCells(data) : null;
  const view = usable && !data.emergency ? eventView(data.cells, p.slot, nextCells, Number(p.time.slice(0, 2)) * 60 + Number(p.time.slice(3))) : null;
  // Today and tomorrow both without outages: one timeline with a common title instead of two.
  const bothClear = !!(view && !small && nextCells && !data.cells.includes("off") && !data.cells.includes("unknown") && !nextCells.includes("off"));
  const showTomorrow = view && !small && nextCells && !bothClear;
  // Refresh at least hourly so a changed outage schedule (and the hours total) is picked up.
  if (view && !small) {
    const nextQuarter = (Math.floor(now / 900000) + 1) * 900000;
    host.refreshAfterDate = new Date(Math.min(host.refreshAfterDate.getTime(), nextQuarter));
  }
  const statusColor = view?.state === "on" ? green : view?.state === "off" ? red : amber;
  if (small && view) {
    widget.setPadding(0, 0, 0, 0);
    const dial = widget.addStack();
    dial.size = new Size(surfaceWidth, surfaceHeight);
    dial.backgroundImage = scheduleDial(data.cells, dial.size);
    const content = addDialContent(dial, p.time);
    const textWidth = Math.min(surfaceWidth - 38, content.size.width);
    const inset = (content.size.width - textWidth) / 2;
    content.setPadding(0, inset, 0, inset);
    content.addSpacer();

    const status = content.addStack();
    status.addSpacer();
    addPowerBadge(status, view.state, statusColor, true);
    status.addSpacer();
    content.addSpacer(2);
    const headline = view.headline.replace(/^Наступне відключення/, "Наступне").replace(/^Відключення триває/, "Ще триває");
    addCenteredText(content, headline, 13, muted).minimumScaleFactor = 0.65;
    content.addSpacer(3);

    const hasRange = /^\d{2}:\d{2}$/.test(view.detail);
    const value = hasRange ? `${view.value}–${view.detail}` : view.value;
    const displayLength = displayTimes(value).length;
    let fontSize = hasRange ? 24 : 18;
    if (hasRange && (displayLength > value.length || textWidth < 80)) {
      // shortcut: estimate range width at 0.52 em per character, recalibrate if a device clips.
      fontSize = Math.min(18, Math.floor(textWidth / (displayLength * 0.52)));
    }
    addCenteredText(content, value, fontSize, ink, true).minimumScaleFactor = 0.55;
    content.addSpacer(2);
    addCenteredText(content, `${CITY_SHORT} · ${group}`, 13, muted);
    content.addSpacer(2);
    const checked = content.addStack();
    checked.addSpacer();
    addCheckedTime(checked, data.checkedAt, muted);
    checked.addSpacer();
    content.addSpacer();
    return host;
  }
  // Ornament instead of the big text: no outages until the end of the day, or no schedule at all (empty API response).
  const clearMessage = view && (view.clearToday || view.noSchedule) && !/^\d{2}:\d{2}$/.test(view.value);
  // Padding lives on the sections (Notes-style layout); only the small widget pads the whole surface.
  widget.setPadding(small ? 12 : 0, small ? 13 : 0, small ? 12 : 0, small ? 13 : 0);
  // Total hours without power for the day, recomputed from the schedule on every render.
  const offHours = view ? data.cells.filter(s => s === "off").length / 2 : null;
  const formatHours = n => String(n).replace(".", ",");
  // If the schedule changed during the day, show the previous total struck through next to the new one.
  const strike = s => Array.from(s).map(c => c + "̶").join("");
  const change = view && data.hoursChange && data.hoursChange.from !== offHours ? data.hoursChange : null;
  // Equal side columns keep the city and queue centered between the left text and the right badge.
  // 30% per side leaves about 120 pt in the middle, enough for the full city name at 14 pt.
  const sideWidth = Math.round((surfaceWidth - SIDE_PADDING * 2) * 0.30);
  // Notes-style sections: yellow header band, then a "note" row with the next outage and a row with the chart.
  const darkNow = Device.isUsingDarkAppearance(); // appearance at the moment of drawing (the widget redraws on every refresh)
  const onBand = {ink: new Color("2B2100"), muted: new Color("5E4A00"), red: new Color("A8232B"),
    green: new Color("1E6B45"), amber: new Color("7A4B00")};
  // Secondary band text: the dark brown by default; with THEME_COLOR set it takes the color of the hour digits under the timeline.
  const bandMuted = themeHex ? muted : onBand.muted;
  let band = null, body = widget;
  if (!small) {
    band = widget.addStack();
    band.layoutVertically();
    const bandGradient = new LinearGradient();
    // Colors sampled from the Notes widget header: light yellow on top fading to a deeper yellow.
    bandGradient.colors = themeHex ? [new Color(mixHex(themeHex, "FFFFFF", 0.2)), new Color(mixHex(themeHex, "000000", 0.1))] : [new Color("FADE4C"), new Color("F0BC44")];
    bandGradient.locations = [0, 1];
    bandGradient.startPoint = new Point(0.5, 0);
    bandGradient.endPoint = new Point(0.5, 1);
    band.backgroundGradient = bandGradient;
    // With a single timeline the content is taller than the widget, so the band is trimmed toward the middle.
    band.setPadding((showTomorrow ? 6 : 3) + BAND_EXTRA_TOP, SIDE_PADDING, showTomorrow ? 5 : 2, SIDE_PADDING); // BAND_EXTRA_TOP: extra room above the first row, away from the rounded corners
    body = widget.addStack();
    body.layoutVertically();
    body.setPadding(0, SIDE_PADDING, 0, SIDE_PADDING);
  }
  const header = (band || widget).addStack();
  if (small) {
    header.topAlignContent();
    addText(header, `${CITY_SHORT} · ${group}`, 12, ink, true);
    header.addSpacer();
    if (view) addPowerBadge(header, view.state, statusColor);
  } else {
    // Content of the four band cells, written once so both band layouts (normal / alert) share it.
    const fillLeftTop = left => {
      // While an alert is shown, the top-left text is the alert's start time instead of the outage total.
      if (ALERT_STYLES[ALERT_PREVIEW || settings.alertLevel]) {
        const sinceMs = Date.parse(settings.alertSince || "");
        addText(left, `Оголошено в ${Number.isFinite(sinceMs) ? kyivParts(sinceMs).time : "--:--"}`, 11, onBand.ink, true).minimumScaleFactor = 0.75;
        left.addSpacer();
        return;
      }
      if (offHours !== null) {
        // Same size and color as the city name; the struck-through old total keeps the muted color.
        // A zero total reads "Без відкл." instead of "Всього:0г".
        const noOutages = offHours === 0;
        // Under an hour is shown in minutes.
        const totalText = h => h > 0 && h < 1 ? `${Math.round(h * 60)}хв` : `${formatHours(h)}г`;
        const currentText = noOutages ? "Без відкл." : totalText(offHours);
        const oldText = change ? totalText(change.from) : "";
        // The left column is narrow: a long line ("Всього:12,5г 9,5г") gets a smaller font instead of squeezing the current total.
        const chars = (noOutages ? 0 : 7) + currentText.length + oldText.length;
        const size = chars >= 17 ? 9 : chars >= 12 ? 10 : 11;
        if (!noOutages) addText(left, "Всього:", size, onBand.ink, true).minimumScaleFactor = 0.9;
        // No gap after "Всього:"; a small gap separates the current and the struck-through totals.
        const totals = left.addStack();
        totals.spacing = 3;
        totals.centerAlignContent();
        // Current total first (shrunk only as a last resort); the struck-through previous total follows it.
        addText(totals, currentText, size, onBand.ink, true).minimumScaleFactor = 0.75;
        if (change) addText(totals, strike(oldText), size, bandMuted).minimumScaleFactor = 0.7;
      }
      left.addSpacer();
    };
    const fillRightTop = right => {
      right.addSpacer();
      if (view) addPowerBadge(right, view.state, new Color("000000"), false, 11);
      else addText(right, p.date.slice(8) + "." + p.date.slice(5, 7), 11, bandMuted);
    };
    const fillLeftBottom = metaLeft => {
      if (nextCells) {
        // Tomorrow's schedule is published: show its total outage time (same style as "Без змін") instead of the change note.
        const tomorrowHours = nextCells.filter(s => s === "off").length / 2;
        const tomorrowText = tomorrowHours > 0 && tomorrowHours < 1 ? `${Math.round(tomorrowHours * 60)}хв` : `${formatHours(tomorrowHours)}г`;
        addText(metaLeft, `Завтра:${tomorrowText}`, 10, bandMuted).minimumScaleFactor = 0.6;
      } else if (change) addText(metaLeft, `Змінено ${kyivParts(change.at).time}`, 10, bandMuted).minimumScaleFactor = 0.6;
      else if (view) addText(metaLeft, "Без змін", 10, bandMuted).minimumScaleFactor = 0.6;
      metaLeft.addSpacer();
    };
    const fillRightBottom = metaRight => {
      if (view) {
        // LED under the bolt of the status badge: green while the power is on, red while it is off.
        // The badge is right-aligned, so its bolt sits (column width - badge width) from the left edge of this column.
        // Widths tuned from a screenshot so the LED is centered right under the bolt of each state.
        const badgeWidth = {on: 59.2, off: 62.8, possible: 77, unknown: 82.5}[view.state] || 80;
        const ledSize = 12, checkedWidth = 44;
        const offset = Math.min(Math.max(0, sideWidth - badgeWidth), sideWidth - checkedWidth - ledSize - 2);
        if (offset > 0) metaRight.addSpacer(offset);
        const led = metaRight.addImage(ledImage(view.state, ledSize));
        led.imageSize = new Size(ledSize, ledSize);
      }
      metaRight.addSpacer();
      if (view) addCheckedTime(metaRight, data.checkedAt, bandMuted);
    };
    // Alert layout: the rocket replaces the city name and "черга X" and fills nearly the whole band height.
    // ALERT_PREVIEW forces an icon for tuning; null: only while the API reports an alert (red -> rocket, yellow -> drone).
    const bandAlert = ALERT_STYLES[ALERT_PREVIEW || settings.alertLevel];
    if (bandAlert) {
      const BAND_HEIGHT = 32, ROCKET_MARGIN = 2;
      header.size = new Size(0, BAND_HEIGHT);
      header.centerAlignContent();
      const makeColumn = fillTop => {
        const column = header.addStack();
        column.size = new Size(sideWidth, BAND_HEIGHT);
        column.layoutVertically();
        const top = column.addStack();
        top.size = new Size(sideWidth, 18);
        top.centerAlignContent();
        const bottom = column.addStack();
        bottom.size = new Size(sideWidth, 14);
        bottom.centerAlignContent();
        return [top, bottom];
      };
      const [lt, lb] = makeColumn();
      fillLeftTop(lt);
      fillLeftBottom(lb);
      header.addSpacer();
      // Centre column: the rocket with a caption under it, both together within the band height.
      const CAPTION_SIZE = 9, CAPTION_HEIGHT = 11;
      const rocketSize = BAND_HEIGHT - ROCKET_MARGIN * 2 - CAPTION_HEIGHT + 2; // both badges are 19pt
      const centre = header.addStack();
      centre.layoutVertically();
      centre.centerAlignContent();
      const rocketRow = centre.addStack();
      rocketRow.addSpacer();
      const rocket = rocketRow.addImage((bandAlert.kind === "drone" ? (darkNow ? () => droneImage("FFD60A", "0A0A0A") : droneImage) : rocketImage)(bandAlert.color));
      rocket.imageSize = new Size(rocketSize, rocketSize);
      rocketRow.addSpacer();
      const captionRow = centre.addStack();
      captionRow.addSpacer();
      addText(captionRow, bandAlert.caption, CAPTION_SIZE, onBand.ink, true);
      captionRow.addSpacer();
      header.addSpacer();
      const [rt, rb] = makeColumn();
      fillRightTop(rt);
      fillRightBottom(rb);
    } else {
      header.centerAlignContent();
      header.size = new Size(0, 18); // fixed row height keeps "Всього" at the same level in every state
      const left = header.addStack();
      left.size = new Size(sideWidth, 0);
      left.centerAlignContent();
      fillLeftTop(left);
      header.addSpacer();
      addText(header, settings.alertError ? "Помилка Alert" : CITY_FULL, 14, onBand.ink, true);
      header.addSpacer();
      const right = header.addStack();
      right.size = new Size(sideWidth, 0);
      right.centerAlignContent();
      fillRightTop(right);
      const metadata = band.addStack();
      metadata.centerAlignContent();
      metadata.size = new Size(0, 14);
      const metaLeft = metadata.addStack();
      metaLeft.size = new Size(sideWidth, 0);
      metaLeft.centerAlignContent();
      fillLeftBottom(metaLeft);
      metadata.addSpacer();
      if (!settings.alertError) addText(metadata, `черга ${group}`, 10, bandMuted);
      metadata.addSpacer();
      const metaRight = metadata.addStack();
      metaRight.size = new Size(sideWidth, 0);
      metaRight.centerAlignContent();
      fillRightBottom(metaRight);
    }
  }
  if (view) body.addSpacer(Math.max(0, 3 - BAND_EXTRA_TOP) + HEADLINE_DROP); // the band got taller by BAND_EXTRA_TOP, so this gap shrinks by the same amount and the body stays in place
  if (!usable) {
    body.addSpacer();
    const message = addText(body, error || "Немає графіка на сьогодні", small ? 16 : 19, ink, true);
    if (small) message.lineLimit = 2;
    body.addSpacer(5);
    const retry = addText(body, "Торкніться, щоб перевірити ще раз", 11, muted);
    if (small) retry.lineLimit = 2;
    body.addSpacer();
    if (!small) addText(body, data ? `Останні дані: ${data.date}` : "Успішного оновлення ще не було", 11, muted);
    if (!small) body.addSpacer(8);
    return host;
  }
  const notices = [];
  if (data.emergency) {
    body.addSpacer();
    const message = addText(body, "Аварійні відключення", small ? 16 : 20, red, true);
    if (small) message.lineLimit = 2;
    body.addSpacer(5);
    const detail = addText(body, "Час заживлення невідомий", small ? 11 : 12, muted);
    if (small) detail.lineLimit = 2;
    body.addSpacer();
  } else {
    // The headline is drawn larger (13.5pt). A fixed row height made iOS shrink the text back, so the row grows naturally;
    // the gap above it is 2pt smaller (see below), so the main time and everything under it stay where they were.
    const title = body.addStack();
    title.addSpacer();
    // The countdown ("~ через 5г 34хв") is bold; the rest of the headline stays regular.
    const headline = clearMessage && view.headline === "До кінця дня" ? "До кінця дня без відключень" : view.headline;
    headline.split(/(~ через (?:\d+г ?)?(?:\d+хв)?|залишилось ~ (?:\d+г ?)?(?:\d+хв)?)/).filter(Boolean).forEach(part =>
      addText(title, part, 13.5, muted, part.startsWith("~ через ") || part.startsWith("залишилось ~ ")));
    title.addSpacer();
    body.addSpacer((clearMessage ? 5 : 3) - HEADLINE_DROP); // gap between the headline and the big time (smaller by the same amount the headline moved down)
    const main = body.addStack();
    main.centerAlignContent();
    const timeSize = showTomorrow ? compact ? 26 : 30 : compact ? 30 : 36;
    // The digits are drawn 2pt larger than before, but the row keeps the height of the old size, so nothing around it moves
    // (the glyphs only use the middle of the line box, the extra size stays inside it).
    const timeFont = TIME_FONT_SIZE; // the same size in every layout (one or two timelines, alert or not)
    main.size = new Size(0, Math.ceil(timeSize * 1.22));
    main.centerAlignContent();
    main.addSpacer();
    const hasRange = /^\d{2}:\d{2}$/.test(view.value) && /^\d{2}:\d{2}$/.test(view.detail);
    // Length of this outage in parentheses after the time range, e.g. "(3,5г)". An equal invisible pad on the left
    // keeps the time range itself centered.
    const lengthText = hasRange && view.minutes > 0 ? `(${formatOutageLength(view.minutes)})` : "";
    const lengthSize = Math.round(timeSize * 0.42);
    const lengthPad = Math.ceil(lengthText.length * lengthSize * 0.55) + timeGap;
    if (lengthText) main.addSpacer(lengthPad);
    // Yellow alert: black digits with a yellow outline (a tight zero-offset shadow, Scriptable text has no real stroke).
    // Other states are unchanged: red alert = red digits, no alert = normal ink.
    const isYellow = settings.alertLevel === "yellow";
    // Dark appearance + yellow alert: plain yellow digits with the usual shadow (no outline). Light appearance keeps the black digits with a yellow outline.
    const yellowOutline = isYellow && !darkNow;
    const timeInk = isYellow ? new Color(darkNow ? ALERT_COLORS.yellow : "000000")
      : ALERT_COLORS[settings.alertLevel] ? Color.dynamic(new Color(ALERT_COLORS[settings.alertLevel]), new Color(ALERT_COLORS[settings.alertLevel])) : ink;
    // Same soft shadow in every state (no alert / red / yellow): only the text color differs (yellow also gets the outline).
    const outline = text => {
      if (yellowOutline) {
        text.shadowColor = new Color(ALERT_COLORS.yellow);
        text.shadowRadius = 2;
        text.shadowOffset = new Point(0, 0);
      } else {
        text.shadowColor = Color.dynamic(new Color("000000", 0.35), new Color("000000", 0.7));
        text.shadowRadius = 3;
        text.shadowOffset = new Point(0, 2);
      }
      return text;
    };
    if (clearMessage) {
      // No outages until the end of the day: instead of the big text, a random "vyshyvanka" ornament made of the same
      // pixel tiles as the timeline (drawn white, tinted: white in the dark theme, dark gray in the light one).
      const pitch = (surfaceWidth - SIDE_PADDING * 2) * ((timelineX(1) - timelineX(0)) / 48) / 600;
      const ornamentImage = embroideryImage(pitch);
      const ornament = main.addImage(ornamentImage);
      ornament.imageSize = new Size(ornamentImage.size.width, ornamentImage.size.height);
      ornament.tintColor = themeColor("3A3F4B", "FFFFFF");
    } else outline(addText(main, view.value, /^\d{2}:\d{2}$/.test(view.value) ? timeFont : 22, timeInk, true, true));
    if (/^\d{2}:\d{2}$/.test(view.detail)) {
      main.addSpacer(timeGap);
      addText(main, "—", 22, muted);
      main.addSpacer(timeGap);
      outline(addText(main, view.detail, timeFont, timeInk, true, true));
    }
    if (lengthText) {
      // The length sits in a column of exactly the same width as the pad on the left, so the time range is centered precisely.
      const lengthColumn = main.addStack();
      lengthColumn.size = new Size(lengthPad, Math.ceil(timeSize * 1.22));
      lengthColumn.centerAlignContent();
      lengthColumn.addSpacer(timeGap);
      addText(lengthColumn, lengthText, lengthSize, muted);
      lengthColumn.addSpacer();
    }
    main.addSpacer();
    const subtitle = view.following || (/^\d{2}:\d{2}$/.test(view.detail) ? "" : view.detail);
    if (subtitle && !showTomorrow) {
      body.addSpacer(3);
      const following = body.addStack();
      following.addSpacer();
      addText(following, subtitle, 12, muted);
      following.addSpacer();
    }
    // Small fixed gap below instead of a flexible one: pushes the time block down toward the divider line.
    body.addSpacer(); // free space goes below the middle block, above the divider
  }
  if (notices.length) addText(body, notices.join(" · "), 10, amber).lineLimit = 2;
  if (!view && !small) addCheckedTime(body, data.checkedAt, muted);
  if (view) {
    // Second "note": the timeline, separated from the first by a hairline.
    addDivider(widget);
    const chartSection = widget.addStack();
    chartSection.layoutVertically();
    chartSection.setPadding(2, SIDE_PADDING, showTomorrow ? 5 : 6, SIDE_PADDING); // bottom padding keeps the hour numbers off the widget edge
    // With tomorrow's chart below, the ruler is drawn once under the second bar, so today's graphic has no ruler.
    const graphic = showTomorrow
      ? timeline(data.cells, MARKER_HEADROOM, {title: "Сьогодні"})
      : timelineGraphic(data.cells, p.time);
    const displayWidth = surfaceWidth - SIDE_PADDING * 2;
    const addChartFrame = image => {
      const frame = chartSection.addStack();
      frame.size = new Size(displayWidth, displayWidth * image.size.height / image.size.width);
      frame.setPadding(0, 0, 0, 0);
      frame.backgroundImage = image;
      return frame;
    };
    // Match both native frames so Scriptable scales the bars the same way.
    // The red marker is drawn into the bar image itself; only the outage labels sit on a separate tinted layer.
    const markerCtx = new DrawContext();
    markerCtx.size = new Size(600, 600 * graphic.size.height / graphic.size.width);
    markerCtx.opaque = false;
    markerCtx.respectScreenScale = true;
    markerCtx.drawImageInRect(graphic, new Rect(0, 0, markerCtx.size.width, markerCtx.size.height));
    // The marker follows the current state: green while the power is on, red while it is off.
    const markerColor = {on: "34D058", off: MARKER.color, possible: "FFB020", unknown: "8E8E93"}[view.state] || MARKER.color;
    markerCtx.drawImageInRect(timelineMarker(graphic, p.time, markerColor), new Rect(0, 0, markerCtx.size.width, markerCtx.size.height));
    let chart;
    if (showTomorrow) {
      // Both bars (and the ruler) are drawn into ONE image with one labels layer, so they are scaled identically.
      const nextGraphic = timeline(nextCells, PLAIN_HEADROOM, {title: "Завтра", ticks: true, ruler: true});
      const h1 = 600 * graphic.size.height / graphic.size.width, h2 = 600 * nextGraphic.size.height / nextGraphic.size.width;
      const combo = new DrawContext();
      combo.size = new Size(600, h1 + h2);
      combo.opaque = false;
      combo.respectScreenScale = true;
      combo.drawImageInRect(markerCtx.getImage(), new Rect(0, 0, 600, h1));
      combo.drawImageInRect(nextGraphic, new Rect(0, h1, 600, h2));
      chart = addChartFrame(combo.getImage());
      const scale = displayWidth / 600;
      const labels = new DrawContext();
      labels.size = new Size(displayWidth, chart.size.height);
      labels.opaque = false;
      labels.respectScreenScale = true;
      drawChartLabels(labels, data.cells, MARKER_HEADROOM, scale, "Сьогодні", 0);
      drawChartLabels(labels, nextCells, PLAIN_HEADROOM, scale, "Завтра", h1 * chart.size.height / (h1 + h2));
      addTintedLayer(chart, labels.getImage(), muted);
    } else {
      chart = addChartFrame(markerCtx.getImage());
      addLabelsLayer(chart, graphic, data.cells, MARKER_HEADROOM, muted, bothClear ? "Сьогодні та завтра без відключень" : "");
    }
    const axisFont = showTomorrow ? 12 : 11; // a bit smaller when there is only one timeline
    const digitLabels = ["00:00", "03:00", "06:00", "09:00", "12:00", "15:00", "18:00", "21:00", "24:00"].map((time, i) => {
      let label = showTomorrow ? time.slice(0, 2) : displayTimes(time).replace(/[:.][0٠۰]{2}(?![0-9٠-٩۰-۹])/u, "");
      if (i === 8 && /^\p{Number}+$/u.test(label)) label = "24";
      return label.match(/\p{Number}+/u)?.[0] || label;
    });
    const digits = chartSection.addStack();
    digits.size = new Size(displayWidth, Math.round(axisFont * 1.25));
    digits.setPadding(0, 0, 0, 0);
    addTintedLayer(digits, axisDigitsLayer(displayWidth, digits.size.height, axisFont, digitLabels), muted);
    // The whole chart block sits this many points higher, closer to the main time: the free space moves to the very bottom.
    widget.addSpacer(CHART_LIFT);
  } else body.addSpacer();
  return host;
}

// ====================================================================================================
// БЛОК 4. ЗАПУСК
// Збирає параметри, бере дані й показує віджет.
// ====================================================================================================

async function buildWidget(settings = {}) {
  // The widget Parameter may hold the queue and the Ukraine Alarm key together, in any order, separated by a space,
  // "|" or ";" - e.g. "4.2 YOUR_KEY". Whatever looks like a queue is the queue, the other token is the key.
  const tokens = String(args.widgetParameter || "").trim().split(/[\s|;]+/).filter(Boolean);
  const queueToken = tokens.find(t => /^\d{1,2}[.,]\d{1,2}$/.test(t));
  const paramKey = tokens.find(t => t !== queueToken) || "";
  const queue = String(queueToken || settings.group || "").trim().replace(",", ".");
  const now = Date.now();
  let data = null, error = "";
  // Both requests start at once, so the widget stays well inside iOS's time limit for a refresh (a widget that runs
  // too long is killed and iOS keeps showing the old picture with a reload button).
  const alertsPromise = fetchAlertLevel(Date.now(), paramKey || ALERTS_API_KEY).catch(e => ({level: null, since: "", retryAt: 0, error: false}));
  if (!/^\d{1,2}\.\d{1,2}$/.test(queue)) error = "Вкажіть чергу в Parameter віджета, напр. 4.2";
  else {
    try {
      data = await getSchedule(queue, now);
      if (!data) error = "Не вдалося отримати дані";
    } catch (e) { console.log(e.message); error = e.userMessage || "Не вдалося прочитати дані"; }
  }
  if (REMINDERS && data && Array.isArray(data.cells) && data.cells.length === 48 && !data.emergency) {
    try { await scheduleReminders(data, queue, now); } catch (e) { console.log(`Reminders: ${e.message}`); }
  }
  const alerts = await alertsPromise;
  const built = makeWidget(data, /^\d{1,2}\.\d{1,2}$/.test(queue) ? queue : "?", Date.now(), error, {...settings, alertLevel: ALERT_PREVIEW || alerts.level, alertSince: alerts.since, alertError: ALERT_PREVIEW ? false : alerts.error});
  // After a 429 (or inside the 1-minute window) ask iOS to refresh right when requests are allowed again.
  // With a key, ask iOS for a refresh at a random moment within the next ALERT_REFRESH_WINDOW (2 minutes),
  // otherwise a new alert would wait for the schedule's own, much later, refresh time.
  const alertKey = paramKey || ALERTS_API_KEY;
  if (alertKey && built.refreshAfterDate) {
    built.refreshAfterDate = new Date(Math.min(built.refreshAfterDate.getTime(), Date.now() + Math.max(30000, Math.random() * ALERT_REFRESH_WINDOW)));
  }
  if (alerts.retryAt && built.refreshAfterDate) {
    built.refreshAfterDate = new Date(Math.min(built.refreshAfterDate.getTime(), Math.max(alerts.retryAt, Date.now() + 60000)));
  }
  return built;
}

let widget;
try {
  widget = await buildWidget(LOCAL_SETTINGS);
} catch (e) {
  // Never leave iOS with a crashed script: show the reason instead and retry in 5 minutes.
  console.log(`Widget crashed: ${e.stack || e.message}`);
  widget = new ListWidget();
  widget.addText("Помилка віджета");
  widget.addText(String(e.message || e)).font = Font.systemFont(10);
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60000);
}
Script.setWidget(widget);
if (config.runsInApp) await widget.presentMedium();
Script.complete();
