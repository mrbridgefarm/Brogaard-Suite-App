import type { AttendeeStatus, CalDavAccount, EventAttendee, EventOrganizer } from '@/types/calendar';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().replace(/^mailto:/i, '').trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  const email = normalizeEmail(raw);
  return EMAIL_RE.test(email);
}

export function normalizePartstat(raw: unknown): AttendeeStatus {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'ACCEPTED' || upper === 'TENTATIVE' || upper === 'DECLINED' || upper === 'NEEDS-ACTION') {
    return upper;
  }
  return 'NEEDS-ACTION';
}

export function parseAttendeeInput(raw: string): EventAttendee | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let name: string | undefined;
  let emailPart = trimmed;

  const angleMatch = trimmed.match(/^(.*?)<([^<>]+)>$/);
  if (angleMatch) {
    const rawName = angleMatch[1].trim().replace(/^["']|["']$/g, '').trim();
    if (rawName) name = rawName;
    emailPart = angleMatch[2];
  }

  const email = normalizeEmail(emailPart);
  if (!EMAIL_RE.test(email)) return null;

  return {
    email,
    name,
    status: 'NEEDS-ACTION',
    role: 'REQ-PARTICIPANT',
    rsvp: true,
  };
}

export function dedupeAttendees(list: readonly EventAttendee[]): EventAttendee[] {
  const map = new Map<string, EventAttendee>();
  for (const item of list) {
    const email = normalizeEmail(item.email);
    if (!EMAIL_RE.test(email)) continue;
    const prev = map.get(email);
    map.set(email, {
      email,
      name: item.name?.trim() || prev?.name || undefined,
      status: normalizePartstat(item.status || prev?.status),
      role: item.role || prev?.role || 'REQ-PARTICIPANT',
      rsvp: item.rsvp ?? prev?.rsvp ?? true,
    });
  }
  return Array.from(map.values());
}

export function getAccountEmail(account: Pick<CalDavAccount, 'email' | 'username'> | undefined): string | null {
  if (!account) return null;
  if (account.email && isValidEmail(account.email)) {
    return normalizeEmail(account.email);
  }
  if (account.username && isValidEmail(account.username)) {
    return normalizeEmail(account.username);
  }
  return null;
}

export function getConnectedUserEmails(accounts: readonly Pick<CalDavAccount, 'email' | 'username'>[]): string[] {
  const seen = new Set<string>();
  for (const acc of accounts) {
    const e1 = acc.email ? normalizeEmail(acc.email) : '';
    if (e1 && EMAIL_RE.test(e1)) seen.add(e1);
    const e2 = acc.username ? normalizeEmail(acc.username) : '';
    if (e2 && EMAIL_RE.test(e2)) seen.add(e2);
  }
  return Array.from(seen);
}

export function findMyAttendee(
  attendees: readonly EventAttendee[] | undefined,
  myEmails: readonly string[]
): EventAttendee | null {
  if (!attendees?.length || !myEmails.length) return null;
  const set = new Set(myEmails.map(normalizeEmail));
  for (const att of attendees) {
    if (set.has(normalizeEmail(att.email))) {
      return att;
    }
  }
  return null;
}

export function isUserOrganizer(
  organizer: EventOrganizer | null | undefined,
  myEmails: readonly string[]
): boolean {
  if (!organizer?.email || !myEmails.length) return false;
  const org = normalizeEmail(organizer.email);
  return myEmails.some((e) => normalizeEmail(e) === org);
}

export function resolveOrganizerForSave(
  existingOrganizer: EventOrganizer | null | undefined,
  attendees: readonly EventAttendee[],
  account: Pick<CalDavAccount, 'email' | 'username' | 'name'> | undefined
): EventOrganizer | null {
  if (attendees.length === 0) {
    return existingOrganizer ?? null;
  }
  if (existingOrganizer?.email && isValidEmail(existingOrganizer.email)) {
    return {
      email: normalizeEmail(existingOrganizer.email),
      name: existingOrganizer.name?.trim() || undefined,
    };
  }
  const email = getAccountEmail(account);
  if (!email) return null;
  const trimmedName = account?.name?.trim();
  const name = trimmedName && trimmedName.toLowerCase() !== email ? trimmedName : undefined;
  return { email, name };
}
