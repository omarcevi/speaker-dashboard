import { describe, expect, it } from 'vitest'
import {
  EMPTY_SCHEDULE, ScheduleError, checkCaps, addHall, addSlot, moveHall, nextSlotTimes, place, readSchedule, removeBand, removeHall,
  removeSlot, setBand, sheetLayout, talksRemovedBy, toMin, toTime, unplace, updateHall, updateSlot, withConfirmedRemovals,
} from '../src/shared/schedule.js'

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

// ---- edit operations ----
const sch = (o: object = {}) => ({ halls: [hall()], slots: [], bands: [], ...o }) as ReturnType<typeof readSchedule>
const times = (s: ReturnType<typeof readSchedule>, hallId: string) => s.slots.filter((x) => x.hallId === hallId).map((x) => `${x.start}-${x.end}`)

describe('addHall', () => {
  it('uses defaults and the first hall start', () => {
    const s = addHall(sch(), 'h2', 'Two')
    expect(s.halls[1]).toEqual({ id: 'h2', name: 'Two', slotMinutes: 30, gapMinutes: 10, firstStart: '09:00' })
    expect(addHall(EMPTY_SCHEDULE, 'h', 'A').halls[0].firstStart).toBe('10:00')
  })
  it('does not mutate its input', () => {
    const s = sch(); addHall(s, 'h2', 'Two'); expect(s.halls).toHaveLength(1)
  })
})

describe('updateHall', () => {
  it('refuses out-of-range values', () => {
    expect(() => updateHall(sch(), 'h1', { slotMinutes: 4 })).toThrow('Slot length must be 5–480 minutes')
    expect(() => updateHall(sch(), 'h1', { slotMinutes: 481 })).toThrow('Slot length must be 5–480 minutes')
    expect(() => updateHall(sch(), 'h1', { gapMinutes: -1 })).toThrow('Gap must be 0–240 minutes')
    expect(() => updateHall(sch(), 'h1', { gapMinutes: 241 })).toThrow('Gap must be 0–240 minutes')
    expect(() => updateHall(sch(), 'h1', { firstStart: '9:00' })).toThrow('Start time must be HH:MM')
    expect(() => updateHall(sch(), 'h1', { gapMinutes: 1.5 })).toThrow(ScheduleError)
  })
  it('leaves existing slots unchanged', () => {
    const s = sch({ slots: [slot()] })
    const u = updateHall(s, 'h1', { slotMinutes: 60, name: 'X' })
    expect(u.halls[0]).toMatchObject({ slotMinutes: 60, name: 'X' })
    expect(u.slots).toEqual(s.slots)
  })
  it('ignores an unknown hall', () => {
    const s = sch(); expect(updateHall(s, 'zz', { name: 'X' })).toEqual(s)
  })
})

