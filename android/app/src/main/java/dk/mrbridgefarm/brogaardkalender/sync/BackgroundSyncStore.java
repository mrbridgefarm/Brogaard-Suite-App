package dk.mrbridgefarm.brogaardkalender.sync;

import android.content.Context;
import android.content.SharedPreferences;

public final class BackgroundSyncStore {
    private static final String PREFS = "brogaard_bg_sync_prefs";
    private static final String KEY_CONFIG_JSON = "config_json";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_INTERVAL_MIN = "interval_min";
    private static final String KEY_LAST_RUN_MS = "last_run_ms";
    private static final String KEY_LAST_EVENTS = "last_events";
    private static final String KEY_LAST_TASKS = "last_tasks";
    private static final String KEY_LAST_ERROR = "last_error";

    private BackgroundSyncStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void saveConfig(Context context, String json, boolean enabled, int intervalMinutes) {
        prefs(context).edit()
            .putString(KEY_CONFIG_JSON, json)
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_INTERVAL_MIN, intervalMinutes)
            .apply();
    }

    public static void saveConfigJson(Context context, String json) {
        prefs(context).edit()
            .putString(KEY_CONFIG_JSON, json)
            .apply();
    }

    public static String getConfigJson(Context context) {
        return prefs(context).getString(KEY_CONFIG_JSON, "{}");
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static int getIntervalMinutes(Context context) {
        return prefs(context).getInt(KEY_INTERVAL_MIN, 15);
    }

    public static void saveStatus(Context context, long runMs, int eventsCount, int tasksCount, String error) {
        prefs(context).edit()
            .putLong(KEY_LAST_RUN_MS, runMs)
            .putInt(KEY_LAST_EVENTS, eventsCount)
            .putInt(KEY_LAST_TASKS, tasksCount)
            .putString(KEY_LAST_ERROR, error)
            .apply();
    }

    public static long getLastRunMs(Context context) {
        return prefs(context).getLong(KEY_LAST_RUN_MS, 0L);
    }

    public static int getLastEvents(Context context) {
        return prefs(context).getInt(KEY_LAST_EVENTS, 0);
    }

    public static int getLastTasks(Context context) {
        return prefs(context).getInt(KEY_LAST_TASKS, 0);
    }

    public static String getLastError(Context context) {
        return prefs(context).getString(KEY_LAST_ERROR, null);
    }

    public static String getCalendarCtag(Context context, String calId) {
        return prefs(context).getString("ctag_" + calId, null);
    }

    public static void setCalendarCtag(Context context, String calId, String ctag) {
        if (ctag == null || ctag.isEmpty()) return;
        prefs(context).edit().putString("ctag_" + calId, ctag).apply();
    }
}
