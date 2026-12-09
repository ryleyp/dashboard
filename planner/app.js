/* Timeblock: Todoist + Google Calendar week planner. Runs entirely in the browser.
   Todoist: REST/Sync API v1 with a personal API token (kept in localStorage).
   Google:  Calendar API v3 with a short-lived access token from Google Identity Services. */
(() => {
"use strict";

// ---------- storage ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const K = {
  todoist: "tb.todoistToken", gclient: "tb.googleClientId", gtoken: "tb.googleToken",
  hidden: "tb.hiddenCalendars", mirror: "tb.mirror", hours: "tb.hours", dur: "tb.durations",
  top3: (d) => "tb.top3." + d, skip: "tb.setupSkipped",
  mirrorAll: "tb.mirrorAll", mirrored: "tb.mirroredIds", dumpProj: "tb.dumpProject", dumpWhen: "tb.dumpWhen",
};
// Embedded in a Notion page (or any iframe), or opened with ?embed: tighten spacing.
const EMBED = (() => { try { return window.top !== window.self || new URLSearchParams(location.search).has("embed"); } catch { return true; } })();
if (EMBED) document.documentElement.classList.add("embed");
// iPad layout: the whole week plus the month on one screen, sized for touch. It turns itself on the first time the
// planner is opened on an iPad, and Settings → Layout switches it on or off for this device.
const looksLikeIpad = () => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let IPAD = !EMBED && (LS.get("tb.layout", null) ?? (looksLikeIpad() ? "ipad" : "auto")) === "ipad";
document.documentElement.classList.toggle("ipad", IPAD);
const CFG = window.TIMEBLOCK_CONFIG || {};
// The old dashboard on this site kept the Todoist token and Google client ID in "atlas.keys".
// Keep reading them so a device that set them up there needs nothing entered again.
const ATLAS = LS.get("atlas.keys", {}) || {};
// calendar.app.created lets the planner make its own "dashboard" calendar (and nothing else new).
const GOOGLE_SCOPES = "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.app.created";
const TD = "https://api.todoist.com/api/v1/";
const GC = "https://www.googleapis.com/calendar/v3/";

const PROJECT_COLORS = {
  berry_red: "#b8255f", red: "#db4035", orange: "#ff9933", yellow: "#d6a400", olive_green: "#afb83b",
  lime_green: "#7ecc49", green: "#299438", mint_green: "#3fa58a", teal: "#158fad", sky_blue: "#14aaf5",
  light_blue: "#6988a4", blue: "#4073ff", grape: "#884dff", violet: "#af38eb", lavender: "#9e7bc0",
  magenta: "#e05194", salmon: "#ff8d85", charcoal: "#808080", grey: "#9a9a9a", taupe: "#a39382",
};
const PRIO = { 4: "#d1453b", 3: "#eb8909", 2: "#246fe0", 1: "" };

// ---------- state ----------
const S = {
  todoistToken: LS.get(K.todoist, "") || ATLAS.tdtoken || "",
  gClientId: CFG.googleClientId || LS.get(K.gclient, "") || ATLAS.gclient || "",
  gToken: LS.get(K.gtoken, null),
  gtc: null,
  hidden: LS.get(K.hidden, null),
  mirror: LS.get(K.mirror, true),
  hours: LS.get(K.hours, { start: 7, end: 21 }),
  durs: LS.get(K.dur, {}),
  weekOffset: 0, px: 52,
  selDay: null,
  mirrorAll: LS.get(K.mirrorAll, false),
  logDone: LS.get("tb.logDone", true),
  // Open to-dos never go in the all-day lane. The day header shows a count ("count"), the first three sit in their
  // own strip under the all-day events ("first3"), or neither ("hidden"). Their day still shows them on click.
  tasksInCal: LS.get("tb.tasksInCal", "count"), alldayOpen: false,
  dashCal: LS.get("tb.dashCal", null), dashErr: false, completedOk: false,
  logSince: LS.get("tb.logSince", null),
  mirrored: new Set(LS.get(K.mirrored, [])),
  tasks: [], projects: {}, cals: [], events: [], completed: [],
  monthCursor: null, mEvents: [], mKey: "",
  done: new Set(), pending: {},
  err: { todoist: null, google: null },
  loading: { todoist: false, google: false },
  loaded: { todoist: null, google: null },
  scrolled: false,
};

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
// Icons come from the lucide sprite at the top of index.html, one size and stroke everywhere.
const SVGNS = "http://www.w3.org/2000/svg";
function icon(name, cls) {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("class", "i" + (cls ? " " + cls : "")); s.setAttribute("aria-hidden", "true");
  // Sized and stroked here too, so an icon never balloons if the stylesheet is missing or out of date.
  for (const [k, v] of [["width", 16], ["height", 16], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", 1.5], ["stroke-linecap", "round"], ["stroke-linejoin", "round"]]) s.setAttribute(k, v);
  const u = document.createElementNS(SVGNS, "use"); u.setAttribute("href", "#i-" + name); s.append(u);
  return s;
}
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtLocal = (d) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => { const x = startOfDay(d); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); };
const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtHour = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? " " + (m % 60) + "m" : ""}` : `${m}m`);
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const weekStart = () => addDays(mondayOf(new Date()), S.weekOffset * 7);
// The month shown in the mini month and Month view. It follows the visible week (by its Thursday) until you page it yourself.
const monthStart = () => { const d = S.monthCursor || addDays(weekStart(), 3); return new Date(d.getFullYear(), d.getMonth(), 1); };
const todayKey = () => dayKey(new Date());

function toast(msg, ms = 3200) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

// ---------- Todoist ----------
async function td(path, opts = {}) {
  const headers = { Authorization: "Bearer " + S.todoistToken };
  if (opts.json) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(opts.json); }
  let r;
  try { r = await fetch(TD + path, { method: opts.method || (opts.body ? "POST" : "GET"), headers, body: opts.body }); }
  catch { throw { code: "network", message: "Couldn't reach Todoist. Check your connection." }; }
  if (r.status === 401 || r.status === 403) throw { code: "auth", message: "Todoist didn't accept the API token. Paste a fresh one in Settings → Change keys." };
  if (r.status === 429) throw { code: "rate", message: "Todoist is rate limiting requests. Try again in a minute." };
  if (r.status === 404) throw { code: "notfound", status: 404, message: "Todoist couldn't find that task." };
  if (!r.ok) throw { code: "http", status: r.status, message: `Todoist error ${r.status}.` };
  return r.status === 204 ? null : r.json();
}
async function tdAll(path) {
  let out = [], cursor = null, guard = 0;
  do {
    const j = await td(`${path}${path.includes("?") ? "&" : "?"}limit=200${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
    out = out.concat(Array.isArray(j) ? j : j.results || []);
    cursor = Array.isArray(j) ? null : j.next_cursor;
  } while (cursor && ++guard < 25);
  return out;
}
async function tdSync(commands) {
  const body = new URLSearchParams({ commands: JSON.stringify(commands) });
  const j = await td("sync", { method: "POST", body });
  const bad = Object.entries(j.sync_status || {}).find(([, v]) => v !== "ok");
  if (bad) throw { code: "http", message: "Todoist refused the change: " + (bad[1].error || JSON.stringify(bad[1])) };
  return j;
}

async function loadTodoist() {
  if (!S.todoistToken) return;
  S.loading.todoist = true; renderStatus();
  try {
    const [tasks, projects, completed] = await Promise.all([tdAll("tasks"), tdAll("projects"), loadCompleted().catch(() => null)]);
    S.tasks = tasks.filter((t) => !t.checked && !t.is_deleted);
    S.projects = Object.fromEntries(projects.map((p) => [p.id, p]));
    if (completed) S.completed = completed;
    S.completedOk = !!completed;
    S.err.todoist = null; S.loaded.todoist = new Date();
    scheduleReconcile();
    S.done = new Set([...S.done].filter((id) => S.tasks.some((t) => t.id === id)));
    for (const [id, p] of Object.entries(S.pending)) if (Date.now() - p.at > 8000) delete S.pending[id];
  } catch (e) { S.err.todoist = e; }
  S.loading.todoist = false;
  render();
}

// Tasks finished during the visible week (and today, if you're looking at another week), so they stay on the
// calendar crossed out instead of vanishing.
async function loadCompleted() {
  const ws = weekStart();
  const mc = monthStart(), me = new Date(mc.getFullYear(), mc.getMonth() + 1, 1);
  const since = new Date(Math.min(ws.getTime(), startOfDay(new Date()).getTime(), mc.getTime()));
  const until = new Date(Math.max(addDays(ws, 7).getTime(), addDays(startOfDay(new Date()), 1).getTime(), me.getTime()));
  const params = new URLSearchParams({ since: since.toISOString(), until: until.toISOString(), limit: "200" });
  const out = []; let cursor = null, guard = 0;
  do {
    if (cursor) params.set("cursor", cursor);
    const j = await td("tasks/completed/by_completion_date?" + params);
    out.push(...(j?.items || []));
    cursor = j?.next_cursor;
  } while (cursor && ++guard < 10);
  return out.map((t) => ({ ...t, _done: true, _key: `${t.id}@${t.completed_at || ""}` }));
}
function completedWhen(t) {
  const raw = t.due?.datetime || t.due?.date;
  if (raw && raw.length > 10) return { timed: true, start: new Date(raw), mins: taskDur(t) };
  if (S.logDone && t.completed_at) return { timed: true, start: new Date(t.completed_at), mins: DONE_MINS, logged: true };
  return null;
}
// A task with no time block still leaves a mark: a short "done" block starting the moment it was checked off.
const DONE_MINS = 5;
// Tasks checked off within the same five minutes (an automation clearing a batch, say) share one block.
const doneBucket = (t) => new Date(Math.floor(new Date(t.completed_at).getTime() / 300000) * 300000).toISOString();
const completedOn = (t) => (t.completed_at ? dayKey(new Date(t.completed_at)) : "");

// task timing
function taskDur(t) {
  const d = t.duration;
  if (d && typeof d === "object" && d.amount) return d.unit === "day" ? d.amount * 1440 : d.amount;
  return S.durs[t.id] || 60;
}
function taskWhen(t) {
  const p = S.pending[t.id];
  if (p) return p.start ? { timed: true, start: new Date(p.start), mins: p.mins } : { timed: false, day: p.day };
  if (!t.due) return null;
  const raw = t.due.datetime || t.due.date;
  if (!raw) return null;
  if (raw.length > 10) return { timed: true, start: new Date(raw), mins: taskDur(t) };
  return { timed: false, day: raw };
}
const whenDay = (w) => (w.timed ? dayKey(w.start) : w.day);
const projColor = (t) => PROJECT_COLORS[S.projects[t.project_id]?.color] || "#808080";
const projName = (t) => S.projects[t.project_id]?.name || "";
const liveTasks = () => S.tasks.filter((t) => !S.done.has(t.id));

