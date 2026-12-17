package dk.mrbridgefarm.brogaardkalender;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import dk.mrbridgefarm.brogaardkalender.widgets.DateIconWidget;

/**
 * Switches the launcher activity-alias icon between:
 *  - "classic" (31 date icons: .Day01 .. .Day31)
 *  - "minimal" (217 localized weekday + date icons: .MinW1D01 .. .MinW7D31)
 * Also refreshes the 1x1 live date-icon widget and schedules a midnight wake-up alarm.
 */
public final class DynamicIconManager {
    public static final String STYLE_CLASSIC = "classic";
    public static final String STYLE_MINIMAL = "minimal";

    private static final String PREFS = "brogaard_icon_prefs";
    private static final String KEY_ICON_STYLE = "icon_style";
    private static final String CLASSIC_PREFIX = "dk.mrbridgefarm.brogaardkalender.Day";
    private static final String MINIMAL_PREFIX = "dk.mrbridgefarm.brogaardkalender.MinW";
    private static final int ALARM_REQUEST_CODE = 9401;

    private static volatile boolean appInForeground = false;

    private DynamicIconManager() {}

    public static void setAppInForeground(boolean inForeground) {
        appInForeground = inForeground;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String getIconStyle(Context context) {
        String raw = prefs(context).getString(KEY_ICON_STYLE, STYLE_CLASSIC);
        return STYLE_MINIMAL.equals(raw) ? STYLE_MINIMAL : STYLE_CLASSIC;
    }

    public static void setIconStyle(Context context, String style, boolean applyImmediately) {
        String normalized = STYLE_MINIMAL.equals(style) ? STYLE_MINIMAL : STYLE_CLASSIC;
        // Use synchronous commit() so the choice survives even if PackageManager restarts the process
        prefs(context).edit().putString(KEY_ICON_STYLE, normalized).commit();
        syncToday(context, applyImmediately, applyImmediately);
    }

    private static boolean isCurrentlyEnabled(PackageManager pm, ComponentName cn, String fullName, String pkg) {
        int state = pm.getComponentEnabledSetting(cn);
        if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return true;
        if (state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) return false;
        // Only .Day01 has android:enabled="true" in AndroidManifest.xml by default.
        return (pkg + ".Day01").equals(fullName);
    }

    public static void syncToday(Context context) {
        syncToday(context, !appInForeground, false);
    }

    public static void syncToday(Context context, boolean allowImmediateFlush) {
        syncToday(context, allowImmediateFlush, false);
    }

    public static void syncToday(
        Context context,
        boolean allowImmediateFlush,
        boolean forceImmediateFlush
    ) {
        Context app = context.getApplicationContext();
        DateIconWidget.updateAll(app);

        Calendar cal = Calendar.getInstance();
        int today = cal.get(Calendar.DAY_OF_MONTH);
        int dayOfWeek = cal.get(Calendar.DAY_OF_WEEK); // 1=Sun .. 7=Sat
        if (today < 1 || today > 31 || dayOfWeek < 1 || dayOfWeek > 7) return;

        String style = getIconStyle(app);
        String pkg = app.getPackageName();
        String targetAlias = STYLE_MINIMAL.equals(style)
            ? minimalAlias(dayOfWeek, today)
            : classicAlias(today);

        List<String> allAliases = new ArrayList<>(248);
        for (int d = 1; d <= 31; d++) {
            allAliases.add(classicAlias(d));
        }
        for (int w = 1; w <= 7; w++) {
            for (int d = 1; d <= 31; d++) {
                allAliases.add(minimalAlias(w, d));
            }
        }

        PackageManager pm = app.getPackageManager();
        Set<String> currentlyEnabled = new HashSet<>();
        for (String name : allAliases) {
            ComponentName cn = new ComponentName(pkg, name);
            if (isCurrentlyEnabled(pm, cn, name, pkg)) {
                currentlyEnabled.add(name);
            }
        }

        if (currentlyEnabled.size() == 1 && currentlyEnabled.contains(targetAlias)) {
            return;
        }

        // Enable target alias FIRST so there is always an active launcher component.
        if (!currentlyEnabled.contains(targetAlias)) {
            try {
                pm.setComponentEnabledSetting(
                    new ComponentName(pkg, targetAlias),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP
                );
            } catch (Exception ignored) {
                // Continue cleaning stale aliases
            }
        }

        List<String> toDisable = new ArrayList<>();
        for (String name : currentlyEnabled) {
            if (!targetAlias.equals(name)) {
                toDisable.add(name);
            }
        }

        boolean flushNow = forceImmediateFlush || (allowImmediateFlush && !appInForeground);
        for (int i = 0; i < toDisable.size(); i++) {
            String name = toDisable.get(i);
            boolean isLast = i == toDisable.size() - 1;
            int flags = (isLast && flushNow) ? 0 : PackageManager.DONT_KILL_APP;
            try {
                pm.setComponentEnabledSetting(
                    new ComponentName(pkg, name),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    flags
                );
            } catch (Exception ignored) {
                // Continue disabling remaining aliases
            }
        }
    }

    public static void scheduleMidnightUpdate(Context context) {
        Context app = context.getApplicationContext();
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Calendar next = Calendar.getInstance();
        next.add(Calendar.DAY_OF_MONTH, 1);
        next.set(Calendar.HOUR_OF_DAY, 0);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 3);
        next.set(Calendar.MILLISECOND, 0);

        Intent intent = new Intent(app, MidnightIconReceiver.class);
        intent.setAction(MidnightIconReceiver.ACTION_MIDNIGHT_ICON);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(app, ALARM_REQUEST_CODE, intent, flags);

        long triggerAtMillis = next.getTimeInMillis();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                    return;
                } catch (SecurityException ignored) {
                    // Fallback below
                }
            }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
        }
    }

    private static String pad2(int day) {
        return day < 10 ? "0" + day : String.valueOf(day);
    }

    private static String classicAlias(int day) {
        return CLASSIC_PREFIX + pad2(day);
    }

    private static String minimalAlias(int dayOfWeek, int day) {
        return MINIMAL_PREFIX + dayOfWeek + "D" + pad2(day);
    }
}
