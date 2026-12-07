import { addDoc, collection, deleteDoc, doc, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { ref as storageRef, uploadBytes } from 'firebase/storage'
import type { EmailTemplate, Schedule, EventField, RecipientRule, Role, Stage, Status, TemplateAttachment } from '../../../functions/src/model.ts'
import { db, storage } from '../firebase.ts'
import { displayFileName, safeFileName } from '../lib/emails.ts'
import { checkCaps, readSchedule } from '../lib/schedule.ts'
import { changedExceptions, readExceptions, readStages } from '../lib/stages.ts'

export interface Actor { uid: string; name: string }

export async function setScore(submissionId: string, value: 1 | 2 | 3 | 4 | 5 | null, me: Actor): Promise<void> {
  const ref = doc(db, 'scores', `${submissionId}__${me.uid}`)
  if (value === null) {
    await deleteDoc(ref)
    return
  }
  await setDoc(ref, { submissionId, uid: me.uid, name: me.name, value, updatedAt: serverTimestamp() })
}

export async function setStatus(submissionId: string, from: Status, to: Status, me: Actor): Promise<void> {
  if (from === to) return
  const batch = writeBatch(db)
  batch.set(doc(db, 'reviews', submissionId), {
    status: to,
    updatedAt: serverTimestamp(),
    updatedBy: me.uid,
    updatedByName: me.name,
  })
  batch.set(doc(collection(db, 'reviews', submissionId, 'history')), {
    from,
    to,
    by: me.uid,
    byName: me.name,
    at: serverTimestamp(),
  })
  await batch.commit()
}

export async function addComment(submissionId: string, text: string, me: Actor): Promise<void> {
  await addDoc(collection(db, 'comments'), {
    submissionId,
    uid: me.uid,
    name: me.name,
    text,
    createdAt: serverTimestamp(),
    editedAt: null,
  })
}

export async function editComment(commentId: string, text: string): Promise<void> {
  await updateDoc(doc(db, 'comments', commentId), { text, editedAt: serverTimestamp() })
}

export async function deleteComment(commentId: string): Promise<void> {
  await deleteDoc(doc(db, 'comments', commentId))
}

export async function setRole(uid: string, role: Role): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { role })
}

export type TemplateInput = Pick<EmailTemplate, 'name' | 'subject' | 'body' | 'attachments'> & { rule: RecipientRule; html: string | null }

// Creates with an auto id when `id` is null; returns the id. Templates are not tied to a stage yet.
export async function saveTemplate(id: string | null, t: TemplateInput, me: Actor): Promise<string> {
  const tref = id === null ? doc(collection(db, 'templates')) : doc(db, 'templates', id)
  await setDoc(tref, {
    name: t.name,
    subject: t.subject,
    body: t.body,
    html: t.html,
    attachments: t.attachments,
    rule: t.rule,
    stageId: null,
    updatedAt: serverTimestamp(),
    updatedBy: me.uid,
    updatedByName: me.name,
  })
  return tref.id
}

export async function deleteTemplate(id: string): Promise<void> {
  await deleteDoc(doc(db, 'templates', id))
}

// A fresh id for a template not saved yet, so its attachments have a folder before the first save.
export const newTemplateId = (): string => doc(collection(db, 'templates')).id

export async function uploadTemplateAttachment(templateId: string, file: File): Promise<TemplateAttachment> {
  // Only the Storage path is made safe; the name people see keeps its letters (the backend encodes non-ASCII names).
  const path = `emailAttachments/${templateId}/${Date.now()}-${safeFileName(file.name)}`
  const name = displayFileName(file.name)
  await uploadBytes(storageRef(storage, path), file, { contentType: file.type || 'application/octet-stream' })
  return { path, name, size: file.size, contentType: file.type || 'application/octet-stream' }
}

export async function saveEvent(fields: EventField[], signatureHtml: string, speakerFacts: string, me: Actor): Promise<void> {
  await setDoc(doc(db, 'meta', 'event'), { fields, signatureHtml, speakerFacts, updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name })
}

export async function saveStages(stages: Stage[], me: Actor): Promise<void> {
  await setDoc(doc(db, 'meta', 'stages'), { stages, updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name })
}

/** Skip a stage for one speaker, or add an `appliesTo: 'added'` stage to them. Read and written in one transaction so
 *  two admins changing the same speaker never overwrite each other's lists. */
export async function setStageException(speakerKey: string, stageId: string, which: 'skipped' | 'added', on: boolean, me: Actor): Promise<void> {
  const ref = doc(db, 'speakerStages', speakerKey)
  await runTransaction(db, async (tx) => {
    const stageIds = readStages((await tx.get(doc(db, 'meta', 'stages'))).data()).map((s) => s.id)
    const current = readExceptions((await tx.get(ref)).data())
    tx.set(ref, { ...changedExceptions(current, stageIds, stageId, which, on), updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name })
  })
}

/** Change the schedule board. Read, edited and written in one transaction so two admins never overwrite each other.
 *  A ScheduleError thrown by `edit` (or by the cap check) aborts the write and is rethrown for the UI to show. */
export async function changeSchedule(edit: (s: Schedule) => Schedule, me: Actor): Promise<void> {
  const ref = doc(db, 'meta', 'schedule')
  await runTransaction(db, async (tx) => {
    const result = edit(readSchedule((await tx.get(ref)).data()))
    checkCaps(result)
    tx.set(ref, { halls: result.halls, slots: result.slots, bands: result.bands, updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name })
  })
}

/** "No reply needed" for the thread's newest reply. Rules check only the shape and who marked it, not lastReplyId:
 *  a mark for a reply that is no longer the newest is simply ignored (currentFor). */
export async function settleReply(threadId: string, messageId: string, me: Actor): Promise<void> {
  await updateDoc(doc(db, 'threads', threadId), { settled: { messageId, by: me.uid, byName: me.name, at: serverTimestamp() } })
}

export async function unsettleReply(threadId: string): Promise<void> {
  await updateDoc(doc(db, 'threads', threadId), { settled: null })
}
