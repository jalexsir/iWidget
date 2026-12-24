// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: bolt;
// Світло: віджет графіка відключень для Івано-Франківська (Scriptable).
// Дані: API Прикарпаттяобленерго, на якому працює https://svitlo.oe.if.ua
// Розділи: 1) налаштування, 2) час, 3) розклад, 4) прогноз, 5) тривоги, 6) сповіщення, 7) малювання, 8) віджети, 9) запуск.

// ==================== 1. НАЛАШТУВАННЯ ====================

// Черга, напр. "4.2". Простіше вписати її в поле Parameter віджета: воно має пріоритет.
const GROUP = "";
// Колір шапки та кубиків "світло є", напр. "34C759". Порожньо = жовтий.
const THEME_COLOR = "";

const NOTIFICATIONS = true;  // сповіщати про появу та зміну графіка
const REMINDERS = true;      // нагадувати перед відключенням і ввімкненням
const REMINDER_MINUTES = 15; // за скільки хвилин нагадувати

// Ключ Ukraine Alarm. Можна вписати в Parameter після черги: "4.2 КЛЮЧ". Без ключа тривоги не перевіряються.
const ALERTS_API_KEY = "";
const ALERTS_REGION_ID = "632";
const ALERTS_URL = "https://api.ukrainealarm.com/api/v3/alerts/" + ALERTS_REGION_ID;
const ALERT_PREVIEW = null; // "red" або "yellow" показує тривогу постійно, щоб перевірити вигляд
// Через скільки хвилин просити оновлення (від-до), якщо є ключ. iOS обмежує кількість оновлень на добу,
// тому короткий проміжок діє лише під час тривоги або поки її стан невідомий.
const ALERT_REFRESH_ACTIVE = [2, 5];
const ALERT_REFRESH_CALM = [10, 15];
const ALERT_STALE_MS = 5 * 60000; // скільки довіряти останній відповіді, якщо нової немає

const CITY = "Івано-Франківськ";
const API_URL = "https://be-svitlo.oe.if.ua/schedule-by-queue";
const SITE_URL = "https://svitlo.oe.if.ua/";

const MINUTE = 60000;
const REFRESH_EVERY = 15 * MINUTE;
const RETRY_AFTER = 5 * MINUTE;
const MEMORY_LIFETIME = 24 * 60 * MINUTE;

const ACCENT = /^#?[0-9a-f]{6}$/i.test(THEME_COLOR.trim()) ? THEME_COLOR.trim().replace("#", "") : "";
const TILE = {on: ACCENT || "FFD60A", off: "000000", maybe: "C9A24B", none: "7C828C"};
const SIGNAL = {on: "34D058", off: "FF3B30", maybe: "FFB020", none: "8E8E93"};
const POWER = {
  on: {name: "Є світло", short: "Є", icon: "bolt.fill"},
  off: {name: "Відсутнє", short: "Немає", icon: "bolt.slash.fill"},
  maybe: {name: "Під питанням", short: "Можливо", icon: "bolt.fill"},
  none: {name: "Немає даних", short: "Невідомо", icon: "questionmark.circle"}
};
const DANGER = {
  red: {caption: "Ракетна небезпека!", short: "Ракети!", digits: "FF3B30"},
  yellow: {caption: "Дронова небезпека!", short: "Дрони!", digits: "FFD60A"}
};

// ==================== 2. ЧАС ====================
// Уся логіка працює з моментами часу (мс), а київський годинник потрібен лише для запису й показу.

const kyivClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
});

// "2026-12-24 10:10" -> {day, time}
function inKyiv(ms) {
  const [day, time] = kyivClock.format(new Date(ms)).split(/[ ,]+/);
  return {day, time: time.replace(/^24/, "00")};
}

// Момент, коли київський годинник показує вказану кількість хвилин від початку дня (1440 = північ наступного дня).
function momentOf(day, minutes) {
  const asUtc = Date.parse(`${day}T00:00:00Z`) + minutes * MINUTE;
  const offset = at => {
    const local = inKyiv(at);
    return Date.parse(`${local.day}T${local.time}:00Z`) - Math.floor(at / MINUTE) * MINUTE;
  };
  return asUtc - offset(asUtc - offset(asUtc));
}

function dayAfter(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 1440 * MINUTE).toISOString().slice(0, 10);
}

const startTime = ms => inKyiv(ms).time;
const endTime = ms => startTime(ms).replace("00:00", "24:00");

// 210 -> "3г 30хв"
function inWords(minutes) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  if (!hours) return `${rest}хв`;
  return rest ? `${hours}г ${rest}хв` : `${hours}г`;
}

// 210 -> "3,5г"
function inHours(minutes) {
  return minutes > 0 && minutes < 60 ? `${minutes}хв` : `${String(Math.round(minutes / 6) / 10).replace(".", ",")}г`;
}

// ==================== 3. РОЗКЛАД ====================
// День зберігається як {day, parts: [{state, from, to}]}: відрізки без пропусків від півночі до півночі.
// state: on (світло є), off (відключення), maybe (невідомий статус API), none (графіка немає).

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

function joinParts(parts) {
  return parts.reduce((joined, part) => {
    const previous = joined[joined.length - 1];
    if (previous && previous.state === part.state && previous.to === part.from) previous.to = part.to;
    else joined.push({...part});
    return joined;
  }, []);
}

