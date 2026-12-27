# SOKOGEN Planner: what it does today

*Written Dec 21, 2026 from the code in CySoko/planner at commit `b80eaee` ("Home: expand a day in Coming up"), 173 tests passing. When this doc and the code disagree, the code is right and this doc needs fixing.*

## How to use this doc

There are now four docs, and each answers a different question:

| Doc | Answers | Who changes it |
|---|---|---|
| `docs/north-star.md` | What should the planner do, and why? | Cy only |
| `docs/design-brief.md` | How should it look and feel? | Cy, with Claude |
| **This doc** | What does it actually do right now? | Updated after each batch ships |
| `docs/gap-list.md` | What's left between the North Star and now? | Claude, as items ship |

The point of this one: a design or build prompt should start from what exists, in the same words the code uses. If a prompt says "the Today list" or "the rail card", it should mean exactly the thing described here. Section 9 lists where the code and the earlier docs disagree, and section 10 lists bugs found while writing this.

---

## 1. The planner in one paragraph

A personal planner with three **areas** (School, Life, Projects). Each area holds **items** (deadlines, events, to-dos), and each item can hold a checklist of **steps**. Things come in through one **add box** that guesses where they go, or through the **Inbox** for anything messy. The home page is a **desk**: Today's list on the right, the next six days on a rail to the left, the breathing orb and daily quote above them, then Quick Notes and the three area doors below. It's a static site (GitHub Pages) that reads and writes one Google Sheet through one Apps Script URL, and it keeps working offline.

```
Browser (cysoko.github.io/planner)
   │  GET  ?action=all            → every tab at once
   │  POST {action:'upsert'}      → save changed rows
   │  POST {action:'capture'}     → new Inbox row (page or Siri)
   ▼
Apps Script web app (one fixed /exec URL)
   ▼
Google Sheet "SOKOGEN Planner (Live)": Items · Steps · Inbox · Context · Quotes · Log · Scratch
```

---

## 2. The things in the planner (the nouns)

| Thing | What it is | Lives in | Key facts |
|---|---|---|---|
| **Item** | A task, deadline or event. The "big" thing. | Items tab | Has an area, an optional group, a title, optional description (`notes`), date, time, type, repeat, status, star. |
| **Step** | One line of an item's checklist. | Steps tab | Belongs to one item. Can have its own date, and then it shows up on that day on the home page. |
| **Area** | School, Life or Projects. | Fixed in code | Stored lowercase: `school`, `life`, `projects`. Each has its own color. |
| **Group** | A class, life area or project inside an area (e.g. "Sound · ATLAS 3200", "Housing", "Parallax bike build"). | Context tab (`kind` = class / life / project) | Optional. An item with no group shows under "General" on School and Projects. New groups can be made from the Where picker. |
| **Keyword** | A word that tells the parser where something goes ("ableton" → School/Sound). | Context tab (`kind` = keyword) | Added automatically when you create a group, or offered after you correct a guess in Inbox. |
| **Capture** | Raw text waiting to be sorted. | Inbox tab | Comes from the page ("inbox instead"), Siri, or Claude. Carries the parser's guesses and how sure it was. |
| **Quick Note** | A line in the day's notepad. | Scratch tab | Separate from items. One list per date. Not connected to areas. |
| **Quote** | The daily "always remember" line. | Quotes tab | One per day, rotating by day of year through the active rows. |
| **Correction** | A record of a guess Cy changed. | Log tab | Written on accept, for tuning the parser later. Never shown in the UI. |

**Item types** (shown as tags): `deadline` → "DUE" (or "DUE 14:00"), `event` → the time or "ALL DAY", `do-date` → "TO DO".

**Item status** (always checked with `isOpen()` in `js/model.js`):

| Status | Meaning | Where it shows |
|---|---|---|
| `open` | Not done | Everywhere |
| `done` | Checked off | Stays on its day on the home page, crossed out. Disappears from area pages. |
| `cleared` | Finished and cleared off the lists, kept as a record | Nowhere (no "view completed" yet) |
| `archived` | Deleted by Cy | Nowhere |

---

## 3. Pages

