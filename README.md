# Ryley's Dungeon

A Dungeon Crawler Carl inspired personal dashboard that runs as a static web app. It shows your Google Calendar (the Schedule), your Todoist work tasks (the Quest Log), a daily AI briefing with commentary (the Announcer), live weather with moon and sun data (the Surface Report), upcoming birthdays and events (Celebrations), bookmarks (Stairwells), and XP, streaks, and achievement pop-ups for cleared quests (Achievements).

Everything runs in your browser. There is no server. API keys stay on each device, and your progress syncs between devices through a private file in your own Google Drive.

## Hosting on GitHub Pages

1. In this repository on GitHub, open **Settings**, then **Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose the `master` branch and the `/ (root)` folder, then click **Save**.
4. After a minute, the site is live at `https://ryleyp.github.io/dashboard/`.

## First-Time Setup

Open the site, then click the key button in the header to open the **Crawler Menu**. You will set up three things.

### 1. Todoist (the Quest Log)

1. In Todoist, open **Settings**, then **Integrations**, then the **Developer** tab.
2. Copy your **API token** and paste it into the Crawler Menu.
3. Pick the project you want to show. Work Tasks is selected by default if it exists.
4. Click **Save Settings**.

Completing a quest in the dashboard completes it in Todoist. Confirmed completions in the selected project earn XP whether you finish them here or directly in Todoist. Province Bosses (priority 1) are worth 50 XP, Borough Bosses 30, Neighborhood Bosses 20, and Mobs 10.

XP tracking begins when you first open this version of the dashboard. Existing XP is preserved; earlier Todoist history is not backfilled because older dashboard completions have no task IDs for reliable duplicate detection. History is checked on launch, every five minutes while open, when returning to the tab, and with **Refresh quests**. Completion timestamps determine the activity day and streak, and recurring completions get separate credit. Deleted or moved tasks do not earn XP merely by disappearing from the list.

Dashboard completions use the same confirmed history as external completions. If Todoist delays or rejects a history request, the quest can still close successfully and XP stays pending until a successful refresh. History is paginated and long absences are split into 30-day requests. A durable completion ledger prevents duplicate XP on refresh or reload and is merged when loading progress from Drive. Google Drive remains a best-effort sync; keep the dashboard current on each device.

### 2. Google Calendar (the Schedule, Celebrations, and cross-device sync)

This takes about ten minutes the first time, and you only do it once.