function makeDay(day, intervals) {
  const outages = intervals.filter(Boolean).map(item => {
    const from = clockMinutes(item.from), to = clockMinutes(item.to);
    return {from, to: to > from ? to : 1440, sure: item.status === 1};
  });
  const edges = [...new Set([0, 1440, ...outages.flatMap(o => [o.from, o.to])])].sort((a, b) => a - b);
  const parts = edges.slice(1).map((to, i) => {
    const covering = outages.filter(o => o.from <= edges[i] && o.to >= to);
    const state = covering.some(o => o.sure) ? "off" : covering.length ? "maybe" : "on";
    return {state, from: momentOf(day, edges[i]), to: momentOf(day, to)};
  });
  return {day, parts: joinParts(parts)};
}

function unknownDay(day) {
  return {day, parts: [{state: "none", from: momentOf(day, 0), to: momentOf(day, 1440)}]};
}

// API повертає лише відключення. Якщо в дні немає самої черги, це "немає даних", а не "світло є".
function readDays(answer, queue) {
  if (!Array.isArray(answer)) throw new Error("Невідомий формат графіка");
  const days = [];
  for (const entry of answer) {
    const date = apiTime(entry && entry.eventDate);
    const intervals = entry && entry.queues && entry.queues[queue];
    if (date && Array.isArray(intervals)) days.push(makeDay(date.date, intervals));
    else console.log(`Графік: пропущено запис без дати або черги ${queue}`);
  }
  return days;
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

const outagesOf = day => day.parts.filter(part => part.state === "off");
const minutesOff = day => outagesOf(day).reduce((sum, part) => sum + (part.to - part.from) / MINUTE, 0);
const listOutages = day => outagesOf(day).map(part => `${startTime(part.from)}–${endTime(part.to)}`).join(", ");

function diskFile(name) {
  const files = FileManager.local();
  const path = files.joinPath(files.documentsDirectory(), name);
  return {
    read() {
      try { return files.fileExists(path) ? JSON.parse(files.readString(path)) : null; }
      catch (e) { console.log(`${name}: ${e.message}`); return null; }
    },
    write(value) {
      try { files.writeString(path, JSON.stringify(value)); }
      catch (e) { console.log(`${name}: ${e.message}`); }
    }
  };
}

// Порівнює нові дні з тими, що вже бачили. seen: {день: {list, minutes}}.
function findNews(seen, days, today, now, oldDays) {
  const news = [];
  let shift = null;
  for (const day of days) {
    const isToday = day.day === today;
    if (!isToday && day.day !== dayAfter(today)) continue;
    const before = seen[day.day], list = listOutages(day), minutes = minutesOff(day);
    const total = minutes ? `${inHours(minutes)} без світла` : "без відключень 🎉";
    const name = isToday ? "Сьогодні" : "Завтра";
    if (!before) news.push({title: `⚡️ З'явився графік на ${name.toLowerCase()}`, body: `${name} ${total}`});
    else if (before.list !== list) {
      const lines = [before.minutes === minutes ? `${name} без світла: ${list}` : `${name} було ${inHours(before.minutes)}, стало ${inHours(minutes)} без світла`];
      if (isToday) {
        lines.unshift(...currentOutageNews(oldDays.find(d => d.day === today), day, now));
        shift = {day: today, at: now, minutes: before.minutes};
      }
      news.push({title: isToday ? "Графік відключень змінено" : "⚡️ Графік на завтра змінено", body: lines.join("\n")});
    }
  }
  return {news, shift};
}

// Рядок для сповіщення, якщо змінився кінець відключення, яке триває зараз.
function currentOutageNews(oldDay, newDay, now) {
  const running = day => day && outagesOf(day).find(part => part.from <= now && now < part.to);
  const old = running(oldDay), fresh = running(newDay);
  if (!old) return [];
  if (!fresh) return ["⚡️ За новим графіком світло вже має бути"];
  if (fresh.to < old.to) return [`⚡️ Світло повернуть раніше, о ${endTime(fresh.to)}`];
  if (fresh.to > old.to) return [`⚡❌ Відключення подовжено на ${inWords((fresh.to - old.to) / MINUTE)} (до ${endTime(fresh.to)})`];
  return [];
}

// Повертає {checkedAt, days, shift} або null, якщо немає ні відповіді, ні свіжої пам'яті.
async function loadSchedule(queue, now) {
  const file = diskFile(`svitlo-if-${queue}.json`);
  const saved = file.read();
  const memory = saved && Array.isArray(saved.days) && saved.seen ? saved : null;
  const today = inKyiv(now).day;
  let days = null;
  for (let attempt = 0; attempt < 2 && !days; attempt++) {
    try { days = readDays(await fetchApi(queue), queue); }
    catch (e) { console.log(`Графік, спроба ${attempt + 1}: ${e.message}`); }
  }
  if (!days) return memory && now - memory.checkedAt < MEMORY_LIFETIME ? memory : null;

  const seen = memory ? memory.seen : {};
  const {news, shift} = findNews(seen, days, today, now, memory ? memory.days : []);
  for (const day of days) seen[day.day] = {list: listOutages(day), minutes: minutesOff(day)};
  for (const day of Object.keys(seen)) if (day < today) delete seen[day];
  const earlier = memory && memory.shift && memory.shift.day === today ? memory.shift : null;
  const schedule = {checkedAt: now, days, seen, shift: shift || earlier};
  file.write(schedule); // спершу зберегти, щоб наступне оновлення не повторило сповіщення
  if (NOTIFICATIONS && memory) for (const item of news) await notify(item.title, item.body);
  return schedule;
}

// ==================== 4. ПРОГНОЗ ====================

// Збирає все, що показують віджети, на момент now.
function forecast(schedule, now) {
  const key = inKyiv(now).day;
  const find = day => schedule.days.find(d => d.day === day);
  const today = find(key) || unknownDay(key);
  const tomorrow = find(dayAfter(key)) || null;
  const line = joinParts([...today.parts, ...(tomorrow ? tomorrow.parts : [])]);
  const position = line.findIndex(part => part.from <= now && now < part.to);
  const current = line[position];
  // Подія на великих цифрах: поточний відрізок без світла або наступний, що перерве світло.
  const event = current.state === "on" ? line[position + 1] || null : current.state === "none" ? null : current;
  const midnight = today.parts[today.parts.length - 1].to;
  const known = today.parts[0].state !== "none";
  return {
    now, today, tomorrow, line, midnight, known, event, state: current.state,
    after: event ? line[line.indexOf(event) + 1] || null : null,
    openEnded: !!event && event === line[line.length - 1], // чи скінчиться подія опівночі, ще невідомо
    minutes: known ? minutesOff(today) : null,
    shift: known && schedule.shift && schedule.shift.day === key ? schedule.shift : null,
    checkedAt: schedule.checkedAt
  };
}

// Заголовок: [звичайний текст, жирний відлік, закінчення].
function headline(view, brief = false) {
  const {event, now, midnight} = view;
  if (!event) return view.known ? [brief ? "Без відключень" : "До кінця дня без відключень", "", ""] : ["Графіка ще немає", "", ""];
  const left = moment => inWords(Math.max(1, Math.ceil((moment - now) / MINUTE)));
  if (event.from <= now) {
    if (brief) return [event.state === "off" ? "Ще " : "Можливо, ще ", `~ ${left(event.to)}`, ""];
    return [event.state === "off" ? "Відключення триває (" : "Світло під питанням (", `залишилось ~ ${left(event.to)}`, ")"];
  }
  const day = event.from >= midnight ? "завтра " : "";
  const what = event.state === "off" ? brief ? "Вимкнуть" : "Наступне відключення" : brief ? "Можливо" : "Можливе відключення";
  return [`${what} ${day}`, `~ через ${left(event.from)}`, ""];
}

function afterwards(view) {
  if (view.openEnded) return "Що після опівночі, ще невідомо";
  if (!view.after) return "";
  const what = {on: "світло", off: "відключення", maybe: "можливе відключення", none: "немає даних"}[view.after.state];
  return `Далі ${what} до ${endTime(view.after.to)}`;
}

// Стани для кубиків: по одному на кожні півгодини київського дня.
function halfHours(day) {
  return Array.from({length: 48}, (_, i) => {
    const middle = momentOf(day.day, i * 30 + 15);
    return (day.parts.find(part => part.from <= middle && middle < part.to) || {state: "none"}).state;
  });
}

// ==================== 5. ТРИВОГИ ====================
// Rules:
// - Only alerts of type "AIR" count. No AIR alert (e.g. "activeAlerts": []) = no alarm.
// - An AIR alert is checked by its level: Yellow -> drone danger, Red -> missile danger; both at once -> missile (red wins).
// - "since" is the createdAt time of the alert level that is shown ("Оголошено 17:43").
// - The last successful answer is stored on disk and trusted for ALERT_STALE_MS (5 minutes) whenever a new one cannot be
//   received (429, the 1-request-per-minute limit, another HTTP code, a network error), so one lost request does not hide an alarm.
//   After that the state is unknown: error is true and the widget says so instead of silently showing "no alarm".
// - A rejected key (401/403) is reported as an error at once.
// - The API allows 1 request per minute; a 429 says how long to wait, and the widget asks iOS to refresh then.
// Returns {level: "red" | "yellow" | null, since: ISO string | "", retryAt: ms | 0, error: boolean, denied: boolean, reason: why the state is unknown}.
async function fetchAlertLevel(now = Date.now(), apiKey = ALERTS_API_KEY) {
  if (!apiKey) return {level: null, since: "", retryAt: 0, error: false, denied: false};
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), `ukrainealarm-${ALERTS_REGION_ID}.json`);
  let state = {level: null, since: "", okAt: 0, nextAllowedAt: 0, lastRequestAt: 0, denied: false, reason: ""};
  const load = () => { try { if (fm.fileExists(path)) state = {...state, ...JSON.parse(fm.readString(path))}; } catch (e) {} };
  const save = () => { try { fm.writeString(path, JSON.stringify(state)); } catch (e) {} };
  load();
  // Last known state while it is fresh enough; otherwise "unknown".
  const last = (retryAt = 0) => {
    const fresh = state.okAt && now - state.okAt <= ALERT_STALE_MS;
    const level = fresh ? state.level : null;
    return {level, since: level ? state.since || "" : "", retryAt, error: !fresh || !!state.denied, denied: !!state.denied, reason: state.reason || "невідомо"};
  };
  // A failed request: another widget may have received a good answer meanwhile, so its saved state is read first.
  const failed = (changes = {}) => {
    load();
    state = {...state, lastRequestAt: now, ...changes};
    save();
    return last(Math.max(state.nextAllowedAt || 0, now + 60000));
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
      const nextAllowedAt = now + ((Number.isFinite(seconds) ? seconds : 60) + 2) * 1000;
      console.log(`Alerts: 429, next request after ${new Date(nextAllowedAt).toISOString()}`);
      return failed({nextAllowedAt, reason: "ліміт запитів"});
    }
    console.log(`Alerts: region ${ALERTS_REGION_ID}, HTTP ${code}, ${String(text).replace(/\s+/g, " ").slice(0, 400)}`);
    if (code !== 200) {
      const denied = code === 401 || code === 403;
      return failed({denied, reason: denied ? "ключ відхилено" : `помилка ${code}`});
    }
    const json = JSON.parse(text);
    if (!json || typeof json !== "object") return failed({reason: "дивна відповідь"});
    // Collect every AIR alert with its levels: [{level, createdAt}].
    const found = [];
    (Array.isArray(json) ? json : [json]).forEach(region => (region && region.activeAlerts || []).forEach(alert => {
      if (!alert || !/^air$/i.test(String(alert.type || ""))) return;
      const levels = Array.isArray(alert.activeAlertLevels) ? alert.activeAlertLevels : [];
      const known = levels.map(l => ({level: String(l && l.alertLevel || "").trim().toLowerCase(), createdAt: (l && l.createdAt) || alert.lastUpdate || ""}))
        .filter(l => l.level === "red" || l.level === "yellow");
      // An AIR alert without a level, or with a level this widget does not know, is treated as red.
      found.push(...(known.length ? known : [{level: "red", createdAt: alert.lastUpdate || ""}]));
    }));
    console.log(`Alerts: ${JSON.stringify(found)}`);
    const level = found.some(f => f.level === "red") ? "red" : found.some(f => f.level === "yellow") ? "yellow" : null;
    // The time of the shown level (the earliest one if several alerts carry the same level).
    const times = found.filter(f => f.level === level && Number.isFinite(Date.parse(f.createdAt))).map(f => Date.parse(f.createdAt));
    state.level = level;
    state.since = level && times.length ? new Date(Math.min(...times)).toISOString() : "";
    state.okAt = now;
    state.nextAllowedAt = 0;
    state.denied = false;
    state.reason = "";
    save();
    return last();
  } catch (e) { console.log(`Alerts: ${e.message}`); return failed({reason: "немає зв'язку"}); }
}

