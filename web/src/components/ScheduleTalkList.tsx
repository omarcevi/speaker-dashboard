import { useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Card } from '../lib/cards.ts'
import { isTalkDrag, readTalkDrag, startTalkDrag } from '../lib/scheduleDrag.ts'
import { speakerNames } from '../lib/scheduleView.ts'
import { IconSearch } from './Icons.tsx'

interface Props {
  /** Approved talks not on the board, already filtered by `query`. */
  talks: Card[]
  /** All approved talks not on the board, before the search. */
  total: number
  query: string
  onQuery: (q: string) => void
  admin: boolean
  /** A change is being saved: buttons and dragging are off until it finishes. */
  busy: boolean
  selected: string | null
  onSelect: (cardId: string | null) => void
  /** A talk dragged here from a slot goes back to the list. */
  onUnplace: (cardId: string) => void
}

export default function ScheduleTalkList({ talks, total, query, onQuery, admin, busy, selected, onSelect, onUnplace }: Props) {
  const [over, setOver] = useState(false)
  const searching = query.trim() !== ''
  const drop = admin ? {
    onDragOver: (e: DragEvent) => { if (!busy && isTalkDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setOver(false)
      if (busy) return
      const d = readTalkDrag(e.dataTransfer)
      if (d?.fromSlotId) onUnplace(d.cardId)
    },
  } : {}

  return (
    <aside className={over ? 'card sched-list over' : 'card sched-list'} aria-label="Approved, not placed" {...drop}>
      <h2>Approved, not placed <span className="muted">({searching ? `${talks.length} of ${total}` : talks.length})</span></h2>
      <label className="search">
        <IconSearch />
        <input type="search" placeholder="Search talks" aria-label="Search talks" value={query} onChange={(e) => onQuery(e.target.value)} />
      </label>
      {admin && <p className="hint">Drag a talk onto a slot, or select it and press “Place here”. Drop a placed talk here to take it off the board.</p>}
      {talks.length === 0 ? (
        <p className="muted sched-list-empty">{searching ? 'No talks match.' : 'Every approved talk is on the board.'}</p>
      ) : (
        <ul>
          {talks.map((c) => (
            <li key={c.id} className={selected === c.id ? 'sched-talk picked' : 'sched-talk'}
              draggable={admin ? !busy : undefined}
              onDragStart={admin && !busy ? (e) => startTalkDrag(e.dataTransfer, { cardId: c.id, fromSlotId: null }) : undefined}>
              <Link className="sched-title" to={`/talk/${c.id}`}>{c.title}</Link>
              <div className="sched-who">{speakerNames(c)}</div>
              {c.topic && <div className="hint">{c.topic}</div>}
              {admin && (
                <button type="button" className="btn sm" disabled={busy} aria-pressed={selected === c.id} onClick={() => onSelect(selected === c.id ? null : c.id)}>
                  {selected === c.id ? 'Selected' : 'Select'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