async function scheduleTask(t, start, mins) {
  const prev = S.pending[t.id];
  S.pending[t.id] = { start: start.toISOString(), mins, at: Date.now() };
  S.durs[t.id] = mins; LS.set(K.dur, S.durs);
  render();
  const due = { date: fmtLocal(start) };
  if (t.due?.is_recurring) { due.string = t.due.string; due.is_recurring = true; }
  try {
    await tdSync([{ type: "item_update", uuid: crypto.randomUUID(), args: { id: t.id, due, duration: { amount: mins, unit: "minute" } } }]);
    toast(`Blocked ${fmtTime(start)} for “${t.content}”`);
    if (S.mirror && gReady()) mirrorBlock(t, start, mins).catch((e) => toast(e.message || "Couldn't update Google Calendar."));
    loadTodoist();
  } catch (e) {
    if (prev) S.pending[t.id] = prev; else delete S.pending[t.id];
    render(); toast(e.message || "Couldn't reschedule that task.");
  }
}
async function moveTaskToDay(t, day, clearTime) {
  S.pending[t.id] = { day, at: Date.now() };
  render();
  const due = { date: day };
  if (t.due?.is_recurring) { due.string = t.due.string; due.is_recurring = true; }
  try {
    await tdSync([{ type: "item_update", uuid: crypto.randomUUID(), args: clearTime ? { id: t.id, due, duration: null } : { id: t.id, due } }]);
    toast(clearTime ? `Took “${t.content}” off the clock. It's still due that day.` : `Moved “${t.content}” to ${parseDay(day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`);
    loadTodoist();
  } catch (e) { delete S.pending[t.id]; render(); toast(e.message || "Couldn't move that task."); }
}
async function completeTask(t) {
  if (S.logDone && !S.logSince) { S.logSince = new Date(Date.now() - 60000).toISOString(); LS.set("tb.logSince", S.logSince); }
  S.done.add(t.id); markTop3Done(t.id); render();
  try {
    await td(`tasks/${encodeURIComponent(t.id)}/close`, { method: "POST" });
    toast(t.due?.is_recurring ? `Done. “${t.content}” moves to its next date.` : `Completed “${t.content}”`);
    await loadTodoist(); S.done.delete(t.id); render();
  } catch (e) { S.done.delete(t.id); render(); toast(e.message || "Couldn't complete that task."); }
}
async function reopenTask(t) {
  if (t.due?.is_recurring || S.tasks.some((x) => x.id === t.id)) { toast("That's a repeating task, so reopen it in Todoist if you need to."); return; }
  S.completed = S.completed.filter((x) => x._key !== t._key); render();
  try {
    await td(`tasks/${encodeURIComponent(t.id)}/reopen`, { method: "POST" });
    toast(`Reopened “${t.content}”`);
    loadTodoist();
  } catch (e) { loadTodoist(); toast(e.message || "Couldn't reopen that task."); }
}
// Quick add keeps Todoist's natural language ("tomorrow 2pm #Work p1"). The project and day pickers only fill in
// what the text didn't say: a #project in the text wins over the picker, and a date in the text wins over "Today".
async function quickAdd(text, projectId, when) {
  try {
    const t = await td("tasks/quick", { json: { text } });
    const cmds = [];
    if (t?.id && projectId && !/(^|\s)#\S/.test(text) && t.project_id !== projectId) cmds.push({ type: "item_move", uuid: crypto.randomUUID(), args: { id: t.id, project_id: projectId } });
    if (t?.id && when && when !== "none" && !t.due) cmds.push({ type: "item_update", uuid: crypto.randomUUID(), args: { id: t.id, due: { string: when } } });
    if (cmds.length) { try { await tdSync(cmds); } catch (e) { toast("Added, but " + (e.message || "the project or date didn't stick.")); loadTodoist(); return true; } }
    toast("Added to Todoist");
    loadTodoist();
    return true;
  } catch (e) { toast(e.message || "Couldn't add that task."); return false; }
}

// ---------- Google ----------
const gReady = () => !!(S.gToken && S.gToken.exp > Date.now());
function gInit() {
  if (S.gtc || !S.gClientId || !window.google?.accounts?.oauth2) return;
  S.gtc = google.accounts.oauth2.initTokenClient({
    client_id: S.gClientId, scope: GOOGLE_SCOPES,
    callback: (resp) => {
      if (resp.error) { S.err.google = { code: "auth", message: "Google sign-in didn't finish." }; render(); return; }
      S.gToken = { t: resp.access_token, exp: Date.now() + (Number(resp.expires_in || 3600) - 60) * 1000 };
      LS.set(K.gtoken, S.gToken); S.err.google = null;
      renderSetup(); loadGoogle();
    },
    error_callback: (err) => { S.err.google = { code: "auth", message: err?.type === "popup_closed" ? "The Google sign-in window was closed." : "Google sign-in was blocked. Allow pop-ups for this site and try again." }; render(); },
  });
  render();
}
window.__gsiReady = gInit;
function gConnect(consent) {
  if (!S.gClientId) { openSetup(); return; }
  gInit();
  if (!S.gtc) { toast("Google sign-in is still loading. Try again in a second."); return; }
  S.gtc.requestAccessToken({ prompt: S.gToken && consent !== true ? "" : "consent" });
}
async function g(path, opts = {}) {
  if (!gReady()) throw { code: "auth", message: "Google sign-in expired." };
  let r;
  try {
    r = await fetch(GC + path, {
      method: opts.method || (opts.json ? "POST" : "GET"),
      headers: { Authorization: "Bearer " + S.gToken.t, ...(opts.json ? { "Content-Type": "application/json" } : {}) },
      body: opts.json ? JSON.stringify(opts.json) : undefined,
    });
  } catch { throw { code: "network", message: "Couldn't reach Google Calendar." }; }
  if (r.status === 401) { S.gToken = null; LS.del(K.gtoken); throw { code: "auth", message: "Google sign-in expired." }; }
  if (r.status === 403) throw { code: "forbidden", message: "Google refused access. Make sure the Calendar API is enabled for your client ID." };
  if (!r.ok) throw { code: "http", message: `Google Calendar error ${r.status}.` };
  return r.status === 204 ? null : r.json();
}
function calHiddenByDefault(c) { return /holiday|birthday/i.test(c.summary || "") || /#holiday|#contacts/.test(c.id); }
// Everything in the "dashboard" calendar is drawn from Todoist already, so its events are never loaded as meetings.
function calVisible(c) { return c.id !== S.dashCal && (S.hidden ? !S.hidden.includes(c.id) : !calHiddenByDefault(c)); }

// Time blocks and finished-task marks go on a separate Google calendar named "dashboard", so they can be hidden
// from the everyday calendar view. An existing calendar with that name is reused; otherwise one is created.
const DASH_NAME = "dashboard";
const dashId = () => S.dashCal || "primary";
const dashEvents = () => `calendars/${encodeURIComponent(dashId())}/events`;
let dashBusy = null, dashTried = false;
function ensureDashCal() {
  if (dashBusy) return dashBusy;
  return (dashBusy = (async () => {
    const mine = (c) => /^(owner|writer)$/.test(c.accessRole || "");
    const found = S.cals.find((c) => c.id === S.dashCal && mine(c)) || S.cals.find((c) => (c.summary || "").trim().toLowerCase() === DASH_NAME && mine(c));
    if (found) { S.dashErr = false; if (S.dashCal !== found.id) { S.dashCal = found.id; LS.set("tb.dashCal", found.id); } return; }
    // Remembered but missing from the list (hidden in Google's settings, say): keep using it if it still exists.
    if (S.dashCal) { try { const c = await g(`calendars/${encodeURIComponent(S.dashCal)}`); if (c?.id) { S.dashErr = false; return; } } catch {} }
    S.dashCal = null; LS.del("tb.dashCal");
    if (dashTried) return;
    dashTried = true;
    try {
      const c = await g("calendars", { json: { summary: DASH_NAME, description: "Time blocks and finished tasks from your planner. Hide this calendar to keep them out of your everyday view." } });
      S.dashCal = c.id; LS.set("tb.dashCal", c.id); S.dashErr = false;
      S.cals.push({ ...c, accessRole: "owner" });
    } catch { S.dashErr = true; }
  })().finally(() => { dashBusy = null; }));
}

async function loadGoogle() {
  if (!gReady()) { render(); return; }
  S.loading.google = true; renderStatus();
  try {
    const list = await g("users/me/calendarList?minAccessRole=reader&maxResults=250");
    S.cals = (list.items || []).filter((c) => !c.deleted).sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0) || (a.summaryOverride || a.summary || "").localeCompare(b.summaryOverride || b.summary || ""));
    if (S.mirror) await ensureDashCal();
    const ws = weekStart(), we = addDays(ws, 7);
    const q = `timeMin=${encodeURIComponent(ws.toISOString())}&timeMax=${encodeURIComponent(we.toISOString())}&singleEvents=true&orderBy=startTime&maxResults=250`;
    const vis = S.cals.filter(calVisible);
    const results = await Promise.allSettled(vis.map((c) => g(`calendars/${encodeURIComponent(c.id)}/events?${q}`).then((j) => (j.items || []).map((e) => ({ ...e, _cal: c })))));
    S.events = results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).filter((e) => e.status !== "cancelled");
    const failed = results.filter((r) => r.status === "rejected");
    const auth = failed.find((r) => r.reason?.code === "auth");
    S.err.google = auth ? auth.reason : failed.length ? { code: "partial", message: `${failed.length} calendar${failed.length > 1 ? "s" : ""} couldn't load.` } : null;
    S.loaded.google = new Date();
    scheduleReconcile();
    loadMonth(true);
  } catch (e) { S.err.google = e; if (e.code === "auth") S.events = []; }
  S.loading.google = false;
  render();
}

// Events for the six-week block around the month on show, for the mini month and the Month view.
const monthGridStart = () => mondayOf(monthStart());
async function loadMonth(force) {
  if (!gReady() || !S.cals.length) return;
  const gs = monthGridStart(), ge = addDays(gs, 42), key = dayKey(gs);
  if (!force && key === S.mKey) return;
  S.mKey = key;
  const q = `timeMin=${encodeURIComponent(gs.toISOString())}&timeMax=${encodeURIComponent(ge.toISOString())}&singleEvents=true&orderBy=startTime&maxResults=500`;
  const results = await Promise.allSettled(S.cals.filter(calVisible).map((c) => g(`calendars/${encodeURIComponent(c.id)}/events?${q}`).then((j) => (j.items || []).map((e) => ({ ...e, _cal: c })))));
  if (key !== S.mKey) return;
  S.mEvents = results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).filter((e) => e.status !== "cancelled" && !e.extendedProperties?.private?.todoistTaskId);
  renderMonth();
}

// ---------- two-way Google Calendar sync ----------
// Each time block lives on your main Google calendar as an event tagged with the Todoist task ID. Whenever fresh
// data arrives, the events are brought back in line with Todoist: moved or resized in Todoist → the event moves;
// completed → the event stays (the time was spent) but gets a ✓; unscheduled or deleted → the event is removed.
const mirrorLocks = new Map();
function withMirrorLock(id, fn) {
  const prev = mirrorLocks.get(id) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  mirrorLocks.set(id, next);
  next.finally(() => { if (mirrorLocks.get(id) === next) mirrorLocks.delete(id); }).catch(() => {});
  return next;
}
const mirrorBody = (t, start, mins, done) => ({
  summary: (done ? "✓ " : "") + t.content,
  description: `Time block from Todoist. Changes you make in Todoist or Timeblock sync here.\nhttps://app.todoist.com/app/task/${encodeURIComponent(t.id)}`,
  start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + mins * 60000).toISOString() },
  extendedProperties: { private: { todoistTaskId: String(t.id) } },
  reminders: { useDefault: false }, transparency: "opaque",
});
function rememberMirrored(id, on) {
  on ? S.mirrored.add(String(id)) : S.mirrored.delete(String(id));
  LS.set(K.mirrored, [...S.mirrored].slice(-500));
}
const byTask = (cal, id) => g(`calendars/${encodeURIComponent(cal)}/events?privateExtendedProperty=${encodeURIComponent("todoistTaskId=" + id)}&maxResults=5`).then((j) => (j.items || []).find((e) => e.status !== "cancelled"));
const moveToDash = (ev) => g(`calendars/primary/events/${encodeURIComponent(ev.id)}/move?destination=${encodeURIComponent(dashId())}`, { method: "POST" });
function mirrorBlock(t, start, mins, { reload = true } = {}) {
  return withMirrorLock(String(t.id), async () => {
    const body = mirrorBody(t, start, mins, false);
    let existing = await byTask(dashId(), t.id);
    if (!existing && dashId() !== "primary") { const old = await byTask("primary", t.id); if (old) { await moveToDash(old); existing = old; } }
    if (existing) await g(`${dashEvents()}/${encodeURIComponent(existing.id)}`, { method: "PATCH", json: body });
    else await g(dashEvents(), { json: body });
    rememberMirrored(t.id, true);
    if (reload) loadGoogle();
  });
}

