import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Schedule } from '../../../functions/src/model.ts'
import { buildCards } from '../lib/cards.ts'
import { EMPTY_SCHEDULE } from '../lib/schedule.ts'
import type { SlotNote } from '../lib/scheduleView.ts'
import { fakeSub } from '../lib/testing.ts'
import ScheduleBoard from './ScheduleBoard.tsx'

const noop = () => {}
const schedule: Schedule = {
  halls: [
    { id: 'h1', name: 'Main Hall', slotMinutes: 30, gapMinutes: 10, firstStart: '11:00' },
    { id: 'h2', name: 'Workshop Hall', slotMinutes: 60, gapMinutes: 10, firstStart: '11:00' },
  ],
  slots: [
    { id: 's1', hallId: 'h1', start: '11:00', end: '11:30', submissionId: 'a' },
    { id: 's2', hallId: 'h1', start: '11:40', end: '12:10', submissionId: null },
    { id: 's3', hallId: 'h2', start: '11:00', end: '12:00', submissionId: null },
  ],
  bands: [{ id: 'b1', label: 'Keynote', start: '10:00', end: '10:50' }],
}
const cards = buildCards([fakeSub({ id: 'a', row: 1, title: 'Signals in Practice' }), fakeSub({ id: 'b', row: 2, title: 'Other' })], () => false)
const notes = new Map<string, SlotNote[]>([['s1', ['No longer approved']]])

const render = (over: { schedule?: Schedule; admin?: boolean; selected?: string | null } = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ScheduleBoard schedule={over.schedule ?? schedule} cards={cards} notes={notes} admin={over.admin ?? false} selected={over.selected ?? null}
        onDrop={noop} onPlaceSelected={noop} onUnplace={noop} onSelect={noop} onAddSlot={noop} onAddHall={noop} onSheetLayout={noop}
        onEditHall={noop} onEditSlot={noop} onEditBand={noop} />
    </MemoryRouter>,
  )

describe('ScheduleBoard', () => {
  it('shows the halls in order with their slot length, and the bands', () => {
    const out = render()
    expect(out).toContain('Main Hall')
    expect(out).toContain('Workshop Hall')
    expect(out.indexOf('Main Hall')).toBeLessThan(out.indexOf('Workshop Hall'))
    expect(out).toContain('30 min')
    expect(out).toContain('60 min')
    expect(out).toContain('Keynote')
  })

  it('shows a filled slot with its times, linked title and notes', () => {
    const out = render()
    expect(out).toContain('11:00–11:30')
    expect(out).toContain('href="/talk/a"')
    expect(out).toContain('Signals in Practice')
    expect(out).toContain('Ada Lovelace')
    expect(out).toContain('No longer approved')
  })

  it('gives a member no drag handles and no buttons', () => {
    const out = render({ admin: false, selected: 'b' })
    expect(out).not.toContain('draggable="true"')
    expect(out).not.toContain('<button')
    expect(out).not.toContain('Place here')
  })

  it('gives an admin drag handles, Add slot and Remove', () => {
    const out = render({ admin: true })
    expect(out).toContain('draggable="true"')
    expect(out).toContain('Add slot')
    expect(out).toContain('Remove')
    expect(out).not.toContain('Place here')
  })

  it('offers Place here on empty and filled slots once a talk is selected', () => {
    const out = render({ admin: true, selected: 'b' })
    expect(out.split('Place here').length - 1).toBe(3)
  })

  it('does not offer Place here on the slot that already holds the selected talk', () => {
    const out = render({ admin: true, selected: 'a' })
    expect(out.split('Place here').length - 1).toBe(2)
  })

  it('offers an admin the sheet layout on an empty schedule', () => {
    const out = render({ admin: true, schedule: EMPTY_SCHEDULE })
    expect(out).toContain('Start from the sheet layout')
    expect(out).toContain('Add hall')
  })

  it('tells a member there is no schedule yet', () => {
    const out = render({ admin: false, schedule: EMPTY_SCHEDULE })
    expect(out).toContain('No schedule yet')
    expect(out).not.toContain('<button')
  })
})
