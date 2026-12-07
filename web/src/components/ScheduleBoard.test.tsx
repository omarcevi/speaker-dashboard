import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Schedule } from '../../../functions/src/model.ts'
import { buildCards } from '../lib/cards.ts'
import { EMPTY_SCHEDULE } from '../lib/schedule.ts'
import type { SlotNote } from '../lib/scheduleView.ts'
import { fakeSub } from '../lib/testing.ts'
import ScheduleBoard from './ScheduleBoard.tsx'
import ScheduleTalkList from './ScheduleTalkList.tsx'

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

const render = (over: { schedule?: Schedule; admin?: boolean; busy?: boolean; selected?: string | null } = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ScheduleBoard schedule={over.schedule ?? schedule} cards={cards} notes={notes} admin={over.admin ?? false} busy={over.busy ?? false}
        selected={over.selected ?? null}
        onDrop={noop} onPlaceSelected={noop} onUnplace={noop} onSelect={noop} onAddSlot={noop} onAddHall={noop} onAddBand={noop} onSheetLayout={noop}
        onEditHall={noop} onEditSlot={noop} onEditBand={noop} />
    </MemoryRouter>,
  )
const count = (out: string, s: string) => out.split(s).length - 1
const bandsOnly: Schedule = { halls: [], slots: [], bands: [{ id: 'b1', label: 'Keynote', start: '10:00', end: '10:50' }] }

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

  it('shows a slot warning on its first line, with the time and a marker', () => {
    for (const admin of [false, true]) {
      const out = render({ admin })
      const line = /<div class="sched-line warn-line"[^>]*>(.*?)<\/div>/.exec(out)?.[1] ?? ''
      expect(line).toContain('11:00–11:30')
      expect(line).toContain('· No longer approved')
      expect(out.indexOf('sched-line warn-line')).toBeLessThan(out.indexOf('Signals in Practice'))
    }
  })

  it('keeps Move and Remove on a filled slot without a hover', () => {
    const out = render({ admin: true })
    expect(out).toMatch(/<div class="sched-acts">.*Move.*Remove.*<\/div>/)
  })

  it('gives a member no drag handles and no buttons', () => {
    const out = render({ admin: false, selected: 'b' })
    expect(out).not.toContain('draggable="true"')
    expect(out).not.toContain('<button')
    expect(out).not.toContain('Place here')
    expect(out).not.toContain('Move')
    expect(out).not.toContain('Remove')
  })

  it('turns off every button and drag while a change is saved', () => {
    const out = render({ admin: true, busy: true, selected: 'b' })
    expect(count(out, '<button')).toBeGreaterThan(0)
    expect(count(out, '<button')).toBe(count(out, 'disabled=""'))
    expect(out).not.toContain('draggable="true"')
    expect(out).toContain('draggable="false"')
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

  it('shows the bands with Add band and Add hall when there are bands but no halls', () => {
    const out = render({ admin: true, schedule: bandsOnly })
    expect(out).toContain('Keynote 10:00–10:50')
    expect(out).toContain('Add band')
    expect(out).toContain('Add hall')
    expect(out).not.toContain('Start from the sheet layout')
    const member = render({ admin: false, schedule: bandsOnly })
    expect(member).toContain('Keynote 10:00–10:50')
    expect(member).not.toContain('<button')
  })

  it('offers the sheet layout only when there are no halls, slots or bands', () => {
    const orphan: Schedule = { halls: [], slots: [{ id: 's1', hallId: 'gone', start: '11:00', end: '11:30', submissionId: null }], bands: [] }
    const out = render({ admin: true, schedule: orphan })
    expect(out).not.toContain('Start from the sheet layout')
    expect(out).toContain('Add hall')
  })

  it('tells a member there is no schedule yet', () => {
    const out = render({ admin: false, schedule: EMPTY_SCHEDULE })
    expect(out).toContain('No schedule yet')
    expect(out).not.toContain('<button')
  })
})

describe('ScheduleTalkList', () => {
  const list = (over: { query?: string; admin?: boolean; busy?: boolean } = {}) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <ScheduleTalkList talks={cards.slice(0, 1)} total={12} query={over.query ?? ''} onQuery={noop} admin={over.admin ?? true}
          busy={over.busy ?? false} selected={null} onSelect={noop} onUnplace={noop} />
      </MemoryRouter>,
    )

  it('counts the matches out of all unplaced talks while searching', () => {
    expect(list({ query: 'sig' })).toContain('(1 of 12)')
    expect(list({ query: '  ' })).toContain('(1)')
    expect(list()).not.toContain(' of 12')
  })

  it('turns off Select and drag while a change is saved', () => {
    const out = list({ busy: true })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Select<\/button>/)
    expect(out).not.toContain('draggable="true"')
  })

  it('gives a member no drag handles and no buttons', () => {
    const out = list({ admin: false })
    expect(out).not.toContain('draggable=')
    expect(out).not.toContain('<button')
  })
})
