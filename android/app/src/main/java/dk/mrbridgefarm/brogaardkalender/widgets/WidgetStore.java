package dk.mrbridgefarm.brogaardkalender.widgets;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class WidgetStore {
    private static final String PREFS = "brogaard_widgets_prefs";
    private static final String KEY_SNAPSHOT = "snapshot_json";
    private static final String KEY_MONTH_OFFSET_PREFIX = "month_offset_";
    private static final String KEY_THEME_PREFIX = "theme_";
    private static final String KEY_OPACITY_PREFIX = "opacity_";
    private static final String KEY_DAYS_AHEAD_PREFIX = "days_ahead_";

    public static final int THEME_SYSTEM = 0;
    public static final int THEME_DARK = 1;
    public static final int THEME_LIGHT = 2;
    public static final int DEFAULT_DAYS_AHEAD = 7;

    public static final class EventItem {
        public final String id;
        public final String title;
        public final long start;
        public final long end;
        public final boolean allDay;
        public final int color;
        public final String location;

        EventItem(String id, String title, long start, long end, boolean allDay, int color, String location) {
            this.id = id;
            this.title = title;
            this.start = start;
            this.end = end;
            this.allDay = allDay;
            this.color = color;
            this.location = location;
        }
    }

    public static final class TaskItem {
        public final String id;
        public final String title;
        public final long due;
        public final boolean hasDue;
        public final int priority;
        public final int color;

        TaskItem(String id, String title, long due, boolean hasDue, int priority, int color) {
            this.id = id;
            this.title = title;
            this.due = due;
            this.hasDue = hasDue;
            this.priority = priority;
            this.color = color;
        }
    }

    public static final class Snapshot {
        public final String lang;
        public final boolean hour12;
        public final int weekStart; // 1 = Monday, 0 = Sunday
        public final String eventCornerStyle;
        public final String eventFillStyle;
        public final boolean dimPastEvents;
        public final List<EventItem> events;
        public final List<TaskItem> tasks;

        Snapshot(
            String lang,
            boolean hour12,
            int weekStart,
            String eventCornerStyle,
            String eventFillStyle,
            boolean dimPastEvents,
            List<EventItem> events,
            List<TaskItem> tasks
        ) {
            this.lang = lang;
            this.hour12 = hour12;
            this.weekStart = weekStart;
            this.eventCornerStyle = eventCornerStyle;
            this.eventFillStyle = eventFillStyle;
            this.dimPastEvents = dimPastEvents;
            this.events = events;
            this.tasks = tasks;
        }
    }

    public static final class Config {
        public final int theme;
        public final int opacity; // 0..100
        public final int daysAhead; // 1..90 (default 7)

        public Config(int theme, int opacity) {
            this(theme, opacity, DEFAULT_DAYS_AHEAD);
        }

        public Config(int theme, int opacity, int daysAhead) {
            this.theme = theme;
            this.opacity = Math.max(0, Math.min(100, opacity));
            this.daysAhead = Math.max(1, Math.min(90, daysAhead));
        }
    }

    private WidgetStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void saveSnapshotJson(Context context, String json) {
        prefs(context).edit().putString(KEY_SNAPSHOT, json).commit();
    }

    public static boolean hasSnapshot(Context context) {
        String raw = prefs(context).getString(KEY_SNAPSHOT, null);
        return raw != null && !raw.isEmpty();
    }

    public static Snapshot loadSnapshot(Context context) {
        String raw = prefs(context).getString(KEY_SNAPSHOT, null);
        if (raw == null || raw.isEmpty()) {
            return new Snapshot("da", false, 1, "rounded", "filled", true, new ArrayList<>(), new ArrayList<>());
        }
        try {
            JSONObject obj = new JSONObject(raw);
            String lang = obj.optString("lang", "da");
            boolean hour12 = obj.optBoolean("hour12", false);
            int weekStart = obj.optInt("weekStart", 1);
            String cornerStyle = obj.optString("eventCornerStyle", "rounded");
            String fillStyle = obj.optString("eventFillStyle", "filled");
            boolean dimPastEvents = obj.optBoolean("dimPastEvents", true);

            List<EventItem> events = new ArrayList<>();
            JSONArray evArr = obj.optJSONArray("events");
            if (evArr != null) {
                for (int i = 0; i < evArr.length(); i++) {
                    JSONObject e = evArr.optJSONObject(i);
                    if (e == null) continue;
                    events.add(new EventItem(
                        e.optString("id", ""),
                        e.optString("title", ""),
                        e.optLong("start", 0L),
                        e.optLong("end", 0L),
                        e.optBoolean("allDay", false),
                        parseColorSafe(e.optString("color", "#2563EB")),
                        e.optString("location", "")
                    ));
                }
            }

            List<TaskItem> tasks = new ArrayList<>();
            JSONArray tArr = obj.optJSONArray("tasks");
            if (tArr != null) {
                for (int i = 0; i < tArr.length(); i++) {
                    JSONObject t = tArr.optJSONObject(i);
                    if (t == null) continue;
                    boolean hasDue = !t.isNull("due");
                    tasks.add(new TaskItem(
                        t.optString("id", ""),
                        t.optString("title", ""),
                        hasDue ? t.optLong("due", 0L) : 0L,
                        hasDue,
                        t.optInt("priority", 0),
                        parseColorSafe(t.optString("color", "#2563EB"))
                    ));
                }
            }

            return new Snapshot(lang, hour12, weekStart, cornerStyle, fillStyle, dimPastEvents, events, tasks);
        } catch (Exception e) {
            return new Snapshot("da", false, 1, "rounded", "filled", true, new ArrayList<>(), new ArrayList<>());
        }
    }

    public static Config loadConfig(Context context, int appWidgetId) {
        SharedPreferences p = prefs(context);
        int theme = p.getInt(KEY_THEME_PREFIX + appWidgetId, THEME_SYSTEM);
        int opacity = p.getInt(KEY_OPACITY_PREFIX + appWidgetId, 85);
        int daysAhead = p.getInt(KEY_DAYS_AHEAD_PREFIX + appWidgetId, DEFAULT_DAYS_AHEAD);
        return new Config(theme, opacity, daysAhead);
    }

    public static void saveConfig(Context context, int appWidgetId, int theme, int opacity) {
        saveConfig(context, appWidgetId, theme, opacity, loadConfig(context, appWidgetId).daysAhead);
    }

    public static void saveConfig(Context context, int appWidgetId, int theme, int opacity, int daysAhead) {
        prefs(context).edit()
            .putInt(KEY_THEME_PREFIX + appWidgetId, theme)
            .putInt(KEY_OPACITY_PREFIX + appWidgetId, Math.max(0, Math.min(100, opacity)))
            .putInt(KEY_DAYS_AHEAD_PREFIX + appWidgetId, Math.max(1, Math.min(90, daysAhead)))
            .apply();
    }

    public static int getMonthOffset(Context context, int appWidgetId) {
        return prefs(context).getInt(KEY_MONTH_OFFSET_PREFIX + appWidgetId, 0);
    }

    public static void setMonthOffset(Context context, int appWidgetId, int offset) {
        prefs(context).edit().putInt(KEY_MONTH_OFFSET_PREFIX + appWidgetId, offset).apply();
    }

    public static void deleteWidget(Context context, int appWidgetId) {
        prefs(context).edit()
            .remove(KEY_THEME_PREFIX + appWidgetId)
            .remove(KEY_OPACITY_PREFIX + appWidgetId)
            .remove(KEY_DAYS_AHEAD_PREFIX + appWidgetId)
            .remove(KEY_MONTH_OFFSET_PREFIX + appWidgetId)
            .apply();
    }

    private static int parseColorSafe(String hex) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return 0xFF2563EB;
        }
    }
}
