# Timeblock

A week planner that puts your Todoist tasks and Google Calendar on one Monday-to-Sunday grid, so meetings, tasks and focus time each get a real time slot. It runs as a static web app at `https://ryleyp.github.io/dashboard/planner/` (the site root redirects there).

Everything runs in your browser. There is no server. Your Todoist token and Google sign-in stay on each device and are sent only to Todoist and Google.

## Hosting on GitHub Pages

The `Deploy Timeblock to GitHub Pages` workflow publishes the `master` branch on every push. In the repository on GitHub, open **Settings**, then **Pages**, and make sure **Source** is set to **GitHub Actions**.

## First-Time Setup

Open the planner. The setup screen asks for two things.

### Todoist

1. In Todoist, open **Settings**, then **Integrations**, then the **Developer** tab.
2. Copy your **API token** and paste it into the setup screen.

### Google Calendar

This takes about ten minutes the first time, and you only do it once.

1. Go to [console.cloud.google.com](https://console.cloud.google.com/) and create a new project. Any name works.
2. Open **APIs & Services**, then **Library**, and enable the **Google Calendar API**.
3. Open **APIs & Services**, then **OAuth consent screen**. Choose **External**, give the app a name, enter your email for the support and developer contact fields, and save.
4. Still on the consent screen, open **Audience** (or **Test users**) and add your own Gmail address as a test user. The app stays in testing mode, which is fine for personal use.
5. Open **Credentials**, click **Create credentials**, then **OAuth client ID**. Choose **Web application**.
6. Under **Authorized JavaScript origins**, add `https://ryleyp.github.io`. To run it locally too, add `http://localhost:8080`.
7. Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
8. Paste the Client ID into the setup screen (or into `planner/config.js` so every device has it) and click **Connect Google Calendar**. Google will warn that the app is unverified because it is your own test app. Click **Continue**.

The planner reads your calendars, and creates and edits events only on its own calendar named `dashboard` (see below).

## Planning Your Week

- **Today's non-negotiables:** star up to three tasks for today. Stars are kept per day on that device.
- **Task dump:** type a task and it goes to Todoist through quick add, so `call dentist tomorrow 2pm p1` works. The **Add to** and day pickers fill in the project and date when the text doesn't say them; a `#project` or date typed in the text wins.
- **Today's tasks:** what's due today, with anything you've already finished shown crossed out. Tap a filled checkbox to reopen a task.
- **Meetings:** today's Google Calendar events in order, with a **Join** button for video calls.
- **Overdue and Plan your week:** drag any task onto a time slot to block it, onto a day's header to move it to that day, or tap it to pick a day, start time and length. Overdue tasks also get a **Today** button.
- **Day headers:** each day shows its open task count, time in meetings and time blocked for tasks. Click the task count (for example **13 tasks**) to check tasks off or drag one by its handle onto a time slot. **Settings → Layout → Tasks in calendar** switches between **Count only** (the default), **Show first 3** (a row of tasks under the all-day events) and **Hidden**. To-dos never go in the all-day row.
- **All-day row:** all-day events sit on top as compact bars, one bar across the days a multi-day event covers. Out-of-office and day-long events go here too instead of filling the time grid. Past two rows, extra events collapse into **+N more**.
- **Busy stretches:** overlapping events share at most two lanes, so none gets too narrow to read. Anything more sits behind a **+N** that lists them all.
- **Checkboxes on the calendar:** every Todoist block has a checkbox, so you can complete it right from the grid. Finished blocks stay on the calendar crossed out.
- **Resize a block:** drag the bottom edge of a Todoist block to make it longer or shorter in 15-minute steps. The new length is saved to Todoist. To take a task off the clock but keep its day, tap it and choose **Remove time**.
- **Keyboard shortcuts:** **N** new task, **T** today, **M** month, **R** refresh, and the arrow keys to change week.
- **Finished tasks leave a mark:** when a task with no time block is checked off, a 5-minute check mark appears starting at that moment, in the planner and on Google Calendar (it doesn't show you as busy). It works wherever the task was completed: here, in Todoist, or by an automation. Tasks checked off within the same five minutes share one mark. Turn it off with **Settings → Mark finished tasks on the calendar**.
- **The "dashboard" calendar:** time blocks and check marks go on a separate Google calendar named `dashboard`, so you can hide them from your everyday calendar view. The planner creates it the first time or uses one you already have with that name.
- **Two-way Google Calendar sync:** with **Settings → Also put each time block on Google Calendar** on (the default), each block becomes a busy event tagged with its Todoist task. Every refresh brings those events back in line with Todoist: moved or resized tasks move their event, completed tasks keep their event with a check mark, and unscheduled or deleted tasks have their event removed. Turn on **Also add tasks I give a time in Todoist itself** to give every timed Todoist task in the week an event.
- **Calendar colors:** the row above the grid shows each Google calendar; tap one to hide or show it. **Settings → Calendars to show** has the same list with each calendar's color.

## Month and Week Together

Inspired by paper planners that keep the month in view while you plan the week:

- **Mini month:** on a computer, a small month sits above your task lists with the week you're viewing highlighted. Dots mark days with events (filled) and tasks (outlined). Click any day to jump to that week.
- **Month view:** switch with the **Week / Month** toggle (or the **Month** tab on a phone, or press **M**). The whole month sits on top and the week you pick sits right under it as a full time grid, so everything is in view at once. Click any day in the month to bring up its week; drag a task onto a day to move it there. On a phone, the month shows dots and the day you tap opens underneath.

On a computer, both views fit the window so there is nothing to scroll: the day's hours shrink or stretch to fill the space. If the hours feel tight, narrow **Day starts** and **Day ends** in Settings. The side panel fits too: on a wide window it splits into two columns (clock, mini month, today's three and task dump on the left; today's tasks, meetings, overdue and plan your week on the right), and a long list scrolls inside its own card.

## Putting It in Notion

In a Notion page, type `/embed`, paste `https://ryleyp.github.io/dashboard/planner/`, and stretch the block to full width and about 900 pixels tall. Inside Notion the planner hides the clock to save room (add `?embed` to the address to get the same layout anywhere).

Browsers keep an embedded page's storage separate from the same page opened in its own tab, so the first time you use it inside Notion you'll enter your Todoist token and connect Google once more. If Notion blocks the Google sign-in pop-up, use the planner in its own tab or the Notion desktop app instead.

A device that was set up for the old dashboard keeps its saved Todoist token and Google client ID, so there is nothing new to enter there. Tokens stay in the browser.

## On Your Phone and Tablet

- **Phones** show one day at a time. Swipe left or right on the calendar (or tap the day strip) to change days. The bar at the bottom switches between **Calendar** and **Tasks**, and the Tasks button shows how many tasks are due today or overdue.
- **Tablets** show three days at a time, with the same bottom bar.
- **Computers** show the whole week with the task lists beside it.
- **Tap any empty time slot** to block a task there: pick from today's, overdue and undated tasks, or type a new one. This works on a computer too, and it's the easiest way to plan on a phone, where drag and drop isn't available.
- **iPad layout:** made for an iPad mini and switched on automatically the first time you open the planner on an iPad. It uses bigger touch targets and keeps the calendar and your to-dos on one screen so you can time-block without switching tabs. Held sideways, the task lists sit beside the calendar and the Month view shows the month with the week under it. Held upright or in Split View beside another app, the calendar sits on top with Today's tasks, Overdue and Plan your week right under it; in the narrowest Split View the calendar drops to three days. Use the **Week / Month** toggle to switch, and turn the layout on or off for that device in **Settings → Layout**.
- To get an app icon, open `https://ryleyp.github.io/dashboard/planner/` and use **Share → Add to Home Screen** (iPhone) or **Install app** (Android). It opens straight to the planner.

## Running It Locally

Any static file server works. From the repository folder:

```
python3 -m http.server 8080
```

Then open `http://localhost:8080/planner/`. Add that origin to your Google OAuth client if you want calendars to load locally.

## Files

- `planner/` is the app: `index.html`, `style.css`, `app.js`, `config.js` (your public Google client ID) and `manifest.webmanifest`.
- `index.html` at the root sends visitors to `planner/`.
- `sw.js` lets the planner open offline and install as a home-screen app.
- `icons/` holds the app icons.

## Validation

No build step or package installation is required. With Node.js 22 or later:

```sh
node --check planner/app.js
node --check planner/config.js
node --check sw.js
```

Pull requests run these checks in GitHub Actions.
