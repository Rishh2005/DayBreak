import type {
  GmailMessageParsed,
  GmailProfile,
  LookbackDays,
  ParsedAddress,
  TriageBucket,
  TriagedThread,
} from '../types/gmail';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class AuthExpiredError extends Error {
  constructor(message = 'Your Gmail session has expired. Please sign in again.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

interface RawGmailHeader {
  name?: string;
  value?: string;
}

interface RawGmailPart {
  mimeType?: string;
  filename?: string;
  headers?: RawGmailHeader[];
  body?: { data?: string; size?: number };
  parts?: RawGmailPart[];
}

interface RawGmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: RawGmailPart;
}

interface RawGmailThread {
  id: string;
  historyId?: string;
  messages?: RawGmailMessage[];
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 401) {
    throw new AuthExpiredError();
  }

  if (!response.ok) {
    let errorMessage = `Gmail API error (${response.status})`;
    try {
      const errJson = await response.json();
      if (errJson?.error?.message) {
        errorMessage = errJson.error.message;
      }
    } catch {
      // Ignore JSON parse failures on error body
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
}

function decodeBase64Url(data?: string): string {
  if (!data) return '';
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeHtmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function htmlToReadableText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  );
}

function parseAddress(rawValue: string): ParsedAddress {
  const cleaned = rawValue.trim();
  const match = cleaned.match(/^(?:"?([^"]*?)"?\s*)?<([^<>@\s]+@[^<>@\s]+)>$/);
  if (match) {
    const email = match[2].trim();
    const name = (match[1] || '').trim() || email.split('@')[0];
    return { name, email, raw: cleaned };
  }
  const emailOnly = cleaned.match(/([^<\s,;]+@[^>\s,;]+)/);
  if (emailOnly) {
    const email = emailOnly[1].trim();
    return { name: email.split('@')[0], email, raw: cleaned };
  }
  return { name: cleaned || 'Unknown', email: '', raw: cleaned };
}

function parseAddressList(rawValue: string): ParsedAddress[] {
  if (!rawValue.trim()) return [];
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  let inAngle = false;

  for (const ch of rawValue) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === '<') inAngle = true;
    if (ch === '>') inAngle = false;
    if (ch === ',' && !inQuotes && !inAngle) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts.map(parseAddress);
}

function extractBodies(part?: RawGmailPart): { text: string; html: string | null } {
  if (!part) return { text: '', html: null };

  let textBody = '';
  let htmlBody: string | null = null;

  const walk = (node: RawGmailPart) => {
    const mime = (node.mimeType || '').toLowerCase();
    if (mime === 'text/plain' && node.body?.data && !textBody) {
      textBody = decodeBase64Url(node.body.data).trim();
    } else if (mime === 'text/html' && node.body?.data && !htmlBody) {
      htmlBody = decodeBase64Url(node.body.data).trim();
    }
    if (node.parts && node.parts.length > 0) {
      for (const child of node.parts) {
        walk(child);
      }
    }
  };

  walk(part);

  if (!textBody && htmlBody) {
    textBody = htmlToReadableText(htmlBody);
  }

  return { text: textBody, html: htmlBody };
}

function getHeader(headers: RawGmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === target);
  return found?.value ?? '';
}

function parseListUnsubscribeUrl(headerVal: string): string | null {
  if (!headerVal) return null;
  const matches = headerVal.match(/<(https?:\/\/[^>]+)>/gi);
  if (matches && matches.length > 0) {
    return matches[0].slice(1, -1);
  }
  return null;
}

