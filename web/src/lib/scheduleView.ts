import type { Review, Schedule, ScheduleSlot } from '../../../functions/src/model.ts'
import { cardFor, type Card } from './cards.ts'
import { searchKey } from './listView.ts'
import { toMin } from './schedule.ts'
import { statusOf } from './status.ts'

export type SlotNote = 'No longer approved' | 'Talk missing' | { clash: string }

export function isApproved(card: Card, reviews: Map<string, Review>): boolean {
  return statusOf(reviews, card.id) === 'approved' && !card.removedFromSheet
}

function haystack(c: Card): string {
  const co = c.coSpeaker
  return searchKey([c.title, c.firstName, c.lastName, co?.firstName ?? '', co?.lastName ?? '', c.topic].join(' '))
}

export function unplacedTalks(cards: Card[], reviews: Map<string, Review>, s: Schedule, query: string): Card[] {
  const placed = new Set(s.slots.map((x) => x.submissionId))
  const q = searchKey(query.trim())
  return cards
    .filter((c) => isApproved(c, reviews) && !placed.has(c.id) && (!q || haystack(c).includes(q)))
    .sort((a, b) => a.title.localeCompare(b.title))
}

const norm = (e: string) => e.trim().toLowerCase()

// A speaker is identified by speakerKey and, when present, the co-speaker's email.
function people(c: Card): { key: string; emails: Set<string> } {
  const emails = new Set<string>()
  if (c.coSpeaker?.email) emails.add(norm(c.coSpeaker.email))
  return { key: c.speakerKey, emails }
}

function sharesSpeaker(a: Card, b: Card): boolean {
  const pa = people(a)
  const pb = people(b)
  if (pa.key === pb.key) return true
  for (const e of pa.emails) if (pb.emails.has(e) || norm(b.email) === e) return true
  for (const e of pb.emails) if (norm(a.email) === e) return true
  return false
}

// Stored times are validated on read; an unparseable one counts as 0.
const min = (t: string) => toMin(t) ?? 0
const overlaps = (a: ScheduleSlot, b: ScheduleSlot) => min(a.start) < min(b.end) && min(b.start) < min(a.end)

export function slotNotes(s: Schedule, cards: Card[], reviews: Map<string, Review>): Map<string, SlotNote[]> {
  const out = new Map<string, SlotNote[]>()
  const resolved = new Map<string, Card | undefined>()
  for (const slot of s.slots) {
    if (!slot.submissionId) continue
    const card = cardFor(cards, slot.submissionId)
    resolved.set(slot.id, card && !card.removedFromSheet ? card : undefined)
  }
  const hallName = (id: string) => s.halls.find((h) => h.id === id)?.name ?? ''
  for (const slot of s.slots) {
    if (!slot.submissionId) continue
    const card = resolved.get(slot.id)
    const notes: SlotNote[] = []
    if (!card) notes.push('Talk missing')
    else {
      if (statusOf(reviews, card.id) !== 'approved') notes.push('No longer approved')
      for (const other of s.slots) {
        const oc = resolved.get(other.id)
        if (other.id === slot.id || !oc || other.hallId === slot.hallId || !overlaps(slot, other)) continue
        if (sharesSpeaker(card, oc)) notes.push({ clash: `Also in ${hallName(other.hallId)} at ${other.start}` })
      }
    }
    if (notes.length) out.set(slot.id, notes)
  }
  return out
}

export function warningCount(notes: Map<string, SlotNote[]>): number {
  let n = 0
  for (const v of notes.values()) if (v.length) n++
  return n
}

export function timeWindow(s: Schedule): { from: number; to: number } {
  if (!s.slots.length) return { from: 600, to: 1080 }
  const from = Math.min(...s.slots.map((x) => min(x.start)))
  const to = Math.max(...s.slots.map((x) => min(x.end)))
  return { from: Math.floor(from / 60) * 60, to: Math.ceil(to / 60) * 60 }
}

/** "First Last", plus " & First Last" for a co-speaker. */
export function speakerNames(c: Card): string {
  const co = c.coSpeaker ? `${c.coSpeaker.firstName} ${c.coSpeaker.lastName}`.trim() : ''
  return [`${c.firstName} ${c.lastName}`.trim(), co].filter(Boolean).join(' & ')
}
