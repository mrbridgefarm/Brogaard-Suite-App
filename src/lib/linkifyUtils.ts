export interface TextSegment {
  text: string;
  href?: string;
  isMeeting?: boolean;
}

const MEETING_HOSTS = [
  'teams.microsoft.com',
  'teams.live.com',
  'meet.google.com',
  'zoom.us',
  'webex.com',
  'meet.jit.si',
  'whereby.com',
];

const URL_TOKEN_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

export function normalizeUrlHref(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export function isUrlString(raw: string): boolean {
  return /^(https?:\/\/|www\.)\S+$/i.test(raw.trim());
}

export function isMeetingUrl(rawUrl: string): boolean {
  try {
    const u = new URL(normalizeUrlHref(rawUrl));
    const host = u.hostname.toLowerCase();
    return MEETING_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function buildLocationHref(location: string): string {
  const trimmed = location.trim();
  if (isUrlString(trimmed)) {
    return normalizeUrlHref(trimmed);
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
}

function stripTrailingPunctuation(token: string): { clean: string; trailing: string } {
  let clean = token;
  let trailing = '';
  while (clean.length > 0 && /[.,;:!?)]$/.test(clean)) {
    if (clean.endsWith(')')) {
      const openCount = (clean.match(/\(/g) || []).length;
      const closeCount = (clean.match(/\)/g) || []).length;
      if (closeCount <= openCount) break;
    }
    trailing = clean.slice(-1) + trailing;
    clean = clean.slice(0, -1);
  }
  return { clean, trailing };
}

function pushPlainText(segments: TextSegment[], text: string) {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && !last.href) {
    last.text += text;
  } else {
    segments.push({ text });
  }
}

export function splitTextWithLinks(raw: string): TextSegment[] {
  if (!raw) return [];
  const segments: TextSegment[] = [];
  let lastIdx = 0;

  URL_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      pushPlainText(segments, raw.slice(lastIdx, match.index));
    }
    const rawMatch = match[0];
    const { clean, trailing } = stripTrailingPunctuation(rawMatch);
    if (clean) {
      const href = normalizeUrlHref(clean);
      segments.push({
        text: clean,
        href,
        isMeeting: isMeetingUrl(href),
      });
    }
    if (trailing) {
      pushPlainText(segments, trailing);
    }
    lastIdx = match.index + rawMatch.length;
  }

  if (lastIdx < raw.length) {
    pushPlainText(segments, raw.slice(lastIdx));
  }
  return segments;
}

export function findMeetingUrl(location?: string, description?: string): string | null {
  for (const source of [location, description]) {
    if (!source) continue;
    for (const seg of splitTextWithLinks(source)) {
      if (seg.href && seg.isMeeting) return seg.href;
    }
  }
  return null;
}
