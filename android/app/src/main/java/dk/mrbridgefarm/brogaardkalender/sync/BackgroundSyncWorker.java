package dk.mrbridgefarm.brogaardkalender.sync;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import dk.mrbridgefarm.brogaardkalender.BrogaardDavPlugin;
import dk.mrbridgefarm.brogaardkalender.DynamicIconManager;
import dk.mrbridgefarm.brogaardkalender.reminders.BrogaardRemindersPlugin;
import dk.mrbridgefarm.brogaardkalender.updater.BrogaardUpdaterPlugin;
import dk.mrbridgefarm.brogaardkalender.widgets.WidgetStore;
import dk.mrbridgefarm.brogaardkalender.widgets.WidgetUpdater;

/**
 * Periodic Android WorkManager worker that checks Brogaard-Suite calendar ctags first and skips
 * full downloads when unchanged, otherwise fetches only the active/upcoming window via time-range.
 */
public class BackgroundSyncWorker extends Worker {
    private static final String PROPFIND_CTAG = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
        + "<d:propfind xmlns:d=\"DAV:\" xmlns:cs=\"http://calendarserver.org/ns/\" xmlns:a=\"http://apple.com/ns/ical/\">"
        + "<d:prop><cs:getctag/><a:calendar-color/></d:prop>"
        + "</d:propfind>";

    private static final String REPORT_VTODOS = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
        + "<c:calendar-query xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\">"
        + "<d:prop><d:getetag/><c:calendar-data/></d:prop>"
        + "<c:filter><c:comp-filter name=\"VCALENDAR\"><c:comp-filter name=\"VTODO\"/></c:comp-filter></c:filter>"
        + "</c:calendar-query>";