1. Go to [console.cloud.google.com](https://console.cloud.google.com/) and create a new project. Any name works, for example "Atlas".
2. Open **APIs & Services**, then **Library**. Enable the **Google Calendar API** and the **Google Drive API**.
3. Open **APIs & Services**, then **OAuth consent screen**. Choose **External**, give the app a name, enter your email for the support and developer contact fields, and save.
4. Still on the consent screen, open **Audience** (or **Test users**) and add your own Gmail address as a test user. The app stays in testing mode, which is fine for personal use.
5. Open **Credentials**, click **Create credentials**, then **OAuth client ID**. Choose **Web application**.
6. Under **Authorized JavaScript origins**, add `https://ryleyp.github.io`. If you also want to run it locally, add `http://localhost:8080` as well.
7. Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
8. Paste the Client ID into the Crawler Menu and click **Connect Google**. Sign in and allow access. Google will warn that the app is unverified because it is your own test app. Click **Continue**.

The app asks for read-only calendar access and access to its own hidden app folder in Drive, where it keeps a single file with your XP, bookmarks, and calendar choices so every device shows the same progress.

### 3. The Announcer (optional)

Without a key, the Announcer uses a short list of canned lines. For a live briefing written from your actual day:

1. Create an API key at [console.anthropic.com](https://console.anthropic.com/).
2. Paste it into the Crawler Menu. The model defaults to `claude-opus-5-5`.

The key is stored only in this browser and is sent directly from your browser to Anthropic. Do not use this on a shared or public computer.

### Weather

In the Crawler Menu, type your city and click **Find**. Weather comes from Open-Meteo and needs no key.

## Week Planner

Open it with the calendar button in the dashboard header, or go straight to `https://ryleyp.github.io/dashboard/planner/`. It puts every open Todoist task and your Google calendars on one Monday-to-Sunday grid so you can time-block your week:

- **Today's non-negotiables:** star up to three tasks for today. Stars are kept per day on that device.
- **Task dump:** type a task and it goes to Todoist through quick add, so `call dentist tomorrow 2pm p1` works. The **Add to** and day pickers fill in the project and date when the text doesn't say them; a `#project` or date typed in the text wins.
- **Today's tasks:** what's due today, with anything you've already finished shown crossed out. Tap a filled checkbox to reopen a task.
- **Meetings:** today's Google Calendar events in order, with a **Join** button for video calls.
- **Overdue and Plan your week:** drag any task onto a time slot to block it, onto the all-day row to move it to that day, or tap it to pick a day, start time and length. Overdue tasks also get a **Today** button.
- **Checkboxes on the calendar:** every Todoist block and all-day task chip has a checkbox, so you can complete it right from the grid. Finished blocks stay on the calendar crossed out.
- **Resize a block:** drag the bottom edge of a Todoist block to make it longer or shorter in 15-minute steps. The new length is saved to Todoist. To take a task off the clock but keep its day, tap it and choose **Remove time**.
- **Progress bar:** Today's tasks shows how much of today is done.
- **Keyboard shortcuts:** **N** new task, **T** today, **R** refresh, and the arrow keys to change week.
- **Finished tasks leave a mark:** when a task with no time block is checked off, a 5-minute ✓ mark appears starting at that moment, in the planner and on Google Calendar (it doesn't show you as busy). It works wherever the task was completed: here, in Todoist, or by an automation. Tasks checked off within the same five minutes share one mark that lists them all. Turn it off with **Settings → Mark finished tasks on the calendar**.
- **The "dashboard" calendar:** time blocks and ✓ marks go on a separate Google calendar named `dashboard`, so you can hide them from your everyday calendar view. The planner creates it the first time (Google asks for one extra permission, to make and manage calendars the app creates) or uses one you already have with that name. Blocks made earlier on your main calendar are moved over.
- **Drag and drop:** drag any to-do onto the calendar to block an hour for it. On an iPad or other touch screen, press and hold the task for a moment, then slide it onto a time slot and let go.
- **Calendar chips:** the row above the grid shows each Google calendar. Tap one to hide or show it.
- **Two-way Google Calendar sync:** with **Settings → Also put each time block on my Google Calendar** on (the default), each block becomes a busy event on your main calendar, tagged with its Todoist task. Every refresh brings those events back in line with Todoist, whether you changed the task here or in Todoist itself: moved or resized tasks move their event, completed tasks keep their event with a ✓ in front, and unscheduled or deleted tasks have their event removed. Turn on **Also add tasks I give a time in Todoist itself** to give every timed Todoist task in the week an event, not only the ones you block here.
- Each day header shows meeting time and blocked task time for that day.

### Month and Week Together

Inspired by paper planners that keep the month in view while you plan the week:

- **Mini month:** on a computer, a small month sits above your task lists with the week you're viewing highlighted. Dots mark days with events (filled) and tasks (outlined). Click any day to jump to that week.
- **Month view:** switch with the **Week / Month** toggle (or the **Month** tab on a phone, or press **M**). The whole month sits on top and the week you pick sits right under it as a full time grid, so everything is in view at once. Click any day in the month to bring up its week; drag a task onto a day to move it there. On a phone, the month shows dots and the day you tap opens underneath.

On a computer, both views fit the window so there is nothing to scroll: the day's hours shrink or stretch to fill the space. If the hours feel tight, narrow **Day starts** and **Day ends** in Settings. The side panel fits too: on a wide window it splits into two columns (clock, mini month, today's three and task dump on the left; today's tasks, meetings, overdue and plan your week on the right), and a long list scrolls inside its own card.

### Putting it in Notion

In a Notion page, type `/embed`, paste `https://ryleyp.github.io/dashboard/planner/`, and stretch the block to full width and about 900 pixels tall. Inside Notion the planner hides the dashboard link and the clock to save room (add `?embed` to the address to get the same layout anywhere).

Browsers keep an embedded page's storage separate from the same page opened in its own tab, so the first time you use it inside Notion you'll enter your Todoist token and connect Google once more. If Notion blocks the Google sign-in pop-up, use the planner in its own tab or the Notion desktop app instead.

The planner reuses the Todoist token and Google client ID saved by the dashboard on the same device, so there is nothing new to enter. Google asks for one extra permission the first time you click **Connect Google**: it needs to create and edit events (the dashboard itself stays read-only). Tokens stay in the browser, like the rest of the dashboard.

### On Your Phone and Tablet

- **Phones** show one day at a time. Swipe left or right on the calendar (or tap the day strip) to change days. The bar at the bottom switches between **Calendar** and **Tasks**, and the Tasks button shows how many tasks are due today or overdue.
- **Tablets** show three days at a time, with the same bottom bar.
- **Computers** show the whole week with the task lists beside it.
- **Tap any empty time slot** to block a task there: pick from today's, overdue and undated tasks, or type a new one. This works on a computer too, and it's the easiest way to plan on a phone, where drag and drop isn't available.
- **iPad layout:** made for an iPad mini and switched on automatically the first time you open the planner on an iPad. It uses bigger touch targets and keeps the calendar and your to-dos on one screen so you can time-block without switching tabs. Held sideways, the task lists sit beside the calendar and the Month view shows the month with the week under it. Held upright or in Split View beside another app, the calendar sits on top with Today's tasks, Overdue and Plan your week right under it; in the narrowest Split View the calendar drops to three days. Use the **Week / Month** toggle to switch, and turn the layout on or off for that device in **Settings → Layout**.
- To get an app icon, open `https://ryleyp.github.io/dashboard/planner/` and use **Share → Add to Home Screen** (iPhone) or **Install app** (Android). It opens straight to the planner.

## Appearance and settings export

In the **Crawler Menu**, choose **Dungeon** (dark), **Surface** (light), or **Follow device**. The default **Compact command center** uses a denser desktop grid; **Comfortable** keeps the roomier layout. Both the Schedule and Quest Log have small, independently scrollable content boxes: 220 pixels high on desktop and 200 pixels on mobile. They support keyboard scrolling, and expanded quest details stay inside the box. Mobile retains a single column. Appearance is saved per browser when you click **Save Settings**.

**Export settings JSON** downloads the current menu values, appearance, resolved weather location, bookmarks, and calendar choices in a versioned JSON file. API keys are excluded by default. The optional **Include Todoist and Anthropic API keys** checkbox includes those secrets in plain text; keep that file private. Google access tokens and XP history are never exported. This is an export for inspection or backup, with no import flow yet. To change the exported location, use **Find** to resolve the city first.

## Putting It on Your Phone

- **iPhone (Safari):** open the site, tap the Share button, then **Add to Home Screen**.
- **Android (Chrome):** open the site, tap the menu, then **Install app** or **Add to Home screen**.

The app opens full screen with its own icon and keeps working offline for the parts that do not need live data.

## Running It Locally

Any static file server works. For example:

```
python3 -m http.server 8080
```

Then open `http://localhost:8080/`. Remember to add that origin to your Google OAuth client if you want calendars to load locally.

## Files

- `index.html` is the page.
- `atlas.css` is the styling: a dark dungeon theme by default, with a lighter surface theme when your device prefers light mode.
- `atlas.js` holds UI logic and API calls.
- `dashboard-data.js` handles settings exports, completion-history pagination, and XP ledger accounting.
- `planner/` is the week planner (`index.html`, `style.css`, `app.js`, `config.js`, `manifest.webmanifest`). `planner/logic.js` holds the planner's date math, block layout, resizing and ✓ mark grouping, kept free of the page so it can be tested.
- `manifest.webmanifest` and `sw.js` make it installable as a home-screen app.
- `icons/` holds the app icons.

## Validation

No build step or package installation is required. With Node.js 22 or later:

```sh
node --check atlas.js
node --check dashboard-data.js
node --check sw.js
node --check planner/app.js
node --check planner/logic.js
node --test tests/*.test.js
```

The tests cover external completion credit, duplicate history, recurring tasks, priority mapping, legacy migration, device-ledger merges, pagination, failed requests, and secret exclusion. The planner tests cover Monday week starts, task lengths, due dates, overlapping blocks, grouped ✓ marks, 15-minute resizing, time slot snapping and link safety. Pull requests run these checks in GitHub Actions in two time zones. Each deploy gives the offline cache a new name automatically, so there is no version number to bump by hand. Browser checks should exercise both themes, desktop/mobile widths, settings downloads, and scrolling/expanding long quest lists. Completion-history behavior follows the [Todoist API documentation](https://developer.todoist.com/api/v1/#tag/Tasks/operation/get_completed_tasks_by_completion_date_api_v1_tasks_completed_by_completion_date_get).
