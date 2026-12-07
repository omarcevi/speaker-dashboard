import { describe, expect, it } from 'vitest'
import type { Review, Schedule, ScheduleSlot, Submission } from '../../../functions/src/model.ts'
import { buildCards } from './cards.ts'
import { slotNotes, timeWindow, unplacedTalks, warningCount } from './scheduleView.ts'
import { fakeReview, fakeSub } from './testing.ts'

const halls = [
  { id: 'h1', name: 'Main Hall', slotMinutes: 30, gapMinutes: 10, firstStart: '10:00' },
  { id: 'h2', name: 'Second Hall', slotMinutes: 30, gapMinutes: 10, firstStart: '10:00' },
]
const slot = (id: string, hallId: string, start: string, end: string, submissionId: string | null): ScheduleSlot => ({ id, hallId, start, end, submissionId })
const sched = (slots: ScheduleSlot[]): Schedule => ({ halls, slots, bands: [] })
const cardsOf = (subs: Submission[]) => buildCards(subs, () => false)
const approved = (...ids: string[]) => new Map<string, Review>(ids.map((i) => [i, fakeReview('approved')]))

describe('unplacedTalks', () => {
  const subs = [
    fakeSub({ id: 'a', row: 1, title: 'Zebra', speakerKey: 'sa' }),
    fakeSub({ id: 'b', row: 2, title: 'Apple', speakerKey: 'sb' }),
    fakeSub({ id: 'c', row: 3, title: 'Placed', speakerKey: 'sc' }),
    fakeSub({ id: 'd', row: 4, title: 'Declined', speakerKey: 'sd' }),
    fakeSub({ id: 'e', row: 5, title: 'Pending', speakerKey: 'se' }),
    fakeSub({ id: 'f', row: 6, title: 'Removed', speakerKey: 'sf', removedFromSheet: true }),
  ]
  const cards = cardsOf(subs)
  const reviews = new Map<string, Review>([...approved('a', 'b', 'c', 'f'), ['d', fakeReview('declined')]])

  it('lists approved, unplaced, present talks sorted by title', () => {
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'c')])
    expect(unplacedTalks(cards, reviews, s, '').map((c) => c.id)).toEqual(['b', 'a'])
  })

  it('matches co-speaker names and ignores case and diacritics', () => {
    const co = { firstName: 'Çağla', lastName: 'Yıldız', bio: '', email: 'cy@example.com', phone: '', linkedin: '', x: '', instagram: '', photoUrl: '' }
    const withCo = cardsOf([fakeSub({ id: 'a', row: 1, title: 'Zebra', coSpeaker: co }), fakeSub({ id: 'b', row: 2, title: 'Apple' })])
    expect(unplacedTalks(withCo, approved('a', 'b'), sched([]), 'cagla yildiz').map((c) => c.id)).toEqual(['a'])
  })

  it('matches title, speaker and topic', () => {
    const t = cardsOf([fakeSub({ id: 'a', row: 1, title: 'Alpha', firstName: 'Grace', lastName: 'Hopper', topic: 'Compilers' })])
    for (const q of ['alph', 'hopper', 'compil']) expect(unplacedTalks(t, approved('a'), sched([]), q)).toHaveLength(1)
    expect(unplacedTalks(t, approved('a'), sched([]), 'nope')).toHaveLength(0)
  })
})

describe('slotNotes', () => {
  it('flags a placed talk that is no longer approved', () => {
    const cards = cardsOf([fakeSub({ id: 'a', row: 1 })])
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'a')])
    const reviews = new Map([['a', fakeReview('declined')]])
    expect(slotNotes(s, cards, reviews).get('s1')).toEqual(['No longer approved'])
    expect(unplacedTalks(cards, reviews, s, '')).toEqual([])
  })

  it('flags a missing talk only with Talk missing', () => {
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'ghost')])
    expect(slotNotes(s, [], new Map()).get('s1')).toEqual(['Talk missing'])
    const removed = cardsOf([fakeSub({ id: 'a', row: 1, removedFromSheet: true })])
    expect(slotNotes(sched([slot('s1', 'h1', '10:00', '10:30', 'a')]), removed, approved('a')).get('s1')).toEqual(['Talk missing'])
  })

  it('has no entry for fine or empty slots', () => {
    const cards = cardsOf([fakeSub({ id: 'a', row: 1 })])
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'a'), slot('s2', 'h1', '10:40', '11:10', null)])
    const notes = slotNotes(s, cards, approved('a'))
    expect(notes.has('s1')).toBe(false)
    expect(notes.has('s2')).toBe(false)
  })

  it('flags the same speaker in overlapping slots in two halls on both', () => {
    const cards = cardsOf([fakeSub({ id: 'a', row: 1, speakerKey: 'x', title: 'One' }), fakeSub({ id: 'b', row: 2, speakerKey: 'x', title: 'Two' })])
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'a'), slot('s2', 'h2', '10:15', '10:45', 'b')])
    const notes = slotNotes(s, cards, approved('a', 'b'))
    expect(notes.get('s1')).toEqual([{ clash: 'Also in Second Hall at 10:15' }])
    expect(notes.get('s2')).toEqual([{ clash: 'Also in Main Hall at 10:00' }])
    expect(warningCount(notes)).toBe(2)
  })

  it('clashes on a co-speaker email regardless of case, in either direction', () => {
    const co = { firstName: 'C', lastName: 'S', bio: '', email: ' Ada@Example.com ', phone: '', linkedin: '', x: '', instagram: '', photoUrl: '' }
    const cards = cardsOf([fakeSub({ id: 'a', row: 1, speakerKey: 'p', email: 'p@example.com', coSpeaker: co }), fakeSub({ id: 'b', row: 2, speakerKey: 'q', email: 'ada@example.com' })])
    const s = sched([slot('s1', 'h1', '10:00', '10:30', 'a'), slot('s2', 'h2', '10:00', '10:30', 'b')])
    const notes = slotNotes(s, cards, approved('a', 'b'))
    expect(notes.get('s1')).toHaveLength(1)
    expect(notes.get('s2')).toHaveLength(1)
  })

  it('does not clash when slots only touch, or share a hall', () => {
    const cards = cardsOf([fakeSub({ id: 'a', row: 1, speakerKey: 'x' }), fakeSub({ id: 'b', row: 2, speakerKey: 'x' })])
    const touching = sched([slot('s1', 'h1', '10:00', '10:30', 'a'), slot('s2', 'h2', '10:30', '11:00', 'b')])
    expect(slotNotes(touching, cards, approved('a', 'b')).size).toBe(0)
    const sameHall = sched([slot('s1', 'h1', '10:00', '10:30', 'a'), slot('s2', 'h1', '10:15', '10:45', 'b')])
    expect(slotNotes(sameHall, cards, approved('a', 'b')).size).toBe(0)
  })
})

describe('warningCount', () => {
  it('counts slots with at least one note', () => {
    expect(warningCount(new Map([['a', ['Talk missing'], ], ['b', []], ['c', ['No longer approved', { clash: 'x' }]]] as never))).toBe(2)
  })
})

describe('timeWindow', () => {
  it('floors the earliest start and ceils the latest end to the hour', () => {
    const s = sched([slot('s1', 'h1', '10:00', '10:30', null), slot('s2', 'h1', '16:40', '17:20', null)])
    expect(timeWindow(s)).toEqual({ from: 600, to: 1080 })
  })
  it('defaults when empty', () => {
    expect(timeWindow(sched([]))).toEqual({ from: 600, to: 1080 })
  })
})
