import { useState, type CSSProperties, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Schedule, ScheduleSlot } from '../../../functions/src/model.ts'
import { cardFor, type Card } from '../lib/cards.ts'
import { toMin, toTime } from '../lib/schedule.ts'
import { isTalkDrag, readTalkDrag, startTalkDrag } from '../lib/scheduleDrag.ts'
import { speakerNames, timeWindow, type SlotNote } from '../lib/scheduleView.ts'

interface Props {
  schedule: Schedule
  cards: Card[]
  notes: Map<string, SlotNote[]>
  admin: boolean
  /** The talk chosen for "Place here" (from the list or a slot's Move), or null. */
  selected: string | null
  onDrop: (cardId: string, slotId: string, expectedOccupant: string | null) => void
  onPlaceSelected: (slotId: string) => void
  onUnplace: (cardId: string) => void
  onSelect: (cardId: string | null) => void
  onAddSlot: (hallId: string) => void
  onAddHall: () => void
  onSheetLayout: () => void
  onEditHall: (hallId: string) => void
  onEditSlot: (slotId: string) => void
  onEditBand: (bandId: string) => void
}

/** Pixels per minute: a 30-minute slot is 72px, room for its times, title and speaker. */
const PPM = 2.4
const HALL_MIN_WIDTH = 190
const RULER_WIDTH = 56

const min = (t: string) => toMin(t) ?? 0
const noteText = (n: SlotNote) => (typeof n === 'string' ? n : n.clash)

// The slots' window (whole hours), widened to show every band.
function boardWindow(s: Schedule): { from: number; to: number } {
  const w = timeWindow(s)
  const from = Math.min(w.from, ...s.bands.map((b) => Math.floor(min(b.start) / 60) * 60))
  const to = Math.max(w.to, ...s.bands.map((b) => Math.ceil(min(b.end) / 60) * 60))
  return { from, to }
}

export default function ScheduleBoard(p: Props) {
  const { schedule: s, admin } = p
  const [over, setOver] = useState<string | null>(null)

  if (s.halls.length === 0) {
    return admin ? (
      <div className="card empty sched-empty">
        <b>No halls yet</b>
        Start from the sheet’s three halls and five bands, or add halls one by one.
        <div className="actions">
          <button type="button" className="btn primary" onClick={p.onSheetLayout}>Start from the sheet layout</button>
          <button type="button" className="btn" onClick={p.onAddHall}>Add hall</button>
        </div>
      </div>
    ) : (
      <div className="card empty"><b>No schedule yet</b>An admin sets up the halls and slots here.</div>
    )
  }

  const { from, to } = boardWindow(s)
  const y = (t: string) => (min(t) - from) * PPM
  const hours: number[] = []
  for (let h = from; h <= to; h += 60) hours.push(h)
  const height = (to - from) * PPM

  const dropProps = (slot: ScheduleSlot) => admin ? {
    onDragOver: (e: DragEvent) => { if (isTalkDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(slot.id) } },
    onDragLeave: () => setOver((o) => (o === slot.id ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setOver(null)
      const d = readTalkDrag(e.dataTransfer)
      if (d && d.fromSlotId !== slot.id) p.onDrop(d.cardId, slot.id, slot.submissionId)
    },
  } : {}

  const renderSlot = (slot: ScheduleSlot, hallName: string) => {
    const sid = slot.submissionId
    const card = sid ? cardFor(p.cards, sid) : undefined
    const shown = card && !card.removedFromSheet ? card : undefined
    const notes = p.notes.get(slot.id) ?? []
    const times = `${slot.start}–${slot.end}`
    const style = { top: y(slot.start), '--h': `${(min(slot.end) - min(slot.start)) * PPM}px` } as CSSProperties
    const cls = ['sched-slot', sid ? 'filled' : 'open', notes.length ? 'warn' : '', over === slot.id ? 'over' : ''].filter(Boolean).join(' ')
    return (
      <div key={slot.id} className={cls} style={style} {...dropProps(slot)}
        draggable={admin && !!sid ? true : undefined}
        onDragStart={admin && sid ? (e) => startTalkDrag(e.dataTransfer, { cardId: sid, fromSlotId: slot.id }) : undefined}
        onDragEnd={() => setOver(null)}>
        <div className="sched-time">
          {admin
            ? <button type="button" className="link-btn" aria-label={`Edit slot ${times} in ${hallName}`} onClick={() => p.onEditSlot(slot.id)}>{times}</button>
            : <span>{times}</span>}
        </div>
        {shown && (
          <>
            <Link className="sched-title" to={`/talk/${shown.id}`}>{shown.title}</Link>
            <div className="sched-who">{speakerNames(shown)}</div>
          </>
        )}
        {notes.length > 0 && <ul className="sched-notes">{notes.map((n, i) => <li key={i} className="warn-line">{noteText(n)}</li>)}</ul>}
        {admin && (
          <div className="sched-acts">
            {p.selected && p.selected !== sid && <button type="button" className="btn sm" onClick={() => p.onPlaceSelected(slot.id)}>Place here</button>}
            {sid && <button type="button" className="btn sm text" aria-pressed={p.selected === sid} onClick={() => p.onSelect(p.selected === sid ? null : sid)}>Move</button>}
            {sid && <button type="button" className="btn sm text" onClick={() => p.onUnplace(sid)}>Remove</button>}
          </div>
        )}
      </div>
    )
  }

  const gridStyle = {
    gridTemplateColumns: `${RULER_WIDTH}px repeat(${s.halls.length}, minmax(${HALL_MIN_WIDTH}px, 1fr))`,
    minWidth: RULER_WIDTH + s.halls.length * HALL_MIN_WIDTH,
    '--hour': `${60 * PPM}px`,
  } as CSSProperties
  return (
    <div className="card sched-scroll">
      <div className="sched-grid" style={gridStyle}>
        <div className="sched-corner" />
        {s.halls.map((h, i) => (
          <div key={h.id} className="sched-hall" style={{ gridColumn: i + 2 }}>
            <div className="sched-hall-name">
              {admin ? <button type="button" className="link-btn" aria-label={`Edit ${h.name || 'hall'}`} onClick={() => p.onEditHall(h.id)}>{h.name || 'Untitled hall'}</button> : <b>{h.name || 'Untitled hall'}</b>}
            </div>
            <div className="hint">{h.slotMinutes} min</div>
            {admin && <button type="button" className="btn sm" onClick={() => p.onAddSlot(h.id)}>Add slot</button>}
          </div>
        ))}
        <div className="sched-ruler" style={{ height }}>
          {hours.map((h) => <span key={h} style={{ top: (h - from) * PPM }}>{toTime(h)}</span>)}
        </div>
        {s.halls.map((h, i) => (
          <div key={h.id} className="sched-col" style={{ height, gridColumn: i + 2 }}>
            {s.slots.filter((x) => x.hallId === h.id).map((x) => renderSlot(x, h.name))}
          </div>
        ))}
        <div className="sched-bands" style={{ height }}>
          {s.bands.map((b) => {
            const style = { top: y(b.start), height: (min(b.end) - min(b.start)) * PPM }
            const text = <><b>{b.label || 'Untitled band'}</b> <span>{b.start}–{b.end}</span></>
            return admin
              ? <button key={b.id} type="button" className="sched-band" style={style} aria-label={`Edit band ${b.label} ${b.start}–${b.end}`} onClick={() => p.onEditBand(b.id)}>{text}</button>
              : <div key={b.id} className="sched-band" style={style}>{text}</div>
          })}
        </div>
      </div>
    </div>
  )
}
