import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Schedule, ScheduleBand, ScheduleHall, ScheduleSlot } from '../../../functions/src/model.ts'
import { moveHall, removeBand, removeHall, removeSlot, ScheduleError, setBand, toMin, updateHall, updateSlot } from '../lib/schedule.ts'

export type Edit = (s: Schedule) => Schedule
/** Applies an edit; `after` runs once it is saved. It asks first when the edit sends talks back to the list, unless
 *  `confirm` is false (placing or unplacing a talk). */
export type Run = (edit: Edit, after?: () => void, opts?: { confirm?: boolean }) => void

// An empty field is not 0: it reaches the range check as NaN and is refused there.
const num = (v: string) => (v.trim() === '' ? NaN : Number(v))
const times = (start: string, end: string) => {
  if (toMin(start) === null || toMin(end) === null) throw new ScheduleError('Times must be HH:MM')
}

function Panel({ title, onSubmit, onCancel, busy, children, extra }: {
  title: string; onSubmit: () => void; onCancel: () => void; busy: boolean; children: ReactNode; extra?: ReactNode
}) {
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLInputElement>('input')?.focus() }, [])
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit() }
  return (
    <form ref={ref} className="card pad sched-editor" aria-label={title} onSubmit={submit}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <h2>{title}</h2>
      <fieldset className="sched-fields" disabled={busy}>{children}</fieldset>
      <div className="sched-editor-foot">
        {extra}
        <span className="grow" />
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy}>Save</button>
      </div>
    </form>
  )
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="field"><label htmlFor={id}>{label}</label>{children}</div>
)

export function HallEditor({ hall, index, count, run, busy, onClose }: {
  hall: ScheduleHall; index: number; count: number; run: Run; busy: boolean; onClose: () => void
}) {
  const [name, setName] = useState(hall.name)
  const [slot, setSlot] = useState(String(hall.slotMinutes))
  const [gap, setGap] = useState(String(hall.gapMinutes))
  const [first, setFirst] = useState(hall.firstStart)
  const save = () => run((s) => updateHall(s, hall.id, { name: name.trim(), slotMinutes: num(slot), gapMinutes: num(gap), firstStart: first }), onClose)
  return (
    <Panel title={`Edit ${hall.name || 'hall'}`} onSubmit={save} onCancel={onClose} busy={busy}
      extra={<>
        <button type="button" className="btn sm text" disabled={busy || index === 0} onClick={() => run((s) => moveHall(s, hall.id, -1))}>Move left</button>
        <button type="button" className="btn sm text" disabled={busy || index === count - 1} onClick={() => run((s) => moveHall(s, hall.id, 1))}>Move right</button>
        <button type="button" className="btn sm text" disabled={busy} onClick={() => run((s) => removeHall(s, hall.id), onClose)}>Remove hall</button>
      </>}>
      <Field id="hall-name" label="Name"><input id="hall-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field id="hall-slot" label="Slot length (minutes)"><input id="hall-slot" className="input" type="number" min={5} max={480} value={slot} onChange={(e) => setSlot(e.target.value)} /></Field>
      <Field id="hall-gap" label="Gap (minutes)"><input id="hall-gap" className="input" type="number" min={0} max={240} value={gap} onChange={(e) => setGap(e.target.value)} /></Field>
      <Field id="hall-first" label="First start"><input id="hall-first" className="input" type="time" value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
      <p className="hint sched-wide">Slot length, gap and first start apply to slots added from now on; existing slots keep their times.</p>
    </Panel>
  )
}

export function SlotEditor({ slot, hallName, run, busy, onClose }: {
  slot: ScheduleSlot; hallName: string; run: Run; busy: boolean; onClose: () => void
}) {
  const [start, setStart] = useState(slot.start)
  const [end, setEnd] = useState(slot.end)
  const save = () => run((s) => { times(start, end); return updateSlot(s, slot.id, start, end) }, onClose)
  return (
    <Panel title={`Edit slot in ${hallName || 'hall'}`} onSubmit={save} onCancel={onClose} busy={busy}
      extra={<button type="button" className="btn sm text" disabled={busy} onClick={() => run((s) => removeSlot(s, slot.id), onClose)}>Remove slot</button>}>
      <Field id="slot-start" label="Start"><input id="slot-start" className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field id="slot-end" label="End"><input id="slot-end" className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
    </Panel>
  )
}

/** Edits a band, or adds one when `isNew` (nothing is saved until Save). */
export function BandEditor({ band, isNew, run, busy, onClose }: {
  band: ScheduleBand; isNew: boolean; run: Run; busy: boolean; onClose: () => void
}) {
  const [label, setLabel] = useState(band.label)
  const [start, setStart] = useState(band.start)
  const [end, setEnd] = useState(band.end)
  const save = () => run((s) => { times(start, end); return setBand(s, { id: band.id, label: label.trim(), start, end }) }, onClose)
  return (
    <Panel title={isNew ? 'Add band' : `Edit ${band.label || 'band'}`} onSubmit={save} onCancel={onClose} busy={busy}
      extra={isNew ? undefined : <button type="button" className="btn sm text" disabled={busy} onClick={() => run((s) => removeBand(s, band.id), onClose)}>Remove band</button>}>
      <Field id="band-label" label="Label"><input id="band-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <Field id="band-start" label="Start"><input id="band-start" className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field id="band-end" label="End"><input id="band-end" className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      <p className="hint sched-wide">A band across all halls. Slots under it are removed; talks in them go back to the list.</p>
    </Panel>
  )
}
