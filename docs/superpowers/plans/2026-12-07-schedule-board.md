# Schedule Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/schedule` page where admins build the one-day DevFest schedule: halls with their own slots, bands across all halls, and approved talks dragged into slots. Members see it read-only.

**Architecture:** One Firestore doc `meta/schedule` (halls, slots, bands). Pure edit functions in `functions/src/shared/schedule.ts` take a `Schedule` and return a new one (or throw `ScheduleError`). The web applies every edit inside a Firestore transaction on the freshly read doc. Derived views (unplaced talks, warnings, time window) live in `web/src/lib/scheduleView.ts`. The board is drawn on a time axis with native HTML5 drag-and-drop, plus a select-then-"Place here" path.

**Tech Stack:** React 19 + react-router 7 + Vite, Firebase JS SDK 13 (Firestore), vitest 4, Firestore rules tests with `@firebase/rules-unit-testing` (root `npm test`). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-07-schedule-board-design.md`

## Global Constraints

- Branch `feat/schedule-board`. Never add Claude as author or co-author (no `Co-Authored-By` trailer, no "Generated with Claude Code").
- No new npm dependencies.
- Never open the real CSVs in `~/Downloads`, never print real speaker data, never use browser `alert`/`confirm`/`prompt`.
- Times are `"HH:MM"` strings on the single event day; a slot or band must end after it starts and by `23:59`.
- Hall defaults: `slotMinutes` 30, `gapMinutes` 10. Valid ranges: `slotMinutes` 5–480, `gapMinutes` 0–240.
- Rule caps: `halls` ≤ 20, `slots` ≤ 300, `bands` ≤ 30; keys only `halls, slots, bands, updatedAt, updatedBy, updatedByName`.
- "Approved" = `statusOf(reviews, card.id) === 'approved'` and `!card.removedFromSheet`. Slots store the card's `id` (the review id) in `submissionId`; resolve with `cardFor(cards, id)`.
- A `submissionId` appears in at most one slot.
- Exact copy: "Someone just changed this slot", "No longer approved", "Talk missing", "Start from the sheet layout", "Place here", "Add slot", "Add hall", "Add band".
- Admins edit; members read only (no drag handles, no edit buttons).
- Follow `DESIGN.md` tokens and existing page styles; reuse `styles.css` patterns.

## Review Focus

1. Dropping a talk while someone else just filled/emptied that slot: the drop is refused with "Someone just changed this slot"; nothing is overwritten. (Task 2 `place` tests + Task 3 action.)
2. A talk dragged from one slot to another filled slot: the two swap; dragged from the list onto a filled slot: the occupant goes back to the list. Neither ends up in two slots. (Task 2.)
3. Adding a band over slots holding talks, or removing a hall/slot with talks: the page asks first and names the count; talks return to the list. (Task 2 `talksRemovedBy`, Task 5 confirm.)
4. A placed talk later set to maybe/declined, or whose card vanishes: still shown in its slot with "No longer approved"/"Talk missing", counted in the top warning line, and not listed in the side list. (Task 4.)
5. Malformed or partially written `meta/schedule` (missing arrays, a slot pointing to a removed hall, duplicate placements): the board still renders; bad entries are dropped by `readSchedule`. (Task 1.)

---

### Task 1: Schedule types, time helpers and `readSchedule`

**Files:**
- Modify: `functions/src/model.ts` (add the types, at the end)
- Create: `functions/src/shared/schedule.ts`
- Create: `web/src/lib/schedule.ts` (`export * from '../../../functions/src/shared/schedule.ts'`, same as `web/src/lib/cards.ts`)
- Test: `functions/src/shared/schedule.test.ts`

**Interfaces:**
- Produces (model.ts):
  ```ts
  export interface ScheduleHall { id: string; name: string; slotMinutes: number; gapMinutes: number; firstStart: string }
  export interface ScheduleSlot { id: string; hallId: string; start: string; end: string; submissionId: string | null }
  export interface ScheduleBand { id: string; label: string; start: string; end: string }
  export interface Schedule { halls: ScheduleHall[]; slots: ScheduleSlot[]; bands: ScheduleBand[] }
  export interface ScheduleDoc extends Schedule { updatedAt: Ts; updatedBy: string; updatedByName: string } // meta/schedule
  ```
- Produces (shared/schedule.ts): `toMin(t: string): number | null` (valid `"HH:MM"` 00:00–23:59 only), `toTime(min: number): string`, `EMPTY_SCHEDULE: Schedule`, `readSchedule(raw: unknown): Schedule`, `class ScheduleError extends Error`.

- [ ] **Step 1: Write failing tests** in `functions/src/shared/schedule.test.ts`:
  - `toMin('09:05') === 545`, `toMin('23:59') === 1439`; `toMin('24:00')`, `toMin('9:05')`, `toMin('ab:cd')`, `toMin('')` are `null`. `toTime(545) === '09:05'`.
  - `readSchedule(undefined)` and `readSchedule({})` equal `EMPTY_SCHEDULE`.
  - Drops: a hall with empty id or duplicate id (first wins); a hall with `slotMinutes` outside 5–480 or `gapMinutes` outside 0–240 or bad `firstStart`; a slot whose `hallId` is not a kept hall; a slot or band with bad times or `end <= start`; a slot with duplicate id.
  - Placement: a slot with a non-string `submissionId` reads as `null`; when two slots hold the same `submissionId`, the first (array order) keeps it and the second reads as `null`.
  - Keeps array order for halls, slots and bands.
- [ ] **Step 2:** Run `cd functions && npx vitest run src/shared/schedule.test.ts` — FAIL (module missing).
- [ ] **Step 3:** Implement the types and functions. The file may import only `../model.js` (see the header comment in `shared/cards.ts`).
- [ ] **Step 4:** Run the test — PASS. Run `cd functions && npx tsc --noEmit` — clean.
- [ ] **Step 5:** Commit `feat(schedule): schedule types and reader`.

### Task 2: Edit operations

**Files:**
- Modify: `functions/src/shared/schedule.ts`
- Test: `functions/src/shared/schedule.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces (all pure, return a new `Schedule`, throw `ScheduleError` with the quoted message on refusal):
  - `addHall(s, id: string, name: string): Schedule` — `slotMinutes` 30, `gapMinutes` 10, `firstStart` = the first hall's `firstStart` or `'10:00'`.
  - `updateHall(s, hallId, patch: Partial<Pick<ScheduleHall, 'name' | 'slotMinutes' | 'gapMinutes' | 'firstStart'>>): Schedule` — refuses out-of-range values ("Slot length must be 5–480 minutes", "Gap must be 0–240 minutes", "Start time must be HH:MM"); never changes existing slots.
  - `moveHall(s, hallId, dir: -1 | 1): Schedule` — no-op at the ends.
  - `removeHall(s, hallId): Schedule` — removes the hall and its slots; bands untouched.
  - `nextSlotTimes(s, hallId): { start: string; end: string }` — start = latest slot end in the hall + `gapMinutes` (or `firstStart` when empty); while the candidate overlaps a band, start = that band's end (no gap); end = start + `slotMinutes`; refuses "No room left in the day" past 23:59.
  - `addSlot(s, hallId, id): Schedule` — uses `nextSlotTimes`.
  - `updateSlot(s, slotId, start, end): Schedule` — refuses "End must be after start", "Overlaps another slot in this hall", `Overlaps ${band.label}`.
  - `removeSlot(s, slotId): Schedule`.
  - `setBand(s, band: ScheduleBand): Schedule` — adds or replaces by id; refuses "End must be after start" and an overlap with another band (`Overlaps ${other.label}`); removes every slot (any hall) overlapping it.
  - `removeBand(s, bandId): Schedule`.
  - `place(s, cardId, slotId, expectedOccupant: string | null): Schedule` — refuses "Someone just changed this slot" when the slot is gone or its `submissionId !== expectedOccupant`. If the card sits in another slot, the target's occupant (if any) moves to that source slot (swap); otherwise the occupant is unplaced. No-op when the card is already in that slot.
  - `unplace(s, cardId): Schedule`.
  - `talksRemovedBy(before: Schedule, after: Schedule): string[]` — placed ids in `before` that are placed nowhere in `after`.
  - `sheetLayout(newId: () => string): Schedule` — the spec's "Start from the sheet layout" (decision 14): halls Main Hall, Second Hall (30/10 from 11:00), Workshop Hall (60/10 from 11:00); bands Keynote 10:00–10:50, Öğle Arası 13:30–14:10, Panel 17:30–18:30, Kapanış 18:30–19:00, After Dinner 19:00–21:00; then slots built by repeated `addSlot` until the next one would start at or after 17:30 (the Panel), giving the sheet's slots.
  Overlap means `a.start < b.end && b.start < a.end` (touching is fine).

