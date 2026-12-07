# Schedule board

## Why

The team builds the DevFest Istanbul 2026 schedule (one day, 19 Dec 2026) in a Google Sheet: halls as columns, times as
rows, talk names typed into cells, with full-width rows for Keynote, Öğle Arası (lunch), Panel, Kapanış (closing) and
After Dinner. The sheet doesn't know which talks are approved or already placed, so talks get missed or placed twice.
The owner wants a **Schedule** page in the dashboard where they add and remove halls (tracks) and slots, then drag
approved talks into slots to build the schedule.

## What the owner decided (2026-12-07)

- **Just for the team to plan with, for now.** Nothing is published to speakers, the website or print.
- **Slot length is configurable**; today talk slots are 30 minutes.
- **Approach A: each hall keeps its own slots.** The sheet shows why: talk halls run 30-minute slots with 10-minute gaps
  (11:00–11:30, 11:40–12:10, …) while the Workshop Hall runs 60-minute slots (11:00–12:00, 12:10–13:10, …) that don't
  line up with the talk rows.
- Rejected: (B) one shared time column like the sheet, where a workshop spans two rows; workshop starts (12:10) fall
  between talk rows (11:40, 12:20), so times would be fudged. (C) Keeping the Google Sheet with a sidebar: it can't know
  what's approved or placed, and drag-and-drop from the sidebar isn't possible.

## Goals

- One board showing every hall side by side on a shared time axis (like a calendar day view), so overlapping slots of
  different lengths sit at their true times.
- Admins add, rename, reorder and remove halls.
- Each hall has a slot length and a gap between slots (defaults 30 and 10 minutes). "Add slot" appends the next slot
  after the hall's last one (or the hall's first start time); a slot's times can be edited and a slot removed.
- Bands across all halls (Keynote, lunch, Panel, closing, After Dinner): a label, a start and an end, typed by admins.
  Adding a slot skips over a band (the next slot starts after the band ends).
- A side list of **approved talks not yet placed**, searchable, with count. Drag a talk onto an empty slot to place it;
  drag between slots to move it (dropping on a filled slot swaps the two); drag back to the list (or press "Remove") to
  unplace it.
- Everyone on the team sees the board; only admins change it. Changes appear live for everyone.

## Non-goals

- Publishing, exporting, printing, or emailing speakers their slot.
- Multiple days.
- Marking talks as workshops or recording talk lengths. (Talks don't carry a type or length today, except Advocu
  imports' session length, which the card may show as a hint.)
- Undo history or versions of the schedule.

## Anti-goals (failure even if it works)

- A talk placed twice, or an approved talk silently missing from both the board and the side list.
- A placed talk that is no longer approved still looks fine on the board.
- Two admins editing at once silently overwrite each other's placements.
- Removing a hall or slot silently throws away the talks in it.

## Design

### Data

One Firestore document, `meta/schedule`, admin-written, member-readable (same pattern as `meta/stages`):

- `halls`: ordered list of `{ id, name, slotMinutes, gapMinutes, firstStart }` (times as "HH:MM" on the event day).
- `slots`: `{ id, hallId, start, end }`, and an optional `submissionId` for the placed talk.
- `bands`: `{ id, label, start, end }`, spanning all halls.
- `updatedAt`, `updatedBy`, `updatedByName`.

Every change is a Firestore transaction on that document, so two admins never overwrite each other (anti-goal). A talk
id appears in at most one slot: placing a talk already placed elsewhere moves it.

### Rules for edits

- **Removing a slot or hall that holds talks** asks for confirmation in the page (no browser dialog), naming how many
  talks go back to the side list. They return to the list; nothing is deleted.
- **Changing a hall's slot length or gap** applies to slots added afterwards; existing slots keep their times (they can
  be edited one by one). Claude's call: regenerating existing slots would shift placed talks without anyone choosing
  that.
