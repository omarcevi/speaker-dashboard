// Shared data types and constants. Must stay import-free: the web app bundles STATUSES/ROLES from here.
export type Ts = { toMillis(): number };

export const STATUSES = ['pending', 'maybe', 'approved', 'declined'] as const;
export type Status = typeof STATUSES[number];
export const ROLES = ['waiting', 'member', 'admin', 'removed'] as const;
export type Role = typeof ROLES[number];

export interface CoSpeaker {
  firstName: string; lastName: string; bio: string; email: string; phone: string;
  linkedin: string; x: string; instagram: string; photoUrl: string;
}
export interface Logistics {
  fromAbroad: string; abroadFrom: string; transport: string; accommodation: string; tour: string;
  outsideIstanbul: string; city: string; otherRequirements: string; tshirt: string; afterParty: string;
}
export type Source = 'form' | 'advocu';
export interface AdvocuDetails {
  creationDate: string; status: string; eligible: string; country: string; city: string; sessionTypes: string;
  sessionLength: string; participation: string; languages: string; levels: string; topics: string; cfpTitle: string;
}
export interface SubmissionData {
  id: string; row: number; timestamp: string; speakerKey: string;
  firstName: string; lastName: string; email: string; company: string; jobTitle: string; phone: string; bio: string; gde: string;
  links: { linkedin: string; x: string; instagram: string; github: string };
  photoUrl: string; photoFileId: string | null; speakingExperience: string; whyDevFest: string; anythingElse: string;
  topic: string; topicGroup: string; title: string; abstract: string; takeaways: string; level: string; language: string;
  presentedBefore: string; talkHistory: string; noSession: boolean;
  coSpeaker: CoSpeaker | null; logistics: Logistics;
  consent: { codeOfConduct: string; recording: string; personalData: string }; // '' = not answered
  contentHash: string;
  // Both absent on Form documents synced before Advocu imports existed. Stored docs never hold advocu: null;
  // the web's Card (Submission & { advocu: AdvocuDetails | null }) needs null allowed here to stay a Submission.
  source?: Source; advocu?: AdvocuDetails | null;
  // Advocu documents only: the application's current natural id (advocuId(email, creationIso)). Differs from `id` after
  // a fallback re-match, so later imports still find the document by it.
  advocuKey?: string;
}
export interface Submission extends SubmissionData { removedFromSheet: boolean; syncedAt: Ts }
export interface Review { status: Status; updatedAt: Ts; updatedBy: string; updatedByName: string } // reviews/{submissionId}
export interface StatusChange { from: Status; to: Status; by: string; byName: string; at: Ts } // reviews/{id}/history/{auto}
export interface Score { submissionId: string; uid: string; name: string; value: number; updatedAt: Ts } // scores/{submissionId}__{uid}
export interface Comment { submissionId: string; uid: string; name: string; text: string; createdAt: Ts; editedAt: Ts | null } // comments/{auto}
export interface UserDoc { email: string; name: string; photoURL: string; role: Role; createdAt: Ts } // users/{uid}
export interface SyncResult { added: number; updated: number; removed: number; total: number; missingColumns: string[] }
// meta/sync. A failed first sync writes only error + lastErrorAt, so everything else may be absent.
export interface SyncMeta extends Partial<SyncResult> { lastSyncedAt?: Ts | null; error: string | null; lastErrorAt: Ts | null }
export interface ImportSummary {
  mode: 'preview' | 'apply'; total: number; added: number; updated: number; unchanged: number; restored: number;
  hidden: number; merged: number; speakers: number; rematched: number; cfpTitles: string[];
  rejected: { row: number; reason: string }[]; warnings: string[];
}
// meta/advocu
export interface AdvocuMeta {
  lastImportAt?: Ts | null; byName?: string; total?: number; added?: number; updated?: number; hidden?: number;
  error: string | null; lastErrorAt?: Ts | null;
}

// AI assist. Types only: the web bundles this file.
export type AbstractFlag = 'clear' | 'vague' | 'sales pitch';
export type SpeakingFlag = 'none' | 'minimal' | 'some' | 'a lot';
export type StudentFlag = 'yes' | 'no' | 'unclear';
export interface AiOverview {
  talk: string; speaker: string;
  abstract: { value: AbstractFlag; why: string };
  community: { value: string; why: string };
  speaking: { value: SpeakingFlag; why: string };
  student: { value: StudentFlag; why: string };
  model: string; generatedAt: Ts;
}
export interface AiNeighbor { id: string; score: number }
export interface AiDoc { sourceHash: string; overview: AiOverview | null; neighbors: AiNeighbor[]; error: string | null } // ai/{id}
export interface TopicMap {
  points: { id: string; x: number; y: number; cluster: number }[];
  clusters: { id: number; label: string }[];
  generatedAt: Ts | null; error: string | null;
} // meta/topicMap
export interface AiMeta { lastRunAt: Ts | null; generated: number; pending: number; error: string | null } // meta/ai