let reconcileTimer = null, reconciling = false;
function scheduleReconcile() { clearTimeout(reconcileTimer); reconcileTimer = setTimeout(reconcileMirrors, 1200); }
async function reconcileMirrors() {
  if (!S.mirror || !gReady() || !S.todoistToken || !S.loaded.todoist || S.err.todoist || reconciling) return;
  if (S.loading.todoist || S.loading.google) { scheduleReconcile(); return; }
  reconciling = true;
  let changed = 0;
  try {
    const ws = weekStart(), we = addDays(ws, 7);
    const q = `timeMin=${encodeURIComponent(ws.toISOString())}&timeMax=${encodeURIComponent(we.toISOString())}&singleEvents=true&maxResults=250`;
    const ours = (e) => e.status !== "cancelled" && (e.extendedProperties?.private?.todoistTaskId || e.extendedProperties?.private?.tbDone);
    const ops = [];
    // Blocks made before the "dashboard" calendar existed still sit on the main calendar: move them over.
    if (dashId() !== "primary") for (const ev of ((await g(`calendars/primary/events?${q}`)).items || []).filter(ours)) ops.push(() => moveToDash(ev));
    const evs = ((await g(`${dashEvents()}?${q}`)).items || []).filter(ours);
    const open = new Map(S.tasks.map((t) => [String(t.id), t]));
    const done = new Map(S.completed.map((t) => [String(t.id), t]));
    const seen = new Set(), logged = new Map();
    for (const ev of evs) {
      const pv = ev.extendedProperties.private;
      const path = `${dashEvents()}/${encodeURIComponent(ev.id)}`;
      if (pv.tbDone) { logged.set(pv.tbDone, { ev, path }); continue; }
      const id = String(pv.todoistTaskId);
      seen.add(id);
      if (S.pending[id] || mirrorLocks.has(id)) continue;
      const t = open.get(id);
      if (t) {
        const w = taskWhen(t);
        if (!w || !w.timed) { ops.push(() => g(path, { method: "DELETE" }).then(() => rememberMirrored(id, false))); continue; }
        const want = mirrorBody(t, w.start, w.mins, false);
        if (new Date(ev.start?.dateTime).getTime() !== w.start.getTime() || new Date(ev.end?.dateTime).getTime() !== new Date(want.end.dateTime).getTime() || ev.summary !== want.summary)
          ops.push(() => g(path, { method: "PATCH", json: { summary: want.summary, start: want.start, end: want.end } }));
        continue;
      }
      let c = done.get(id);
      if (!c) {
        try {
          const got = await td(`tasks/${encodeURIComponent(id)}`);
          if (got?.is_deleted) { ops.push(() => g(path, { method: "DELETE" }).then(() => rememberMirrored(id, false))); continue; }
          if (got?.checked) c = got; else continue;
        } catch (e) {
          if (e.code === "notfound") ops.push(() => g(path, { method: "DELETE" }).then(() => rememberMirrored(id, false)));
          continue;
        }
      }
      const summary = "✓ " + c.content;
      if (ev.summary !== summary) ops.push(() => g(path, { method: "PATCH", json: { summary } }));
    }
    // Timed tasks this week with no event yet: ones you blocked here before (or every timed task, if that setting is on).
    for (const t of S.tasks) {
      const id = String(t.id); if (seen.has(id) || S.pending[id] || mirrorLocks.has(id)) continue;
      const w = taskWhen(t); if (!w?.timed || w.start < ws || w.start >= we) continue;
      if (S.mirrorAll || S.mirrored.has(id)) ops.push(() => mirrorBlock(t, w.start, w.mins, { reload: false }));
    }
    // Finished tasks that had no time block: a five-minute mark from the moment they were checked off, wherever that
    // happened (here, in Todoist, or by an automation). Tasks finished together share one mark that lists them all.
    if (S.logDone && S.completedOk) {
      if (!S.logSince) { S.logSince = new Date().toISOString(); LS.set("tb.logSince", S.logSince); }
      const groups = new Map();
      for (const c of S.completed) {
        if (!c.completed_at || c.completed_at < S.logSince) continue;
        const raw = c.due?.datetime || c.due?.date; if (raw && raw.length > 10) continue;
        const at = new Date(c.completed_at); if (at < ws || at >= we) continue;
        const k = doneBucket(c); (groups.get(k) || groups.set(k, []).get(k)).push(c);
      }
      for (const [k, list] of groups) {
        list.sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
        const ids = list.map((c) => c.id).join(",").slice(0, 900);
        const start = new Date(list[0].completed_at);
        const names = list.map((c) => c.content);
        const body = {
          summary: list.length === 1 ? "✓ " + names[0] : (`✓ ${list.length} tasks: ` + names.join(", ")).slice(0, 140),
          description: names.map((n) => "✓ " + n).join("\n") + "\n\nChecked off in Todoist.",
          start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + DONE_MINS * 60000).toISOString() },
          extendedProperties: { private: { tbDone: k, tbIds: ids } },
          reminders: { useDefault: false }, transparency: "transparent",
        };
        const have = logged.get(k);
        if (!have) ops.push(() => g(dashEvents(), { json: body }));
        else if (have.ev.extendedProperties.private.tbIds !== ids || have.ev.summary !== body.summary) ops.push(() => g(have.path, { method: "PATCH", json: body }));
      }
      // A mark whose tasks were all reopened has nothing left to show.
      for (const [k, have] of logged) if (!groups.has(k) && k >= S.logSince) ops.push(() => g(have.path, { method: "DELETE" }));
    }
    for (const op of ops.slice(0, 30)) { try { await op(); changed++; } catch {} }
  } catch { /* the next refresh will try again */ }
  reconciling = false;
  if (changed) { setStatusNote(`Synced ${changed} block${changed === 1 ? "" : "s"} to Google Calendar`); loadGoogle(); }
}
let statusNote = "", statusNoteAt = 0;
function setStatusNote(s) { statusNote = s; statusNoteAt = Date.now(); renderStatus(); }

// ---------- top 3 ----------
const top3 = () => LS.get(K.top3(todayKey()), []);
function toggleTop3(t) {
  let list = top3();
  if (list.some((x) => x.id === t.id)) list = list.filter((x) => x.id !== t.id);
  else if (list.length >= 3) { toast("You already have three. Unstar one first."); return; }
  else list.push({ id: t.id, content: t.content, done: false });
  LS.set(K.top3(todayKey()), list); render();
}
function markTop3Done(id) { const l = top3(); const x = l.find((i) => i.id === id); if (x) { x.done = true; LS.set(K.top3(todayKey()), l); } }

// ---------- rendering: sidebar ----------
function taskRow(t, opts = {}) {
  const w = taskWhen(t);
  const starred = top3().some((x) => x.id === t.id);
  const meta = [];
  const pn = projName(t);
  if (pn) meta.push(el("span", null, el("i", { class: "dot", style: `background:${projColor(t)}` }), pn));
  if (w?.timed) meta.push(el("span", { text: `${fmtTime(w.start)} · ${fmtDur(w.mins)}` }));
  else if (opts.showDate && w) meta.push(el("span", { text: parseDay(w.day).toLocaleDateString([], { month: "short", day: "numeric" }) }));
  if (t.due?.is_recurring) meta.push(el("span", { text: "↻ " + t.due.string }));
  const li = el("li", { class: "task" + (opts.grip ? " has-grip" : ""), draggable: "true", "data-id": t.id },
    opts.grip ? el("span", { class: "grip", title: "Drag onto a time slot" }, icon("grip-vertical")) : null,
    el("button", { class: "chk", style: PRIO[t.priority] ? `--prio:${PRIO[t.priority]}` : null, "aria-label": `Complete ${t.content}`, title: "Complete", onclick: (e) => { e.stopPropagation(); if (opts.grip) li.classList.add("done"); completeTask(t); } }),
    el("div", null, el("div", { class: "t-title", text: t.content, onclick: (e) => openTaskPop(t, e.currentTarget) }), meta.length ? el("div", { class: "t-meta" }, meta) : null),
    el("div", { class: "row" },
      opts.today ? el("button", { class: "btn small", text: "Today", title: "Move to today", onclick: () => moveTaskToDay(t, todayKey()) }) : null,
      el("button", { class: "star" + (starred ? " on" : ""), "aria-label": starred ? "Remove from today's three" : "Make this one of today's three", "aria-pressed": starred ? "true" : "false", title: "Today's three", onclick: () => toggleTop3(t) }, icon("star"))),
  );
  wireDrag(li, t);
  return li;
}
function doneRow(t) {
  const w = completedWhen(t);
  const meta = [];
  const pn = projName(t);
  if (pn) meta.push(el("span", null, el("i", { class: "dot", style: `background:${projColor(t)}` }), pn));
  if (w) meta.push(el("span", { text: fmtTime(w.start) }));
  return el("li", { class: "task done" },
    el("button", { class: "chk on", "aria-label": `Reopen ${t.content}`, title: "Mark not done", onclick: () => reopenTask(t) }),
    el("div", null, el("div", { class: "t-title", text: t.content }), meta.length ? el("div", { class: "t-meta" }, meta) : null),
    el("span"));
}
function fillList(id, items, countId, opts) {
  const ul = $(id); ul.replaceChildren();
  const doneItems = opts.done || [];
  $(countId).textContent = doneItems.length ? `${doneItems.length} done · ${items.length} left` : items.length;
  if (!items.length && !doneItems.length) ul.append(el("li", { class: "empty-row", text: opts.empty }));
  else { items.forEach((t) => ul.append(taskRow(t, opts))); doneItems.forEach((t) => ul.append(doneRow(t))); }
}
function sortTasks(a, b) {
  const wa = taskWhen(a), wb = taskWhen(b);
  const ka = wa ? (wa.timed ? fmtLocal(wa.start) : wa.day + "T99") : "9999", kb = wb ? (wb.timed ? fmtLocal(wb.start) : wb.day + "T99") : "9999";
  return ka.localeCompare(kb) || b.priority - a.priority || (a.child_order || 0) - (b.child_order || 0);
}
function renderSide() {
  const tk = todayKey();
  const tasks = liveTasks();
  const withWhen = tasks.map((t) => [t, taskWhen(t)]);
  const today = withWhen.filter(([, w]) => w && whenDay(w) === tk).map(([t]) => t).sort(sortTasks);
  const overdue = withWhen.filter(([, w]) => w && whenDay(w) < tk).map(([t]) => t).sort(sortTasks);
  const undated = withWhen.filter(([, w]) => !w).map(([t]) => t).sort((a, b) => b.priority - a.priority);
  const noTd = !S.todoistToken;
  const doneToday = S.completed.filter((t) => completedOn(t) === tk).sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
  fillList("todayList", today, "todayCount", { done: doneToday, empty: noTd ? "Connect Todoist to see tasks." : S.err.todoist ? S.err.todoist.message : "Nothing due today." });
  fillList("overdueList", overdue, "overdueCount", { empty: "Nothing overdue.", today: true, showDate: true });
  fillList("undatedList", undated, "undatedCount", { empty: "Every task has a date." });
  $("overdueCard").hidden = !overdue.length;
  const total = today.length + doneToday.length, pct = total ? Math.round((doneToday.length / total) * 100) : 0;
  const prog = $("todayProg"); prog.hidden = !total;
  prog.firstElementChild.style.width = pct + "%";
  prog.setAttribute("aria-valuenow", pct);
  $("todayCheer").hidden = !(total && !today.length);
  const badge = $("tasksBadge"); if (badge) { badge.textContent = today.length + overdue.length; badge.hidden = !(today.length + overdue.length); }

  const list = top3();
  const ol = $("top3List"); ol.replaceChildren();
  for (let i = 0; i < 3; i++) {
    const x = list[i];
    if (!x) { ol.append(el("li", { class: "empty", text: "Open slot" }, el("span"), el("span"))); continue; }
    const t = S.tasks.find((y) => y.id === x.id);
    const done = x.done || S.done.has(x.id) || (!t && S.loaded.todoist);
    ol.append(el("li", { class: done ? "done" : "" },
      el("span", { class: "t-title", text: x.content, onclick: (e) => t && openTaskPop(t, e.currentTarget) }),
      done ? el("span", { class: "count", text: "Done" }) : el("button", { class: "chk", "aria-label": `Complete ${x.content}`, onclick: () => t && completeTask(t) })));
  }
  const doneCount = list.filter((x) => x.done || S.done.has(x.id) || (!S.tasks.some((y) => y.id === x.id) && S.loaded.todoist)).length;
  $("top3Count").textContent = `${doneCount} / ${Math.max(3, list.length)}`;
  $("top3Hint").hidden = list.length >= 3;
  renderMeetings();
}
function renderMeetings() {
  const tk = todayKey(), now = Date.now();
  const items = S.events.filter((e) => e.start?.dateTime && dayKey(new Date(e.start.dateTime)) === tk && !e.extendedProperties?.private?.todoistTaskId
    && !(e.attendees || []).some((a) => a.self && a.responseStatus === "declined"))
    .sort((a, b) => a.start.dateTime.localeCompare(b.start.dateTime));
  const ul = $("meetList"); ul.replaceChildren();
  $("meetCount").textContent = items.length;
  if (!gReady()) ul.append(el("li", { class: "empty-row", text: "Connect Google Calendar to see today's meetings." }));
  else if (!items.length) ul.append(el("li", { class: "empty-row", text: "No meetings today." }));
  for (const e of items) {
    const s = new Date(e.start.dateTime), en = new Date(e.end?.dateTime || e.start.dateTime);
    const past = en.getTime() < now, live = s.getTime() <= now && !past;
    const join = safeUrl(e.hangoutLink) || safeUrl(e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri);
    ul.append(el("li", { class: "meet" + (past ? " past" : "") + (live ? " live" : ""), style: `--c:${e._cal.backgroundColor || "#4073ff"}` },
      el("span", { class: "m-time", text: fmtTime(s) }),
      el("span", { class: "t-title", text: e.summary || "(busy)", onclick: (ev) => openEventPop(e, ev.currentTarget) }),
      join && !past ? el("a", { class: "btn small" + (live ? " btn-accent" : ""), href: join, target: "_blank", rel: "noopener", text: "Join" }) : el("span")));
  }
}
function renderLegend() {
  const box = $("legend"); box.replaceChildren();
  if (!gReady() || !S.cals.length) { box.hidden = true; return; }
  box.hidden = false;
  for (const c of S.cals) {
    if (c.id === S.dashCal) continue;
    const on = calVisible(c);
    box.append(el("button", { class: "legend-chip" + (on ? "" : " off"), "aria-pressed": on ? "true" : "false", title: on ? "Hide this calendar" : "Show this calendar",
      onclick: () => setCalVisible(c, !on) }, el("i", { class: "dot", style: `background:${c.backgroundColor || "#888"}` }), (c.summaryOverride || c.summary || c.id)));
  }
  if (S.todoistToken) box.append(el("span", { class: "legend-chip static" }, el("i", { class: "dot ring" }), "Todoist blocks"));
}
function setCalVisible(c, on) {
  const hidden = new Set(S.hidden || S.cals.filter(calHiddenByDefault).map((x) => x.id));
  on ? hidden.delete(c.id) : hidden.add(c.id);
  S.hidden = [...hidden]; LS.set(K.hidden, S.hidden); loadGoogle();
}
function renderDumpPickers() {
  const ps = $("dumpProject"); if (!ps) return;
  const cur = ps.value || LS.get(K.dumpProj, "");
  const projs = Object.values(S.projects).filter((p) => !p.is_archived && !p.is_deleted)
    .sort((a, b) => (b.inbox_project ? 1 : 0) - (a.inbox_project ? 1 : 0) || (a.child_order || 0) - (b.child_order || 0));
  ps.replaceChildren(el("option", { value: "", text: "Inbox" }), ...projs.filter((p) => !p.inbox_project).map((p) => el("option", { value: p.id, selected: p.id === cur, text: p.name })));
  if (cur && !projs.some((p) => p.id === cur)) ps.value = "";
  const ws = $("dumpWhen"); if (!ws.dataset.ready) { ws.value = LS.get(K.dumpWhen, "today"); ws.dataset.ready = "1"; }
}

