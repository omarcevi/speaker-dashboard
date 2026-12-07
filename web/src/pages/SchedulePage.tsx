import { useEffect, useMemo, useRef, useState } from 'react'
import type { ScheduleBand } from '../../../functions/src/model.ts'
import { useAuth } from '../auth/AuthProvider.tsx'
import ScheduleBoard from '../components/ScheduleBoard.tsx'
import { BandEditor, HallEditor, SlotEditor, type Edit, type Run } from '../components/ScheduleEditors.tsx'
import ScheduleTalkList from '../components/ScheduleTalkList.tsx'
import { changeSchedule } from '../data/actions.ts'
import { useData } from '../data/DataProvider.tsx'
import { cardFor } from '../lib/cards.ts'
import { addHall, addSlot, place, ScheduleError, sheetLayout, talksRemovedBy, unplace, withConfirmedRemovals } from '../lib/schedule.ts'
import { isApproved, slotNotes, unplacedTalks, warningCount } from '../lib/scheduleView.ts'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const newId = () => crypto.randomUUID()

type Editing = { kind: 'hall'; id: string } | { kind: 'slot'; id: string } | { kind: 'band'; band: ScheduleBand; isNew: boolean }
/** `ids`: the talks the edit sends back; `back`: how many of them reappear on the list (the rest are no longer approved or missing). */
interface Pending { edit: Edit; ids: string[]; back: number; after?: () => void }

const goBack = (n: number) => (n === 1 ? '1 talk goes back to the list' : `${n} talks go back to the list`)
const comeOff = (n: number) => (n === 1 ? '1 talk comes off the board' : `${n} talks come off the board`)
function confirmText(count: number, back: number): string {
  if (back === count) return `${goBack(count)}.`
  if (back === 0) return `${comeOff(count)}.`
  return `${comeOff(count)}; ${back === 1 ? '1 goes' : `${back} go`} back to the list.`
}

function Confirm({ count, back, busy, onYes, onNo }: { count: number; back: number; busy: boolean; onYes: () => void; onNo: () => void }) {
  const no = useRef<HTMLButtonElement>(null)
  useEffect(() => { no.current?.focus() }, [])
  return (
    <div className="note" role="alert">
      <span>{confirmText(count, back)}</span>
      <span className="actions">
        <button ref={no} type="button" className="btn sm" onClick={onNo}>Cancel</button>
        <button type="button" className="btn sm primary" disabled={busy} onClick={onYes}>Go ahead</button>
      </span>
    </div>
  )
}

