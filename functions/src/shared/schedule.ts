// Shared with the web app (Vite bundles it). May import only ../model.js.
import type { Schedule, ScheduleBand, ScheduleHall, ScheduleSlot } from '../model.js'

export class ScheduleError extends Error {}

export const EMPTY_SCHEDULE: Schedule = { halls: [], slots: [], bands: [] }

/** Minutes after midnight for a valid "HH:MM" (00:00-23:59), else null. */
export function toMin(t: string): number | null {
  const m = typeof t === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t) : null
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export function toTime(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isId = (v: unknown): v is string => typeof v === 'string' && v !== ''
const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const validSpan = (start: unknown, end: unknown): start is string => {
  const s = typeof start === 'string' ? toMin(start) : null
  const e = typeof end === 'string' ? toMin(end) : null
  return s !== null && e !== null && e > s
}
const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : [])

/** Defensive reader for the `meta/schedule` document data: drops malformed entries, never throws. */
export function readSchedule(raw: unknown): Schedule {
  const r = isRecord(raw) ? raw : {}
  const halls: ScheduleHall[] = []
  for (const h of records(r.halls)) {
    if (!isId(h.id) || typeof h.name !== 'string') continue
    if (!inRange(h.slotMinutes, 5, 480) || !inRange(h.gapMinutes, 0, 240) || typeof h.firstStart !== 'string' || toMin(h.firstStart) === null) continue
    if (halls.some((x) => x.id === h.id)) continue // a repeated id: the first one wins
    halls.push({ id: h.id, name: h.name, slotMinutes: h.slotMinutes, gapMinutes: h.gapMinutes, firstStart: h.firstStart })
  }
  const slots: ScheduleSlot[] = []
  const placed = new Set<string>()
  for (const s of records(r.slots)) {
    if (!isId(s.id) || !isId(s.hallId) || !halls.some((h) => h.id === s.hallId)) continue
    if (!validSpan(s.start, s.end) || slots.some((x) => x.id === s.id)) continue
    let submissionId: string | null = typeof s.submissionId === 'string' ? s.submissionId : null
    if (submissionId !== null) { if (placed.has(submissionId)) submissionId = null; else placed.add(submissionId) }
    slots.push({ id: s.id, hallId: s.hallId, start: s.start as string, end: s.end as string, submissionId })
  }
  const bands: ScheduleBand[] = []
  for (const b of records(r.bands)) {
    if (!isId(b.id) || typeof b.label !== 'string' || !validSpan(b.start, b.end)) continue
    bands.push({ id: b.id, label: b.label, start: b.start as string, end: b.end as string })
  }
  return { halls, slots, bands }
}

/** Mirrors the rule caps on meta/schedule, so the UI can say what is wrong instead of showing a permission error. */
export function checkCaps(s: Schedule): void {
  if (s.halls.length > 20) throw new ScheduleError('Too many halls (max 20)')
  if (s.slots.length > 300) throw new ScheduleError('Too many slots (max 300)')
  if (s.bands.length > 30) throw new ScheduleError('Too many bands (max 30)')
}

// ---- Edit operations: pure, never mutate their input, throw ScheduleError on refusal ----

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }): boolean => a.start < b.end && b.start < a.end
const replaceHall = (s: Schedule, hallId: string, f: (h: ScheduleHall) => ScheduleHall): Schedule => ({ ...s, halls: s.halls.map((h) => (h.id === hallId ? f(h) : h)) })

export function addHall(s: Schedule, id: string, name: string): Schedule {
  const hall: ScheduleHall = { id, name, slotMinutes: 30, gapMinutes: 10, firstStart: s.halls[0]?.firstStart ?? '10:00' }
  return { ...s, halls: [...s.halls, hall] }
}

export function updateHall(s: Schedule, hallId: string, patch: Partial<Pick<ScheduleHall, 'name' | 'slotMinutes' | 'gapMinutes' | 'firstStart'>>): Schedule {
  if (patch.slotMinutes !== undefined && !inRange(patch.slotMinutes, 5, 480)) throw new ScheduleError('Slot length must be 5–480 minutes')
  if (patch.gapMinutes !== undefined && !inRange(patch.gapMinutes, 0, 240)) throw new ScheduleError('Gap must be 0–240 minutes')
  if (patch.firstStart !== undefined && toMin(patch.firstStart) === null) throw new ScheduleError('Start time must be HH:MM')
  return replaceHall(s, hallId, (h) => ({ ...h, ...patch }))
}

export function moveHall(s: Schedule, hallId: string, dir: -1 | 1): Schedule {
  const i = s.halls.findIndex((h) => h.id === hallId)
  const j = i + dir
  if (i < 0 || j < 0 || j >= s.halls.length) return s
  const halls = [...s.halls]
  ;[halls[i], halls[j]] = [halls[j], halls[i]]
  return { ...s, halls }
}

export function removeHall(s: Schedule, hallId: string): Schedule {
  return { ...s, halls: s.halls.filter((h) => h.id !== hallId), slots: s.slots.filter((x) => x.hallId !== hallId) }
}