function renderClock() {
  const now = new Date();
  $("clkH").textContent = pad(now.getHours() % 12 || 12);
  $("clkM").textContent = pad(now.getMinutes());
  $("clkDay").textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const tk = todayKey();
  const meetings = S.events.filter((e) => e.start?.dateTime && dayKey(new Date(e.start.dateTime)) === tk && !e.extendedProperties?.private?.todoistTaskId).length;
  const due = liveTasks().filter((t) => { const w = taskWhen(t); return w && whenDay(w) === tk; }).length;
  const parts = [];
  if (gReady()) parts.push(`${meetings} meeting${meetings === 1 ? "" : "s"}`);
  if (S.todoistToken) parts.push(`${due} task${due === 1 ? "" : "s"} due`);
  $("clkSummary").textContent = parts.join(" · ");
}

function renderStatus() {
  const bits = [];
  if (S.loading.todoist || S.loading.google) bits.push("Syncing…");
  else if (statusNote && Date.now() - statusNoteAt < 8000) bits.push(statusNote);
  else if (S.loaded.todoist || S.loaded.google) bits.push("Updated " + fmtTime(new Date(Math.max(S.loaded.todoist || 0, S.loaded.google || 0))));
  $("status").textContent = bits.join(" ");
}

function renderBanner() {
  const b = $("banner"); b.replaceChildren();
  const msgs = [];
  if (!S.todoistToken) msgs.push([ "Todoist isn't connected.", "Connect", openSetup ]);
  else if (S.err.todoist) msgs.push([ S.err.todoist.message, S.err.todoist.code === "auth" ? "Change key" : "Retry", S.err.todoist.code === "auth" ? openSetup : loadTodoist ]);
  if (!S.gClientId) msgs.push([ "Google Calendar isn't set up yet.", "Set up", openSetup ]);
  else if (!gReady()) msgs.push([ S.gToken === null && S.loaded.google ? "Google sign-in expired." : "Google Calendar isn't connected on this device.", "Connect Google", gConnect ]);
  else if (S.err.google) msgs.push([ S.err.google.message, "Retry", loadGoogle ]);
  else if (S.mirror && S.dashErr) msgs.push([ "Time blocks are going on your main calendar for now. Reconnect Google once so the planner can make a “dashboard” calendar for them.", "Reconnect Google", () => { dashTried = false; gConnect(true); } ]);
  for (const [text, label, fn] of msgs) b.append(el("span", { text }), el("button", { class: "btn small", text: label, onclick: fn }));
  b.hidden = !msgs.length;
}

