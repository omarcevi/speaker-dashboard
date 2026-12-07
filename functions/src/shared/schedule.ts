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