function formatMessageDate(ms: number): string {
  if (!ms) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

function parseRawMessage(raw: RawGmailMessage, userEmail: string): GmailMessageParsed {
  const headers = raw.payload?.headers;
  const fromRaw = getHeader(headers, 'From');
  const toRaw = getHeader(headers, 'To');
  const ccRaw = getHeader(headers, 'Cc');
  const subject = getHeader(headers, 'Subject') || '(No subject)';
  const messageIdHeader = getHeader(headers, 'Message-ID') || null;
  const referencesHeader = getHeader(headers, 'References') || null;
  const listUnsubscribe = getHeader(headers, 'List-Unsubscribe');
  const listId = getHeader(headers, 'List-ID');
  const precedence = getHeader(headers, 'Precedence').toLowerCase();
  const autoSubmitted = getHeader(headers, 'Auto-Submitted').toLowerCase();
  const xCampaign = getHeader(headers, 'X-Campaign') || getHeader(headers, 'Feedback-ID');

  const from = parseAddress(fromRaw);
  const to = parseAddressList(toRaw);
  const cc = parseAddressList(ccRaw);

  const labelIds = raw.labelIds ?? [];
  const internalDateMs = Number(raw.internalDate || 0);
  const { text, html } = extractBodies(raw.payload);

  const normalizedUser = userEmail.trim().toLowerCase();
  const isFromMe =
    (Boolean(normalizedUser) && from.email.toLowerCase() === normalizedUser) ||
    (labelIds.includes('SENT') && !labelIds.includes('INBOX') && !from.email);

  const hasBulkHeaders =
    Boolean(listUnsubscribe) ||
    Boolean(listId) ||
    Boolean(xCampaign) ||
    precedence === 'bulk' ||
    precedence === 'list' ||
    (Boolean(autoSubmitted) && autoSubmitted !== 'no');

  return {
    id: raw.id,
    threadId: raw.threadId,
    internalDateMs,
    dateFormatted: formatMessageDate(internalDateMs),
    from,
    to,
    cc,
    subject,
    snippet: decodeHtmlEntities(raw.snippet || ''),
    textBody: text,
    htmlBody: html,
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isFromMe,
    messageIdHeader,
    referencesHeader,
    listUnsubscribeUrl: parseListUnsubscribeUrl(listUnsubscribe),
    hasBulkHeaders,
  };
}

const NEWSLETTER_SENDER_PATTERNS = [
  /noreply@/i,
  /no-reply@/i,
  /donotreply@/i,
  /newsletter@/i,
  /digest@/i,
  /news@/i,
  /updates@/i,
  /editorial@/i,
  /hello@.*\.substack\.com/i,
  /@substack\.com$/i,
  /@beehiiv\.com$/i,
  /@convertkit/i,
  /@mailchimp/i,
  /@medium\.com$/i,
  /@morningbrew\.com$/i,
];

const ACTION_KEYWORD_PATTERN =
  /\b(please|could you|can you|would you|let me know|review|approve|confirm|sign|deadline|by eod|asap|urgent|schedule|invoice|payment due|action required|reply|feedback|thoughts\?)\b/i;

export function classifyThread(
  messages: GmailMessageParsed[],
  overrideBucket?: TriageBucket
): {
  bucket: TriageBucket;
  autoBucket: TriageBucket;
  triageReason: string;
  priorityScore: number;
} {
  const latest = messages[messages.length - 1];
  const senderEmail = latest.from.email.toLowerCase();
  const combinedLabels = new Set(messages.flatMap((m) => m.labelIds));
  const userParticipated = messages.some((m) => m.isFromMe);
  const subjectAndSnippet = `${latest.subject} ${latest.snippet}`;

  const isPromoOrForum =
    combinedLabels.has('CATEGORY_PROMOTIONS') ||
    combinedLabels.has('CATEGORY_FORUMS') ||
    combinedLabels.has('CATEGORY_SOCIAL');

  const isNewsletterSender = NEWSLETTER_SENDER_PATTERNS.some((re) =>
    re.test(senderEmail)
  );

  const isNewsletterBySignal =
    !latest.isFromMe &&
    (latest.hasBulkHeaders ||
      isPromoOrForum ||
      (isNewsletterSender && !userParticipated) ||
      (combinedLabels.has('CATEGORY_UPDATES') &&
        (Boolean(latest.listUnsubscribeUrl) || isNewsletterSender)));

  let autoBucket: TriageBucket;
  let triageReason: string;
  let priorityScore = 50;

  if (latest.isFromMe) {
    autoBucket = 'waiting_on_reply';
    triageReason = 'You sent the last message';
    const ageHours = Math.max(
      0,
      (Date.now() - latest.internalDateMs) / (1000 * 60 * 60)
    );
    priorityScore = Math.min(95, 45 + Math.round(ageHours / 4));
  } else if (isNewsletterBySignal) {
    autoBucket = 'fyi_newsletter';
    if (latest.listUnsubscribeUrl) {
      triageReason = 'Unsubscribe header detected';
    } else if (isPromoOrForum) {
      triageReason = 'Promotions or digest feed';
    } else {
      triageReason = 'Automated newsletter or digest';
    }
    priorityScore = 20;
  } else {
    autoBucket = 'action_needed';
    const hasQuestion =
      latest.subject.includes('?') || latest.snippet.includes('?');
    const hasActionWords = ACTION_KEYWORD_PATTERN.test(subjectAndSnippet);

    if (hasQuestion && hasActionWords) {
      triageReason = 'Direct question & action request';
      priorityScore = 95;
    } else if (hasActionWords) {
      triageReason = 'Action or response requested';
      priorityScore = 88;
    } else if (hasQuestion) {
      triageReason = 'Question in thread';
      priorityScore = 82;
    } else if (latest.isUnread) {
      triageReason = 'Unread direct thread';
      priorityScore = 75;
    } else {
      triageReason = 'Awaiting your response';
      priorityScore = 65;
    }
    if (latest.isUnread) {
      priorityScore = Math.min(100, priorityScore + 5);
    }
  }

  return {
    bucket: overrideBucket ?? autoBucket,
    autoBucket,
    triageReason,
    priorityScore,
  };
}

export async function fetchGmailProfile(
  accessToken: string
): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(accessToken, '/profile');
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await mapper(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    worker()
  );
  await Promise.all(workers);
  return results;
}