// ---------- rendering: week grid ----------
const isNarrow = () => window.matchMedia("(max-width: 900px)").matches;
const fitHours = () => IPAD || (window.matchMedia("(min-width: 901px) and (min-height: 620px)").matches && !EMBED);
// Phones show one day, tablets three, anything wider the whole week.
// iPad held upright or in Split View: calendar on top, to-dos underneath, both on screen at once.
const isCombo = () => IPAD && isNarrow();
const visibleDays = () => (IPAD ? (window.matchMedia("(max-width: 480px)").matches ? 3 : 7) : window.matchMedia("(max-width: 600px)").matches ? 1 : isNarrow() ? 3 : 7);
function layoutLanes(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], clusterEnd = -1;
  let id = 0;
  const flush = () => { const n = Math.max(...cluster.map((i) => i.lane)) + 1, all = cluster; id++; cluster.forEach((i) => { i.lanes = n; i.cluster = id; i.all = all; }); cluster = []; };
  for (const it of items) {
    if (cluster.length && it.s >= clusterEnd) flush(), (clusterEnd = -1);
    const used = new Set(cluster.filter((c) => c.e > it.s).map((c) => c.lane));
    let lane = 0; while (used.has(lane)) lane++;
    it.lane = lane; cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
  }
  if (cluster.length) flush();
  return items;
}
function renderWeek() {
  const ws = weekStart();
  const days = [...Array(7)].map((_, i) => addDays(ws, i));
  const tk = todayKey();
  if (S.selDay == null || !days.some((d) => dayKey(d) === S.selDay)) S.selDay = days.some((d) => dayKey(d) === tk) ? tk : dayKey(days[0]);
  const n = visibleDays(), si = days.findIndex((d) => dayKey(d) === S.selDay);
  const from = n === 7 ? 0 : Math.max(0, Math.min(si, 7 - n));
  const shown = days.slice(from, from + n);
  const shownKeys = new Set(shown.map(dayKey));
  const { start: H0, end: H1 } = S.hours;
  const PX = S.px;

  // label
  const we = addDays(ws, 6);
  if (!inMonthView()) $("weekLabel").textContent = S.weekOffset === 0 ? "This week" : `${ws.toLocaleDateString([], { month: "short", day: "numeric" })} – ${we.toLocaleDateString([], { month: ws.getMonth() === we.getMonth() ? undefined : "short", day: "numeric" })}`;

  // day tabs (narrow)
  const tabs = $("dayTabs"); tabs.replaceChildren(...days.map((d) => el("button", { class: (dayKey(d) === S.selDay ? "on" : shownKeys.has(dayKey(d)) && n > 1 ? "in" : "") + (dayKey(d) === tk ? " is-today" : ""), "aria-pressed": dayKey(d) === S.selDay ? "true" : "false", onclick: () => { S.selDay = dayKey(d); renderWeek(); } },
    el("small", { text: d.toLocaleDateString([], { weekday: "short" }) }), String(d.getDate()))));

  // gather items per day
  const per = Object.fromEntries(days.map((d) => [dayKey(d), { timed: [], tasks: [], taskMins: 0, meetMins: 0 }]));
  // All-day lane: real all-day events, plus out-of-office and anything a day or longer, drawn once across the days they cover.
  const spans = [];
  const dayIdx = (d) => Math.round((startOfDay(d) - ws) / 864e5);
  const blockedIds = new Set();
  for (const t of liveTasks()) {
    const w = taskWhen(t); if (!w) continue;
    const k = whenDay(w); if (!per[k]) continue;
    if (w.timed) {
      const s = w.start.getHours() * 60 + w.start.getMinutes();
      per[k].timed.push({ kind: "task", t, s, e: Math.min(s + w.mins, 24 * 60), start: w.start, mins: w.mins, pending: !!S.pending[t.id] });
      per[k].taskMins += w.mins; blockedIds.add(String(t.id));
    } else per[k].tasks.push(t);
  }
  const openIds = new Set(S.tasks.map((t) => String(t.id)));
  const doneGroups = {};
  for (const t of S.completed) {
    const w = completedWhen(t); if (!w) continue;
    const k = dayKey(w.start); if (!per[k]) continue;
    const twin = S.tasks.find((x) => String(x.id) === String(t.id));
    if (!w.logged && twin && (twin.due?.datetime || twin.due?.date) === (t.due?.datetime || t.due?.date)) continue;
    // A repeating task that's already moved on: show this occurrence as done where it was blocked.
    if (w.logged) { const b = doneBucket(t); (doneGroups[b] = doneGroups[b] || []).push(t); continue; }
    const s = w.start.getHours() * 60 + w.start.getMinutes();
    per[k].timed.push({ kind: "done", t, s, e: Math.min(s + w.mins, 24 * 60), start: w.start, mins: w.mins });
    per[k].taskMins += w.mins; if (!openIds.has(String(t.id))) blockedIds.add(String(t.id));
  }
  for (const list of Object.values(doneGroups)) {
    list.sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
    const start = new Date(list[0].completed_at), k = dayKey(start), s = start.getHours() * 60 + start.getMinutes();
    if (per[k]) per[k].timed.push({ kind: "done", t: list[0], list, s, e: Math.min(s + DONE_MINS, 24 * 60), start, mins: DONE_MINS });
  }
  for (const ev of S.events) {
    const mirrorId = ev.extendedProperties?.private?.todoistTaskId;
    if (ev.extendedProperties?.private?.tbDone || (mirrorId && blockedIds.has(String(mirrorId)))) continue;
    const color = ev._cal.backgroundColor || "#4073ff";
    const declined = (ev.attendees || []).some((a) => a.self && a.responseStatus === "declined");
    if (ev.start?.date) {
      const a = dayIdx(parseDay(ev.start.date)), b = dayIdx(addDays(parseDay(ev.end?.date || ev.start.date), -1));
      spans.push({ ev, color, a, b: Math.max(a, b), pri: 0 });
    } else if (ev.start?.dateTime) {
      const s0 = new Date(ev.start.dateTime), e0 = new Date(ev.end?.dateTime || ev.start.dateTime);
      const hrs = (e0 - s0) / 36e5;
      if (hrs >= 24 || (ev.eventType === "outOfOffice" && hrs >= 8)) { spans.push({ ev, color, a: dayIdx(s0), b: Math.max(dayIdx(s0), dayIdx(new Date(e0 - 1))), pri: 1 }); continue; }
      let d = startOfDay(s0);
      while (d < e0) {
        const k = dayKey(d), next = addDays(d, 1);
        if (per[k]) {
          const s = s0 > d ? s0.getHours() * 60 + s0.getMinutes() : 0;
          const e = e0 < next ? e0.getHours() * 60 + e0.getMinutes() : 24 * 60;
          per[k].timed.push({ kind: "event", ev, color, s, e: Math.max(e, s + 15), declined });
          if (!declined && ev.transparency !== "transparent") per[k].meetMins += e - s;
        }
        d = next;
      }
    }
  }

  const week = $("week");
  const prevScroll = week.querySelector(".wk-scroll")?.scrollTop;
  week.style.setProperty("--cols", shown.length); week.style.setProperty("--hour", PX + "px"); week.classList.toggle("tight", PX < 40);
  const mode = S.tasksInCal;
  const longDay = (d) => d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  const head = el("div", { class: "wk-row wk-head" }, el("div"),
    shown.map((d) => { const k = dayKey(d), p = per[k], nt = p.tasks.length;
      const cell = el("div", { class: "cell" + (k === tk ? " today" : ""), "data-day": k },
        el("div", { class: "dhead" }, el("span", { class: "dname", text: d.toLocaleDateString([], { weekday: "short" }) }), el("span", { class: "dnum", text: d.getDate() })),
        mode === "hidden" ? null : nt
          ? el("button", { type: "button", class: "dtasks", text: `${nt} task${nt === 1 ? "" : "s"}`, "aria-label": `${nt} open task${nt === 1 ? "" : "s"} on ${longDay(d)}`, onclick: (e) => openDayTasksPop(k, e.currentTarget) })
          : el("span", { class: "dtasks none", text: "No tasks" }),
        el("div", { class: "load" + (p.meetMins ? "" : " none"), title: "Time in meetings", text: p.meetMins ? `${fmtDur(Math.round(p.meetMins))} meetings` : "No meetings" }),
        el("div", { class: "load" + (p.taskMins ? "" : " none"), title: "Time blocked for tasks", text: p.taskMins ? `${fmtDur(p.taskMins)} blocked` : "Nothing blocked" }));
      wireDayDrop(cell, k);
      return cell; }));

  // All-day lane: one bar per event across the days it covers, packed into rows. More than two rows collapse to
  // the first row plus "+N more" per day, until expanded.
  const lo = from, hi = from + n - 1;
  const bars = spans.filter((b) => b.b >= lo && b.a <= hi).map((b) => ({ ...b, ca: Math.max(b.a, lo) - lo, cb: Math.min(b.b, hi) - lo }))
    // Your own all-day events claim the top rows first; out-of-office and long timed events fill in after them.
    .sort((x, y) => x.pri - y.pri || x.ca - y.ca || (y.cb - y.ca) - (x.cb - x.ca) || (x.ev.summary || "").localeCompare(y.ev.summary || ""));
  const rows = [];
  for (const b of bars) { let r = 0; while (rows[r]?.some((o) => o.ca <= b.cb && o.cb >= b.ca)) r++; b.row = r; (rows[r] = rows[r] || []).push(b); }
  const nRows = rows.length, collapse = nRows > 2 && !S.alldayOpen, showRows = collapse ? 2 : Math.max(1, nRows);
  // Collapsed: row two keeps a bar only where none of its days hides anything; those days get "+N more" instead.
  if (collapse) {
    const deep = (i) => bars.some((b) => b.row >= 2 && b.ca <= i && b.cb >= i);
    for (const b of bars) if (b.row === 1) for (let i = b.ca; i <= b.cb; i++) if (deep(i)) { b.row = 2; break; }
  }
  const spanText = (b) => { const s = addDays(ws, b.a), e = addDays(ws, b.b); return b.a === b.b ? longDay(s) : `${s.toLocaleDateString([], { month: "short", day: "numeric" })} to ${e.toLocaleDateString([], { month: "short", day: "numeric" })}`; };
  const allday = el("div", { class: "wk-row wk-allday", style: `grid-template-rows:repeat(${showRows}, var(--bar))` },
    el("div", { class: "lbl", style: "grid-row:1/-1" }, el("span", { text: "All day" }),
      nRows > 2 && S.alldayOpen ? el("button", { type: "button", class: "more", text: "Less", onclick: () => { S.alldayOpen = false; renderWeek(); } }) : null),
    shown.map((d, i) => { const k = dayKey(d); const cell = el("div", { class: "cell", "data-day": k, style: `grid-column:${i + 2};grid-row:1/-1` }); wireDayDrop(cell, k); return cell; }),
    bars.filter((b) => b.row < showRows).map((b) => el("button", { type: "button", class: "bar" + (b.a < lo ? " cont-l" : "") + (b.b > hi ? " cont-r" : ""),
      style: `grid-column:${b.ca + 2}/${b.cb + 3};grid-row:${b.row + 1};--c:${b.color}`, title: `${b.ev.summary || "(busy)"}, ${spanText(b)}`, onclick: (e) => openEventPop(b.ev, e.currentTarget) },
      el("span", { text: b.ev.summary || "(busy)" }))),
    collapse ? shown.map((d, i) => { const more = bars.filter((b) => b.row >= 2 && b.ca <= i && b.cb >= i).length;
      return more ? el("button", { type: "button", class: "more", style: `grid-column:${i + 2};grid-row:2`, text: `+${more} more`, "aria-label": `Show ${more} more all-day event${more === 1 ? "" : "s"}`, onclick: () => { S.alldayOpen = true; renderWeek(); } }) : null; }) : null);

  // Optional: the first three open to-dos of each day, in their own strip under the all-day events.
  const strip = mode !== "first3" ? null : el("div", { class: "wk-row wk-tasks" }, el("div", { class: "lbl", text: "Tasks" }),
    shown.map((d) => { const k = dayKey(d), list = [...per[k].tasks].sort(sortTasks);
      const cell = el("div", { class: "cell", "data-day": k }, list.slice(0, 3).map(taskChip),
        list.length > 3 ? el("button", { type: "button", class: "more", text: `+${list.length - 3} more`, onclick: (e) => openDayTasksPop(k, e.currentTarget) }) : null);
      wireDayDrop(cell, k);
      return cell; }));

  const hours = el("div", { class: "hours" }, [...Array(H1 - H0)].map((_, i) => el("div", { text: i === 0 ? "" : fmtHour(H0 + i) })));
  const cols = shown.map((d) => {
    const k = dayKey(d);
    const col = el("div", { class: "col" + (k === tk ? " today" : ""), "data-day": k, style: `height:${(H1 - H0) * PX}px` });
    // Overlaps get two lanes at most, so nothing is narrower than about half the day. The rest wait behind "+N".
    const overflow = new Map();
    for (const it of layoutLanes(per[k].timed)) {
      if (it.lane >= 2) { (overflow.get(it.cluster) || overflow.set(it.cluster, { items: it.all, first: it }).get(it.cluster)); continue; }
      const s = Math.max(it.s, H0 * 60), e = Math.min(it.e, H1 * 60);
      if (e <= s) continue;
      const top = ((s - H0 * 60) / 60) * PX, h = Math.max(((e - s) / 60) * PX - 2, PX < 40 ? 16 : 20);
      const L = Math.min(it.lanes, 2), w = 100 / L;
      const style = `top:${top}px;height:${h}px;left:calc(${it.lane * w}% + 2px);width:calc(${w}% - 4px)`;
      if (it.kind === "task") {
        const b = el("div", { class: "blk task-blk" + (it.pending ? " pending" : ""), style: `${style};--c:${projColor(it.t)}`, draggable: "true", title: it.t.content, onclick: (ev) => openTaskPop(it.t, ev.currentTarget) },
          el("div", { class: "b-title" },
            el("button", { class: "chk mini", style: PRIO[it.t.priority] ? `--prio:${PRIO[it.t.priority]}` : `--prio:${projColor(it.t)}`, "aria-label": `Complete ${it.t.content}`, title: "Complete", onclick: (ev) => { ev.stopPropagation(); completeTask(it.t); } }),
            el("span", { text: it.t.content })),
          h > 30 ? el("div", { class: "b-time", text: `${fmtTime(it.start)} · ${fmtDur(it.mins)}` }) : null);
        wireDrag(b, it.t); wireResize(b, it); col.append(b);
      } else if (it.kind === "done" && it.list?.length > 1) {
        col.append(el("div", { class: "blk mark", style, title: it.list.map((x) => x.content + " (done)").join("\n"), onclick: (ev) => openDonePop(it, ev.currentTarget) },
          el("div", { class: "b-title" }, icon("check"), el("span", { text: `${it.list.length} done` }))));
      } else if (it.kind === "done" && completedWhen(it.t)?.logged) {
        col.append(el("div", { class: "blk mark", style, title: `${it.t.content} (done)`, onclick: (ev) => openDonePop({ ...it, list: [it.t] }, ev.currentTarget) },
          el("div", { class: "b-title" }, icon("check"), el("span", { text: it.t.content }))));
      } else if (it.kind === "done") {
        col.append(el("div", { class: "blk task-blk done", style: `${style};--c:${projColor(it.t)}`, title: `${it.t.content} (done)` },
          el("div", { class: "b-title" },
            el("button", { class: "chk mini on", "aria-label": `Reopen ${it.t.content}`, title: "Mark not done", onclick: (ev) => { ev.stopPropagation(); reopenTask(it.t); } }),
            el("span", { text: it.t.content })),
          h > 30 ? el("div", { class: "b-time", text: `${fmtTime(it.start)} · ${fmtDur(it.mins)}` }) : null));
      } else {
        const st = new Date(it.ev.start.dateTime);
        col.append(el("div", { class: "blk" + (it.declined ? " declined" : ""), style: `${style};--c:${it.color}`, title: it.ev.summary || "", onclick: (ev) => openEventPop(it.ev, ev.currentTarget) },
          el("div", { class: "b-title", text: it.ev.summary || "(busy)" }), h > 30 ? el("div", { class: "b-time", text: fmtTime(st) }) : null));
      }
    }
    for (const { items, first } of overflow.values()) {
      const hidden = items.filter((x) => x.lane >= 2).length;
      // Sits at the bottom right of the overlapping stretch, clear of the titles at the top.
      const end = Math.min(Math.max(...items.map((x) => x.e)), H1 * 60), st = Math.max(Math.min(...items.map((x) => x.s)), H0 * 60);
      if (end <= st) continue;
      const top = Math.max(((st - H0 * 60) / 60) * PX, ((end - H0 * 60) / 60) * PX - 22);
      col.append(el("button", { type: "button", class: "lanemore", style: `top:${top}px`, text: `+${hidden}`, title: `${hidden} more at this time`, "aria-label": `${hidden} more at this time`, onclick: (ev) => { ev.stopPropagation(); openOverflowPop(items, ev.currentTarget); } }));
    }
    if (k === tk) {
      const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
      if (m >= H0 * 60 && m <= H1 * 60) col.append(el("div", { class: "now", style: `top:${((m - H0 * 60) / 60) * PX}px` }));
    }
    wireSlotDrop(col, k);
    col.addEventListener("click", (e) => { if (e.target === col) openSlotPop(k, slotFromEvent(col, e, true), e); });
    return col;
  });
  const body = el("div", { class: "wk-row wk-body" }, hours, cols);
  const scroll = el("div", { class: "wk-scroll" }, body);
  week.replaceChildren(head, allday, ...(strip ? [strip] : []), scroll);
  // On a computer the whole day is squeezed to fit the space, so there is nothing to scroll.
  const want = fitHours() ? Math.max(18, Math.min(52, Math.floor((scroll.clientHeight / (H1 - H0)) * 10) / 10)) : 52;
  if (scroll.clientHeight > 0 && Math.abs(want - S.px) > 0.4 && !renderWeek._fit) { S.px = want; renderWeek._fit = true; renderWeek(); renderWeek._fit = false; return; }
  if (prevScroll != null && S.scrolled) scroll.scrollTop = prevScroll;
  else { const target = Math.max(0, (Math.min(new Date().getHours(), 17) - 1 - H0)) * PX; scroll.scrollTop = target; S.scrolled = true; }
}