- [ ] **Step 1: Write failing tests** (one `describe` per function), including:
  - `sheetLayout` gives Main Hall slots exactly `11:00-11:30, 11:40-12:10, 12:20-12:50, 13:00-13:30, 14:10-14:40, 14:50-15:20, 15:30-16:00, 16:10-16:40, 16:50-17:20` and Workshop Hall `11:00-12:00, 12:10-13:10, 14:10-15:10, 15:20-16:20, 16:30-17:30`; 5 bands; every slot empty.
  - `nextSlotTimes` jumps a band with no gap (after the 13:00–13:30 slot with lunch 13:30–14:10, the next is 14:10–14:40); refuses past 23:59.
  - `place` from the list into an empty slot; into a filled slot (old occupant unplaced, appears in `talksRemovedBy`); slot-to-slot move into an empty slot (source emptied); slot-to-slot onto a filled slot (swap); stale `expectedOccupant` and missing slot both throw "Someone just changed this slot"; after any `place` no id appears twice.
  - `setBand` over two slots, one holding `t1`: both slots gone, `talksRemovedBy` is `['t1']`; band overlapping another band throws.
  - `removeHall` returns its talks via `talksRemovedBy` and keeps bands; `updateHall` with `slotMinutes: 60` leaves existing slot times unchanged.
  - `updateSlot` overlap and band-overlap refusals with the exact messages.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `feat(schedule): schedule edit operations`.