export async function fetchTriagedThreads(
  accessToken: string,
  userEmail: string,
  lookbackDays: LookbackDays,
  overrides: Record<string, TriageBucket>
): Promise<TriagedThread[]> {
  // Query inbox threads plus recent sent threads so Waiting on Reply catches
  // outbound threads even if archived after sending.
  const query = encodeURIComponent(
    `(in:inbox OR in:sent) newer_than:${lookbackDays}d -in:trash -in:spam -in:drafts`
  );
  const listRes = await gmailFetch<{
    threads?: Array<{ id: string }>;
  }>(accessToken, `/threads?maxResults=42&q=${query}`);

  const threadRefs = listRes.threads ?? [];
  if (threadRefs.length === 0) return [];

  const rawThreads = await mapWithConcurrency(
    threadRefs,
    8,
    async ({ id }) => {
      try {
        return await gmailFetch<RawGmailThread>(
          accessToken,
          `/threads/${id}?format=full`
        );
      } catch (err) {
        if (err instanceof AuthExpiredError) throw err;
        return null;
      }
    }
  );

  const triaged: TriagedThread[] = [];

  for (const rawThread of rawThreads) {
    if (!rawThread || !rawThread.messages || rawThread.messages.length === 0) {
      continue;
    }

    const parsedMessages = rawThread.messages
      .filter((m) => !(m.labelIds ?? []).includes('DRAFT'))
      .map((m) => parseRawMessage(m, userEmail))
      .sort((a, b) => a.internalDateMs - b.internalDateMs);

    if (parsedMessages.length === 0) continue;

    const latestMessage = parsedMessages[parsedMessages.length - 1];
    const isInInbox = parsedMessages.some((m) => m.labelIds.includes('INBOX'));

    // If a thread was already archived AND the last message wasn't from the user,
    // it has already been triaged/cleared out of the inbox.
    if (!isInInbox && !latestMessage.isFromMe) {
      continue;
    }

    const overrideBucket = overrides[rawThread.id];
    const classification = classifyThread(parsedMessages, overrideBucket);

    // If user archived a Waiting on Reply thread > lookback, we already filtered by newer_than.
    const uniqueSenders = Array.from(
      new Set(
        parsedMessages
          .map((m) => (m.isFromMe ? 'You' : m.from.name))
          .filter(Boolean)
      )
    );
    const participantsSummary =
      uniqueSenders.length <= 2
        ? uniqueSenders.join(', ')
        : `${uniqueSenders[0]}, ${uniqueSenders[1]} +${uniqueSenders.length - 2}`;

    const isUnread = parsedMessages.some((m) => m.isUnread);
    const isStarred = parsedMessages.some((m) =>
      m.labelIds.includes('STARRED')
    );
    const unsubscribeUrl =
      [...parsedMessages]
        .reverse()
        .find((m) => Boolean(m.listUnsubscribeUrl))?.listUnsubscribeUrl ?? null;

    triaged.push({
      id: rawThread.id,
      subject: latestMessage.subject,
      snippet: latestMessage.snippet,
      messages: parsedMessages,
      latestMessage,
      participantsSummary,
      bucket: classification.bucket,
      autoBucket: classification.autoBucket,
      isOverridden: Boolean(overrideBucket && overrideBucket !== classification.autoBucket),
      triageReason: classification.triageReason,
      priorityScore: classification.priorityScore,
      isUnread,
      isInInbox,
      isStarred,
      lastActivityMs: latestMessage.internalDateMs,
      waitDurationMs: Math.max(0, Date.now() - latestMessage.internalDateMs),
      unsubscribeUrl,
      gmailUrl: `https://mail.google.com/mail/u/0/#inbox/${rawThread.id}`,
    });
  }

  return triaged.sort((a, b) => b.lastActivityMs - a.lastActivityMs);
}