// A compact to-do for the optional "first three" strip under the all-day events.
function taskChip(t) {
  const c = el("div", { class: "chip task-chip", style: `--c:${projColor(t)}`, draggable: "true", title: t.content, onclick: (e) => openTaskPop(t, e.currentTarget) },
    el("button", { class: "chk mini", style: `--prio:${PRIO[t.priority] || projColor(t)}`, "aria-label": `Complete ${t.content}`, title: "Complete", onclick: (e) => { e.stopPropagation(); completeTask(t); } }),
    el("span", { text: t.content }));
  wireDrag(c, t);
  return c;
}
const dayTasks = (k) => liveTasks().filter((t) => { const w = taskWhen(t); return w && !w.timed && w.day === k; }).sort(sortTasks);
// The day's open to-dos: check them off here, or drag one by its handle onto a time slot.
function openDayTasksPop(k, anchor) {
  const list = dayTasks(k), d = parseDay(k);
  fillPop(
    el("h3", { text: k === todayKey() ? "Today" : d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }) }),
    el("div", { class: "meta", text: list.length ? `${list.length} open task${list.length === 1 ? "" : "s"}. Drag one onto a time slot to block it.` : "No open tasks on this day." }),
    list.length ? el("ul", { class: "tasks" }, list.map((t) => taskRow(t, { grip: true }))) : null);
  placePop(anchor);
}
// Everything that overlaps in one cluster, for the "+N" on a busy stretch of a day.
function openOverflowPop(items, anchor) {
  const sorted = [...items].sort((a, b) => a.s - b.s || a.lane - b.lane);
  const hm = (m) => fmtTime(new Date(2000, 0, 1, 0, m));
  const title = (it) => (it.kind === "event" ? it.ev.summary || "(busy)" : it.list?.length > 1 ? `${it.list.length} done` : it.t.content);
  fillPop(
    el("h3", { text: `${sorted.length} at the same time` }),
    el("div", { class: "meta", text: `${hm(Math.min(...sorted.map((x) => x.s)))} to ${hm(Math.max(...sorted.map((x) => x.e)))}` }),
    el("ul", { class: "pick" }, sorted.map((it) => el("li", null,
      el("button", { type: "button", onclick: () => (it.kind === "event" ? openEventPop(it.ev, anchor) : it.kind === "task" ? openTaskPop(it.t, anchor) : openDonePop(it.list ? it : { ...it, list: [it.t] }, anchor)) },
        el("i", { class: "dot", style: `background:${it.kind === "event" ? it.color : projColor(it.t)}` }), el("span", { text: title(it) }), el("small", { text: `${hm(it.s)} to ${hm(it.e)}` }))))));
  placePop(anchor);
}

function render() {
  renderClock(); renderStatus(); renderBanner(); renderSide(); renderLegend(); renderDumpPickers(); renderWeek(); renderMonth();
}

// ---------- month view (the month and the week in one view) ----------
const inMonthView = () => document.body.dataset.view === "month";
function gotoDay(k, openWeek) {
  const d = parseDay(k);
  const off = Math.round((mondayOf(d) - mondayOf(new Date())) / (7 * 864e5)), same = off === S.weekOffset;
  S.weekOffset = off; S.selDay = k;
  if (openWeek) { S.monthCursor = null; S.scrolled = false; setView("cal"); }
  render(); if (!same) { loadGoogle(); reloadCompleted(); }
}
function monthData() {
  const per = {};
  const add = (k, it) => (per[k] = per[k] || []).push(it);
  for (const ev of S.mEvents) {
    const color = ev._cal.backgroundColor || "#82b2c0";
    if (ev.start?.date) { let d = parseDay(ev.start.date); const end = parseDay(ev.end?.date || ev.start.date); let n = 0; do { add(dayKey(d), { kind: "event", ev, color, sort: "0", title: ev.summary || "(busy)" }); d = addDays(d, 1); } while (d < end && ++n < 42); }
    else if (ev.start?.dateTime) { const st = new Date(ev.start.dateTime); add(dayKey(st), { kind: "event", ev, color, sort: "1" + fmtLocal(st), time: fmtTime(st), title: ev.summary || "(busy)" }); }
  }
  for (const t of liveTasks()) {
    const w = taskWhen(t); if (!w) continue;
    add(whenDay(w), { kind: "task", t, color: projColor(t), sort: w.timed ? "1" + fmtLocal(w.start) : "2", time: w.timed ? fmtTime(w.start) : "", title: t.content });
  }
  for (const k in per) per[k].sort((a, b) => a.sort.localeCompare(b.sort));
  return per;
}
function monthCells(per, mini) {
  const ms = monthStart(), gs = monthGridStart(), tk = todayKey(), ws = dayKey(weekStart()), we = dayKey(addDays(weekStart(), 6));
  const weeks = dayKey(addDays(gs, 35)) > dayKey(new Date(ms.getFullYear(), ms.getMonth() + 1, 0)) ? 5 : 6;
  const nShow = IPAD || (fitHours() && innerHeight < 1000) ? 1 : 2;
  return [...Array(weeks * 7)].map((_, i) => {
    const d = addDays(gs, i), k = dayKey(d), items = per[k] || [];
    const cls = "mcell" + (d.getMonth() !== ms.getMonth() ? " out" : "") + (k === tk ? " today" : "") + (k >= ws && k <= we ? " inweek" : "") + (k === S.selDay ? " sel" : "");
    const label = `${d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}, ${items.length} item${items.length === 1 ? "" : "s"}`;
    const dots = el("span", { class: "mdots" }, items.slice(0, 4).map((it) => el("i", { class: it.kind === "task" ? "ring" : "", style: `--c:${it.color}` })));
    if (mini) return el("button", { type: "button", class: cls, "aria-label": label, onclick: () => { if (!inMonthView()) S.monthCursor = null; gotoDay(k, false); } }, el("b", { text: d.getDate() }), dots);
    return el("div", { class: cls, "data-day": k, role: "button", tabindex: "0", "aria-label": label,
      onclick: () => gotoDay(k, isCombo()),
      onkeydown: (e) => { if (e.key === "Enter") gotoDay(k, false); } },
      el("div", { class: "mhead" }, el("b", { text: d.getDate() }), items.length > nShow ? el("span", { class: "mmore", text: `+${items.length - nShow}` }) : null), dots,
      el("div", { class: "mitems" }, items.slice(0, nShow).map((it) => el("div", { class: "mitem" + (it.kind === "task" ? " task" : ""), style: `--c:${it.color}`, title: it.title, text: (it.time ? it.time.replace(":00", "").replace(" ", "").toLowerCase() + " " : "") + it.title }))));
  });
}
function renderMonth() {
  const ms = monthStart(), per = monthData();
  const name = ms.toLocaleDateString([], { month: "long", year: "numeric" });
  const dow = () => [...Array(7)].map((_, i) => el("span", { class: "mdow", text: addDays(mondayOf(new Date()), i).toLocaleDateString([], { weekday: "narrow" }) }));
  $("miniLabel").textContent = name;
  $("miniGrid").replaceChildren(...dow(), ...monthCells(per, true));
  // The month sits on top and the week you picked sits right under it, so everything is in view at once.
  const mv = $("monthView"), ww = $("weekWrap"), on = inMonthView();
  mv.hidden = !on;
  const home = on ? $("weekSlot") : mv.parentNode;
  if (ww.parentNode !== home) { on ? home.append(ww) : home.insertBefore(ww, mv); S.scrolled = false; renderWeek(); }
  // With the to-dos under the calendar, lead with the lists you schedule from; quick add and the top three follow.
  const side = $("side"), combo = isCombo();
  if (side.dataset.combo !== String(combo)) {
    side.dataset.combo = String(combo);
    if (combo) side.append($("dumpCard"), $("top3Card"));
    else { side.insertBefore($("top3Card"), $("todayCard")); side.insertBefore($("dumpCard"), $("todayCard")); }
  }
  if (!on) return;
  $("weekLabel").textContent = name;
  const wsd = weekStart(), wed = addDays(wsd, 6);
  $("weekSlotLabel").textContent = `Week of ${wsd.toLocaleDateString([], { month: "long", day: "numeric" })} – ${wed.toLocaleDateString([], { month: wsd.getMonth() === wed.getMonth() ? undefined : "long", day: "numeric" })}`;
  const grid = $("monthGrid"); grid.replaceChildren(...dow(), ...monthCells(per, false));
  grid.querySelectorAll(".mcell").forEach((c) => wireDayDrop(c, c.dataset.day));
  renderWeek(); // the month above has its final height now, so size the week to the space that is left
}
// ---------- drag and drop ----------
let dragTask = null;
const dragDur = (t) => (taskWhen(t)?.timed ? taskWhen(t).mins : S.durs[t.id] || 60); // a fresh block is one hour
function clearDragMarks() { document.querySelectorAll(".ghost").forEach((g) => g.remove()); document.querySelectorAll(".over").forEach((c) => c.classList.remove("over")); }
function showGhost(col, clientY, t) {
  const m = slotFromEvent(col, { clientY }), dur = dragDur(t);
  let gh = col.querySelector(".ghost");
  if (!gh) { clearDragMarks(); gh = el("div", { class: "ghost" }); col.append(gh); }
  gh.style.top = ((m - S.hours.start * 60) / 60) * S.px + "px";
  gh.style.height = (dur / 60) * S.px - 2 + "px";
  gh.textContent = fmtTime(new Date(2000, 0, 1, 0, m));
  col.classList.add("over");
}
function dropOnSlot(col, clientY, t) {
  const start = parseDay(col.dataset.day); start.setMinutes(slotFromEvent(col, { clientY }));
  scheduleTask(t, start, dragDur(t));
}
function wireDrag(node, t) {
  node.addEventListener("dragstart", (e) => {
    dragTask = t; node.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", String(t.id)); } catch {}
    // Dragging out of a popover: let the calendar under it take the drop.
    const pop = node.closest(".pop"); if (pop) setTimeout(() => pop.classList.add("ghosted"), 0);
  });
  node.addEventListener("dragend", (e) => {
    node.classList.remove("dragging"); dragTask = null; clearDragMarks();
    const pop = node.closest(".pop"); if (pop) { pop.classList.remove("ghosted"); if (e.dataTransfer.dropEffect !== "none") closePop(); }
  });
  wireTouchDrag(node, t);
}
// Touch screens: press and hold a task for a moment, then slide it onto a time slot (or a day) and let go.
function wireTouchDrag(node, t) {
  let st = null;
  const target = (x, y) => { const e = document.elementFromPoint(x, y); return { col: e?.closest(".col[data-day]"), cell: e?.closest(".wk-allday .cell[data-day], .wk-head .cell[data-day], .wk-tasks .cell[data-day], .month-grid .mcell[data-day]") }; };
  const place = (x, y) => { st.chip.style.transform = `translate(${Math.round(x + 12)}px, ${Math.round(y - 44)}px)`; };
  node.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || e.target.closest("button, a, input, select, .rz")) return;
    const p = e.touches[0];
    const mine = (st = { x: p.clientX, y: p.clientY, on: false });
    st.timer = setTimeout(() => {
      if (st !== mine) return;
      st.on = true; dragTask = t; node.classList.add("dragging"); closePop();
      st.chip = el("div", { class: "dragchip", text: t.content }); document.body.append(st.chip); place(st.x, st.y);
      try { navigator.vibrate?.(8); } catch {}
    }, 300);
  }, { passive: true });
  node.addEventListener("touchmove", (e) => {
    if (!st) return;
    const p = e.touches[0];
    if (!st.on) { if (Math.hypot(p.clientX - st.x, p.clientY - st.y) > 9) { clearTimeout(st.timer); st = null; } return; }
    e.preventDefault(); place(p.clientX, p.clientY);
    const { col, cell } = target(p.clientX, p.clientY);
    if (col) showGhost(col, p.clientY, t); else { clearDragMarks(); if (cell) cell.classList.add("over"); }
  }, { passive: false });
  const end = (e) => {
    const cur = st; st = null; if (!cur) return;
    clearTimeout(cur.timer); if (!cur.on) return;
    cur.chip.remove(); node.classList.remove("dragging"); dragTask = null;
    const p = e.changedTouches[0], { col, cell } = target(p.clientX, p.clientY);
    clearDragMarks();
    if (e.type !== "touchend") return;
    e.preventDefault();
    if (col) dropOnSlot(col, p.clientY, t); else if (cell) moveTaskToDay(t, cell.dataset.day);
  };
  node.addEventListener("touchend", end); node.addEventListener("touchcancel", end);
  node.addEventListener("contextmenu", (e) => { if (st) e.preventDefault(); });
}
// Drag the bottom edge of a block to make it longer or shorter (mouse, pen or finger), in 15-minute steps.
let resizing = false;
function wireResize(b, it) {
  const h = el("div", { class: "rz", title: "Drag to change length", "aria-hidden": "true" });
  let y0 = 0, mins = it.mins;
  const maxMins = S.hours.end * 60 - it.s;
  const move = (e) => {
    mins = Math.max(15, Math.min(maxMins, Math.round((it.mins + ((e.clientY - y0) / S.px) * 60) / 15) * 15));
    b.style.height = Math.max((mins / 60) * S.px - 2, 12) + "px";
    let lbl = b.querySelector(".b-time"); if (!lbl) { lbl = el("div", { class: "b-time" }); b.append(lbl); }
    lbl.textContent = `${fmtTime(it.start)} · ${fmtDur(mins)}`;
  };
  h.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    y0 = e.clientY; resizing = true; b.draggable = false; b.classList.add("resizing");
    h.setPointerCapture(e.pointerId);
    h.addEventListener("pointermove", move);
  });
  const end = (e) => {
    if (!b.classList.contains("resizing")) return;
    h.removeEventListener("pointermove", move); b.classList.remove("resizing"); b.draggable = true;
    setTimeout(() => (resizing = false), 0);
    if (e.type === "pointerup" && mins !== it.mins) scheduleTask(it.t, it.start, mins); else if (mins !== it.mins) renderWeek();
  };
  h.addEventListener("pointerup", end); h.addEventListener("pointercancel", end);
  h.addEventListener("click", (e) => e.stopPropagation());
  b.append(h);
}
function slotFromEvent(col, e, floor) {
  const PX = S.px, r = col.getBoundingClientRect(), q = ((e.clientY - r.top) / PX) * 60 / (floor ? 30 : 15);
  const mins = S.hours.start * 60 + (floor ? Math.floor(q) * 30 : Math.round(q) * 15);
  return Math.max(S.hours.start * 60, Math.min(mins, S.hours.end * 60 - 15));
}
function wireSlotDrop(col, k) {
  col.addEventListener("dragover", (e) => { if (!dragTask) return; e.preventDefault(); showGhost(col, e.clientY, dragTask); });
  col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) { col.querySelector(".ghost")?.remove(); col.classList.remove("over"); } });
  col.addEventListener("drop", (e) => { if (!dragTask) return; e.preventDefault(); const t = dragTask; clearDragMarks(); dropOnSlot(col, e.clientY, t); });
}
function wireDayDrop(cell, k) {
  cell.addEventListener("dragover", (e) => { if (!dragTask) return; e.preventDefault(); cell.classList.add("over"); });
  cell.addEventListener("dragleave", () => cell.classList.remove("over"));
  cell.addEventListener("drop", (e) => { if (!dragTask) return; e.preventDefault(); cell.classList.remove("over"); moveTaskToDay(dragTask, k); });
}

