package dk.mrbridgefarm.brogaardkalender.sync;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lightweight, clean-room parser for SOGo 207 Multi-Status CalDAV XML + RFC 5545 VEVENT/VTODO
 * used by {@link BackgroundSyncWorker} to keep widgets and reminders current when the app is closed.
 */
final class MiniIcsParser {
    private static final Pattern CALENDAR_DATA_PATTERN = Pattern.compile(
        "<(?:[\\w-]+:)?calendar-data\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?calendar-data>",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern HEX_ENTITY = Pattern.compile("&#x([0-9a-fA-F]+);");
    private static final Pattern DEC_ENTITY = Pattern.compile("&#(\\d+);");

    private static final Map<Integer, Integer> WIN1252_REVERSE = new HashMap<>();
    static {
        WIN1252_REVERSE.put(0x20AC, 0x80);
        WIN1252_REVERSE.put(0x201A, 0x82);
        WIN1252_REVERSE.put(0x0192, 0x83);
        WIN1252_REVERSE.put(0x201E, 0x84);
        WIN1252_REVERSE.put(0x2026, 0x85);
        WIN1252_REVERSE.put(0x2020, 0x86);
        WIN1252_REVERSE.put(0x2021, 0x87);
        WIN1252_REVERSE.put(0x02C6, 0x88);
        WIN1252_REVERSE.put(0x2030, 0x89);
        WIN1252_REVERSE.put(0x0160, 0x8A);
        WIN1252_REVERSE.put(0x2039, 0x8B);
        WIN1252_REVERSE.put(0x0152, 0x8C);
        WIN1252_REVERSE.put(0x017D, 0x8E);
        WIN1252_REVERSE.put(0x2018, 0x91);
        WIN1252_REVERSE.put(0x2019, 0x92);
        WIN1252_REVERSE.put(0x201C, 0x93);
        WIN1252_REVERSE.put(0x201D, 0x94);
        WIN1252_REVERSE.put(0x2022, 0x95);
        WIN1252_REVERSE.put(0x2013, 0x96);
        WIN1252_REVERSE.put(0x2014, 0x97);
        WIN1252_REVERSE.put(0x02DC, 0x98);
        WIN1252_REVERSE.put(0x2122, 0x99);
        WIN1252_REVERSE.put(0x0161, 0x9A);
        WIN1252_REVERSE.put(0x203A, 0x9B);
        WIN1252_REVERSE.put(0x0153, 0x9C);
        WIN1252_REVERSE.put(0x017E, 0x9E);
        WIN1252_REVERSE.put(0x0178, 0x9F);
    }

    static final class ParsedEvent {
        final String id;
        final String title;
        final long start;
        final long end;
        final boolean allDay;
        final String color;
        final String location;
        final int reminderMinutes; // -1 if none

        ParsedEvent(String id, String title, long start, long end, boolean allDay, String color, String location, int reminderMinutes) {
            this.id = id;
            this.title = title;
            this.start = start;
            this.end = end;
            this.allDay = allDay;
            this.color = color;
            this.location = location;
            this.reminderMinutes = reminderMinutes;
        }
    }

    static final class ParsedTask {
        final String id;
        final String title;
        final Long due;
        final int priority;
        final String color;

        ParsedTask(String id, String title, Long due, int priority, String color) {
            this.id = id;
            this.title = title;
            this.due = due;
            this.priority = priority;
            this.color = color;
        }
    }

    static final class ParseOutput {
        final List<ParsedEvent> events = new ArrayList<>();
        final List<ParsedTask> tasks = new ArrayList<>();
    }

    private MiniIcsParser() {}

    static ParseOutput parseMultistatus(
        String xml,
        String calendarId,
        String color,
        long rangeStartMs,
        long rangeEndMs
    ) {
        ParseOutput out = new ParseOutput();
        if (xml == null || xml.isEmpty()) return out;

        Matcher m = CALENDAR_DATA_PATTERN.matcher(xml);
        while (m.find()) {
            String raw = m.group(1);
            if (raw == null) continue;
            raw = raw.replace("<![CDATA[", "").replace("]]>", "").trim();
            raw = normalizeDanishText(decodeXmlEntities(raw));
            parseIcsInto(raw, calendarId, color, rangeStartMs, rangeEndMs, out);
        }
        return out;
    }

    private static final class RawVEvent {
        final String uid;
        final String title;
        final String location;
        final String dtStartLine;
        final String dtEndLine;
        final String durationStr;
        final String rrule;
        final String recurrenceIdLine;
        final String status;
        final List<Long> exdates;
        final int alarmMinutes;

        RawVEvent(
            String uid,
            String title,
            String location,
            String dtStartLine,
            String dtEndLine,
            String durationStr,
            String rrule,
            String recurrenceIdLine,
            String status,
            List<Long> exdates,
            int alarmMinutes
        ) {
            this.uid = uid;
            this.title = title;
            this.location = location;
            this.dtStartLine = dtStartLine;
            this.dtEndLine = dtEndLine;
            this.durationStr = durationStr;
            this.rrule = rrule;
            this.recurrenceIdLine = recurrenceIdLine;
            this.status = status;
            this.exdates = new ArrayList<>(exdates);
            this.alarmMinutes = alarmMinutes;
        }
    }

    private static void parseIcsInto(
        String rawIcs,
        String calendarId,
        String color,
        long rangeStartMs,
        long rangeEndMs,
        ParseOutput out
    ) {
        String normalized = rawIcs.replace("\r\n", "\n").replace("\r", "\n");
        String unfolded = normalized.replaceAll("\n[ \t]", "");
        String[] lines = unfolded.split("\n");

        boolean inEvent = false;
        boolean inTask = false;
        boolean inAlarm = false;

        String uid = "";
        String summary = "";
        String location = "";
        String dtStartLine = "";
        String dtEndLine = "";
        String durationStr = "";
        String rrule = "";
        String recurrenceIdLine = "";
        String eventStatus = "";
        String dueLine = "";
        String status = "";
        int priority = 0;
        int alarmMinutes = -1;
        List<Long> exdates = new ArrayList<>();
        List<RawVEvent> rawEvents = new ArrayList<>();

        for (String line : lines) {
            String upper = line.toUpperCase(Locale.US);
            if (upper.equals("BEGIN:VEVENT")) {
                inEvent = true;
                inTask = false;
                inAlarm = false;
                uid = "";
                summary = "";
                location = "";
                dtStartLine = "";
                dtEndLine = "";
                durationStr = "";
                rrule = "";
                recurrenceIdLine = "";
                eventStatus = "";
                alarmMinutes = -1;
                exdates.clear();
                continue;
            }
            if (upper.equals("BEGIN:VTODO")) {
                inTask = true;
                inEvent = false;
                inAlarm = false;
                uid = "";
                summary = "";
                dueLine = "";
                status = "";
                priority = 0;
                continue;
            }
            if (upper.equals("BEGIN:VALARM")) {
                inAlarm = true;
                continue;
            }
            if (upper.equals("END:VALARM")) {
                inAlarm = false;
                continue;
            }
            if (upper.equals("END:VEVENT")) {
                if (inEvent && !dtStartLine.isEmpty()) {
                    rawEvents.add(new RawVEvent(
                        uid,
                        summary.isEmpty() ? "(Uden titel)" : unescapeIcal(summary),
                        unescapeIcal(location),
                        dtStartLine,
                        dtEndLine,
                        durationStr,
                        rrule,
                        recurrenceIdLine,
                        eventStatus,
                        exdates,
                        alarmMinutes
                    ));
                }
                inEvent = false;
                continue;
            }
            if (upper.equals("END:VTODO")) {
                if (inTask && !"COMPLETED".equalsIgnoreCase(status) && !"CANCELLED".equalsIgnoreCase(status)) {
                    TimeVal due = dueLine.isEmpty() ? null : parseDateValue(dueLine);
                    out.tasks.add(new ParsedTask(
                        calendarId + "::" + uid,
                        summary.isEmpty() ? "(Uden titel)" : unescapeIcal(summary),
                        due != null ? due.ms : null,
                        priority,
                        color
                    ));
                }
                inTask = false;
                continue;
            }

            int colon = line.indexOf(':');
            if (colon <= 0) continue;
            String propHead = line.substring(0, colon);
            String propName = propHead.contains(";")
                ? propHead.substring(0, propHead.indexOf(';')).toUpperCase(Locale.US)
                : propHead.toUpperCase(Locale.US);
            String val = line.substring(colon + 1).trim();

            if (inAlarm) {
                if ("TRIGGER".equals(propName) && alarmMinutes < 0) {
                    alarmMinutes = parseTriggerMinutes(val);
                }
                continue;
            }

            if (inEvent) {
                switch (propName) {
                    case "UID": uid = val; break;
                    case "SUMMARY": summary = val; break;
                    case "LOCATION": location = val; break;
                    case "DTSTART": dtStartLine = line; break;
                    case "DTEND": dtEndLine = line; break;
                    case "DURATION": durationStr = val; break;
                    case "RRULE": rrule = val; break;
                    case "RECURRENCE-ID": recurrenceIdLine = line; break;
                    case "STATUS": eventStatus = val; break;
                    case "EXDATE":
                        for (String part : val.split(",")) {
                            TimeVal tv = parseDateValue(propHead + ":" + part.trim());
                            if (tv != null) exdates.add(dayStartOf(tv.ms));
                        }
                        break;
                    default: break;
                }
            } else if (inTask) {
                switch (propName) {
                    case "UID": uid = val; break;
                    case "SUMMARY": summary = val; break;
                    case "DUE": dueLine = line; break;
                    case "STATUS": status = val; break;
                    case "PRIORITY":
                        try { priority = Integer.parseInt(val); } catch (Exception ignored) {}
                        break;
                    default: break;
                }
            }
        }

        Map<String, Set<Long>> overriddenDaysByUid = new HashMap<>();
        for (RawVEvent ev : rawEvents) {
            if (!ev.recurrenceIdLine.isEmpty()) {
                TimeVal tv = parseDateValue(ev.recurrenceIdLine);
                if (tv != null) {
                    overriddenDaysByUid
                        .computeIfAbsent(ev.uid, k -> new HashSet<>())
                        .add(dayStartOf(tv.ms));
                }
            }
        }

        for (RawVEvent ev : rawEvents) {
            if ("CANCELLED".equalsIgnoreCase(ev.status)) continue;
            if (ev.recurrenceIdLine.isEmpty()) {
                Set<Long> ovDays = overriddenDaysByUid.get(ev.uid);
                List<Long> mergedEx = new ArrayList<>(ev.exdates);
                if (ovDays != null) mergedEx.addAll(ovDays);
                expandAndAddEvent(
                    calendarId + "::" + ev.uid,
                    ev.title,
                    ev.location,
                    ev.dtStartLine,
                    ev.dtEndLine,
                    ev.durationStr,
                    ev.rrule,
                    mergedEx,
                    ev.alarmMinutes,
                    color,
                    rangeStartMs,
                    rangeEndMs,
                    out.events
                );
            } else {
                expandAndAddEvent(
                    calendarId + "::" + ev.uid + "::ov",
                    ev.title,
                    ev.location,
                    ev.dtStartLine,
                    ev.dtEndLine,
                    ev.durationStr,
                    "",
                    ev.exdates,
                    ev.alarmMinutes,
                    color,
                    rangeStartMs,
                    rangeEndMs,
                    out.events
                );
            }
        }
    }

    private static void expandAndAddEvent(
        String id,
        String title,
        String location,
        String dtStartLine,
        String dtEndLine,
        String durationStr,
        String rrule,
        List<Long> exdates,
        int alarmMinutes,
        String color,
        long rangeStartMs,
        long rangeEndMs,
        List<ParsedEvent> out
    ) {
        TimeVal start = parseDateValue(dtStartLine);
        if (start == null) return;

        long durationMs;
        if (!dtEndLine.isEmpty()) {
            TimeVal end = parseDateValue(dtEndLine);
            durationMs = end != null ? Math.max(start.allDay ? 86_400_000L : 1_800_000L, end.ms - start.ms)
                : (start.allDay ? 86_400_000L : 3_600_000L);
        } else if (!durationStr.isEmpty()) {
            durationMs = Math.max(1_800_000L, parseDurationMs(durationStr));
        } else {
            durationMs = start.allDay ? 86_400_000L : 3_600_000L;
        }

        if (rrule == null || rrule.isEmpty()) {
            long endMs = start.ms + durationMs;
            if (endMs > rangeStartMs && start.ms < rangeEndMs) {
                out.add(new ParsedEvent(id, title, start.ms, endMs, start.allDay, color, location, alarmMinutes));
            }
            return;
        }

        // Parse simple RRULE (DAILY, WEEKLY, MONTHLY, YEARLY)
        String freq = "";
        int interval = 1;
        int count = Integer.MAX_VALUE;
        long untilMs = Long.MAX_VALUE;
        for (String part : rrule.split(";")) {
            String[] kv = part.split("=", 2);
            if (kv.length != 2) continue;
            String k = kv[0].toUpperCase(Locale.US);
            String v = kv[1].trim();
            if ("FREQ".equals(k)) freq = v.toUpperCase(Locale.US);
            else if ("INTERVAL".equals(k)) {
                try { interval = Math.max(1, Integer.parseInt(v)); } catch (Exception ignored) {}
            } else if ("COUNT".equals(k)) {
                try { count = Math.max(1, Integer.parseInt(v)); } catch (Exception ignored) {}
            } else if ("UNTIL".equals(k)) {
                TimeVal tv = parseDateValue("UNTIL:" + v);
                if (tv != null) untilMs = tv.ms;
            }
        }

        int calField;
        switch (freq) {
            case "DAILY": calField = Calendar.DAY_OF_MONTH; break;
            case "WEEKLY": calField = Calendar.WEEK_OF_YEAR; break;
            case "MONTHLY": calField = Calendar.MONTH; break;
            case "YEARLY": calField = Calendar.YEAR; break;
            default:
                long endMs = start.ms + durationMs;
                if (endMs > rangeStartMs && start.ms < rangeEndMs) {
                    out.add(new ParsedEvent(id, title, start.ms, endMs, start.allDay, color, location, alarmMinutes));
                }
                return;
        }

        Set<Long> exDaySet = new HashSet<>(exdates);
        Calendar cursor = Calendar.getInstance();
        cursor.setTimeInMillis(start.ms);

        for (int i = 0; i < count && i < 1500; i++) {
            long occStart = cursor.getTimeInMillis();
            if (occStart >= rangeEndMs || occStart > untilMs) break;
            long occEnd = occStart + durationMs;
            if (occEnd > rangeStartMs && !exDaySet.contains(dayStartOf(occStart))) {
                out.add(new ParsedEvent(id, title, occStart, occEnd, start.allDay, color, location, alarmMinutes));
            }
            cursor.add(calField, interval);
        }
    }

    private static final class TimeVal {
        final long ms;
        final boolean allDay;
        TimeVal(long ms, boolean allDay) {
            this.ms = ms;
            this.allDay = allDay;
        }
    }

    private static TimeVal parseDateValue(String line) {
        int colon = line.indexOf(':');
        if (colon < 0) return null;
        String params = line.substring(0, colon);
        String val = line.substring(colon + 1).trim();

        boolean isDateOnly = params.toUpperCase(Locale.US).contains("VALUE=DATE") || val.length() == 8;
        if (val.length() >= 8 && !val.contains("T")) {
            try {
                SimpleDateFormat df = new SimpleDateFormat("yyyyMMdd", Locale.US);
                return new TimeVal(df.parse(val.substring(0, 8)).getTime(), true);
            } catch (Exception e) {
                return null;
            }
        }

        String tzid = null;
        for (String p : params.split(";")) {
            if (p.toUpperCase(Locale.US).startsWith("TZID=")) {
                tzid = p.substring(5).replace("\"", "");
            }
        }

        try {
            boolean utc = val.endsWith("Z");
            String clean = val.replace("Z", "");
            if (clean.length() >= 15) {
                SimpleDateFormat dt = new SimpleDateFormat("yyyyMMdd'T'HHmmss", Locale.US);
                if (utc) dt.setTimeZone(TimeZone.getTimeZone("UTC"));
                else if (tzid != null) dt.setTimeZone(TimeZone.getTimeZone(tzid));
                return new TimeVal(dt.parse(clean.substring(0, 15)).getTime(), isDateOnly);
            }
        } catch (Exception ignored) {}
        return null;
    }

    private static int parseTriggerMinutes(String val) {
        long ms = parseDurationMs(val.replace("-", ""));
        return (int) Math.max(0, Math.round(ms / 60_000.0));
    }

    private static long parseDurationMs(String val) {
        Matcher m = Pattern.compile("P(?:(\\d+)W)?(?:(\\d+)D)?(?:T(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?)?").matcher(val);
        if (!m.find()) return 0L;
        long w = parseGroupInt(m.group(1));
        long d = parseGroupInt(m.group(2));
        long h = parseGroupInt(m.group(3));
        long min = parseGroupInt(m.group(4));
        long s = parseGroupInt(m.group(5));
        return (((w * 7 + d) * 24 + h) * 60 + min) * 60_000L + s * 1000L;
    }

    private static long parseGroupInt(String g) {
        if (g == null || g.isEmpty()) return 0L;
        try { return Long.parseLong(g); } catch (Exception e) { return 0L; }
    }

    private static long dayStartOf(long ms) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(ms);
        c.set(Calendar.HOUR_OF_DAY, 0);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static String unescapeIcal(String s) {
        return s.replace("\\n", " ").replace("\\N", " ").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\").trim();
    }

    private static String decodeXmlEntities(String s) {
        Matcher hex = HEX_ENTITY.matcher(s);
        StringBuffer sbHex = new StringBuffer();
        while (hex.find()) {
            int cp = Integer.parseInt(hex.group(1), 16);
            hex.appendReplacement(sbHex, Matcher.quoteReplacement(new String(Character.toChars(cp))));
        }
        hex.appendTail(sbHex);

        Matcher dec = DEC_ENTITY.matcher(sbHex.toString());
        StringBuffer sbDec = new StringBuffer();
        while (dec.find()) {
            int cp = Integer.parseInt(dec.group(1), 10);
            dec.appendReplacement(sbDec, Matcher.quoteReplacement(new String(Character.toChars(cp))));
        }
        dec.appendTail(sbDec);

        return sbDec.toString()
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&amp;", "&");
    }

    private static String normalizeDanishText(String text) {
        if (!text.contains("Ã")) return text;
        byte[] bytes = new byte[text.length()];
        for (int i = 0; i < text.length(); i++) {
            int code = text.charAt(i);
            Integer mapped = code <= 255 ? code : WIN1252_REVERSE.get(code);
            if (mapped == null) return text;
            bytes[i] = (byte) (mapped & 0xFF);
        }
        try {
            return StandardCharsets.UTF_8
                .newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
                .toString();
        } catch (CharacterCodingException e) {
            return text;
        }
    }
}