describe('moveHall', () => {
  const s = sch({ halls: [hall({ id: 'a' }), hall({ id: 'b' }), hall({ id: 'c' })] })
  it('moves and no-ops at the ends', () => {
    expect(moveHall(s, 'b', -1).halls.map((h) => h.id)).toEqual(['b', 'a', 'c'])
    expect(moveHall(s, 'b', 1).halls.map((h) => h.id)).toEqual(['a', 'c', 'b'])
    expect(moveHall(s, 'a', -1).halls.map((h) => h.id)).toEqual(['a', 'b', 'c'])
    expect(moveHall(s, 'c', 1).halls.map((h) => h.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('removeHall', () => {
  it('removes the hall and its slots, keeps bands, reports talks', () => {
    const s = sch({ halls: [hall(), hall({ id: 'h2' })], slots: [slot({ submissionId: 't1' }), slot({ id: 's2', hallId: 'h2' })], bands: [band()] })
    const u = removeHall(s, 'h1')
    expect(u.halls.map((h) => h.id)).toEqual(['h2'])
    expect(u.slots.map((x) => x.id)).toEqual(['s2'])
    expect(u.bands).toEqual(s.bands)
    expect(talksRemovedBy(s, u)).toEqual(['t1'])
  })
})

describe('nextSlotTimes', () => {
  it('starts at firstStart when empty', () => {
    expect(nextSlotTimes(sch(), 'h1')).toEqual({ start: '09:00', end: '09:30' })
  })
  it('adds the gap after the latest slot', () => {
    expect(nextSlotTimes(sch({ slots: [slot()] }), 'h1')).toEqual({ start: '09:40', end: '10:10' })
  })
  it('jumps a band with no gap', () => {
    const s = sch({ halls: [hall({ firstStart: '13:00' })], slots: [slot({ start: '13:00', end: '13:30' })], bands: [band({ start: '13:30', end: '14:10' })] })
    expect(nextSlotTimes(s, 'h1')).toEqual({ start: '14:10', end: '14:40' })
  })
  it('jumps a band that the first slot would overlap', () => {
    const s = sch({ bands: [band({ start: '09:00', end: '09:50' })] })
    expect(nextSlotTimes(s, 'h1')).toEqual({ start: '09:50', end: '10:20' })
  })
  it('refuses past 23:59', () => {
    const s = sch({ slots: [slot({ start: '23:00', end: '23:30' })] })
    expect(() => nextSlotTimes(s, 'h1')).toThrow('No room left in the day')
    expect(() => nextSlotTimes(sch({ slots: [slot({ start: '23:20', end: '23:59' })] }), 'h1')).toThrow('No room left in the day')
  })
})

describe('addSlot', () => {
  it('appends at the next times, empty', () => {
    const u = addSlot(sch({ slots: [slot()] }), 'h1', 'n')
    expect(u.slots[1]).toEqual({ id: 'n', hallId: 'h1', start: '09:40', end: '10:10', submissionId: null })
  })
  it('ignores an unknown hall', () => {
    expect(addSlot(sch(), 'zz', 'n').slots).toEqual([])
  })
})

describe('updateSlot', () => {
  const two = sch({ slots: [slot(), slot({ id: 's2', start: '09:40', end: '10:10' })], bands: [band({ start: '12:00', end: '13:00' })] })
  it('changes the times', () => {
    expect(updateSlot(two, 's2', '09:45', '10:15').slots[1]).toMatchObject({ start: '09:45', end: '10:15' })
  })
  it('refuses bad input with exact messages', () => {
    expect(() => updateSlot(two, 's2', '10:00', '10:00')).toThrow('End must be after start')
    expect(() => updateSlot(two, 's2', '9:00', '10:00')).toThrow('Times must be HH:MM')
    expect(() => updateSlot(two, 's2', '09:20', '09:50')).toThrow('Overlaps another slot in this hall')
    expect(() => updateSlot(two, 's2', '11:30', '12:10')).toThrow('Overlaps Lunch')
  })
  it('allows touching and overlap with another hall', () => {
    const s = sch({ halls: [hall(), hall({ id: 'h2' })], slots: [slot(), slot({ id: 's2', hallId: 'h2' })] })
    expect(updateSlot(s, 's2', '09:10', '09:40').slots[1].start).toBe('09:10')
    expect(updateSlot(two, 's2', '09:30', '10:00').slots[1].start).toBe('09:30')
  })
})

describe('removeSlot', () => {
  it('removes it', () => {
    expect(removeSlot(sch({ slots: [slot()] }), 's1').slots).toEqual([])
  })
})

describe('setBand', () => {
  it('adds and replaces by id', () => {
    const a = setBand(sch(), band())
    expect(a.bands).toHaveLength(1)
    expect(setBand(a, band({ label: 'New' })).bands).toEqual([band({ label: 'New' })])
  })
  it('removes overlapping slots in every hall and reports talks', () => {
    const s = sch({
      halls: [hall(), hall({ id: 'h2' })],
      slots: [slot({ id: 'a', start: '12:10', end: '12:40', submissionId: 't1' }), slot({ id: 'b', start: '12:50', end: '13:20' }),
        slot({ id: 'c', hallId: 'h2', start: '13:00', end: '13:30', submissionId: 't2' }), slot({ id: 'd', start: '11:00', end: '11:30' })],
    })
    const u = setBand(s, band())
    expect(u.slots.map((x) => x.id)).toEqual(['c', 'd'])
    expect(talksRemovedBy(s, u)).toEqual(['t1'])
  })
  it('refuses a band overlapping another band, or a bad span', () => {
    const s = sch({ bands: [band()] })
    expect(() => setBand(s, band({ id: 'b2', label: 'Other', start: '12:30', end: '13:30' }))).toThrow('Overlaps Lunch')
    expect(() => setBand(s, band({ id: 'b2', start: '14:00', end: '14:00' }))).toThrow('End must be after start')
    expect(() => setBand(s, band({ id: 'b2', start: 'xx', end: '14:00' }))).toThrow('End must be after start')
    expect(setBand(s, band({ id: 'b2', start: '13:00', end: '14:00' })).bands).toHaveLength(2)
  })
})

describe('removeBand', () => {
  it('removes it', () => {
    expect(removeBand(sch({ bands: [band()] }), 'b1').bands).toEqual([])
  })
})

describe('place', () => {
  const base = () => sch({ slots: [slot({ id: 'a' }), slot({ id: 'b', start: '09:40', end: '10:10', submissionId: 't2' }), slot({ id: 'c', start: '10:20', end: '10:50', submissionId: 't3' })] })
  const ids = (s: ReturnType<typeof readSchedule>) => s.slots.map((x) => x.submissionId).filter((x) => x !== null)
  it('places from the list into an empty slot', () => {
    const u = place(base(), 't1', 'a', null)
    expect(u.slots[0].submissionId).toBe('t1')
    expect(ids(u).sort()).toEqual(['t1', 't2', 't3'])
  })
  it('replaces a filled slot, unplacing the occupant', () => {
    const s = base(), u = place(s, 't1', 'b', 't2')
    expect(u.slots[1].submissionId).toBe('t1')
    expect(talksRemovedBy(s, u)).toEqual(['t2'])
    expect(new Set(ids(u)).size).toBe(ids(u).length)
  })
  it('moves slot to empty slot', () => {
    const u = place(base(), 't2', 'a', null)
    expect(u.slots.map((x) => x.submissionId)).toEqual(['t2', null, 't3'])
  })
  it('swaps slot to filled slot', () => {
    const s = base(), u = place(s, 't2', 'c', 't3')
    expect(u.slots.map((x) => x.submissionId)).toEqual([null, 't3', 't2'])
    expect(talksRemovedBy(s, u)).toEqual([])
  })
  it('is a no-op when already there', () => {
    const s = base(); expect(place(s, 't2', 'b', 't2')).toEqual(s)
  })
  it('refuses a stale occupant or missing slot', () => {
    expect(() => place(base(), 't1', 'b', null)).toThrow('Someone just changed this slot')
    expect(() => place(base(), 't1', 'a', 'x')).toThrow('Someone just changed this slot')
    expect(() => place(base(), 't1', 'zz', null)).toThrow('Someone just changed this slot')
  })
  it('does not mutate its input', () => {
    const s = base(); place(s, 't2', 'c', 't3'); expect(s.slots.map((x) => x.submissionId)).toEqual([null, 't2', 't3'])
  })
})

describe('unplace / talksRemovedBy', () => {
  it('empties the slot holding the card', () => {
    const s = sch({ slots: [slot({ submissionId: 't1' })] })
    expect(unplace(s, 't1').slots[0].submissionId).toBeNull()
    expect(talksRemovedBy(s, unplace(s, 't1'))).toEqual(['t1'])
    expect(talksRemovedBy(s, s)).toEqual([])
  })
})

describe('withConfirmedRemovals', () => {
  const two = () => sch({ slots: [slot({ submissionId: 't1' }), slot({ id: 's2', start: '09:40', end: '10:10', submissionId: 't2' })] })
  it('applies the edit when it sends back the confirmed talks', () => {
    const edit = withConfirmedRemovals((s) => removeHall(s, 'h1'), ['t2', 't1'])
    expect(edit(two()).slots).toEqual([])
  })
  it('refuses when the stored schedule would send back more talks', () => {
    const edit = withConfirmedRemovals((s) => removeHall(s, 'h1'), ['t1'])
    expect(() => edit(two())).toThrow(new ScheduleError('Someone just changed this slot'))
  })
  it('refuses when a confirmed talk is no longer there', () => {
    const edit = withConfirmedRemovals((s) => removeSlot(s, 's1'), ['t1'])
    expect(() => edit(sch({ slots: [slot()] }))).toThrow(new ScheduleError('Someone just changed this slot'))
  })
  it('refuses an edit confirmed for no talks that would now send one back', () => {
    const edit = withConfirmedRemovals((s) => removeSlot(s, 's1'), [])
    expect(edit(sch({ slots: [slot()] })).slots).toEqual([])
    expect(() => edit(sch({ slots: [slot({ submissionId: 't1' })] }))).toThrow(new ScheduleError('Someone just changed this slot'))
  })
})

describe('sheetLayout', () => {
  let n = 0
  const s = sheetLayout(() => `id${n++}`)
  const hid = (name: string) => s.halls.find((h) => h.name === name)!.id
  it('builds halls, bands and empty slots', () => {
    expect(s.halls.map((h) => [h.name, h.slotMinutes, h.gapMinutes, h.firstStart])).toEqual([
      ['Main Hall', 30, 10, '11:00'], ['Second Hall', 30, 10, '11:00'], ['Workshop Hall', 60, 10, '11:00']])
    expect(s.bands.map((b) => `${b.label} ${b.start}-${b.end}`)).toEqual([
      'Keynote 10:00-10:50', 'Öğle Arası 13:30-14:10', 'Panel 17:30-18:30', 'Kapanış 18:30-19:00', 'After Dinner 19:00-21:00'])
    expect(s.slots.every((x) => x.submissionId === null)).toBe(true)
    expect(new Set([...s.halls, ...s.slots, ...s.bands].map((x) => x.id)).size).toBe(s.halls.length + s.slots.length + s.bands.length)
  })
  it('matches the sheet slot times', () => {
    const main = ['11:00-11:30', '11:40-12:10', '12:20-12:50', '13:00-13:30', '14:10-14:40', '14:50-15:20', '15:30-16:00', '16:10-16:40', '16:50-17:20']
    expect(times(s, hid('Main Hall'))).toEqual(main)
    expect(times(s, hid('Second Hall'))).toEqual(main)
    expect(times(s, hid('Workshop Hall'))).toEqual(['11:00-12:00', '12:10-13:10', '14:10-15:10', '15:20-16:20', '16:30-17:30'])
  })
})

describe('checkCaps', () => {
  const many = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))
  const sched = (h: number, s: number, b: number) => ({
    halls: many(h, (i) => hall({ id: `h${i}` })),
    slots: many(s, (i) => slot({ id: `s${i}` })),
    bands: many(b, (i) => band({ id: `b${i}` })),
  })
  it('accepts exactly the caps', () => {
    expect(() => checkCaps(sched(20, 300, 30))).not.toThrow()
  })
  it('refuses too many halls, slots and bands with a clear message', () => {
    expect(() => checkCaps(sched(21, 0, 0))).toThrow(new ScheduleError('Too many halls (max 20)'))
    expect(() => checkCaps(sched(0, 301, 0))).toThrow(new ScheduleError('Too many slots (max 300)'))
    expect(() => checkCaps(sched(0, 0, 31))).toThrow(new ScheduleError('Too many bands (max 30)'))
  })
})