// ---------- popovers ----------
function placePop(anchor) {
  const pop = $("pop"); pop.hidden = false;
  const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = r.right + 8; if (left + pw > innerWidth - 16) left = Math.max(16, r.left - pw - 8);
  if (left < 16 || innerWidth < 600) left = Math.max(16, (innerWidth - pw) / 2);
  let top = Math.min(Math.max(16, r.top), innerHeight - ph - 16);
  pop.style.left = left + "px"; pop.style.top = Math.max(16, top) + "px";
}
function fillPop(...kids) { $("pop").replaceChildren(...kids.filter((k) => k != null && k !== false)); }
function closePop() { $("pop").hidden = true; }
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closePop(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || $("settings").open || !$("setup").hidden) return;
  const k = e.key.toLowerCase();
  if (k === "n") { e.preventDefault(); if (document.body.dataset.view === "cal" && isNarrow()) setView("tasks"); $("dumpInput").focus(); }
  else if (k === "t") $("thisWeek").click();
  else if (k === "r") refreshAll();
  else if (k === "m") setView(inMonth() ? "cal" : "month");
  else if (e.key === "ArrowLeft") (visibleDays() === 7 || inMonth() ? $("prevWeek").click() : shiftDay(-1));
  else if (e.key === "ArrowRight") (visibleDays() === 7 || inMonth() ? $("nextWeek").click() : shiftDay(1));
});
document.addEventListener("pointerdown", (e) => { const p = $("pop"); if (!p.hidden && !p.contains(e.target)) closePop(); });

function timeOptions(sel) {
  const out = [];
  for (let m = S.hours.start * 60; m < S.hours.end * 60; m += 15) out.push(el("option", { value: m, selected: m === sel, text: fmtTime(new Date(2000, 0, 1, 0, m)) }));
  return out;
}
function openTaskPop(t, anchor) {
  const w = taskWhen(t), ws = weekStart(), tk = todayKey();
  const dayOpts = [...new Set([tk, ...[...Array(14)].map((_, i) => dayKey(addDays(ws, i)))])].sort();
  const curDay = w ? whenDay(w) : S.selDay || tk;
  if (!dayOpts.includes(curDay)) dayOpts.unshift(curDay);
  const curMin = w?.timed ? Math.round((w.start.getHours() * 60 + w.start.getMinutes()) / 15) * 15 : Math.max(S.hours.start * 60, Math.min(Math.ceil((new Date().getHours() * 60 + new Date().getMinutes()) / 15) * 15, S.hours.end * 60 - 60));
  const curDur = w?.timed ? w.mins : S.durs[t.id] || 60;
  const durs = [...new Set([15, 30, 45, 60, 90, 120, 180, 240, curDur])].sort((a, b) => a - b);
  const daySel = el("select", { id: "popDay" }, dayOpts.map((d) => el("option", { value: d, selected: d === curDay, text: d === tk ? "Today" : parseDay(d).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) })));
  const timeSel = el("select", { id: "popTime" }, timeOptions(curMin));
  const durSel = el("select", { id: "popDur" }, durs.map((m) => el("option", { value: m, selected: m === curDur, text: fmtDur(m) })));
  const desc = (t.description || "").trim();
  const meta = [projName(t), w ? (w.timed ? `${parseDay(whenDay(w)).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(w.start)}` : parseDay(w.day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })) : "No date", t.due?.is_recurring ? "repeats " + t.due.string : ""].filter(Boolean).join(" · ");
  fillPop(
    el("h3", { text: t.content }),
    el("div", { class: "meta", text: meta }),
    desc ? el("div", { class: "desc", text: desc }) : null,
    el("div", { class: "grid3" },
      el("label", null, "Day", daySel), el("label", null, "Start", timeSel), el("label", null, "Length", durSel)),
    el("div", { class: "actions" },
      el("button", { class: "btn btn-accent", text: w?.timed ? "Move block" : "Block time", onclick: () => { const s = parseDay(daySel.value); s.setMinutes(+timeSel.value); closePop(); scheduleTask(t, s, +durSel.value); } }),
      el("button", { class: "btn", text: "Complete", onclick: () => { closePop(); completeTask(t); } }),
      w && whenDay(w) !== tk ? el("button", { class: "btn", text: "Move to today", onclick: () => { closePop(); moveTaskToDay(t, tk); } }) : null,
      w?.timed ? el("button", { class: "btn", text: "Remove time", title: "Keep the day, drop the time block", onclick: () => { closePop(); moveTaskToDay(t, whenDay(w), true); } }) : null,
      el("a", { class: "btn btn-ghost", href: `https://app.todoist.com/app/task/${encodeURIComponent(t.id)}`, target: "_blank", rel: "noopener", text: "Open in Todoist" })),
  );
  placePop(anchor);
}
// Tap (or click) an empty spot on the calendar to block a task there. This is the main way to plan on a phone,
// where drag and drop isn't available.
function openSlotPop(k, mins, e) {
  const start = parseDay(k); start.setMinutes(mins);
  const tk = todayKey();
  const cands = liveTasks().filter((t) => { const w = taskWhen(t); return !w || !w.timed; })
    .map((t) => { const w = taskWhen(t); const d = w ? whenDay(w) : null; return { t, rank: d === k ? 0 : d && d < tk ? 1 : d === tk ? 2 : !d ? 3 : 4 }; })
    .sort((a, b) => a.rank - b.rank || b.t.priority - a.t.priority).slice(0, 12);
  const durSel = el("select", { "aria-label": "Length" }, [15, 30, 45, 60, 90, 120, 180].map((m) => el("option", { value: m, selected: m === 60, text: fmtDur(m) })));
  const input = el("input", { type: "text", placeholder: "Or type a new task", "aria-label": "New task for this time" });
  const label = ["Today's, overdue, no date", "Overdue", "Today", "No date", "Later this week"];
  fillPop(
    el("h3", { text: `${parseDay(k).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(start)}` }),
    el("label", { class: "inline" }, "Block for", durSel),
    cands.length ? el("ul", { class: "pick" }, cands.map(({ t, rank }) => el("li", null,
      el("button", { type: "button", onclick: () => { closePop(); scheduleTask(t, start, +durSel.value); } },
        el("i", { class: "dot", style: `background:${projColor(t)}` }), el("span", { text: t.content }), el("small", { text: rank === 0 ? "this day" : label[rank] }))))) : el("p", { class: "hint", text: "No unscheduled tasks. Add one below." }),
    el("form", { class: "dump-row", onsubmit: async (ev) => {
      ev.preventDefault(); const v = input.value.trim(); if (!v || !S.todoistToken) return;
      input.disabled = true;
      try { const t = await td("tasks/quick", { json: { text: v } }); closePop(); if (t?.id) { S.tasks.push(t); scheduleTask(t, start, +durSel.value); } }
      catch (err) { input.disabled = false; toast(err.message || "Couldn't add that task."); }
    } }, input, el("button", { class: "btn btn-accent", type: "submit", text: "Add" })),
  );
  const a = el("span", { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
  document.body.append(a); placePop(a); a.remove();
}

function openDonePop(it, anchor) {
  fillPop(
    el("h3", { text: it.list.length === 1 ? "Checked off" : `${it.list.length} tasks checked off` }),
    el("div", { class: "meta", text: `${it.start.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(it.start)}` }),
    el("ul", { class: "tasks" }, it.list.map((t) => el("li", { class: "task done" },
      el("button", { class: "chk on", "aria-label": `Reopen ${t.content}`, title: "Mark not done", onclick: () => { closePop(); reopenTask(t); } }),
      el("div", { class: "t-title", text: t.content }), el("span")))));
  placePop(anchor);
}
function openEventPop(ev, anchor) {
  const allDay = !!ev.start?.date;
  const when = allDay
    ? parseDay(ev.start.date).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })
    : `${new Date(ev.start.dateTime).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(new Date(ev.start.dateTime))} – ${fmtTime(new Date(ev.end.dateTime))}`;
  const join = safeUrl(ev.hangoutLink) || safeUrl(ev.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri);
  const open = safeUrl(ev.htmlLink);
  fillPop(
    el("h3", { text: ev.summary || "(busy)" }),
    el("div", { class: "meta", text: [when, ev._cal.summaryOverride || ev._cal.summary].filter(Boolean).join(" · ") }),
    ev.location ? el("div", { class: "meta", text: ev.location }) : null,
    el("div", { class: "actions" },
      join ? el("a", { class: "btn btn-accent", href: join, target: "_blank", rel: "noopener", text: "Join call" }) : null,
      open ? el("a", { class: "btn", href: open, target: "_blank", rel: "noopener", text: "Open in Google Calendar" }) : null),
  );
  placePop(anchor);
}