The site has one page with hash routes: `#/` (home), `#/school`, `#/life`, `#/projects`, `#/inbox`. Every page shares the header, the add box and the status bar.

### 3.1 Shared frame

| Part | What it shows / does |
|---|---|
| **Header, left** | SOKOGEN wordmark (Racing Sans One, wide letter-spacing). Links home. |
| **Header, right** | Today as "SUN 12.21" in the display font; under it a live mono clock "dec 2026 · 18:42", plus "· boulder hh:mm" when the device isn't on Denver time. Then the red **+ add task** button and the **dark/light switch**. |
| **Add box** ("palette") | Hidden until opened. See 5.1. |
| **Toast** | A dark pill near the bottom, only for things that can be undone: Deleted, Dismissed, Cleared N, Line deleted. Has "undo" and ✕, fades after 8 s. |
| **Status bar** | Full-width red strip at the bottom, mono, white text: sync state on the left ("● synced", "● saving…", "● offline · 2 changes waiting", "● couldn't reach the Sheet · showing saved copy"), then "inbox N", then "⌘K new task". Routine confirmations ("Added to School · Sound · TUE 12.23", "Moved to MON 12.22") replace the sync text for 6 s. |

### 3.2 Home (`#/`)

Top to bottom, on a laptop:

**Always remember** (full width, right under the header): the breathing orb (red sphere with a ring, four ticks at 12/3/6/9 that light in turn, a small dot orbiting every 16 s, "breathe" label) and the quote of the day. If there are no quotes: "Add quotes in the Quotes tab."

The home page has no boxed panels. Sections sit on the page background, split by thin hairlines, each with a small mono caps label (COMING UP · drag to plan, QUICK NOTES, INBOX & THIS WEEK, AREAS).

**The desk** (full width)

| Part | What it shows | What you can do |
|---|---|---|
| **Today list** (right, wide) | Heading row: "Today" in the display font, the date in red mono, "N planned · N done" on the right (with **clear done** before it once something is checked), over a 2px red rule. Then notebook-style rows (no boxes): checkbox, bold title, "↻N" in amber if it was carried over from N days ago, star and trash (appear on hover), and mono meta on the right: `area · group · TAG`. Steps show as rows with "↳ parent title". Empty: "Nothing due today." | Check off. Click a title to edit it inline. Star / delete on hover. Drag a row to a rail day. "+ add to today" under the list opens the add box with today's date filled in. |
| **Coming up rail** (left, 320px) | Six days, tomorrow through day 6, split by hairlines (no cards). Each: "MON 22 · tomorrow" in mono, a load readout (4 short bars filling up to the open count, then the number; turns School-red at 5+), then up to 3 open titles with an area-colored dot, then "+N more". Empty day: "free". Done items are not shown in the rail. | Click the day header or "+N more" to expand that one day to full rows (one day open at a time). Drag rows between days or onto Today. While dragging, the target gets a dashed blue border, and an empty day reads "drop here". |

**What lands on Today** (from `groupByDay` in `js/model.js`):

1. Open items dated today.
2. Open items dated earlier (overdue), pulled forward, tagged OVERDUE and "↻N".
3. Starred open items from any other date or no date, pinned here with their real date shown in the meta ("DUE THU 12.24").
4. Weekly repeating items whose weekday is today.
5. Dated steps for today, plus overdue undone dated steps.
6. Items checked off today stay, crossed out, at the bottom, including overdue and starred ones that belong to another date. **clear done** clears them (undoable).

**Today's order:** not-done first, then starred, then School → Projects → Life, then timed before untimed (by time), then steps after their area's items, then the order they were added. Days on the rail sort overdue first, then by time.

**The lower band** (two columns, 2 : 1, under a hairline)

| Left (wide) | Right |
|---|---|
| **Quick Notes** (see 3.5), borderless rows. | Label "Inbox & this week", an "Inbox · N to sort →" button, then a **stats strip**: open items this week, deadlines this week, stalled projects. |

**Areas** (full width, last): three **doors** side by side (School, Life, Projects), each with its next dated item, a progress bar (% of steps done across its open items), "N open" and the %. They stack on phones.