export async function archiveThreads(
  accessToken: string,
  threadIds: string[]
): Promise<void> {
  await mapWithConcurrency(threadIds, 6, async (threadId) => {
    await gmailFetch(accessToken, `/threads/${threadId}/modify`, {
      method: 'POST',
      body: JSON.stringify({ removeLabelIds: ['INBOX'] }),
    });
  });
}

export async function setThreadsReadState(
  accessToken: string,
  threadIds: string[],
  markAsRead: boolean
): Promise<void> {
  await mapWithConcurrency(threadIds, 6, async (threadId) => {
    await gmailFetch(accessToken, `/threads/${threadId}/modify`, {
      method: 'POST',
      body: JSON.stringify(
        markAsRead
          ? { removeLabelIds: ['UNREAD'] }
          : { addLabelIds: ['UNREAD'] }
      ),
    });
  });
}

export async function trashThreads(
  accessToken: string,
  threadIds: string[]
): Promise<void> {
  await mapWithConcurrency(threadIds, 6, async (threadId) => {
    await gmailFetch(accessToken, `/threads/${threadId}/trash`, {
      method: 'POST',
    });
  });
}

export async function sendThreadReply(
  accessToken: string,
  params: {
    threadId: string;
    to: string;
    subject: string;
    body: string;
    inReplyTo: string | null;
    references: string | null;
  }
): Promise<void> {
  const cleanSubject = /^re:/i.test(params.subject.trim())
    ? params.subject.trim()
    : `Re: ${params.subject.trim()}`;

  const utf8Bytes = new TextEncoder().encode(cleanSubject);
  let subjectBinary = '';
  for (let i = 0; i < utf8Bytes.length; i++) {
    subjectBinary += String.fromCharCode(utf8Bytes[i]);
  }
  const encodedSubject = `=?UTF-8?B?${btoa(subjectBinary)}?=`;

  const lines = [
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];

  if (params.inReplyTo) {
    lines.push(`In-Reply-To: ${params.inReplyTo}`);
  }
  if (params.references) {
    lines.push(`References: ${params.references}`);
  } else if (params.inReplyTo) {
    lines.push(`References: ${params.inReplyTo}`);
  }

  lines.push('', params.body);

  const raw = encodeBase64Url(lines.join('\r\n'));

  await gmailFetch(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      raw,
      threadId: params.threadId,
    }),
  });
}

export function formatRelativeAge(ms: number): string {
  const diffMs = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '1d ago';
  return `${days}d ago`;
}

export function formatWaitDuration(waitMs: number): string {
  const hours = Math.floor(waitMs / (1000 * 60 * 60));
  if (hours < 1) return '<1h';
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}
