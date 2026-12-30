export type TriageBucket = 'action_needed' | 'waiting_on_reply' | 'fyi_newsletter';

export type BucketFilter = 'all' | TriageBucket | 'cleared';

export type LookbackDays = 7 | 14 | 30;

export interface ParsedAddress {
  name: string;
  email: string;
  raw: string;
}

export interface GmailMessageParsed {
  id: string;
  threadId: string;
  internalDateMs: number;
  dateFormatted: string;
  from: ParsedAddress;
  to: ParsedAddress[];
  cc: ParsedAddress[];
  subject: string;
  snippet: string;
  textBody: string;
  htmlBody: string | null;
  labelIds: string[];
  isUnread: boolean;
  isFromMe: boolean;
  messageIdHeader: string | null;
  referencesHeader: string | null;
  listUnsubscribeUrl: string | null;
  hasBulkHeaders: boolean;
}

export interface TriagedThread {
  id: string;
  subject: string;
  snippet: string;
  messages: GmailMessageParsed[];
  latestMessage: GmailMessageParsed;
  participantsSummary: string;
  bucket: TriageBucket;
  autoBucket: TriageBucket;
  isOverridden: boolean;
  triageReason: string;
  priorityScore: number;
  isUnread: boolean;
  isInInbox: boolean;
  isStarred: boolean;
  lastActivityMs: number;
  waitDurationMs: number;
  unsubscribeUrl: string | null;
  gmailUrl: string;
}

export interface GmailProfile {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface ClearedRecord {
  id: string;
  subject: string;
  sender: string;
  bucket: TriageBucket;
  action: 'archived' | 'replied' | 'trashed';
  clearedAtMs: number;
}

export type PendingMutation =
  | {
      kind: 'archive';
      threadIds: string[];
      subjects: string[];
    }
  | {
      kind: 'mark_read';
      threadIds: string[];
      subjects: string[];
      markAsRead: boolean;
    }
  | {
      kind: 'trash';
      threadIds: string[];
      subjects: string[];
    }
  | {
      kind: 'send_reply';
      threadId: string;
      to: string;
      subject: string;
      body: string;
      inReplyTo: string | null;
      references: string | null;
      archiveAfterSend: boolean;
    };