### Task 3: Rules, data listener and the transaction action

**Files:**
- Modify: `firestore.rules` (a `match /meta/schedule` block after `meta/stages`, same shape)
- Modify: `tests/rules/firestore.rules.test.ts`
- Modify: `web/src/data/DataProvider.tsx` (listen to `meta/schedule`: `schedule: Schedule` via `readSchedule`, `scheduleFailed: boolean`, counted in `SOURCES`)
- Modify: `web/src/data/actions.ts`

**Interfaces:**
- Produces: `changeSchedule(edit: (s: Schedule) => Schedule, me: Actor): Promise<void>` — `runTransaction`: read `meta/schedule`, `readSchedule`, apply `edit` (a thrown `ScheduleError` aborts and rethrows), `tx.set` `{ ...result, updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name }`.
- Produces: `useData().schedule: Schedule`, `useData().scheduleFailed: boolean`.

- [ ] **Step 1: Write failing rules tests** (`describe('schedule')`): member can read `meta/schedule`; admin can create/update with valid shape and own `updatedBy`/`updatedByName`/`request.time`; admin refused with an extra key, `halls` of 21, `slots` of 301, `bands` of 31, non-list `slots`, someone else's `updatedBy`; member refused to write; waiting user refused to read.
- [ ] **Step 2:** Run `npm test` (root) — new tests FAIL.
- [ ] **Step 3:** Add the rule; wire the listener and `changeSchedule`. When `scheduleFailed`, the page (Task 5) must not offer edits.
- [ ] **Step 4:** `npm test` (root) PASS; `cd web && npx tsc -b` clean.
- [ ] **Step 5:** Commit `feat(schedule): rules, listener and save action`.

### Task 4: Board view helpers

**Files:**
- Create: `web/src/lib/scheduleView.ts`
- Test: `web/src/lib/scheduleView.test.ts` (use `fakeSub` / review fakes from `web/src/lib/testing.ts`, and `buildCards`)

**Interfaces:**
- Consumes: Task 1–2 types, `Card`, `cardFor`, `statusOf`, `searchKey` from `lib/listView.ts`.
- Produces:
  - `isApproved(card: Card, reviews: Map<string, Review>): boolean`
  - `unplacedTalks(cards: Card[], reviews, s: Schedule, query: string): Card[]` — approved, not placed (by `card.id`), matching `query` on title, speaker and co-speaker names, topic (via `searchKey`), sorted by title.
  - `type SlotNote = 'No longer approved' | 'Talk missing' | { clash: string }` (the clash string is e.g. `Also in Second Hall at 11:00`).
  - `slotNotes(s, cards, reviews): Map<string, SlotNote[]>` by slot id. Missing = `cardFor` finds nothing or the card is `removedFromSheet`. Clash = another placed slot overlapping in time, in a different hall, whose card shares the `speakerKey` or a co-speaker email (trimmed, lower-cased) with this one (either direction).
  - `warningCount(notes): number` — slots with at least one note.
  - `timeWindow(s): { from: number; to: number }` — minutes; earliest start floored to the hour, latest end ceiled to the hour; `{ from: 600, to: 1080 }` when empty.

