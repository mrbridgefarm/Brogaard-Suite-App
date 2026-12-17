export type Lang = 'da' | 'en';

export type ViewMode = 'agenda' | 'month' | 'week' | 'day' | 'year' | 'tasks';

export type DefaultViewMode = 'agenda' | 'day' | 'week' | 'month' | 'year';

export type WeekStart = 1 | 0;

export type ServerPresetId = 'brogaard' | 'zoho' | 'google' | 'custom';

export type MonthLayout = 'expanded' | 'compact';

export type EventCornerStyle = 'sharp' | 'rounded' | 'round';

export type EventFillStyle = 'filled' | 'tonal' | 'soft' | 'outline';

export type FontSizeScale = 'small' | 'normal' | 'large' | 'xlarge';

export type ThemeId = 'classic-dark' | 'daylight';

export type AppIconStyle = 'classic' | 'minimal';

export type AttendeeStatus = 'NEEDS-ACTION' | 'ACCEPTED' | 'TENTATIVE' | 'DECLINED';

export type RecurringEditScope = 'single' | 'future' | 'all';

export interface EventAttendee {
  email: string;
  name?: string;
  status: AttendeeStatus;
  role?: 'REQ-PARTICIPANT' | 'OPT-PARTICIPANT' | 'CHAIR' | 'NON-PARTICIPANT';
  rsvp?: boolean;
}

export interface EventOrganizer {
  email: string;
  name?: string;
}

export interface RecurrenceOverride {
  recurrenceId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
  reminderMinutes?: number | null;
  organizer?: EventOrganizer | null;
  attendees?: EventAttendee[];
}

export interface CalDavAccount {
  id: string;
  preset: ServerPresetId;
  name: string;
  serverUrl: string;
  username: string;
  password: string;
  email?: string;
  principalUrl?: string;
  calendarHomeUrl?: string;
  lastSync?: string;
  lastError?: string | null;
}

export interface CalendarSource {
  id: string;
  accountId: string | null; // null = local or .ics subscription
  name: string;
  color: string;
  visible: boolean;
  readOnly: boolean;
  url?: string; // CalDAV collection URL
  subscriptionUrl?: string; // .ics subscription URL
  ctag?: string;
  syncedHistoryDays?: number;
  loadedYears?: number[];
  supportsEvents: boolean;
  supportsTasks: boolean;
}

export interface CalendarEvent {
  id: string;
  uid: string;
  calendarId: string;
  title: string;
  start: string; // YYYY-MM-DD for allDay, or ISO datetime
  end: string; // YYYY-MM-DD (exclusive) for allDay, or ISO datetime
  allDay: boolean;
  timeZone?: string;
  description?: string;
  location?: string;
  rrule?: string | null;
  exdates?: string[];
  recurrenceOverrides?: RecurrenceOverride[];
  reminderMinutes?: number | null;
  organizer?: EventOrganizer | null;
  attendees?: EventAttendee[];
  caldavUrl?: string;
  etag?: string;
  rawIcs?: string;
  updatedAt: string;
  dirty?: boolean;
  deleted?: boolean;
}

export interface EventOccurrence {
  instanceId: string;
  masterId: string;
  calendarId: string;
  title: string;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  allDay: boolean;
  color: string;
  calendarName: string;
  location?: string;
  description?: string;
  reminderMinutes?: number | null;
  isRecurring: boolean;
  recurrenceId?: string;
  isRecurrenceOverride?: boolean;
  organizer?: EventOrganizer | null;
  attendees?: EventAttendee[];
  isHoliday?: boolean;
  readOnly: boolean;
}

export interface CalendarTask {
  id: string;
  uid: string;
  calendarId: string;
  title: string;
  description?: string;
  due?: string | null; // YYYY-MM-DD or ISO datetime
  completed: boolean;
  completedAt?: string | null;
  priority: number; // 0 = none, 1 = high, 5 = medium, 9 = low
  caldavUrl?: string;
  etag?: string;
  rawIcs?: string;
  updatedAt: string;
  dirty?: boolean;
  deleted?: boolean;
}

export interface AppSettings {
  id: string; // 'singleton'
  lang: Lang;
  theme: ThemeId;
  view: ViewMode;
  defaultView: DefaultViewMode;
  defaultCalendarId?: string | null;
  defaultCalendarUrl?: string | null;
  defaultCalendarName?: string | null;
  dimPastEvents: boolean;
  hideWeekView: boolean;
  weekStart: WeekStart;
  hour12: boolean;
  showWeekNumbers: boolean;
  showHolidays: boolean;
  defaultReminderMinutes: number | null;
  autoSyncMinutes: number; // 0 = manual only, else interval in minutes
  syncHistoryDays: number; // 0 = all history, else 30/60/90/180/365
  monthLayout: MonthLayout;
  eventCornerStyle: EventCornerStyle;
  eventFillStyle: EventFillStyle;
  fontSize: FontSizeScale;
  onboarded: boolean;
  appIconStyle?: AppIconStyle;
  githubUpdateToken?: string;
  lastUpdateCheckMs?: number;
}

export interface WidgetSnapshotEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  color: string;
  location?: string;
}

export interface WidgetSnapshotTask {
  id: string;
  title: string;
  due: number | null;
  priority: number;
  color: string;
}

export interface WidgetSnapshot {
  version: number;
  generatedAt: number;
  lang: Lang;
  hour12: boolean;
  weekStart: WeekStart;
  eventCornerStyle: EventCornerStyle;
  eventFillStyle: EventFillStyle;
  dimPastEvents: boolean;
  events: WidgetSnapshotEvent[];
  tasks: WidgetSnapshotTask[];
}