export function nextSlotTimes(s: Schedule, hallId: string): { start: string; end: string } {
  const hall = s.halls.find((h) => h.id === hallId)
  if (!hall) throw new ScheduleError('No room left in the day')
  const ends = s.slots.filter((x) => x.hallId === hallId).map((x) => toMin(x.end) ?? 0)
  let start = ends.length ? Math.max(...ends) + hall.gapMinutes : (toMin(hall.firstStart) ?? 0)
  for (;;) {
    if (start + hall.slotMinutes > 23 * 60 + 59) throw new ScheduleError('No room left in the day')
    const cand = { start: toTime(start), end: toTime(start + hall.slotMinutes) }
    const hit = s.bands.find((b) => overlaps(cand, b))
    if (!hit) return cand
    start = toMin(hit.end) ?? start + 1 // a band's end is always valid and later than the candidate's start
  }
}

export function addSlot(s: Schedule, hallId: string, id: string): Schedule {
  if (!s.halls.some((h) => h.id === hallId)) return s
  const { start, end } = nextSlotTimes(s, hallId)
  return { ...s, slots: [...s.slots, { id, hallId, start, end, submissionId: null }] }
}

export function updateSlot(s: Schedule, slotId: string, start: string, end: string): Schedule {
  const slot = s.slots.find((x) => x.id === slotId)
  if (!slot) return s
  const a = toMin(start), b = toMin(end)
  if (a === null || b === null) throw new ScheduleError('Times must be HH:MM')
  if (b <= a) throw new ScheduleError('End must be after start')
  const span = { start, end }
  if (s.slots.some((x) => x.id !== slotId && x.hallId === slot.hallId && overlaps(span, x))) throw new ScheduleError('Overlaps another slot in this hall')
  const band = s.bands.find((x) => overlaps(span, x))
  if (band) throw new ScheduleError(`Overlaps ${band.label}`)
  return { ...s, slots: s.slots.map((x) => (x.id === slotId ? { ...x, start, end } : x)) }
}

export function removeSlot(s: Schedule, slotId: string): Schedule {
  return { ...s, slots: s.slots.filter((x) => x.id !== slotId) }
}

export function setBand(s: Schedule, band: ScheduleBand): Schedule {
  if (!validSpan(band.start, band.end)) throw new ScheduleError('End must be after start')
  const other = s.bands.find((x) => x.id !== band.id && overlaps(band, x))
  if (other) throw new ScheduleError(`Overlaps ${other.label}`)
  const exists = s.bands.some((x) => x.id === band.id)
  return {
    ...s,
    bands: exists ? s.bands.map((x) => (x.id === band.id ? band : x)) : [...s.bands, band],
    slots: s.slots.filter((x) => !overlaps(x, band)),
  }
}

export function removeBand(s: Schedule, bandId: string): Schedule {
  return { ...s, bands: s.bands.filter((b) => b.id !== bandId) }
}

export function place(s: Schedule, cardId: string, slotId: string, expectedOccupant: string | null): Schedule {
  const target = s.slots.find((x) => x.id === slotId)
  if (!target || target.submissionId !== expectedOccupant) throw new ScheduleError('Someone just changed this slot')
  if (target.submissionId === cardId) return s
  const source = s.slots.find((x) => x.submissionId === cardId)
  return {
    ...s,
    slots: s.slots.map((x) => {
      if (x.id === slotId) return { ...x, submissionId: cardId }
      if (source && x.id === source.id) return { ...x, submissionId: target.submissionId } // swap, or empty when the target was empty
      return x
    }),
  }
}

export function unplace(s: Schedule, cardId: string): Schedule {
  return { ...s, slots: s.slots.map((x) => (x.submissionId === cardId ? { ...x, submissionId: null } : x)) }
}

/** Placed ids in `before` that are placed nowhere in `after`. */
export function talksRemovedBy(before: Schedule, after: Schedule): string[] {
  const kept = new Set(after.slots.map((x) => x.submissionId))
  return before.slots.flatMap((x) => (x.submissionId !== null && !kept.has(x.submissionId) ? [x.submissionId] : []))
}

/** Wraps an edit the user confirmed for `ids` (the talks it sends back, worked out on the schedule as shown). On the
 *  stored schedule it is refused when it would send back a different set, so nobody loses a talk they were not asked about. */
export function withConfirmedRemovals(edit: (s: Schedule) => Schedule, ids: readonly string[]): (s: Schedule) => Schedule {
  return (s) => {
    const next = edit(s)
    const removed = new Set(talksRemovedBy(s, next))
    const expected = new Set(ids)
    if (removed.size !== expected.size || [...removed].some((id) => !expected.has(id))) throw new ScheduleError('Someone just changed this slot')
    return next
  }
}

/** The sheet's layout: three halls, five bands, and the slots that fit before the Panel. */
export function sheetLayout(newId: () => string): Schedule {
  const hall = (name: string, slotMinutes: number): ScheduleHall => ({ id: newId(), name, slotMinutes, gapMinutes: 10, firstStart: '11:00' })
  const band = (label: string, start: string, end: string): ScheduleBand => ({ id: newId(), label, start, end })
  let s: Schedule = {
    halls: [hall('Main Hall', 30), hall('Second Hall', 30), hall('Workshop Hall', 60)],
    slots: [],
    bands: [band('Keynote', '10:00', '10:50'), band('Öğle Arası', '13:30', '14:10'), band('Panel', '17:30', '18:30'), band('Kapanış', '18:30', '19:00'), band('After Dinner', '19:00', '21:00')],
  }
  const panelStart = 17 * 60 + 30
  for (const h of s.halls) {
    for (;;) {
      const next = nextSlotTimes(s, h.id)
      if ((toMin(next.start) ?? 0) >= panelStart) break
      s = addSlot(s, h.id, newId())
    }
  }
  return s
}