    private static final Pattern CTAG_PATTERN = Pattern.compile(
        "<(?:[\\w-]+:)?getctag\\b[^>]*>([^<]+)</(?:[\\w-]+:)?getctag>",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern COLOR_PATTERN = Pattern.compile(
        "<(?:[\\w-]+:)?calendar-color\\b[^>]*>([^<]+)</(?:[\\w-]+:)?calendar-color>",
        Pattern.CASE_INSENSITIVE
    );

    public BackgroundSyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    private static String buildVeventRangeReport(long startMs) {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyyMMdd'T'HHmmss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        String startUtc = fmt.format(new Date(startMs));
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
            + "<c:calendar-query xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\">"
            + "<d:prop><d:getetag/><c:calendar-data/></d:prop>"
            + "<c:filter><c:comp-filter name=\"VCALENDAR\"><c:comp-filter name=\"VEVENT\">"
            + "<c:time-range start=\"" + startUtc + "\"/>"
            + "</c:comp-filter></c:comp-filter></c:filter>"
            + "</c:calendar-query>";
    }

    private static String extractCtag(String xml) {
        if (xml == null || xml.isEmpty()) return null;
        Matcher m = CTAG_PATTERN.matcher(xml);
        if (m.find()) {
            String val = m.group(1);
            return val != null ? val.trim() : null;
        }
        return null;
    }

    private static String extractNormalizedColor(String xml) {
        if (xml == null || xml.isEmpty()) return null;
        Matcher m = COLOR_PATTERN.matcher(xml);
        if (!m.find()) return null;
        String raw = m.group(1);
        if (raw == null) return null;
        String clean = raw.trim();
        if (clean.matches("^#[0-9a-fA-F]{6}$")) {
            return clean.toUpperCase(Locale.US);
        }
        if (clean.matches("^#[0-9a-fA-F]{8}$")) {
            return clean.substring(0, 7).toUpperCase(Locale.US);
        }
        if (clean.matches("^[0-9a-fA-F]{6}$")) {
            return "#" + clean.toUpperCase(Locale.US);
        }
        if (clean.matches("^#[0-9a-fA-F]{3,4}$")) {
            return ("#" + clean.charAt(1) + clean.charAt(1)
                + clean.charAt(2) + clean.charAt(2)
                + clean.charAt(3) + clean.charAt(3)).toUpperCase(Locale.US);
        }
        return null;
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        DynamicIconManager.syncToday(ctx, true);
        DynamicIconManager.scheduleMidnightUpdate(ctx);
        BrogaardUpdaterPlugin.checkInBackgroundIfDue(ctx);
        String rawCfg = BackgroundSyncStore.getConfigJson(ctx);
        long now = System.currentTimeMillis();

        try {
            JSONObject cfg = new JSONObject(rawCfg);
            JSONArray accounts = cfg.optJSONArray("accounts");
            if (accounts == null || accounts.length() == 0) {
                return Result.success();
            }

            String lang = cfg.optString("lang", "da");
            boolean hour12 = cfg.optBoolean("hour12", false);
            int weekStart = cfg.optInt("weekStart", 1);
            String cornerStyle = cfg.optString("eventCornerStyle", "rounded");
            String fillStyle = cfg.optString("eventFillStyle", "filled");
            boolean dimPastEvents = cfg.optBoolean("dimPastEvents", true);

            long rangeStart = now - 2L * 86_400_000L;
            long rangeEnd = now + 90L * 86_400_000L;
            String reportVevents = buildVeventRangeReport(rangeStart);

            Map<String, String> ctagHeaders = new HashMap<>();
            ctagHeaders.put("Depth", "0");
            ctagHeaders.put("Content-Type", "application/xml; charset=utf-8");

            Map<String, String> reportHeaders = new HashMap<>();
            reportHeaders.put("Depth", "1");
            reportHeaders.put("Content-Type", "application/xml; charset=utf-8");

            // Phase 1: Lightweight ctag + color check across all visible calendars
            boolean anyChanged = !WidgetStore.hasSnapshot(ctx);
            boolean configColorUpdated = false;
            int totalCalendars = 0;
            Map<String, String> freshCtags = new HashMap<>();

            for (int a = 0; a < accounts.length(); a++) {
                JSONObject acc = accounts.optJSONObject(a);
                if (acc == null) continue;
                String user = acc.optString("username", "");
                String pass = acc.optString("password", "");
                JSONArray cals = acc.optJSONArray("calendars");
                if (cals == null) continue;

                for (int c = 0; c < cals.length(); c++) {
                    JSONObject cal = cals.optJSONObject(c);
                    if (cal == null) continue;
                    String calId = cal.optString("id", "");
                    String calUrl = cal.optString("url", "");
                    if (calUrl.isEmpty()) continue;
                    totalCalendars++;

                    try {
                        BrogaardDavPlugin.HttpResult ctagRes = BrogaardDavPlugin.executeRaw(
                            "PROPFIND", calUrl, user, pass, PROPFIND_CTAG, ctagHeaders
                        );
                        if (ctagRes.status >= 200 && ctagRes.status < 300) {
                            String remoteColor = extractNormalizedColor(ctagRes.body);
                            if (remoteColor != null && !remoteColor.equalsIgnoreCase(cal.optString("color", ""))) {
                                cal.put("color", remoteColor);
                                configColorUpdated = true;
                                anyChanged = true;
                            }
                            String remoteCtag = extractCtag(ctagRes.body);
                            if (remoteCtag != null && !remoteCtag.isEmpty()) {
                                freshCtags.put(calId, remoteCtag);
                                String prevCtag = BackgroundSyncStore.getCalendarCtag(ctx, calId);
                                if (prevCtag == null || !prevCtag.equals(remoteCtag)) {
                                    anyChanged = true;
                                }
                            } else {
                                anyChanged = true;
                            }
                        } else {
                            anyChanged = true;
                        }
                    } catch (Exception e) {
                        anyChanged = true;
                    }
                }
            }

            if (configColorUpdated) {
                BackgroundSyncStore.saveConfigJson(ctx, cfg.toString());
            }

            if (totalCalendars > 0 && !anyChanged) {
                BackgroundSyncStore.saveStatus(
                    ctx,
                    now,
                    BackgroundSyncStore.getLastEvents(ctx),
                    BackgroundSyncStore.getLastTasks(ctx),
                    null
                );
                return Result.success();
            }

            // Phase 2: Fetch active time-range window when ctag changed
            List<MiniIcsParser.ParsedEvent> allEvents = new ArrayList<>();
            List<MiniIcsParser.ParsedTask> allTasks = new ArrayList<>();
            String lastError = null;

            for (int a = 0; a < accounts.length(); a++) {
                JSONObject acc = accounts.optJSONObject(a);
                if (acc == null) continue;
                String user = acc.optString("username", "");
                String pass = acc.optString("password", "");
                JSONArray cals = acc.optJSONArray("calendars");
                if (cals == null) continue;

                for (int c = 0; c < cals.length(); c++) {
                    JSONObject cal = cals.optJSONObject(c);
                    if (cal == null) continue;
                    String calId = cal.optString("id", "");
                    String calUrl = cal.optString("url", "");
                    String color = cal.optString("color", "#2563EB");
                    boolean supportsEvents = cal.optBoolean("supportsEvents", true);
                    boolean supportsTasks = cal.optBoolean("supportsTasks", false);
                    if (calUrl.isEmpty()) continue;

                    if (supportsEvents) {
                        try {
                            BrogaardDavPlugin.HttpResult res = BrogaardDavPlugin.executeRaw(
                                "REPORT", calUrl, user, pass, reportVevents, reportHeaders
                            );
                            if (res.status >= 200 && res.status < 300) {
                                MiniIcsParser.ParseOutput parsed = MiniIcsParser.parseMultistatus(
                                    res.body, calId, color, rangeStart, rangeEnd
                                );
                                allEvents.addAll(parsed.events);
                            } else {
                                lastError = "HTTP " + res.status;
                            }
                        } catch (Exception e) {
                            lastError = e.getMessage();
                        }
                    }

                    if (supportsTasks) {
                        try {
                            BrogaardDavPlugin.HttpResult res = BrogaardDavPlugin.executeRaw(
                                "REPORT", calUrl, user, pass, REPORT_VTODOS, reportHeaders
                            );
                            if (res.status >= 200 && res.status < 300) {
                                MiniIcsParser.ParseOutput parsed = MiniIcsParser.parseMultistatus(
                                    res.body, calId, color, rangeStart, rangeEnd
                                );
                                allTasks.addAll(parsed.tasks);
                            }
                        } catch (Exception ignored) {
                            // Some calendars reject VTODO REPORT even when listed
                        }
                    }
                }
            }

            if (allEvents.isEmpty() && allTasks.isEmpty() && lastError != null) {
                BackgroundSyncStore.saveStatus(ctx, now, 0, 0, lastError);
                return Result.retry();
            }

            allEvents.sort(Comparator.comparingLong(e -> e.start));

            JSONArray evArr = new JSONArray();
            JSONArray remArr = new JSONArray();
            long remHorizon = now + 14L * 86_400_000L;

            for (MiniIcsParser.ParsedEvent ev : allEvents) {
                JSONObject eo = new JSONObject();
                eo.put("id", ev.id);
                eo.put("title", ev.title);
                eo.put("start", ev.start);
                eo.put("end", ev.end);
                eo.put("allDay", ev.allDay);
                eo.put("color", ev.color);
                if (ev.location != null && !ev.location.isEmpty()) eo.put("location", ev.location);
                evArr.put(eo);

                if (ev.reminderMinutes >= 0 && ev.start <= remHorizon) {
                    long atMs = ev.start - ev.reminderMinutes * 60_000L;
                    if (atMs > now - 60_000L) {
                        JSONObject ro = new JSONObject();
                        ro.put("id", ev.id + "::" + ev.start);
                        ro.put("eventId", ev.id);
                        ro.put("title", ev.title);
                        ro.put("atMs", atMs);
                        ro.put("eventStartMs", ev.start);
                        if (ev.location != null && !ev.location.isEmpty()) ro.put("location", ev.location);
                        remArr.put(ro);
                    }
                }
            }

            JSONArray tArr = new JSONArray();
            for (MiniIcsParser.ParsedTask t : allTasks) {
                JSONObject to = new JSONObject();
                to.put("id", t.id);
                to.put("title", t.title);
                if (t.due != null) to.put("due", t.due);
                else to.put("due", JSONObject.NULL);
                to.put("priority", t.priority);
                to.put("color", t.color);
                tArr.put(to);
            }

            JSONObject snapshot = new JSONObject();
            snapshot.put("version", 1);
            snapshot.put("generatedAt", now);
            snapshot.put("lang", lang);
            snapshot.put("hour12", hour12);
            snapshot.put("weekStart", weekStart);
            snapshot.put("eventCornerStyle", cornerStyle);
            snapshot.put("eventFillStyle", fillStyle);
            snapshot.put("dimPastEvents", dimPastEvents);
            snapshot.put("events", evArr);
            snapshot.put("tasks", tArr);

            WidgetStore.saveSnapshotJson(ctx, snapshot.toString());
            WidgetUpdater.updateAll(ctx);
            BrogaardRemindersPlugin.syncFromBackground(ctx, remArr.toString());

            if (lastError == null) {
                for (Map.Entry<String, String> e : freshCtags.entrySet()) {
                    BackgroundSyncStore.setCalendarCtag(ctx, e.getKey(), e.getValue());
                }
            }
            BackgroundSyncStore.saveStatus(ctx, now, allEvents.size(), allTasks.size(), lastError);

            return Result.success();
        } catch (Exception e) {
            BackgroundSyncStore.saveStatus(ctx, now, 0, 0, e.getMessage());
            return Result.retry();
        }
    }
}
