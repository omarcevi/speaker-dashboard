import { describe, expect, it } from 'vitest'
import { EMPTY_SCHEDULE, readSchedule, toMin, toTime } from '../src/shared/schedule.js'

const hall = (o = {}) => ({ id: 'h1', name: 'Hall', slotMinutes: 30, gapMinutes: 10, firstStart: '09:00', ...o })
const slot = (o = {}) => ({ id: 's1', hallId: 'h1', start: '09:00', end: '09:30', submissionId: null, ...o })
const band = (o = {}) => ({ id: 'b1', label: 'Lunch', start: '12:00', end: '13:00', ...o })
const read = (o: object) => readSchedule({ halls: [hall()], slots: [], bands: [], ...o })

describe('time helpers', () => {
  it('parses valid HH:MM only', () => {
    expect(toMin('09:05')).toBe(545)
    expect(toMin('23:59')).toBe(1439)
    for (const bad of ['24:00', '9:05', 'ab:cd', '', '12:60']) expect(toMin(bad)).toBeNull()
    expect(toTime(545)).toBe('09:05')
  })
})

describe('readSchedule', () => {
  it('reads nothing as empty', () => {
    expect(readSchedule(undefined)).toEqual(EMPTY_SCHEDULE)
    expect(readSchedule({})).toEqual(EMPTY_SCHEDULE)
  })
  it('drops bad halls; first duplicate id wins', () => {
    const halls = [hall({ id: '' }), hall({ id: 'a' }), hall({ id: 'a', name: 'dup' }), hall({ id: 'b', slotMinutes: 4 }),
      hall({ id: 'c', slotMinutes: 481 }), hall({ id: 'd', gapMinutes: -1 }), hall({ id: 'e', gapMinutes: 241 }),
      hall({ id: 'f', firstStart: '25:00' }), hall({ id: 'g', slotMinutes: 5, gapMinutes: 0 })]
    expect(readSchedule({ halls }).halls.map((h) => [h.id, h.name])).toEqual([['a', 'Hall'], ['g', 'Hall']])
  })
  it('drops slots with unknown hall, bad times, end <= start, or duplicate id', () => {
    const slots = [slot({ id: 'a' }), slot({ id: 'b', hallId: 'zz' }), slot({ id: 'c', start: 'xx' }), slot({ id: 'd', end: '09:00' }),
      slot({ id: 'e', end: '08:00' }), slot({ id: 'a', start: '10:00', end: '10:30' }), slot({ id: 'f', end: '24:00' })]
    expect(read({ slots }).slots.map((s) => s.id)).toEqual(['a'])
  })
  it('drops bands with bad times or end <= start', () => {
    const bands = [band(), band({ id: 'b2', end: '12:00' }), band({ id: 'b3', start: '7:00' })]
    expect(read({ bands }).bands.map((b) => b.id)).toEqual(['b1'])
  })
  it('reads a non-string submissionId as null and keeps only the first placement', () => {
    const slots = [slot({ id: 'a', submissionId: 5 }), slot({ id: 'b', submissionId: 'x' }), slot({ id: 'c', submissionId: 'x' })]
    expect(read({ slots }).slots.map((s) => s.submissionId)).toEqual([null, 'x', null])
  })
  it('keeps array order', () => {
    const s = readSchedule({ halls: [hall({ id: 'z' }), hall({ id: 'a' })],
      slots: [slot({ id: '2', hallId: 'z' }), slot({ id: '1', hallId: 'a' })], bands: [band({ id: 'y' }), band({ id: 'x' })] })
    expect(s.halls.map((h) => h.id)).toEqual(['z', 'a'])
    expect(s.slots.map((x) => x.id)).toEqual(['2', '1'])
    expect(s.bands.map((b) => b.id)).toEqual(['y', 'x'])
  })
})