export default function SchedulePage() {
  const { me } = useAuth()
  const { schedule, scheduleFailed, cards, reviews, loading } = useData()
  const admin = me?.role === 'admin' && !scheduleFailed
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const notes = useMemo(() => slotNotes(schedule, cards, reviews), [schedule, cards, reviews])
  const talks = useMemo(() => unplacedTalks(cards, reviews, schedule, query), [cards, reviews, schedule, query])
  const unplacedIds = useMemo(() => new Set(unplacedTalks(cards, reviews, schedule, '').map((c) => c.id)), [cards, reviews, schedule])
  // A selection someone else has since taken off the list and the board is dropped.
  const picked = selected && (unplacedIds.has(selected) || schedule.slots.some((x) => x.submissionId === selected)) ? selected : null
  const warnings = warningCount(notes)

  const commit = async (edit: Edit, after?: () => void) => {
    setBusy(true)
    try {
      await changeSchedule(edit, { uid: me!.uid, name: me!.name })
      after?.()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // Tried on the schedule as shown first: a refusal shows at once. Removing a slot, hall or band that sends talks back
  // asks first, and the save is refused if the stored schedule would send back other talks. Placing and unplacing a
  // talk ({ confirm: false }) never asks.
  const run: Run = (edit, after, { confirm = true } = {}) => {
    if (busy) return
    setError(null)
    setPending(null)
    let next
    try { next = edit(schedule) } catch (e) { setError(errorText(e)); return }
    if (next === schedule) { after?.(); return }
    if (!confirm) { void commit(edit, after); return }
    const ids = talksRemovedBy(schedule, next)
    if (ids.length > 0) {
      const back = ids.filter((id) => { const c = cardFor(cards, id); return c !== undefined && isApproved(c, reviews) }).length
      setPending({ edit, ids, back, after })
      return
    }
    void commit(withConfirmedRemovals(edit, ids), after)
  }

  const confirm = () => {
    if (!pending) return
    const { edit, ids, after } = pending
    setPending(null)
    void commit(withConfirmedRemovals(edit, ids), after)
  }

  const startFromSheet = () => {
    const layout = sheetLayout(newId)
    run((s) => {
      if (s.halls.length || s.slots.length || s.bands.length) throw new ScheduleError('The schedule already has content, so the sheet layout was not added')
      return layout
    })
  }
  const addNewHall = () => {
    const id = newId()
    run((s) => addHall(s, id, `Hall ${s.halls.length + 1}`), () => setEditing({ kind: 'hall', id }))
  }
  const addBand = () => setEditing({ kind: 'band', band: { id: newId(), label: '', start: '', end: '' }, isNew: true })
  const placeSelected = (slotId: string) => {
    if (!picked) return
    const occupant = schedule.slots.find((x) => x.id === slotId)?.submissionId ?? null
    run((s) => place(s, picked, slotId, occupant), () => setSelected(null), { confirm: false })
  }
  const unplaceTalk = (cardId: string) => run((s) => unplace(s, cardId), undefined, { confirm: false })

  const editor = (() => {
    if (!admin || !editing) return null
    const close = () => setEditing(null)
    if (editing.kind === 'band') {
      const band = editing.isNew ? editing.band : schedule.bands.find((b) => b.id === editing.band.id)
      return band ? <BandEditor key={band.id} band={band} isNew={editing.isNew} run={run} busy={busy} onClose={close} /> : null
    }
    if (editing.kind === 'hall') {
      const i = schedule.halls.findIndex((h) => h.id === editing.id)
      return i < 0 ? null : <HallEditor key={editing.id} hall={schedule.halls[i]} index={i} count={schedule.halls.length} run={run} busy={busy} onClose={close} />
    }
    const slot = schedule.slots.find((x) => x.id === editing.id)
    const hall = slot && schedule.halls.find((h) => h.id === slot.hallId)
    return slot ? <SlotEditor key={slot.id} slot={slot} hallName={hall?.name ?? ''} run={run} busy={busy} onClose={close} /> : null
  })()

  const pickedCard = picked ? cardFor(cards, picked) : undefined
  return (
    <>
      <div className="title-row">
        <div>
          <h1>Schedule</h1>
          <p className="lede">Halls side by side on one day · for the team to plan with</p>
        </div>
        {admin && !loading && schedule.halls.length > 0 && (
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={addBand}>Add band</button>
            <button type="button" className="btn" disabled={busy} onClick={addNewHall}>Add hall</button>
          </div>
        )}
      </div>
      {scheduleFailed ? (
        <div className="banner" role="alert" style={{ marginTop: 16 }}>Couldn’t load the schedule, so it can’t be shown or changed. Reload the page to try again.</div>
      ) : loading ? (
        <p className="muted" style={{ marginTop: 24 }}>Loading…</p>
      ) : (
        <>
          <div className="sched-status">
            {warnings > 0 && <p className="warn-line">{plural(warnings, 'slot needs a look', 'slots need a look')}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {busy && <p className="hint" role="status">Saving…</p>}
          </div>
          {pending && <Confirm count={pending.ids.length} back={pending.back} busy={busy} onYes={confirm} onNo={() => setPending(null)} />}
          {admin && picked && (
            <div className="note">
              <span>Choose a slot for <b>{pickedCard?.title ?? 'this talk'}</b>: press “Place here”.</span>
              <button type="button" className="btn sm" onClick={() => setSelected(null)}>Cancel</button>
            </div>
          )}
          {editor}
          <div className="sched-layout">
            <ScheduleBoard schedule={schedule} cards={cards} notes={notes} admin={admin} busy={busy} selected={admin ? picked : null}
              onDrop={(cardId, slotId, expected) => run((s) => place(s, cardId, slotId, expected), () => setSelected(null), { confirm: false })}
              onPlaceSelected={placeSelected}
              onUnplace={unplaceTalk}
              onSelect={setSelected}
              onAddSlot={(hallId) => { const id = newId(); run((s) => addSlot(s, hallId, id)) }}
              onAddHall={addNewHall}
              onAddBand={addBand}
              onSheetLayout={startFromSheet}
              onEditHall={(id) => setEditing({ kind: 'hall', id })}
              onEditSlot={(id) => setEditing({ kind: 'slot', id })}
              onEditBand={(id) => { const band = schedule.bands.find((b) => b.id === id); if (band) setEditing({ kind: 'band', band, isNew: false }) }} />
            <ScheduleTalkList talks={talks} total={unplacedIds.size} query={query} onQuery={setQuery} admin={admin} busy={busy} selected={admin ? picked : null}
              onSelect={setSelected} onUnplace={unplaceTalk} />
          </div>
        </>
      )}
    </>
  )
}
