import { describe, expect, it } from 'vitest';
import {
  dedupeAttendees,
  findMyAttendee,
  normalizeEmail,
  parseAttendeeInput,
  resolveOrganizerForSave,
} from '../attendeeUtils';

describe('attendeeUtils', () => {
  it('normalizes mailto prefixes and parses plain and named email inputs', () => {
    expect(normalizeEmail('mailto:Carsten@Eksempel.dk ')).toBe('carsten@eksempel.dk');

    expect(parseAttendeeInput('anna@eksempel.dk')).toEqual({
      email: 'anna@eksempel.dk',
      name: undefined,
      status: 'NEEDS-ACTION',
      role: 'REQ-PARTICIPANT',
      rsvp: true,
    });

    expect(parseAttendeeInput('Søren Jensen <Soren@Eksempel.dk>')).toEqual({
      email: 'soren@eksempel.dk',
      name: 'Søren Jensen',
      status: 'NEEDS-ACTION',
      role: 'REQ-PARTICIPANT',
      rsvp: true,
    });

    expect(parseAttendeeInput('ikke-en-mail')).toBeNull();
  });

  it('dedupes attendees case-insensitively while merging names and statuses', () => {
    const merged = dedupeAttendees([
      { email: 'a@eksempel.dk', name: 'Anne', status: 'NEEDS-ACTION' },
      { email: 'mailto:A@eksempel.dk', status: 'ACCEPTED' },
      { email: 'b@eksempel.dk', name: 'Bo', status: 'TENTATIVE' },
    ]);

    expect(merged).toEqual([
      {
        email: 'a@eksempel.dk',
        name: 'Anne',
        status: 'ACCEPTED',
        role: 'REQ-PARTICIPANT',
        rsvp: true,
      },
      {
        email: 'b@eksempel.dk',
        name: 'Bo',
        status: 'TENTATIVE',
        role: 'REQ-PARTICIPANT',
        rsvp: true,
      },
    ]);
  });

  it('finds current user attendee and resolves organizer safely on save', () => {
    const mine = findMyAttendee(
      [
        { email: 'kollega@eksempel.dk', status: 'ACCEPTED' },
        { email: 'Mig@Eksempel.dk', status: 'NEEDS-ACTION' },
      ],
      ['mig@eksempel.dk']
    );
    expect(mine?.email).toBe('Mig@Eksempel.dk');

    // No attendees -> keeps existing null/organizer untouched
    expect(resolveOrganizerForSave(null, [], { email: 'mig@eksempel.dk', username: 'mig@eksempel.dk', name: 'Mig' })).toBeNull();

    // Attendees present without existing organizer -> sets account email as organizer
    expect(
      resolveOrganizerForSave(
        null,
        [{ email: 'gast@eksempel.dk', status: 'NEEDS-ACTION' }],
        { email: 'mig@eksempel.dk', username: 'mig@eksempel.dk', name: 'Brogaard' }
      )
    ).toEqual({
      email: 'mig@eksempel.dk',
      name: 'Brogaard',
    });

    // Never overwrites another organizer
    expect(
      resolveOrganizerForSave(
        { email: 'chef@eksempel.dk', name: 'Chef' },
        [{ email: 'mig@eksempel.dk', status: 'ACCEPTED' }],
        { email: 'mig@eksempel.dk', username: 'mig@eksempel.dk', name: 'Mig' }
      )
    ).toEqual({
      email: 'chef@eksempel.dk',
      name: 'Chef',
    });
  });
});