// ==================== 6. СПОВІЩЕННЯ ====================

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

// Нагадування ставляться наперед, iOS доставить їх і без роботи віджета. Кожне оновлення прибирає застарілі.
async function planReminders(view, queue) {
  const prefix = `svitlo-if-reminder-${queue}-`;
  const plan = new Map();
  const add = (moment, title, body) => {
    const fire = moment - REMINDER_MINUTES * MINUTE;
    if (fire > view.now + MINUTE / 2) plan.set(prefix + moment, {fire, title, body});
  };
  view.line.forEach((part, i) => {
    if (part.state !== "off") return;
    const next = view.line[i + 1];
    add(part.from, `⚡❌ Відключення за ${REMINDER_MINUTES} хв`, `Світло зникне о ${startTime(part.from)}`);
    if (next && next.state === "on") add(part.to, "⚡️ Світло повертається", `Світло увімкнуть через ${REMINDER_MINUTES} хвилин, о ${startTime(part.to)}`);
  });
  const waiting = (await Notification.allPending()).map(n => n.identifier);
  const outdated = waiting.filter(id => id && id.startsWith(prefix) && !plan.has(id));
  if (outdated.length) await Notification.removePending(outdated);
  for (const [id, item] of plan) {
    const reminder = new Notification();
    Object.assign(reminder, {identifier: id, title: item.title, body: item.body, sound: "default", openURL: SITE_URL});
    reminder.setTriggerDate(new Date(item.fire));
    await reminder.schedule();
  }
}