- **Overlaps:** a slot may not overlap another slot in the same hall or a band; the editor refuses with a message.
- **A placed talk that stops being approved** (status changed to maybe/declined/pending) stays in its slot, shown with a
  warning ("No longer approved"), and counts in a warning line at the top. Claude's call: silently removing it would
  lose the placement if the status change was a mistake.
- **A speaker in two places at once** (same speaker or co-speaker in overlapping slots in different halls): shown as a
  warning on both cards, not blocked.

### The board

- Columns: one per hall, in order, with the hall name, its slot length and an "Add slot" button (admins). A time
  ruler on the left. Bands are drawn across all hall columns.
- A slot shows its times and, when filled, the talk title and speaker name(s), opening the talk page on click.
- The side list shows approved, unplaced talks (title, speaker, topic) with search.
- Drag-and-drop by mouse, plus a non-drag way for keyboards and touch: select a talk, then press "Place here" on a slot.
- Members see the same board, read-only, with no side-list dragging.

### Navigation

A "Schedule" item in the main navigation, at `/schedule`.

## Calls made by Claude

1. Storage in one `meta/schedule` document with transactions (small: a few halls, ~50 slots).
2. Hall length/gap changes don't rewrite existing slots.
3. Un-approved placed talks stay placed with a warning.
4. Speaker clashes warn, never block.
5. Dropping on a filled slot swaps.

### Settled after the builder check (Claude's calls)

6. **"Approved"** = `reviews/{id}.status === 'approved'` (no review doc = pending) and the submission is not
   `removedFromSheet`, the same visibility the talk list uses. A speaker with several approved talks is normal: each talk
   is its own card.
7. **A placed talk whose submission is gone or removed from the sheet** stays in its slot as "Talk missing" with a
   warning and can be removed. It is counted in the top warning line with un-approved talks. No import-side remapping.
8. **Stale drags:** each change re-reads `meta/schedule` in its transaction and applies to the current state. If the
   target slot was filled or removed by someone else since the page last updated, the drop is refused with "Someone just
   changed this slot", and the board shows the new state. Moving a talk that someone else already moved moves it from
   wherever it is now.
9. **Add slot** starts after the latest-ending slot in that hall plus the gap (or at `firstStart` when the hall is
   empty). If that would overlap a band, it starts right when the band ends, with no gap. This matches the sheet: lunch runs 13:30–14:10, and the next slots in every hall start at 14:10. No day end. Times are "HH:MM" within the
   one day: a slot or band must end by 23:59 and after it starts. The board's time window is derived from the content:
   the earliest start to the latest end, rounded out to whole hours.
10. **Bands over existing slots:** adding or moving a band over slots removes those slots. When any of them hold talks,
    the same in-page confirmation as removing a slot applies, and the talks go back to the side list.
11. **Rules:** `meta/schedule` gets its own admin write rule like `meta/stages`: `hasOnly` keys, `halls` ≤ 20,
    `slots` ≤ 300, `bands` ≤ 30, and `updatedBy`/`updatedByName`/`updatedAt` checks. Reads come from the existing
    `meta/{id}` member rule.
12. **Speaker clash identity:** same `speakerKey`, or the same co-speaker email (lower-cased, trimmed).
13. **Removing a hall** removes its slots (talks back to the list, with confirmation when any are filled). Bands are not
    touched. No minimum number of halls.
14. **First open:** an empty board offers "Start from the sheet layout". This creates the three halls (Main Hall and
    Second Hall at 30+10 from 11:00; Workshop Hall at 60+10 from 11:00), the five bands with the sheet's times
    (Keynote 10:00–10:50, Öğle Arası 13:30–14:10, Panel 17:30–18:30, Kapanış 18:30–19:00, After Dinner 19:00–21:00), and
    the sheet's slots. Admins then edit freely. The After Dinner end time is a guess, since the sheet leaves it blank.

## Left to the builder

- Drag-and-drop implementation (native HTML5 drag events or a small library), the time-axis rendering (pixels per
  minute), component split, and test approach.
- Starting state when `meta/schedule` doesn't exist yet (an empty board with an "Add hall" button, or seeded with the
  sheet's three halls and five bands for the emulator).
