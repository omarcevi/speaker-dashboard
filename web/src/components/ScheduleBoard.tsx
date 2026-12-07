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
  /** A change is being saved: buttons and dragging are off until it finishes. */
  busy: boolean
  /** The talk chosen for "Place here" (from the list or a slot's Move), or null. */
  selected: string | null
  onDrop: (cardId: string, slotId: string, expectedOccupant: string | null) => void
  onPlaceSelected: (slotId: string) => void
  onUnplace: (cardId: string) => void
  onSelect: (cardId: string | null) => void
  onAddSlot: (hallId: string) => void
  onAddHall: () => void
  onAddBand: () => void
  onSheetLayout: () => void
  onEditHall: (hallId: string) => void
  onEditSlot: (slotId: string) => void
  onEditBand: (bandId: string) => void
}

/** Pixels per minute: a 30-minute slot is 72px, room for its time line, title, speaker and actions. */
const PPM = 2.4
/** Three halls fit beside the side list at 1200px wide with the nav shown. */
const HALL_MIN_WIDTH = 150
const RULER_WIDTH = 56
/** Matches `.sched-grid` column-gap. */
const COLUMN_GAP = 8
/** From this length a slot has room for a two-line title. */
const ROOMY_MINUTES = 45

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
  const { schedule: s, admin, busy } = p
  const [over, setOver] = useState<string | null>(null)

  if (s.halls.length === 0 && s.bands.length > 0) {
    return (
      <div className="card empty sched-empty">
        <b>No halls yet</b>
        {admin ? 'Add a hall to place slots. The bands are already set:' : 'An admin sets up the halls and slots here. Bands so far:'}
        <ul className="sched-empty-bands">
          {s.bands.map((b) => {
            const text = `${b.label || 'Untitled band'} ${b.start}–${b.end}`
            return (
              <li key={b.id}>
                {admin
                  ? <button type="button" className="link-btn" disabled={busy} aria-label={`Edit band ${text}`} onClick={() => p.onEditBand(b.id)}>{text}</button>
                  : text}
              </li>
            )
          })}
        </ul>
        {admin && (
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={p.onAddBand}>Add band</button>
            <button type="button" className="btn primary" disabled={busy} onClick={p.onAddHall}>Add hall</button>
          </div>
        )}
      </div>
    )
  }

  if (s.halls.length === 0) {
    const blank = s.slots.length === 0
    return admin ? (
      <div className="card empty sched-empty">
        <b>No halls yet</b>
        {blank ? 'Start from the sheet’s three halls and five bands, or add halls one by one.' : 'Add a hall to place slots.'}
        <div className="actions">
          {blank && <button type="button" className="btn primary" disabled={busy} onClick={p.onSheetLayout}>Start from the sheet layout</button>}
          <button type="button" className="btn" disabled={busy} onClick={p.onAddHall}>Add hall</button>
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
    onDragOver: (e: DragEvent) => { if (!busy && isTalkDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(slot.id) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === slot.id ? null : o)) },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setOver(null)
      if (busy) return
      const d = readTalkDrag(e.dataTransfer)
      if (d && d.fromSlotId !== slot.id) p.onDrop(d.cardId, slot.id, slot.submissionId)
    },
  } : {}

  const renderSlot = (slot: ScheduleSlot, hallName: string) => {
    const sid = slot.submissionId
    const card = sid ? cardFor(p.cards, sid) : undefined
    const shown = card && !card.removedFromSheet ? card : undefined
    const warning = (p.notes.get(slot.id) ?? []).map(noteText).join(' · ')
    const times = `${slot.start}–${slot.end}`
    const minutes = min(slot.end) - min(slot.start)
    const style = { top: y(slot.start), height: minutes * PPM } as CSSProperties
    const cls = ['sched-slot', sid ? 'filled' : 'open', warning ? 'warn' : '', minutes >= ROOMY_MINUTES ? 'roomy' : '', over === slot.id ? 'over' : ''].filter(Boolean).join(' ')
    const placeHere = admin && p.selected && p.selected !== sid
    // While another talk waits for "Place here", a filled slot offers Place here and Remove; Move would crowd them out.
    const move = admin && sid && !placeHere
    return (
      <div key={slot.id} className={cls} style={style} {...dropProps(slot)}
        draggable={admin && sid ? !busy : undefined}
        onDragStart={admin && sid && !busy ? (e) => startTalkDrag(e.dataTransfer, { cardId: sid, fromSlotId: slot.id }) : undefined}
        onDragEnd={() => setOver(null)}>
        <div className={warning ? 'sched-line warn-line' : 'sched-line'} title={warning ? `${times} · ${warning}` : undefined}>
          {admin
            ? <button type="button" className="link-btn sched-time" disabled={busy} aria-label={`Edit slot ${times} in ${hallName}`} onClick={() => p.onEditSlot(slot.id)}>{times}</button>
            : <span className="sched-time">{times}</span>}
          {warning && <span className="sched-warn">· {warning}</span>}
        </div>
        {shown && (
          <>
            <Link className="sched-title" to={`/talk/${shown.id}`} title={shown.title}>{shown.title}</Link>
            <div className="sched-who">{speakerNames(shown)}</div>
          </>
        )}
        {(placeHere || (admin && sid)) && (
          <div className="sched-acts">
            {placeHere && <button type="button" className="link-btn" disabled={busy} onClick={() => p.onPlaceSelected(slot.id)}>Place here</button>}
            {move && <button type="button" className="link-btn" disabled={busy} aria-pressed={p.selected === sid} onClick={() => p.onSelect(p.selected === sid ? null : sid)}>Move</button>}
            {admin && sid && <button type="button" className="link-btn" disabled={busy} onClick={() => p.onUnplace(sid)}>Remove</button>}
          </div>
        )}
      </div>
    )
  }

  const gridStyle = {
    gridTemplateColumns: `${RULER_WIDTH}px repeat(${s.halls.length}, minmax(${HALL_MIN_WIDTH}px, 1fr))`,
    minWidth: RULER_WIDTH + s.halls.length * (HALL_MIN_WIDTH + COLUMN_GAP),
    '--hour': `${60 * PPM}px`,
  } as CSSProperties
  return (
    <div className="card sched-scroll">
      <div className="sched-grid" style={gridStyle}>
        <div className="sched-corner" />
        {s.halls.map((h, i) => (
          <div key={h.id} className="sched-hall" style={{ gridColumn: i + 2 }}>
            <div className="sched-hall-name">
              {admin ? <button type="button" className="link-btn" disabled={busy} aria-label={`Edit ${h.name || 'hall'}`} onClick={() => p.onEditHall(h.id)}>{h.name || 'Untitled hall'}</button> : <b>{h.name || 'Untitled hall'}</b>}
            </div>
            <div className="hint">{h.slotMinutes} min</div>
            {admin && <button type="button" className="btn sm" disabled={busy} onClick={() => p.onAddSlot(h.id)}>Add slot</button>}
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
              ? <button key={b.id} type="button" className="sched-band" style={style} disabled={busy} aria-label={`Edit band ${b.label} ${b.start}–${b.end}`} onClick={() => p.onEditBand(b.id)}>{text}</button>
              : <div key={b.id} className="sched-band" style={style}>{text}</div>
          })}
        </div>
      </div>
    </div>
  )
}