// ==================== 7. МАЛЮВАННЯ ====================

const adaptive = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const INK = adaptive("181B23", "F6F7FB");
const SOFT = adaptive("525E70", "B5BDCD");
const RULER = new Color("8A91A0");
const ON_BAND = new Color("2B2100");
const ON_BAND_SOFT = ACCENT ? SOFT : new Color("5E4A00");
const WHITE = new Color("FFFFFF");

// Mixes a hex color toward another (amount 0..1), used to build the header gradient from one color.
function mixHex(from, to, amount) {
  const ch = (hex, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return [0, 1, 2].map(i => Math.round(ch(from, i) + (ch(to, i) - ch(from, i)) * amount).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function canvas(width, height, paint) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  // Зображення, на якому нічого не намальовано, iOS повертає як null. Майже невидима крапка цьому запобігає.
  ctx.setFillColor(new Color("FFFFFF", 0.01));
  ctx.fillRect(new Rect(0, 0, 1, 1));
  paint(ctx);
  return ctx.getImage();
}

function fillRound(ctx, x, y, width, height, radius, color) {
  const shape = new Path();
  shape.addRoundedRect(new Rect(x, y, width, height), radius, radius);
  ctx.addPath(shape);
  ctx.setFillColor(color);
  ctx.fillPath();
}

function write(stack, text, size, color, {weight = "regular", squeeze = 0.8} = {}) {
  const item = stack.addText(text);
  item.font = {regular: Font.systemFont, semibold: Font.semiboldSystemFont, bold: Font.boldSystemFont}[weight].call(Font, size);
  item.textColor = color;
  item.lineLimit = 1;
  item.minimumScaleFactor = squeeze;
  return item;
}

// Рядок, вміст якого притиснуто до краю (left, right), відцентровано (center) або сам займає всю ширину (full).
function row(stack, align, fill) {
  const line = stack.addStack();
  line.centerAlignContent();
  if (align === "right" || align === "center") line.addSpacer();
  fill(line);
  if (align === "left" || align === "center") line.addSpacer();
  return line;
}

function drawSymbol(stack, name, width, height, color) {
  const symbol = SFSymbol.named(name);
  if (!symbol) return;
  const icon = stack.addImage(symbol.image);
  icon.imageSize = new Size(width, height);
  icon.tintColor = color;
}

function writeChecked(stack, moment, color) {
  drawSymbol(stack, "arrow.clockwise", 9, 9, color);
  stack.addSpacer(3);
  write(stack, startTime(moment), 9, color);
}

// Скляний кубик: основа, відблиск угорі, світлий обідок.
function paintTile(ctx, x, y, side, state) {
  const radius = side * 0.22;
  fillRound(ctx, x, y, side, side, radius, new Color("FFFFFF", 0.4));
  fillRound(ctx, x + 0.3, y + 0.3, side - 0.6, side - 0.6, radius, new Color(TILE[state]));
  fillRound(ctx, x + side * 0.12, y + side * 0.1, side * 0.76, side * 0.38, radius * 0.7, new Color("FFFFFF", 0.3));
}

// Кольорове зображення і поверх нього білий шар підписів, який iOS фарбує під тему.
function addPicture(stack, size, picture, captions) {
  const frame = stack.addStack();
  frame.size = size;
  frame.backgroundImage = picture;
  const layer = frame.addImage(captions);
  layer.imageSize = size;
  layer.resizable = true;
  layer.applyFillingContentMode();
  layer.tintColor = SOFT;
}

// Шкала на один або два дні: підписи тривалості, кубики, лінія поточного часу, риски й години.
function addDayChart(stack, days, view, width) {
  const edge = 5, lane = 11, step = (width - edge * 2) / 48, side = step - 0.6;
  const rowHeight = lane + step + 1, rulerTop = rowHeight * days.length, fontSize = width < 275 ? 10 : days.length > 1 ? 12 : 11;
  const size = new Size(width, Math.ceil(rulerTop + 5 + fontSize * 1.25));
  const xAt = minutes => edge + minutes / 30 * step;
  const minuteOf = moment => { const [h, m] = startTime(moment).split(":"); return h * 60 + Number(m); };

  const picture = canvas(size.width, size.height, ctx => {
    ctx.setFillColor(RULER);
    for (let hour = 0; hour <= 24; hour++) {
      const main = hour % 3 === 0;
      ctx.fillRect(new Rect(xAt(hour * 60) - (main ? 0.5 : 0.4), rulerTop + (main ? 0 : 1), main ? 1 : 0.8, main ? 3.5 : 2));
    }
    days.forEach(({day}, index) => {
      const top = index * rowHeight + lane;
      halfHours(day).forEach((state, i) => paintTile(ctx, xAt(i * 30) + 0.3, top, side, state));
      if (day === view.today && view.known) fillRound(ctx, xAt(minuteOf(view.now)) - 1.3, top, 2.6, side, 0.8, new Color(SIGNAL[view.state]));
    });
  });
  const captions = canvas(size.width, size.height, ctx => {
    ctx.setTextColor(WHITE);
    ctx.setFont(Font.systemFont(9));
    days.forEach(({day, title}, index) => {
      const top = index * rowHeight;
      let free = width;
      ctx.setTextAlignedCenter();
      for (const outage of outagesOf(day)) {
        const text = inHours((outage.to - outage.from) / MINUTE);
        const from = minuteOf(outage.from), middle = xAt((from + (minuteOf(outage.to) || 1440)) / 2);
        ctx.drawTextInRect(text, new Rect(middle - 20, top, 40, lane));
        free = Math.min(free, middle - text.length * 3);
      }
      // Назва дня ліворуч, якщо не налізе на підпис першого відключення.
      if (title && free > title.length * 5.2) {
        ctx.setTextAlignedLeft();
        ctx.drawTextInRect(title, new Rect(0, top, width, lane));
      }
    });
    ctx.setTextAlignedCenter();
    ctx.setFont(Font.systemFont(fontSize));
    for (let hour = 0; hour <= 24; hour += 3) {
      const middle = Math.min(Math.max(xAt(hour * 60), 8), width - 8);
      ctx.drawTextInRect(String(hour).padStart(2, "0"), new Rect(middle - 15, rulerTop + 3.5, 30, fontSize * 1.3));
    }
  });
  row(stack, "center", line => addPicture(line, size, picture, captions));
}

// Доба сіткою для малого віджета: чотири ряди по шість годин, ліворуч година початку ряду.
function addDayGrid(stack, view, width) {
  const gutter = 17, step = (width - gutter) / 12, height = Math.min(step, 10.5) + 1.5;
  const size = new Size(width, height * 4);
  const states = halfHours(view.today);
  const [hours, minutes] = startTime(view.now).split(":").map(Number);
  const current = hours * 2 + (minutes >= 30 ? 1 : 0);
  const place = i => ({x: gutter + i % 12 * step + (i % 12 >= 6 ? 1 : -1), y: Math.floor(i / 12) * height + 0.75});
  const picture = canvas(size.width, size.height, ctx => states.forEach((state, i) => {
    const {x, y} = place(i), w = step - 1.6, h = height - 1.8;
    if (i === current) fillRound(ctx, x - 0.8, y - 0.8, w + 1.6, h + 1.6, 3, new Color(SIGNAL[view.state]));
    const inset = i === current ? 1 : 0;
    fillRound(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, 2, new Color(TILE[state]));
  }));
  const captions = canvas(size.width, size.height, ctx => {
    ctx.setTextColor(WHITE);
    ctx.setFont(Font.systemFont(8.5));
    [0, 6, 12, 18].forEach((hour, i) => ctx.drawTextInRect(String(hour).padStart(2, "0"), new Rect(0, i * height + 0.5, gutter, height)));
  });
  row(stack, "center", line => addPicture(line, size, picture, captions));
}

// Екран блокування: найближчі 12 годин стовпчиками. Високий = світло є, низький = немає, середній = невідомо.
function barsImage(view, width, height) {
  return canvas(width, height, ctx => {
    const step = width / 24;
    for (let i = 0; i < 24; i++) {
      const moment = view.now + i * 30 * MINUTE;
      const part = view.line.find(p => p.from <= moment && moment < p.to);
      const [share, alpha] = {on: [1, 1], maybe: [0.6, 0.6], off: [0.25, 0.8]}[part && part.state] || [0.45, 0.25];
      const tall = height * share;
      fillRound(ctx, i * step + 0.8, height - tall, step - 1.6, tall, 1.2, new Color("FFFFFF", alpha));
    }
  });
}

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

// ==================== 8. ВІДЖЕТИ ====================

// Ширина віджета iOS не повідомляється. Лінійна оцінка за шириною екрана, трохи менша за справжню, щоб шкала не обрізалась.
function estimateSize() {
  const {width, height} = Device.screenSize();
  const screen = Math.min(width, height);
  if (screen > 600) return {medium: 300, small: 140}; // iPad
  return {medium: Math.floor(screen * 0.7 + 62), small: Math.floor(screen * 0.345 + 20)};
}

function createWidget(view, now) {
  const widget = new ListWidget();
  widget.url = `scriptable:///run?scriptName=${encodeURIComponent(Script.name())}`;
  widget.refreshAfterDate = new Date(view ? (Math.floor(now / REFRESH_EVERY) + 1) * REFRESH_EVERY : now + RETRY_AFTER);
  return widget;
}

function paintBackground(widget, band) {
  const vertical = (target, colors) => {
    const gradient = new LinearGradient();
    gradient.colors = colors;
    gradient.locations = [0, 1];
    gradient.startPoint = new Point(0.5, 0);
    gradient.endPoint = new Point(0.5, 1);
    target.backgroundGradient = gradient;
  };
  vertical(widget, [adaptive("FFFFFF", "323234"), adaptive("FFFFFF", "28282A")]);
  vertical(band, ACCENT ? [new Color(mixHex(ACCENT, "FFFFFF", 0.2)), new Color(mixHex(ACCENT, "000000", 0.1))] : [new Color("FADE4C"), new Color("F0BC44")]);
}

function dangerBadge(level) {
  if (level === "red") return rocketImage("CC2B2B");
  return Device.isUsingDarkAppearance() ? droneImage("FFD60A", "0A0A0A") : droneImage("0A0A0A");
}

// Великі цифри: червоні під ракетною тривогою, жовті (на світлому тлі чорні з жовтим сяйвом) під дроновою.
function writeBig(stack, text, size, danger) {
  const dark = Device.isUsingDarkAppearance(), glow = danger === "yellow" && !dark;
  const color = !danger ? INK : glow ? new Color("000000") : new Color(DANGER[danger].digits);
  const item = write(stack, text, size, color, {weight: "bold", squeeze: 0.6});
  item.shadowColor = glow ? new Color(DANGER.yellow.digits) : Color.dynamic(new Color("000000", 0.35), new Color("000000", 0.7));
  item.shadowRadius = glow ? 2 : 3;
  item.shadowOffset = new Point(0, glow ? 0 : 2);
}

// Шапка: три колонки по два рядки.
// Ширина напису стану з блискавкою: за нею діод стає рівно під блискавку.
const BADGE_WIDTH = {on: 59.2, off: 62.8, maybe: 88, none: 82.5};

function addBand(band, {view, queue, danger, dangerSince, alertError}, width) {
  const table = band.addStack();
  const column = (columnWidth, align, first, second, secondAlign = align) => {
    const cell = table.addStack();
    cell.size = new Size(columnWidth, 32);
    cell.layoutVertically();
    row(cell, align, first).size = new Size(columnWidth, 18);
    row(cell, secondAlign, second).size = new Size(columnWidth, 14);
  };
  const side = Math.floor(width * 0.3), nothing = () => {};
  const soft = (stack, text) => write(stack, text, 10, ON_BAND_SOFT, {squeeze: 0.6});

  column(side, "left", line => {
    if (danger) {
      const since = Date.parse(dangerSince || "");
      return write(line, `Оголошено в ${Number.isFinite(since) ? startTime(since) : "--:--"}`, 11, ON_BAND, {weight: "semibold", squeeze: 0.7});
    }
    if (!view || view.minutes === null) return;
    const old = view.shift && view.shift.minutes !== view.minutes ? inHours(view.shift.minutes) : "";
    const total = view.minutes ? `Всього:${inHours(view.minutes)}` : "Без відкл.", length = total.length + old.length;
    const size = length >= 17 ? 9 : length >= 12 ? 10 : 11; // колонка вузька, довгий рядок пишеться дрібніше
    write(line, total, size, ON_BAND, {weight: "semibold", squeeze: 0.75});
    if (!old) return;
    line.addSpacer(3);
    write(line, [...old].map(c => c + "\u0336").join(""), size, ON_BAND_SOFT, {squeeze: 0.7});
  }, line => {
    if (!view) return;
    if (view.tomorrow) soft(line, `Завтра:${inHours(minutesOff(view.tomorrow))}`);
    else if (view.shift) soft(line, `Змінено ${startTime(view.shift.at)}`);
    else if (view.known) soft(line, "Без змін");
  });

  if (danger) {
    const cell = table.addStack();
    cell.size = new Size(width - side * 2, 32);
    cell.layoutVertically();
    row(cell, "center", line => { line.addImage(dangerBadge(danger)).imageSize = new Size(19, 19); });
    row(cell, "center", line => write(line, DANGER[danger].caption, 9, ON_BAND, {weight: "semibold"}));
  } else {
    column(width - side * 2, "center",
      line => write(line, CITY, 14, ON_BAND, {weight: "semibold", squeeze: 0.7}),
      line => soft(line, alertError ? `${queue} · тривоги: ${alertError}` : `черга ${queue}`));
  }

  column(side, "right", view ? line => {
    drawSymbol(line, POWER[view.state].icon, 9.5, 11, new Color("000000"));
    line.addSpacer(3);
    write(line, POWER[view.state].name, 11, new Color("000000"), {weight: "semibold", squeeze: 0.7});
  } : nothing, view ? line => {
    const led = 12, time = 44;
    const indent = Math.min(Math.max(0, side - BADGE_WIDTH[view.state]), side - time - led - 2);
    if (indent > 0) line.addSpacer(indent);
    line.addImage(ledImage(view.state, led)).imageSize = new Size(led, led);
    line.addSpacer();
    writeChecked(line, view.checkedAt, ON_BAND_SOFT);
  } : nothing, "full");
}

function addProblem(stack, text, small) {
  stack.addSpacer();
  write(stack, text, small ? 14 : 18, INK, {weight: "semibold", squeeze: 0.6}).lineLimit = 2;
  stack.addSpacer(5);
  write(stack, "Торкніться, щоб спробувати ще раз", 11, SOFT).lineLimit = 2;
  stack.addSpacer();
}

function mediumWidget(info, now) {
  const {view, danger} = info, padding = 12, width = estimateSize().medium - padding * 2;
  const tight = width < 275, bigSize = tight ? 24 : 29; // найвужчі екрани (320 пт)
  const widget = createWidget(view, now);
  widget.setPadding(0, 0, 0, 0);
  const page = widget.addStack();
  page.layoutVertically();
  const clear = !!view && view.known && !!view.tomorrow && [view.today, view.tomorrow].every(d => d.parts.every(p => p.state === "on"));
  const twoDays = !!view && !!view.tomorrow && !clear;
  const band = page.addStack();
  band.setPadding(tight ? 4 : twoDays ? 9 : 6, 0, tight ? 1 : twoDays ? 4 : 2, 0);
  paintBackground(widget, band);
  row(band, "center", line => addBand(line, info, width));
  const body = page.addStack();
  body.layoutVertically();
  body.setPadding(2, padding, 0, padding);
  if (!view) {
    addProblem(body, info.problem, false);
    return widget;
  }

  const [text, countdown, ending] = headline(view);
  row(body, "center", line => {
    write(line, text, 13.5, SOFT);
    if (countdown) write(line, countdown, 13.5, SOFT, {weight: "semibold"});
    if (ending) write(line, ending, 13.5, SOFT);
  });
  body.addSpacer(twoDays ? 0 : 3);
  const bigRow = row(body, "center", line => {
    if (!view.event) {
      const ornament = embroideryImage((width - 10) / 48);
      const picture = line.addImage(ornament);
      picture.imageSize = ornament.size;
      picture.tintColor = adaptive("3A3F4B", "FFFFFF");
      return;
    }
    const {from, to} = view.event, length = `(${inHours((to - from) / MINUTE)})`;
    const narrow = width < 326, gap = narrow ? 4 : 8, lengthSize = (twoDays ? 13 : 15) - (narrow ? 2 : 0);
    const side = new Size(Math.ceil(length.length * lengthSize * 0.55) + gap, 0);
    line.addStack().size = side; // така сама порожня колонка ліворуч тримає час рівно по центру
    writeBig(line, startTime(from), bigSize, danger);
    line.addSpacer(gap);
    write(line, "—", 22, SOFT);
    line.addSpacer(gap);
    writeBig(line, endTime(to), bigSize, danger);
    row(line, "left", cell => { cell.addSpacer(gap); write(cell, length, lengthSize, SOFT); }).size = side;
  });
  if (view.event) bigRow.size = new Size(0, bigSize + (twoDays ? 2 : 7)); // цифри займають лише середину рядка, зайве місце навколо не потрібне
  if (!twoDays && view.event && afterwards(view)) row(body, "center", line => write(line, afterwards(view), 12, SOFT));
  body.addSpacer();

  row(page, "center", line => {
    const rule = line.addStack();
    rule.size = new Size(width, 0.7);
    rule.backgroundColor = adaptive("D1D1D6", "454547");
    rule.addSpacer();
  });
  page.addSpacer(2);
  const days = twoDays ? [{day: view.today, title: "Сьогодні"}, {day: view.tomorrow, title: "Завтра"}]
    : [{day: view.today, title: clear ? "Сьогодні та завтра без відключень" : ""}];
  addDayChart(page, days, view, width);
  page.addSpacer(3);
  return widget;
}

function smallWidget({view, queue, danger, alertError, problem}, now) {
  const width = estimateSize().small, widget = createWidget(view, now);
  widget.setPadding(0, 0, 0, 0);
  const page = widget.addStack();
  page.layoutVertically();
  const band = page.addStack();
  band.centerAlignContent();
  band.setPadding(9, 13, 5, 13);
  paintBackground(widget, band);
  if (danger) {
    band.addImage(dangerBadge(danger)).imageSize = new Size(16, 16);
    band.addSpacer(4);
    write(band, DANGER[danger].caption, 11, ON_BAND, {weight: "semibold", squeeze: 0.6});
    band.addSpacer();
  } else {
    const state = view ? view.state : "none";
    drawSymbol(band, POWER[state].icon, 11, 13, ON_BAND);
    band.addSpacer(4);
    write(band, POWER[state].short, 12, ON_BAND, {weight: "semibold", squeeze: 0.6});
    band.addSpacer();
    write(band, alertError ? "тривоги: ?" : `черга ${queue}`, 10, ON_BAND_SOFT);
  }
  const body = page.addStack();
  body.layoutVertically();
  body.setPadding(5, 10, 8, 10);
  if (!view) {
    addProblem(body, problem, true);
    return widget;
  }
  body.addSpacer();
  row(body, "center", line => write(line, headline(view, true).join(""), 12, SOFT, {squeeze: 0.6}));
  if (view.event) row(body, "center", line => writeBig(line, `${startTime(view.event.from)}–${endTime(view.event.to)}`, 21, danger));
  body.addSpacer();
  addDayGrid(body, view, width - 24);
  body.addSpacer(3);
  row(body, "center", line => writeChecked(line, view.checkedAt, SOFT));
  return widget;
}

// Коротко для екрана блокування: "Світло до 17:00".
function shortForecast(view) {
  const {event, now, midnight} = view;
  if (!view.known) return "Графіка ще немає";
  if (!event) return "Без відключень";
  if (event.from > now) return `Світло до ${startTime(event.from)}${event.from >= midnight ? " завтра" : ""}`;
  return `${event.state === "off" ? "Немає" : "Можливо"} до ${endTime(event.to)}`;
}

function lockWidget(family, {view, queue, danger, alertError}, now) {
  const widget = createWidget(view, now);
  const shortProblem = queue === "?" ? "Вкажіть чергу" : "Немає графіка";
  const warning = danger ? DANGER[danger].short : alertError ? "Тривоги: ?" : "";
  if (family === "accessoryInline") {
    write(widget, [warning, queue, view ? shortForecast(view) : shortProblem].filter(Boolean).join(" · "), 12, WHITE);
    return widget;
  }
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const event = view && view.event, centered = (text, size, weight) => row(widget, "center", line => write(line, text, size, WHITE, {weight, squeeze: 0.6}));
    row(widget, "center", line => drawSymbol(line, POWER[view ? view.state : "none"].icon, 12, 14, WHITE));
    centered(event ? event.from > now ? startTime(event.from) : endTime(event.to) : view && view.known ? "весь день" : "—", 14, "semibold");
    centered(warning || queue, 9, warning ? "semibold" : "regular");
    return widget;
  }
  row(widget, "left", line => {
    drawSymbol(line, POWER[view ? view.state : "none"].icon, 13, 15, WHITE);
    line.addSpacer(4);
    write(line, view ? shortForecast(view) : shortProblem, 15, WHITE, {weight: "semibold", squeeze: 0.6});
  });
  const event = view && view.event;
  const details = !view ? "Торкніться, щоб оновити" : event && event.from > now ? `Вимкнуть на ${inHours((event.to - event.from) / MINUTE)}, до ${endTime(event.to)}` : event ? `Ще ${headline(view)[1]}` : `Черга ${queue}`;
  row(widget, "left", line => write(line, danger ? DANGER[danger].caption : alertError ? `Тривоги: ${alertError}` : details, 12, WHITE, {weight: danger ? "semibold" : "regular", squeeze: 0.6}));
  if (view && view.known) {
    widget.addSpacer(4);
    row(widget, "left", line => {
      const bars = line.addImage(barsImage(view, 132, 16));
      bars.imageSize = new Size(132, 16);
      line.addSpacer(3);
      write(line, "12г", 9, WHITE);
    });
  }
  return widget;
}

// ==================== 9. ЗАПУСК ====================

// Parameter: черга і, за бажання, ключ тривог у будь-якому порядку, напр. "4.2 КЛЮЧ".
function readParameter(text) {
  const words = String(text || "").split(/[\s|;]+/).filter(Boolean);
  const isQueue = word => /^\d{1,2}[.,]\d{1,2}$/.test(word);
  const queue = words.find(isQueue) || (isQueue(GROUP.trim()) ? GROUP.trim() : "");
  return {queue: queue.replace(",", "."), key: words.find(word => !isQueue(word)) || ALERTS_API_KEY};
}

async function run() {
  const {queue, key} = readParameter(args.widgetParameter);
  // Обидва запити йдуть одночасно, бо iOS зупиняє віджет, який працює надто довго.
  const [schedule, alert] = await Promise.all([
    queue ? loadSchedule(queue, Date.now()) : null,
    fetchAlertLevel(Date.now(), key)
  ]);
  const now = Date.now();
  const view = schedule ? forecast(schedule, now) : null;
  if (REMINDERS && view) {
    try { await planReminders(view, queue); } catch (e) { console.log(`Нагадування: ${e.message}`); }
  }
  const info = {
    view, queue: queue || "?", danger: ALERT_PREVIEW || alert.level, dangerSince: alert.since, alertError: !ALERT_PREVIEW && alert.error ? alert.reason : "",
    problem: queue ? "Не вдалося отримати графік" : "Вкажіть чергу в Parameter, напр. 4.2"
  };
  const family = config.widgetFamily || "medium";
  const widget = family.startsWith("accessory") ? lockWidget(family, info, now) : family === "small" ? smallWidget(info, now) : mediumWidget(info, now);
  if (key) {
    const [from, to] = alert.level || (alert.error && !alert.denied) ? ALERT_REFRESH_ACTIVE : ALERT_REFRESH_CALM;
    const wanted = Math.max(now + (from + Math.random() * (to - from)) * MINUTE, alert.retryAt);
    widget.refreshAfterDate = new Date(Math.min(widget.refreshAfterDate.getTime(), wanted));
  }
  return widget;
}

let widget;
try { widget = await run(); }
catch (e) {
  // Замість зламаного віджета показати причину і спробувати ще раз.
  console.log(e.stack || e.message);
  widget = new ListWidget();
  widget.addText("Помилка віджета");
  widget.addText(String(e.message || e)).font = Font.systemFont(10);
  widget.refreshAfterDate = new Date(Date.now() + RETRY_AFTER);
}
Script.setWidget(widget);
if (config.runsInApp) await widget.presentMedium();
Script.complete();
