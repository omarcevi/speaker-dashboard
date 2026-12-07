// The talk being dragged on the schedule board: the card id and the slot it came from (null from the side list).
export interface TalkDrag { cardId: string; fromSlotId: string | null }

const TYPE = 'application/x-schedule-talk'

export function startTalkDrag(dt: DataTransfer, drag: TalkDrag): void {
  dt.setData(TYPE, JSON.stringify(drag))
  dt.effectAllowed = 'move'
}

/** Only the type is readable while dragging over; the data is readable on drop. */
export const isTalkDrag = (dt: DataTransfer): boolean => dt.types.includes(TYPE)

export function readTalkDrag(dt: DataTransfer): TalkDrag | null {
  try {
    const v: unknown = JSON.parse(dt.getData(TYPE))
    if (typeof v !== 'object' || v === null) return null
    const { cardId, fromSlotId } = v as Record<string, unknown>
    if (typeof cardId !== 'string' || !cardId) return null
    return { cardId, fromSlotId: typeof fromSlotId === 'string' ? fromSlotId : null }
  } catch {
    return null
  }
}
