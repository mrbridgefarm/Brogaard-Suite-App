export interface DavResponseEntry {
  href: string;
  statusOk: boolean;
  displayName?: string;
  color?: string;
  ctag?: string;
  etag?: string;
  calendarData?: string;
  currentUserPrincipalHref?: string;
  calendarHomeSetHref?: string;
  calendarUserEmails?: string[];
  isCalendar: boolean;
  supportsEvents: boolean;
  supportsTasks: boolean;
  readOnly: boolean;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

const WIN1252_REVERSE = new Map<number, number>([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

export function normalizeDanishText(input: string): string {
  let text = decodeXmlEntities(input);
  if (/Ã[\u0080-\u00BF\u2026\u2020\u02DC\u20AC\u201A\u0192\u201E\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u2122\u0161\u203A\u0153\u017E\u0178]/.test(text)) {
    try {
      const bytes = new Uint8Array(text.length);
      let allByteSafe = true;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        const mapped = code <= 255 ? code : WIN1252_REVERSE.get(code);
        if (mapped === undefined) {
          allByteSafe = false;
          break;
        }
        bytes[i] = mapped;
      }
      if (allByteSafe) {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }
    } catch {
      // Keep original text if not valid UTF-8 bytes
    }
  }
  return text;
}

function stripTags(value: string): string {
  return normalizeDanishText(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim());
}

export function normalizeCalendarColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return trimmed.slice(0, 7).toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  if (/^#[0-9a-fA-F]{3,4}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }

  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgbMatch) {
    const toHex = (nStr: string) =>
      Math.max(0, Math.min(255, Number.parseInt(nStr, 10))).toString(16).padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`.toUpperCase();
  }

  return undefined;
}

function findFirstTag(xml: string, localName: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localName}>`, 'i');
  const m = xml.match(re);
  return m ? m[1] : null;
}

function findAllTags(xml: string, localName: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localName}>`, 'gi');
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

function hasEmptyOrSelfClosingTag(xml: string, localName: string): boolean {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*\\/?>`, 'i');
  return re.test(xml);
}

export function parseMultistatus(xml: string): DavResponseEntry[] {
  const responses = findAllTags(xml, 'response');
  const out: DavResponseEntry[] = [];

  for (const block of responses) {
    const rawHref = findFirstTag(block, 'href');
    if (!rawHref) continue;
    const href = decodeXmlEntities(rawHref.trim());

    const propstats = findAllTags(block, 'propstat');
    let activeProps = '';
    let statusOk = true;

    if (propstats.length > 0) {
      const okChunks: string[] = [];
      for (const ps of propstats) {
        const status = findFirstTag(ps, 'status') || '';
        if (/\s2\d\d\s/.test(status) || status === '') {
          okChunks.push(ps);
        }
      }
      activeProps = okChunks.join('\n');
      statusOk = okChunks.length > 0;
    } else {
      activeProps = block;
    }

    const displayNameRaw = findFirstTag(activeProps, 'displayname');
    const colorRaw = findFirstTag(activeProps, 'calendar-color');
    const ctagRaw = findFirstTag(activeProps, 'getctag');
    const etagRaw = findFirstTag(activeProps, 'getetag');
    const calDataRaw = findFirstTag(activeProps, 'calendar-data');

    const principalBlock = findFirstTag(activeProps, 'current-user-principal');
    const homeSetBlock = findFirstTag(activeProps, 'calendar-home-set');
    const userAddressBlock = findFirstTag(activeProps, 'calendar-user-address-set');
    const resourceTypeBlock = findFirstTag(activeProps, 'resourcetype') || '';
    const compSetBlock = findFirstTag(activeProps, 'supported-calendar-component-set') || '';
    const privSetBlock = findFirstTag(activeProps, 'current-user-privilege-set') || '';

    const calendarUserEmails: string[] = [];
    if (userAddressBlock) {
      const seenEmails = new Set<string>();
      for (const rawAddrHref of findAllTags(userAddressBlock, 'href')) {
        const cleaned = decodeXmlEntities(rawAddrHref.trim());
        if (/^mailto:/i.test(cleaned)) {
          const email = cleaned.replace(/^mailto:/i, '').trim().toLowerCase();
          if (email && email.includes('@') && !seenEmails.has(email)) {
            seenEmails.add(email);
            calendarUserEmails.push(email);
          }
        }
      }
    }

    const isCalendar = hasEmptyOrSelfClosingTag(resourceTypeBlock, 'calendar');
    let supportsEvents = true;
    let supportsTasks = false;
    if (compSetBlock) {
      supportsEvents = /name=["']VEVENT["']/i.test(compSetBlock);
      supportsTasks = /name=["']VTODO["']/i.test(compSetBlock);
    }

    let readOnly = false;
    if (privSetBlock) {
      const hasWrite =
        hasEmptyOrSelfClosingTag(privSetBlock, 'write') ||
        hasEmptyOrSelfClosingTag(privSetBlock, 'write-content') ||
        hasEmptyOrSelfClosingTag(privSetBlock, 'all');
      readOnly = !hasWrite;
    }

    const principalHref = principalBlock ? findFirstTag(principalBlock, 'href') : null;
    const homeSetHref = homeSetBlock ? findFirstTag(homeSetBlock, 'href') : null;

    const cleanColor = normalizeCalendarColor(colorRaw ? stripTags(colorRaw) : undefined);

    out.push({
      href,
      statusOk,
      displayName: displayNameRaw ? stripTags(displayNameRaw) : undefined,
      color: cleanColor,
      ctag: ctagRaw ? stripTags(ctagRaw) : undefined,
      etag: etagRaw ? stripTags(etagRaw).replace(/^"+|"+$/g, '') : undefined,
      calendarData: calDataRaw ? normalizeDanishText(calDataRaw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : undefined,
      currentUserPrincipalHref: principalHref ? decodeXmlEntities(principalHref.trim()) : undefined,
      calendarHomeSetHref: homeSetHref ? decodeXmlEntities(homeSetHref.trim()) : undefined,
      calendarUserEmails: calendarUserEmails.length ? calendarUserEmails : undefined,
      isCalendar,
      supportsEvents,
      supportsTasks,
      readOnly,
    });
  }

  return out;
}