// Speaker email. Types only: the web bundles this file.
export type RecipientRule = 'acceptance' | 'decline' | 'approved' | 'anyone'
export interface TemplateAttachment { path: string; name: string; size: number; contentType: string }
export interface EmailTemplate {
  name: string; subject: string; body: string; html?: string | null; attachments: TemplateAttachment[]; rule: RecipientRule;
  stageId: string | null;
  updatedAt: Ts; updatedBy: string; updatedByName: string;
} // templates/{id}
export interface EventField { key: string; label: string; value: string }
export interface EventSettings { fields: EventField[]; signatureHtml?: string; speakerFacts?: string; updatedAt: Ts; updatedBy: string; updatedByName: string } // meta/event
export type StageAppliesTo = 'everyone' | 'added'
export interface Stage { id: string; name: string; templateIds: string[]; dueFrom: string | null; appliesTo: StageAppliesTo }
export interface StagesDoc { stages: Stage[]; updatedAt: Ts; updatedBy: string; updatedByName: string } // meta/stages
export interface SpeakerStages { skipped: string[]; added: string[]; updatedAt: Ts; updatedBy: string; updatedByName: string } // speakerStages/{speakerKey}
export type EmailState = 'scheduled' | 'queued' | 'sending' | 'sent' | 'failed' | 'unknown' | 'held' | 'cancelled'
// emails/{id}. subject and text stay null until rendered, for scheduled emails.
export interface EmailDoc {
  batchId: string; speakerKey: string; to: string; cc: string[]; templateId: string | null; templateName: string;
  rule: RecipientRule; isDecision: boolean; talkIds: string[]; subject: string | null; text: string | null;
  html: string | null; attachments: TemplateAttachment[]; sendAt: Ts; state: EmailState; reason: string | null; manual: boolean;
  replyToThreadId: string | null; gmailMessageId: string | null; threadId: string | null; rfcMessageId: string | null;
  claimedAt: Ts | null; sentAt: Ts | null; bounce: { reason: string; at: Ts } | null; replyCount: number;
  lastReplyAt: Ts | null; by: string; byName: string; createdAt: Ts;
  // What a scheduled email is written from at send time: the follow-up and CC choices, and a custom email's source
  // (template emails re-read their template). Absent on manual entries.
  request?: { followUp: boolean; includeCc: boolean; custom: { subject: string; body: string; html?: string | null } | null };
}
// threads/{threadId}. lastTeamAt = latest of our sends and `team` messages; lastSnippet = first 140 chars of the newest message's text.
export interface ThreadDoc {
  speakerKey: string; firstSentAt: Ts; lastCheckedAt: Ts | null; seenIds: string[]; lastReplyAt: Ts | null;
  lastTeamAt: Ts | null; lastSnippet: string;
  /** AI reply assistant: id of the newest reply; ai, draft and settled apply only when their messageId matches it. */
  lastReplyId?: string; ai?: ReplyReading; draft?: ReplyDraft; settled?: ReplySettled | null; drafting?: Ts | null;
}
export type ReplyLabel = 'needs_answer' | 'no_answer_needed' | 'withdrawing' | 'unclear'
export interface ReplyReading {
  messageId: string; label: ReplyLabel | null; probabilities: Record<ReplyLabel, number> | null; confidence: number | null;
  model: string; at: Ts; error: string | null;
}
export interface ReplyDraft { messageId: string; text: string; model: string; at: Ts }
export interface ReplySettled { messageId: string; by: string /* 'ai' or uid */; byName: string; at: Ts }
// threads/{threadId}/messages/{gmailId}
export interface ReceivedMessage {
  kind: 'reply' | 'bounce' | 'team'; from: string; to: string[]; cc: string[]; at: Ts; subject: string; text: string; quoted: string;
  attachments: { id: string; name: string; size: number; mimeType: string }[];
  /** Set when text, quoted, subject, to/cc or attachments were cut to fit the stored limits. */
  truncated?: boolean;
}
// meta/mail. Ruling 14: sendError is written only by the send run and pollError only by the reply check.
export interface MailMeta { lastPollAt: Ts | null; lastSendAt: Ts | null; sendError: string | null; pollError: string | null }

// Schedule board. Times are "HH:MM" strings on the single event day.
export interface ScheduleHall { id: string; name: string; slotMinutes: number; gapMinutes: number; firstStart: string }
export interface ScheduleSlot { id: string; hallId: string; start: string; end: string; submissionId: string | null }
export interface ScheduleBand { id: string; label: string; start: string; end: string }
export interface Schedule { halls: ScheduleHall[]; slots: ScheduleSlot[]; bands: ScheduleBand[] }
export interface ScheduleDoc extends Schedule { updatedAt: Ts; updatedBy: string; updatedByName: string } // meta/schedule
