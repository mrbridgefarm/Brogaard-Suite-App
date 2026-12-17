package dk.mrbridgefarm.brogaardkalender.widgets;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

import dk.mrbridgefarm.brogaardkalender.R;

public final class WidgetUpdater {
    private WidgetUpdater() {}

    public static void updateAll(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager mgr = AppWidgetManager.getInstance(app);
        if (mgr == null) return;

        DateIconWidget.updateAll(app);

        int[] scheduleIds = mgr.getAppWidgetIds(new ComponentName(app, ScheduleWidget.class));
        if (scheduleIds != null && scheduleIds.length > 0) {
            ScheduleWidget.updateWidgets(app, mgr, scheduleIds);
            mgr.notifyAppWidgetViewDataChanged(scheduleIds, R.id.schedule_list);
        }

        int[] monthIds = mgr.getAppWidgetIds(new ComponentName(app, MonthWidget.class));
        if (monthIds != null && monthIds.length > 0) {
            MonthWidget.updateWidgets(app, mgr, monthIds);
        }
    }
}
