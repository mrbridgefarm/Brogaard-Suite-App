package dk.mrbridgefarm.brogaardkalender.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import java.util.Calendar;

import dk.mrbridgefarm.brogaardkalender.DynamicIconManager;
import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;

/**
 * 1x1 home screen widget matching the chosen Brogaard Classic or Minimalist dynamic icon style,
 * updating automatically at midnight and opening Kalender in Month view on tap.
 */
public class DateIconWidget extends AppWidgetProvider {
    private static final String[] EN_WEEKDAYS = { "SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT" };
    private static final String[] DA_WEEKDAYS = { "S\u00d8N", "MAN", "TIR", "ONS", "TOR", "FRE", "L\u00d8R" };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateWidgets(context, appWidgetManager, appWidgetIds);
        DynamicIconManager.scheduleMidnightUpdate(context);
    }

    public static void updateAll(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(app, DateIconWidget.class));
        if (ids != null && ids.length > 0) {
            updateWidgets(app, manager, ids);
        }
    }

    private static void updateWidgets(Context context, AppWidgetManager manager, int[] ids) {
        Calendar cal = Calendar.getInstance();
        String dayText = String.valueOf(cal.get(Calendar.DAY_OF_MONTH));
        int dow = Math.max(1, Math.min(7, cal.get(Calendar.DAY_OF_WEEK)));

        boolean isMinimal = DynamicIconManager.STYLE_MINIMAL.equals(DynamicIconManager.getIconStyle(context));
        WidgetStore.Snapshot snap = WidgetStore.loadSnapshot(context);
        boolean isEnglish = "en".equals(snap.lang);
        String wdText = isEnglish ? EN_WEEKDAYS[dow - 1] : DA_WEEKDAYS[dow - 1];

        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, 9402, launch, flags);

        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_date_icon);
            if (isMinimal) {
                views.setImageViewResource(R.id.widget_date_bg, R.drawable.widget_date_icon_minimal_bg);
                views.setViewVisibility(R.id.widget_date_weekday, View.VISIBLE);
                views.setTextViewText(R.id.widget_date_weekday, wdText);
                views.setViewVisibility(R.id.widget_date_number, View.GONE);
                views.setViewVisibility(R.id.widget_date_number_minimal, View.VISIBLE);
                views.setTextViewText(R.id.widget_date_number_minimal, dayText);
            } else {
                views.setImageViewResource(R.id.widget_date_bg, R.drawable.widget_date_icon_bg);
                views.setViewVisibility(R.id.widget_date_weekday, View.GONE);
                views.setViewVisibility(R.id.widget_date_number_minimal, View.GONE);
                views.setViewVisibility(R.id.widget_date_number, View.VISIBLE);
                views.setTextViewText(R.id.widget_date_number, dayText);
                views.setTextColor(R.id.widget_date_number, 0xFFFFFFFF);
                views.setViewPadding(R.id.widget_date_number, 0, 10, 0, 0);
            }
            views.setOnClickPendingIntent(R.id.widget_date_icon_root, pi);
            manager.updateAppWidget(id, views);
        }
    }
}
