import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  CalDavAccount,
  CalendarEvent,
  CalendarSource,
  CalendarTask,
} from '@/types/calendar';

export class BrogaardDatabase extends Dexie {
  accounts!: Table<CalDavAccount, string>;
  calendars!: Table<CalendarSource, string>;
  events!: Table<CalendarEvent, string>;
  tasks!: Table<CalendarTask, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('brogaard-kalender-db');
    this.version(1).stores({
      accounts: 'id',
      calendars: 'id, accountId',
      events: 'id, uid, calendarId, start, dirty, deleted',
      tasks: 'id, uid, calendarId, due, completed, dirty, deleted',
      settings: 'id',
    });
  }
}

export const db = new BrogaardDatabase();