// ---------- setup & settings ----------
function renderSetup() {
  $("todoistOk").hidden = !S.todoistToken;
  $("gNeedsClient").hidden = !!S.gClientId && !!CFG.googleClientId;
  if (S.gClientId && !$("gClientInput").value) $("gClientInput").value = S.gClientId;
  $("gConnectSetup").hidden = !S.gClientId || gReady();
  $("gOk").hidden = !gReady();
}
function openSetup() { renderSetup(); $("setup").hidden = false; }
function closeSetup() { $("setup").hidden = true; LS.set(K.skip, true); render(); }

$("todoistForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = $("todoistInput").value.trim(); if (!v) return;
  S.todoistToken = v; LS.set(K.todoist, v); $("todoistInput").value = "";
  await loadTodoist();
  if (S.err.todoist?.code === "auth") { S.todoistToken = ""; LS.del(K.todoist); toast("Todoist didn't accept that token. Copy it again from Settings → Integrations → Developer."); }
  renderSetup();
});
$("gClientForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("gClientInput").value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(v)) { toast("That doesn't look like a client ID. It ends in .apps.googleusercontent.com."); return; }
  S.gClientId = v; LS.set(K.gclient, v); S.gtc = null; gInit(); renderSetup();
});
$("gConnectSetup").addEventListener("click", gConnect);
$("skipSetup").addEventListener("click", closeSetup);

function openSettings() {
  const list = $("calList"); list.replaceChildren();
  if (!S.cals.length) list.append(el("p", { class: "hint", text: gReady() ? "No calendars found." : "Connect Google Calendar to choose calendars." }));
  for (const c of S.cals) {
    if (c.id === S.dashCal) continue;
    const id = "cal_" + c.id.replace(/[^a-z0-9]/gi, "_").slice(0, 60);
    const cb = el("input", { type: "checkbox", id, checked: calVisible(c), onchange: () => setCalVisible(c, cb.checked) });
    list.append(el("label", { class: "check", for: id }, cb, el("span", { class: "swatch", style: `--c:${c.backgroundColor || "#888"}`, "aria-hidden": "true" }), (c.summaryOverride || c.summary || c.id) + (c.primary ? " (main)" : "")));
  }
  $("layoutSel").value = IPAD ? "ipad" : "auto";
  $("tasksInCalSel").value = S.tasksInCal;
  $("mirrorToggle").checked = !!S.mirror;
  $("mirrorAllToggle").checked = !!S.mirrorAll; $("mirrorAllToggle").disabled = !S.mirror;
  $("logDoneToggle").checked = !!S.logDone;
  const hs = $("hStart"), he = $("hEnd");
  hs.replaceChildren(...[...Array(13)].map((_, h) => el("option", { value: h, selected: h === S.hours.start, text: fmtHour(h) })));
  he.replaceChildren(...[...Array(12)].map((_, i) => { const h = 13 + i; return el("option", { value: h, selected: h === S.hours.end, text: h === 24 ? "Midnight" : fmtHour(h) }); }));
  $("gConnect").textContent = gReady() ? "Reconnect Google" : "Connect Google";
  $("signOutHint").textContent = "Removes your Todoist token, Google sign-in and preferences from this browser. Nothing in Todoist or Google changes.";
  $("signOut").dataset.armed = "";
  $("signOut").textContent = "Forget everything on this device";
  $("settings").showModal();
}
$("mirrorToggle").addEventListener("change", (e) => { S.mirror = e.target.checked; LS.set(K.mirror, S.mirror); $("mirrorAllToggle").disabled = !S.mirror; scheduleReconcile(); });
$("layoutSel").addEventListener("change", (e) => {
  IPAD = e.target.value === "ipad"; LS.set("tb.layout", e.target.value);
  document.documentElement.classList.toggle("ipad", IPAD); S.scrolled = false; lastDays = visibleDays(); render();
});
$("tasksInCalSel").addEventListener("change", (e) => { S.tasksInCal = e.target.value; LS.set("tb.tasksInCal", S.tasksInCal); renderWeek(); });
$("logDoneToggle").addEventListener("change", (e) => { S.logDone = e.target.checked; LS.set("tb.logDone", S.logDone); render(); scheduleReconcile(); });
$("mirrorAllToggle").addEventListener("change", (e) => { S.mirrorAll = e.target.checked; LS.set(K.mirrorAll, S.mirrorAll); scheduleReconcile(); });
$("hStart").addEventListener("change", (e) => { S.hours.start = +e.target.value; LS.set(K.hours, S.hours); S.scrolled = false; render(); });
$("hEnd").addEventListener("change", (e) => { S.hours.end = +e.target.value; LS.set(K.hours, S.hours); render(); });
$("gConnect").addEventListener("click", () => { $("settings").close(); gConnect(); });
$("editKeys").addEventListener("click", () => { $("settings").close(); openSetup(); });
$("signOut").addEventListener("click", () => {
  const b = $("signOut");
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Tap again to confirm"; return; }
  try { if (S.gToken && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(S.gToken.t, () => {}); } catch {}
  try { Object.keys(localStorage).filter((k) => k.startsWith("tb.")).forEach((k) => localStorage.removeItem(k)); } catch {}
  location.reload();
});

// ---------- wiring ----------
const inMonth = () => document.body.dataset.view === "month";
function shiftMonth(delta) { const m = monthStart(); S.monthCursor = new Date(m.getFullYear(), m.getMonth() + delta, 1); render(); loadMonth(); reloadCompleted(); }
$("prevWeek").addEventListener("click", () => { if (inMonth()) return shiftMonth(-1); S.weekOffset--; S.monthCursor = null; render(); loadGoogle(); reloadCompleted(); });
$("nextWeek").addEventListener("click", () => { if (inMonth()) return shiftMonth(1); S.weekOffset++; S.monthCursor = null; render(); loadGoogle(); reloadCompleted(); });
$("thisWeek").addEventListener("click", () => { S.weekOffset = 0; S.monthCursor = null; S.selDay = todayKey(); S.scrolled = false; render(); loadGoogle(); reloadCompleted(); });
$("miniPrev").addEventListener("click", () => shiftMonth(-1));
$("miniNext").addEventListener("click", () => shiftMonth(1));
$("refreshBtn").addEventListener("click", refreshAll);
$("settingsBtn").addEventListener("click", openSettings);
$("dumpForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const i = $("dumpInput"), v = i.value.trim(); if (!v) return;
  if (!S.todoistToken) { openSetup(); return; }
  const proj = $("dumpProject").value, when = $("dumpWhen").value;
  LS.set(K.dumpProj, proj); LS.set(K.dumpWhen, when);
  i.disabled = true; const ok = await quickAdd(v, proj, when); i.disabled = false;
  if (ok) i.value = ""; i.focus();
});
// sidebar lists accept drops too (drop on "No date" isn't supported by the API without clearing the date, so we only allow the grid)
let lastDays = visibleDays();
let rzT = null;
window.addEventListener("resize", () => { clearTimeout(rzT); rzT = setTimeout(() => { lastDays = visibleDays(); render(); }, 120); });

// Phone: swipe the calendar left or right to change day (crossing into the next or previous week as needed).
function shiftDay(delta) {
  const d = addDays(parseDay(S.selDay || todayKey()), delta);
  const ws = weekStart();
  if (d < ws || d >= addDays(ws, 7)) { S.weekOffset += delta > 0 ? 1 : -1; S.monthCursor = null; S.selDay = dayKey(d); render(); loadGoogle(); reloadCompleted(); }
  else { S.selDay = dayKey(d); renderWeek(); }
}
let touch = null;
$("week").addEventListener("touchstart", (e) => { if (e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; }, { passive: true });
$("week").addEventListener("touchend", (e) => {
  if (!touch || visibleDays() === 7 || inMonth()) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  if (Math.abs(dx) > 60 && Math.abs(dy) < 45 && Date.now() - touch.t < 600) shiftDay(dx < 0 ? 1 : -1);
  touch = null;
}, { passive: true });

// Phone: bottom tabs switch between the calendar and the task lists.
function setView(v) {
  document.body.dataset.view = v; LS.set("tb.view", v);
  document.querySelectorAll(".mtabs button, .seg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === v || (b.closest(".seg") && b.dataset.view === "cal" && v === "tasks") ? "true" : "false"));
  window.scrollTo(0, 0);
  if (v === "month") loadMonth();
  renderWeek(); renderMonth();
}
document.querySelectorAll(".mtabs button, .seg button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
setView(IPAD && LS.get("tb.view", "cal") === "tasks" ? "cal" : LS.get("tb.view", "cal"));
if ("serviceWorker" in navigator && !EMBED) navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(() => {});

function refreshAll() { loadTodoist(); loadGoogle(); }
async function reloadCompleted() {
  if (!S.todoistToken) return;
  try { S.completed = await loadCompleted(); render(); scheduleReconcile(); } catch {}
}
let lastRefresh = Date.now();
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastRefresh > 60000) { lastRefresh = Date.now(); refreshAll(); } });
setInterval(() => { renderClock(); if (!document.hidden && Date.now() - lastRefresh > 5 * 60000) { lastRefresh = Date.now(); refreshAll(); } }, 15000);
setInterval(() => { if (!document.hidden && !resizing && !dragTask) renderWeek(); }, 60000);

// boot
render();
if (!S.todoistToken && !LS.get(K.skip, false)) openSetup();
loadTodoist();
if (window.google?.accounts?.oauth2) gInit();
loadGoogle();
})();