- [ ] **Step 1: Write failing tests**: an approved, unplaced card is listed; placed, declined, pending (no review) and removed ones aren't; search matches a co-speaker name; a placed card later declined gets "No longer approved" and isn't listed; a placed id with no card gets "Talk missing"; same speaker in overlapping slots in two halls gets a clash note on both; a co-speaker email match (different case) clashes; touching slots don't clash; `timeWindow` for slots 10:00–17:20 is `{600, 1080}`.
- [ ] **Step 2:** Run `cd web && npx vitest run src/lib/scheduleView.test.ts` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(schedule): board view helpers`.

### Task 5: Schedule page

**Files:**
- Create: `web/src/pages/SchedulePage.tsx`, `web/src/components/ScheduleBoard.tsx`, `web/src/components/ScheduleTalkList.tsx`, plus small editor components as needed
- Modify: `web/src/App.tsx` (route `/schedule`), `web/src/components/Nav.tsx` (item "Schedule" after "Logistics", with an icon added to `Icons.tsx`), `web/src/styles.css`
- Test: `web/src/components/ScheduleBoard.test.tsx` (`renderToStaticMarkup`, like `StageCell.test.tsx`)

**Interfaces:**
- Consumes: Tasks 1–4, `useData()`, `useAuth()`, `changeSchedule`.
- `ScheduleBoard` props: `{ schedule: Schedule; cards: Card[]; notes: Map<string, SlotNote[]>; admin: boolean; selected: string | null; onDrop(cardId: string, slotId: string, expectedOccupant: string | null): void; onPlaceSelected(slotId: string): void; onUnplace(cardId: string): void; onEditHall/onEditSlot/onEditBand/... }` — the builder picks the editor callbacks.

Behaviour (spec "The board"):
- Columns per hall in order: name, "30 min" (its `slotMinutes`), "Add slot" (admins). Left time ruler from `timeWindow`. Bands drawn across all halls. Slots positioned by minutes (pixels per minute is the builder's call).
- A filled slot shows times, title, speaker (+ co-speaker) and its notes; the title links to `/talk/<id>`. Admins can remove it ("Remove" returns it to the list).
- Side list ("Approved, not placed (N)", search) via `unplacedTalks`; admins can drag cards and select one; then empty or filled slots show "Place here".
- Drag data: the card id plus the source slot id; on drop, `expectedOccupant` is the target slot's `submissionId` as rendered. Dropping on the side list unplaces.
- Top line: `warningCount` > 0 shows "N slots need a look".
- Admin editing: "Add hall"; hall menu to rename, set slot length / gap / first start, move left/right, remove; slot edit of start/end and remove; "Add band" and band edit/remove. Errors (`ScheduleError` messages) show inline in the page.
- Any edit where `talksRemovedBy(current, next)` is non-empty first shows an in-page confirmation naming the count ("2 talks go back to the list"), then applies via `changeSchedule`.
- Empty schedule for an admin: "Start from the sheet layout" (applies `sheetLayout`) and "Add hall". Member with empty schedule: "No schedule yet".
- `scheduleFailed`: show an error and no edit controls.
- Members: same board, no drag, no buttons except talk links.

- [ ] **Step 1: Write failing component tests**: hall names and bands render; a filled slot shows its title and a "No longer approved" note; a member render has no `draggable="true"` and no `<button`; an admin render with `selected` set shows "Place here" on slots; an admin empty render shows "Start from the sheet layout".
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement the page, board, list, editors, route and nav.
- [ ] **Step 4:** `cd web && npx vitest run && npm run build && npm run lint` — all pass.
- [ ] **Step 5:** Commit `feat(schedule): schedule page`.

### Task 6: Seed, README and emulator check

**Files:**
- Modify: `functions/scripts/seed-emulator.ts` (write `meta/schedule` from `sheetLayout` with two approved seed talks placed and one declined-but-placed talk)
- Modify: `README.md` (short "Schedule" section: where it lives, admin-only edits, no publishing)

- [ ] **Step 1:** Update the seed and README.
- [ ] **Step 2:** Run all suites: `cd functions && npm test && npm run test:emulator`, root `npm test`, `cd web && npx vitest run && npm run build`.
- [ ] **Step 3:** Commit `docs(schedule): seed and README`.
- [ ] **Step 4 (controller, not a subagent):** emulator browser check in one browser: drag from list, swap, move, unplace, band over a filled slot (confirm), remove hall (confirm), stale drop from a second tab ("Someone just changed this slot"), member view read-only, zero console errors.
