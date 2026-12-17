import { describe, expect, it } from 'vitest';
import {
  buildLocationHref,
  findMeetingUrl,
  isMeetingUrl,
  splitTextWithLinks,
} from '../linkifyUtils';

describe('linkifyUtils', () => {
  it('builds Google Maps links for physical addresses and keeps URL locations intact', () => {
    expect(buildLocationHref('Rådhuspladsen 1, København')).toBe(
      'https://www.google.com/maps/search/?api=1&query=R%C3%A5dhuspladsen%201%2C%20K%C3%B8benhavn'
    );
    expect(buildLocationHref('https://meet.google.com/abc-defg-hij')).toBe(
      'https://meet.google.com/abc-defg-hij'
    );
    expect(buildLocationHref('www.eksempel.dk/moede')).toBe('https://www.eksempel.dk/moede');
  });

  it('splits descriptions cleanly into plain text and links without trailing punctuation', () => {
    const segs = splitTextWithLinks(
      'Se dagsorden på www.eksempel.dk/plan, eller deltag via https://teams.microsoft.com/l/meetup-join/123.'
    );
    expect(segs).toEqual([
      { text: 'Se dagsorden på ' },
      { text: 'www.eksempel.dk/plan', href: 'https://www.eksempel.dk/plan', isMeeting: false },
      { text: ', eller deltag via ' },
      {
        text: 'https://teams.microsoft.com/l/meetup-join/123',
        href: 'https://teams.microsoft.com/l/meetup-join/123',
        isMeeting: true,
      },
      { text: '.' },
    ]);
  });

  it('detects Teams, Zoom, and Meet links cleanly', () => {
    expect(isMeetingUrl('https://teams.microsoft.com/l/meetup-join/xyz')).toBe(true);
    expect(isMeetingUrl('https://us02web.zoom.us/j/12345')).toBe(true);
    expect(isMeetingUrl('https://eksempel.dk')).toBe(false);

    expect(
      findMeetingUrl('Lokale 2', 'Klik her: https://meet.google.com/xyz-abcd-efg')
    ).toBe('https://meet.google.com/xyz-abcd-efg');
    expect(findMeetingUrl('Lokale 2', 'Ingen online link')).toBeNull();
  });
});
