package dk.mrbridgefarm.brogaardkalender.widgets;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import java.util.Calendar;

import dk.mrbridgefarm.brogaardkalender.R;

public final class WidgetUpdater {
    private static final String ACTION_WIDGET_REFRESH = "dk.mrbridgefarm.brogaardkalender.ACTION_WIDGET_REFRESH";
    private static final int REFRESH_ALARM_REQ_CODE = 9601;

    private WidgetUpdater() {}

    public static void updateAll(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager mgr = AppWidgetManager.getInstance(app);
        if (mgr == null) return;

        DateIconWidget.updateAll(app);

        int[] scheduleIds = mgr.getAppWidgetIds(new ComponentName(app, ScheduleWidget.class));
        boolean hasScheduleWidgets = scheduleIds != null && scheduleIds.length > 0;
        if (hasScheduleWidgets) {
            ScheduleWidget.updateWidgets(app, mgr, scheduleIds);
            mgr.notifyAppWidgetViewDataChanged(scheduleIds, R.id.schedule_list);
        }

        int[] monthIds = mgr.getAppWidgetIds(new ComponentName(app, MonthWidget.class));
        if (monthIds != null && monthIds.length > 0) {
            MonthWidget.updateWidgets(app, mgr, monthIds);
        }

        scheduleNextEventEndRefresh(app, hasScheduleWidgets);
    }

    private static void scheduleNextEventEndRefresh(Context app, boolean hasScheduleWidgets) {
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(app, WidgetSystemReceiver.class);
        intent.setAction(ACTION_WIDGET_REFRESH);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(app, REFRESH_ALARM_REQ_CODE, intent, flags);

        if (!hasScheduleWidgets) {
            am.cancel(pi);
            return;
        }

        long now = System.currentTimeMillis();
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        long todayStart = cal.getTimeInMillis();
        cal.add(Calendar.DAY_OF_MONTH, 1);
        long tomorrowStart = cal.getTimeInMillis();

        // Always wake at least shortly after next midnight; wake sooner right after the next timed event ends today.
        long nextTriggerMs = tomorrowStart + 2_000L;
        WidgetStore.Snapshot snap = WidgetStore.loadSnapshot(app);
        for (WidgetStore.EventItem ev : snap.events) {
            if (!ev.allDay && ev.start < tomorrowStart && ev.end > now && ev.end >= todayStart) {
                long candidate = ev.end + 2_000L;
                if (candidate < nextTriggerMs) {
                    nextTriggerMs = candidate;
                }
            }
        }

        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (canExact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextTriggerMs, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextTriggerMs, pi);
                }
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, nextTriggerMs, pi);
            }
        } catch (SecurityException ignored) {
            // Fall back gracefully if exact alarm permission is revoked
        }
    }
}
