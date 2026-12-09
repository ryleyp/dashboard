/* Timeblock logic with no DOM or network access, so it can be tested in Node.
   The planner loads this before app.js and reads it from window.TimeblockLogic. */
(function (root) {
  "use strict";
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtLocal = (d) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = (d) => { const x = startOfDay(d); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); };
  const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? " " + (m % 60) + "m" : ""}` : `${m}m`);
  const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);

  // A task's length in minutes: Todoist's own duration first, then one saved on this device, then an hour.
  function taskDur(t, durs = {}) {
    const d = t.duration;
    if (d && typeof d === "object" && d.amount) return d.unit === "day" ? d.amount * 1440 : d.amount;
    return durs[t.id] || 60;
  }
  // When a task sits on the calendar: a timed block, an all-day day, or nowhere.
  function dueWhen(t, durs) {
    if (!t.due) return null;
    const raw = t.due.datetime || t.due.date;
    if (!raw) return null;
    if (raw.length > 10) return { timed: true, start: new Date(raw), mins: taskDur(t, durs) };
    return { timed: false, day: raw };
  }

  // Side-by-side lanes for overlapping blocks. Items carry s and e (minutes); each gets lane and lanes.
  function layoutLanes(items) {
    items.sort((a, b) => a.s - b.s || b.e - a.e);
    let cluster = [], clusterEnd = -1;
    const flush = () => { const n = Math.max(...cluster.map((i) => i.lane)) + 1; cluster.forEach((i) => (i.lanes = n)); cluster = []; };
    for (const it of items) {
      if (cluster.length && it.s >= clusterEnd) { flush(); clusterEnd = -1; }
      const used = new Set(cluster.filter((c) => c.e > it.s).map((c) => c.lane));
      let lane = 0; while (used.has(lane)) lane++;
      it.lane = lane; cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
    }
    if (cluster.length) flush();
    return items;
  }

  // Finished tasks with no time block leave a short mark. Tasks finished in the same five minutes share one.
  const DONE_MINS = 5;
  const BUCKET_MS = 5 * 60000;
  const doneBucket = (t) => new Date(Math.floor(new Date(t.completed_at).getTime() / BUCKET_MS) * BUCKET_MS).toISOString();
  function groupDoneMarks(completed, { since, from, to }) {
    const groups = new Map();
    for (const c of completed) {
      if (!c.completed_at || (since && c.completed_at < since)) continue;
      const raw = c.due?.datetime || c.due?.date; if (raw && raw.length > 10) continue;
      const at = new Date(c.completed_at); if (at < from || at >= to) continue;
      const k = doneBucket(c);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    }
    for (const list of groups.values()) list.sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
    return groups;
  }
  function doneMarkBody(key, list) {
    const ids = list.map((c) => c.id).join(",").slice(0, 900);
    const start = new Date(list[0].completed_at);
    const names = list.map((c) => c.content);
    return {
      summary: list.length === 1 ? "✓ " + names[0] : (`✓ ${list.length} tasks: ` + names.join(", ")).slice(0, 140),
      description: names.map((n) => "✓ " + n).join("\n") + "\n\nChecked off in Todoist.",
      start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + DONE_MINS * 60000).toISOString() },
      extendedProperties: { private: { tbDone: key, tbIds: ids } },
      reminders: { useDefault: false }, transparency: "transparent",
    };
  }

  // Dragging a block's bottom edge: 15-minute steps, at least 15 minutes, never past the end of the day.
  function resizeMins(baseMins, deltaPx, pxPerHour, maxMins) {
    return Math.max(15, Math.min(maxMins, Math.round((baseMins + (deltaPx / pxPerHour) * 60) / 15) * 15));
  }
  // The minute of the day under a pointer, offsetPx below the top of the grid. Clicks floor to the half hour;
  // drops round to the nearest quarter hour. Always leaves room for a 15-minute block before the day ends.
  function slotMinutes(offsetPx, pxPerHour, hours, floor) {
    const q = (offsetPx / pxPerHour) * 60 / (floor ? 30 : 15);
    const mins = hours.start * 60 + (floor ? Math.floor(q) * 30 : Math.round(q) * 15);
    return Math.max(hours.start * 60, Math.min(mins, hours.end * 60 - 15));
  }

  const api = { pad, dayKey, fmtLocal, startOfDay, addDays, mondayOf, parseDay, fmtDur, safeUrl, taskDur, dueWhen, layoutLanes, DONE_MINS, doneBucket, groupDoneMarks, doneMarkBody, resizeMins, slotMinutes };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TimeblockLogic = api;
})(globalThis);
