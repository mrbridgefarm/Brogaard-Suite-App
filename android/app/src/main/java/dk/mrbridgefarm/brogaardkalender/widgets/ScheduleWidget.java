package dk.mrbridgefarm.brogaardkalender.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;

/**
 * Scrollable Schedule widget matching the grouped Today + Week-range + Day-column pill design,
 * with configurable 0-100% transparent background and System/Dark/Light theme.
 */
public class ScheduleWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        updateWidgets(context, manager, appWidgetIds);
        manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.schedule_list);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            WidgetStore.deleteWidget(context, id);
        }
    }

    public static void updateWidgets(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        WidgetStore.Snapshot snap = WidgetStore.loadSnapshot(context);
        Locale locale = "en".equals(snap.lang) ? Locale.US : new Locale("da", "DK");
        String monthRaw = new SimpleDateFormat("MMMM", locale).format(new Date());
        String monthTitle = monthRaw.isEmpty()
            ? monthRaw
            : Character.toUpperCase(monthRaw.charAt(0)) + monthRaw.substring(1);

        for (int appWidgetId : appWidgetIds) {
            try {
                WidgetStore.Config cfg = WidgetStore.loadConfig(context, appWidgetId);
                WidgetTheme theme = WidgetTheme.resolve(context, cfg);

                RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.brogaard_widget_schedule);
                views.setInt(R.id.widget_bg, "setColorFilter", theme.bgColor);
                views.setInt(R.id.widget_bg, "setImageAlpha", theme.bgAlpha);

                views.setTextViewText(R.id.schedule_month_title, monthTitle);
                views.setTextColor(R.id.schedule_month_title, theme.textColor);
                views.setInt(R.id.schedule_add_btn, "setColorFilter", theme.textColor);

                Intent headerOpen = new Intent(context, MainActivity.class);
                headerOpen.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                headerOpen.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
                views.setOnClickPendingIntent(R.id.schedule_month_title, activityPi(context, 1000 + appWidgetId, headerOpen));

                Intent addIntent = new Intent(context, MainActivity.class);
                addIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                addIntent.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "new-event");
                addIntent.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, System.currentTimeMillis());
                views.setOnClickPendingIntent(R.id.schedule_add_btn, activityPi(context, 2000 + appWidgetId, addIntent));

                Intent svcIntent = new Intent(context, ScheduleWidgetService.class);
                svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
                svcIntent.setData(Uri.parse(svcIntent.toUri(Intent.URI_INTENT_SCHEME)));
                views.setRemoteAdapter(R.id.schedule_list, svcIntent);

                Intent templateIntent = new Intent(context, MainActivity.class);
                templateIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                views.setPendingIntentTemplate(R.id.schedule_list, mutableTemplatePi(context, 3000 + appWidgetId, templateIntent));

                manager.updateAppWidget(appWidgetId, views);
            } catch (Throwable ignored) {
                // Prevent a transient widget update error from crashing the provider
            }
        }
    }

    private static PendingIntent activityPi(Context context, int reqCode, Intent intent) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }

    private static PendingIntent mutableTemplatePi(Context context, int reqCode, Intent intent) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }
}