### 3.3 Area pages (`#/school`, `#/life`, `#/projects`)

- **Head:** the current area as a 60px title in its color, the other two areas as smaller links beside it (the area switcher). Under it: "N big items · N steps left".
- **Sections:**
  - **School:** "General" (no group) first if any, then one section per class, in Context order. Classes with nothing open are hidden.
  - **Projects:** "General", then one section per project, always shown even when empty. Each has a "Next: <first undone step>" box (or "No next action. Add a step so this keeps moving.") and a purple **stalled** badge when nothing in it has been checked off for 7 days.
  - **Life:** two sections, "Deadlines and plans" and "Every week" (weekly repeats).
- **Cards:** only open items, sorted by date then time. Each card: a day block (weekday + day number, highlighted if within 3 days), ▸ chevron, ★ if starred, title, countdown ("today", "tomorrow", "in 5d", "2d overdue", "weekly", or "no date"; red when late, amber within 3 days), time tag, description, and a progress bar with "2/5".
- **Click a card** to expand it: its steps (checkbox, text, and a date chip you can click to remove the date), an "add step…" field (a date in the text, like "print forms friday", becomes the step's date), and buttons **☆ Star**, **Edit**, **Mark done**.
- No delete on area pages, and no way to edit or delete a step.
- Empty area: "Nothing open in School. Use + add task to start one."

### 3.4 Inbox (`#/inbox`)

- Head: "Inbox" and "N to sort · nothing is filed until you accept it". Newest first.
- **Parser capture card:** the raw text, its source and time ("siri · 2026-12-20 14:05", "syncing…" if not sent yet), then a form already filled with the guesses: Title, Where (picker), Date, Time, Type, and "Add as a step under" (any open item). Fields the parser was unsure about are highlighted amber. If it had a second guess, a small "or Prague?" / "or THU 12.24?" button swaps it in. Buttons: **dismiss** (undoable) and **accept ↵**.
- **Claude suggestion card:** "Claude sorted this into N items:", each with area tag, group, type, date, step count. Buttons: **dismiss** and **accept all**. (The nightly Claude sort that would fill these was dropped, so this only appears if a suggestion is written into the Sheet by hand or in a chat.)
- After an accept where Cy changed the group, a strip offers: Add "lease" as a keyword for Housing? **no** / **add keyword**.
- Empty: "Inbox zero. Everything is filed."

### 3.5 Quick Notes

A notepad for one day, on the home page under the desk. Header: "Quick Notes" plus "SUN 12.21", then **clear done** (only visible when something is checked), ‹ › to step through days (can't go past today), and **today** when looking at another day.

- Type on the empty last line to start a note. Enter makes a new line below. Backspace on an empty line deletes it (with "Line deleted · undo").
- Text saves as you type (short delay) and on blur.
- Past days are read-only for new lines, and each unfinished note gets "→ today", which checks it off there and copies it to today.
- **clear done** hides checked notes (undoable).

---

## 4. Interactions, all in one place

| Action | Where | How | Result | Undo? |
|---|---|---|---|---|
| Add a task | Anywhere | **+ add task**, ⌘K / Ctrl+K, or "+ add to today" | Add box opens (5.1) | — |
| Check off an item | Today list, rail (expanded), area card "Mark done" | Click the checkbox | Status → done, checkbox pops. On the home page it stays crossed out; on area pages it disappears. | Click again |
| Check off a step | Today list, area card | Checkbox | Step done; parent's progress updates | Click again |
| Edit an item | Home: click the title. Area page: Edit button | Inline form: title and description first; "more ▸" shows Date, Time, Type, Where | Enter saves (Shift+Enter = new line in description), Esc closes. Weekly items can't change date. The date shown is always the real one, even for overdue and starred rows. Enter on a button presses that button instead of saving. | No |
| Clear finished tasks | Today list | **clear done** in the heading row | Today's checked items → `cleared` | Yes, toast |
| Star | Home: hover star. Area card: ☆ Star | Toggle | Starred items sit at the top of Today every day until done or unstarred | Click again |
| Delete | Home rows only (hover trash) | Click | Status → archived, "Deleted · undo" toast | Yes, toast |
| Reschedule | Home: Today list and rail | Drag a row onto another day | Date changes, "Moved to MON 12.22" in the status bar. Weekly repeats and starred pins can't be dragged. Laptop only. | No (drag it back) |
| Expand a day | Rail | Click the day header or "+N more" | Shows all of that day's tasks as full rows | Click again |
| Expand an item | Area page | Click the card | Shows steps and actions | Click again |
| Add a step | Expanded area card | Type in "add step…", Enter | New step at the end; a spoken date becomes its date | No |
| Remove a step's date | Expanded area card | Click the date chip | Date cleared | No |
| Accept a capture | Inbox | Fix fields, accept ↵ | Item (or step) created, Inbox row marked accepted, every corrected field logged | No |
| Dismiss a capture | Inbox | dismiss | Row hidden | Yes, toast |
| Make a new group | Any Where picker | Choose "+ new group" / "+ new project", type, add | Context row + matching keyword row | No |
| Switch theme | Header | Switch | Overrides the device setting; switching back to match the device forgets the override | Click again |

---

## 5. Behavior rules

### 5.1 The add box

1. Type or dictate one line. As you type, the parser (the same `Parse.js` the backend runs) guesses title, where, date, time and type, and shows a one-line summary: **Title** — School · Sound • THU 12.24 • deadline.
2. If it can't tell where, area pills appear inline. **more ▸** opens a full form (Title, Where, Date, Time, Type).
3. **Enter / the red button** ("add to Sound ↵") files it straight into Items. The status bar says where it went, and adds "(outside this week)" or "no date, find it on the School page" when that helps.
4. **inbox instead** sends the raw text to Inbox to sort later.
5. Opening the box from an area page presets that area. Opening it from "+ add to today" presets today's date; a date you say ("thursday") wins over it.
6. A paste longer than 3 lines or 2,000 characters can only go to Inbox.
7. "for the <item>, <text>" or "add to <item>: <text>" adds a step under that existing item. A date in the text becomes the step's date.

### 5.2 What the parser understands

| Kind | Examples | Notes |
|---|---|---|
| Where | any keyword in Context | One keyword = sure. Two different places = unsure, with the second as the alternative. One typo allowed in words of 4+ letters (unsure). Keyword words are masked, so "Mountain **Sun**" isn't read as Sunday. |
| When | today, tonight, tomorrow, in 3 days, in two weeks, weekend, next week, dec 4, 4th of dec, 12/4, the 4th, end of month, yesterday, last friday, 2 days ago, next friday, friday | "next week", "next friday" and a weekday that is today are marked unsure, with an alternative. |
| Time | 3pm, 3:30 pm, at 3, noon | A bare "at 1"–"at 7" means afternoon. |
| Type | due / by / deadline / submit / turn in → deadline; meeting, call, shift, class, dinner… or any time → event; work on / start / begin → do-date | Otherwise deadline, marked unsure. |
| Title | What's left after removing date and time words, filler ("I need to", "remind me to", "do the") and a trailing "for <class>" | First letter capitalised. |

### 5.3 Other rules

- **Carried over:** an open item or step dated before today shows on Today with "↻N" (days since its date) and OVERDUE. Its stored date doesn't change.
- **Weekly repeats:** an item with `repeat = weekly` shows on that weekday every week. There's no control in the UI to make one; it's set in the Sheet.
- **Stalled project:** no step checked off in 7 days (or, with no checked steps, created more than 7 days ago).
- **Next action:** the first undone step of the soonest-dated open item in that project.
- **Door progress:** steps done ÷ all steps, across the area's open items.
- **Quote of the day:** active quotes in order, picked by day of year.
- **Never lose input:** typed text in forms, step fields and Quick Notes survives the page's redraws (every 60 s and after every save).

### 5.4 Saving, sync and offline

- Every change shows on screen first, goes into a local queue (`sokogen-queue-v1`), and is sent 0.4 s later. Failed sends stay queued and retry every 30 s, when the browser comes back online, and when the tab becomes visible.
- The last good load is cached (`sokogen-cache-v1`), so the page opens with data even offline.
- The Sheet merges rows by key; the one with the newer `updated` time wins. Stamps are whole seconds, so a second change to the same row within one second is stamped a second later (`stampAfter`).
- A reload that was already on its way when a change was saved can't undo that change on screen.
- Redraws wait until the mouse button is released, so a redraw never swallows a click.
- Theme override is stored in `sokogen-theme-v2`.

---

## 6. Sheet data model

Seven tabs, header in row 1, every cell plain text (`@`). The list in `apps-script/Schema.js` is the source of truth. **Columns are only ever added at the end.**

| Tab | Columns, in order | Merge key |
|---|---|---|
| **Items** | id, area, group, title, date, time, type, repeat, status, notes, created, updated, *starred, order* | id |
| **Steps** | id, itemId, text, done, order, updated, *date* | id |
| **Inbox** | id, text, source, capturedAt, guessArea, guessGroup, guessDate, guessType, confidence, suggestion, status, guessTitle, guessTime, guessParent, alternatives | id |
| **Context** | kind, key, value, active | kind\|key |
| **Quotes** | text, author, active | text |
| **Log** | inboxId, field, guessed, chosen, at | inboxId\|field\|at |
| **Scratch** | id, date, text, done, order, updated, deleted | id |

*Italic columns were added after the Nov 9 handoff.* `Items.order` exists but nothing uses it yet (it's for drag-to-reorder later). `Quotes.author` is loaded but not shown.

Value formats: dates `YYYY-MM-DD`, times `HH:MM` (24 h), timestamps ISO with offset (`2026-12-21T18:42:00-07:00`), booleans TRUE/FALSE. `confidence` and `alternatives` are JSON, e.g. `{"where":"sure","when":"unsure","type":"none"}`. Inbox `status` is `new`, `accepted` or `dismissed`. `source` is `page`, `siri` or `claude`.

**Context defaults:** classes neuro, sound, genai, nvc, geog; life housing, work (Mountain Sun), abroad, gilman; projects plx, sokogen, emoto; ~35 keywords; one rule (weekend Mountain Sun shifts are fixed).

---

## 7. Design system (as built)

### 7.1 Color tokens (`css/tokens.css`)

Dark is the primary design. With no override, the page follows the device's appearance.

| Token | Role | Dark | Light |
|---|---|---|---|
| `--bg` | Page | #080810 | #F3F3F7 |
| `--panel` / `--panel-solid` | Cards, panels | rgba(14,12,24,.85) / #0E0C18 | rgba(255,255,255,.86) / #FFF |
| `--text` / `--text-2` | Text | #F0F0FF / #D6D6EE | #15151F / #2E2E45 |
| `--muted` / `--dim` | Secondary / faded text | #8F8FB8 / #6F6F96 | #5A5A7A / #66667F |
| `--date` | Dates | #A8A8C8 | #5A5A7A |
| `--school` | School | #FF5C6C | #D42A3C |
| `--life` | Life | #4DFF9E | #128A50 |
| `--projects` | Projects, focus ring, drop target | #4DC8FF | #0A6FA8 |
| `--unsure` | Unsure guesses, "↻N" | #FFD27A | #9A6A00 |
| `--stalled` | Stalled badge | #A48BFF | #5A3FE0 |
| `--btn` | Primary button, Today rule and date, active star | #E5323F | #D42A3C |
| `--status-bg` | Status bar | #C8202F | #C8202F |
| `--orb` / `--glow` | Orb, its glow | #FF3B4F / rgba(255,59,79,.45) | #E5323F / rgba(212,42,60,.35) |
| `--line` / `--line-strong` / `--hover` | Hairlines, borders, hover wash | white at 8% / 20% / 4% | navy at 9% / 20% / 4% |
| `--grain` | Film-grain overlay opacity | .035 | .025 |

### 7.2 Type

| Token | Font | Used for |
|---|---|---|
| `--font-display` | Racing Sans One (`font-synthesis: none`) | Wordmark, header date, "Today", page and section titles, door names |
| `--font-body` | IBM Plex Sans 400–700 | Everything else; body is 15px |
| `--font-mono` | IBM Plex Mono | Dates, meta lines, counts, status bar, small buttons |

Key sizes: wordmark 26px, header date 20px, page title 60px, section titles 28–30px, Today heading 30px, Today rows 14px semibold, rail rows 13px, meta 10px.

### 7.3 Shape, motion, layout

- **Radius tokens:** `--r-2` through `--r-20`, plus `--r-pill`. Cards 18, buttons 10; home sections have no radius (no boxes).
- **Motion tokens:** `--t-150` … `--t-600` and `--ease-out` (cubic-bezier(.2,.8,.2,1)). The orb runs a 16 s breathe / tick / orbit loop. Checkbox pop is 150 ms. Everything stops under `prefers-reduced-motion`.
- **Spacing tokens:** `--s-1` … `--s-7` (4, 8, 12, 16, 24, 32, 48px). Home uses them; other pages are still hand-set.
- **Glow:** only the orb glows. Buttons, checkboxes and panels have no glow; the dark `--shadow` is a soft neutral drop.
- **Layout:** max width 1320px. Desk = 300px rail + flexible Today. Lower band = 2 : 1 grid (one column on phones). Areas = three equal columns, one on phones. Buttons are at least 44px tall.
- **Phone (≤ 700px):** the desk flips so Today comes first and the rail wraps into small tiles under it; tighter page padding; smaller titles. Laptop-first for now; the phone design is intentionally not done.

---

## 8. Hard rules

1. **The `/exec` URL never changes.** It's in `js/config.js`. Never create a new deployment. Update the backend only with `npx @google/clasp deploy -i AKfycbwJ2ny0bgtCA9Nsb_ObAF6TA8vdzD1fEiyOOe_8Z_r8IgltbwYzPaLtbt9etKfFfSEW -d "<what changed>"`, and only after Cy says OK. Then Cy opens `<exec URL>?action=all` and checks for `{"ok":true`.
2. **Sheet columns are only added at the end.** Never delete, rename or reorder one. Add in `apps-script/Schema.js`, then Cy reruns `setupSheet`.
3. **Filing:** the add box files directly (Cy is confirming by pressing Enter on a visible guess). Inbox files only what Cy accepts. Claude's suggestions always wait in Inbox. Auto-filing "sure" captures was decided Nov 11 but is **not built**.
4. **Only add what you're sure of** when adding things from Cy's email or files.
5. `npm test` before every commit; logic changes get a test.
6. Colors only in `tokens.css`; fonts only through `--font-*`; motion stops under reduced motion.
7. Backend code is edited only in `apps-script/`; `clasp push` updates the draft, deploy updates the live app.
8. Keep Cy's email private.

---

## 9. Where the Nov 9 handoff doc disagrees with the code

The handoff PDF is a month old. These are the spots where following it would produce the wrong change today.

| Topic | Handoff says | Code does | Which is right |
|---|---|---|---|
| Body and mono fonts | Inter and JetBrains Mono | IBM Plex Sans and IBM Plex Mono | Code (changed Nov 11) |
| Theme | Light default, dark switch | Dark-first; follows the device unless the switch overrides it | Code (decided Nov 11) |
| Filing rule | "Nothing gets filed without Cy confirming it. Captures go to Inbox." | The add box files straight into Items; only "inbox instead", Siri and long pastes go to Inbox | Code (decided Nov 11). The project instructions still carry the old wording too. |
| Items columns | 12 columns, ending at `updated` | 14: adds `starred`, `order` | Code |
| Steps columns | 6, ending at `updated` | 7: adds `date` | Code |
| Steps | Plain checklist | Steps can have dates and show on their day | Code (North Star change) |
| Home page | "quote, orb, This Week, area cards" | The desk (Today list + Coming up rail) replaced This Week on Dec 20 | Code |
| Scratch | "a Today list above Inbox and Areas" | Called **Quick Notes**, with day navigation and "→ today" | Code |
| Orb | "no changing text underneath" | Shows a static "breathe" label under it | Unclear: the label doesn't change, so it may be fine. Cy's call. |
| Task 10 | Nightly Claude sort is an open item | Dropped | Code / CLAUDE.md |
| Statuses | Not mentioned | open / done / cleared / archived | Code |
| Area values | "School, Life or Projects" | Stored lowercase: `school`, `life`, `projects` | Code. Matters when writing to the Sheet by hand. |
| Updating the backend | "Manage deployments → Edit → New version" or clasp | CLAUDE.md says clasp only, never the web editor (and `js/config.js`'s comment still mentions Manage deployments) | CLAUDE.md |
| `appsscript.json` | Not committed yet | Committed | Code |
| Tests | 84 | 173 | Code |

Also older than the code: the design brief's tokens section calls radius and motion "proposed" (they're now real tokens), and its banned list says "no toast notifications for routine success", which the code follows.

---

## 10. Bugs and drift found while writing this

Not fixed (this was read-only). Each is small and would make a one-item prompt.

| # | What's wrong | Where | Why it happened |
|---|---|---|---|
| 1 | **Fixed Dec 23** (Quick Notes left the sidebar). **Quick Notes was invisible on phones.** The phone CSS hid the sidebar copy and showed a `.scratch-slot` that no page ever rendered. | `css/app.css` phone block; `js/views/landing.js` | The slot was styled in Nov but never added to the markup. |
| 2 | **"clear done" for tasks is gone.** The handler `clear-done-week` still exists, but no button calls it since the desk replaced This Week. So nothing can set an item to `cleared`, and done items pile up crossed out on Today. | `js/views/landing.js`; `js/main.js` | The desk prompt didn't mention it, so it was dropped. |
| 3 | **Check-off strikethrough and delete-collapse animations no longer play** on the home page. They target `.wk-card`, and desk rows are `.desk-row`. The checkbox pop still works. | `js/main.js` `toggleItem`, `toggleStep`, `delete-item`; `css/app.css` "card motion" | Same desk change. |
| 4 | **Leftover "this week shared" CSS** (`.wk-*`) is mostly unused now. Only the edit form (`.wk-pop`, `.wk-f`…) and `.wk-col` / `.wk-parent` are still live. | `css/app.css` | Cleanup after the desk. |
| 5 | **Backend still treats `cleared` items as open** when matching "for the X, …" captures to a parent. | `apps-script/Code.js` `doPost` | Known; waiting for the next deploy. |
| 6 | **Only a light `theme-color` meta** (#F3F3F7), so the phone's browser bar stays light in dark mode. Batch 2 planned dark/light metas. | `index.html` | Planned but not in the code. |
| 7 | **Life is two sections** ("Deadlines and plans", "Every week"). The Nov 11 decision and North Star say one flat list. | `js/views/area.js` | Not built yet (gap #26). |
| 8 | **Fixed Dec 23, along with bugs 2 and 3.** Every button was clicked through on a local copy. Editing an overdue or starred task moved it to today; a second edit showed the old title; fast check/uncheck or delete/undo didn't reach the Sheet; new groups and Inbox alternatives weren't picked; area cards had lost their date-box styling. Full list in the pull request. | `js/main.js`, `js/model.js`, `js/views/`, `css/app.css` | Mostly older than the desk. |

## 11. North Star items not built yet

For reference when planning: View completed tasks; Clear finished tasks button (see bug 2); drag to reorder within a list; checked items staying visible on area pages; Life as one flat list; Inbox cards collapsed until tapped; per-day "add task" on every day (only Today has one); edit or delete a step; delete from area pages; swipe to edit and delete on the phone; phone breathe intro; quiet sync dot instead of the status text; Siri capture and auto-filing of sure captures; spacing tokens; quote author.

---

## 12. Writing a prompt from this doc

A prompt that lands cleanly usually names four things, all of which this doc gives you words for:

1. **The thing** by its name here ("the Today list row", "the rail card", "the Where picker").
2. **The state it's in today** (copy the row from sections 3–5).
3. **The change**, described as the new behavior or look, with tokens from section 7.
4. **What must not change** (anything else in the same file, especially drag attributes, `data-act` names and the hard rules).

After it ships, update the matching row here so the next prompt starts from the truth.
