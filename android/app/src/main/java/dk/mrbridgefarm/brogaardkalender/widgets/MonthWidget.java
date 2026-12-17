package dk.mrbridgefarm.brogaardkalender.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;

public class MonthWidget extends AppWidgetProvider {
    private static final String ACTION_PREV = "dk.mrbridgefarm.brogaardkalender.WIDGET_MONTH_PREV";
    private static final String ACTION_NEXT = "dk.mrbridgefarm.brogaardkalender.WIDGET_MONTH_NEXT";

    private static final int[] ROW_IDS = {
        R.id.month_row_0,
        R.id.month_row_1,
        R.id.month_row_2,
        R.id.month_row_3,
        R.id.month_row_4,
        R.id.month_row_5,
    };

    private static final int[] HEADER_IDS = {
        R.id.month_wd_0, R.id.month_wd_1, R.id.month_wd_2, R.id.month_wd_3,
        R.id.month_wd_4, R.id.month_wd_5, R.id.month_wd_6,
    };

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String act = intent != null ? intent.getAction() : null;
        if (ACTION_PREV.equals(act) || ACTION_NEXT.equals(act)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
                int delta = ACTION_PREV.equals(act) ? -1 : 1;
                WidgetStore.setMonthOffset(context, id, WidgetStore.getMonthOffset(context, id) + delta);
                AppWidgetManager mgr = AppWidgetManager.getInstance(context);
                if (mgr != null) updateWidgets(context, mgr, new int[] { id });
            }
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] appWidgetIds) {
        updateWidgets(context, mgr, appWidgetIds);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        for (int id : appWidgetIds) WidgetStore.deleteWidget(context, id);
    }

    public static void updateWidgets(Context context, AppWidgetManager mgr, int[] appWidgetIds) {
        WidgetStore.Snapshot snap = WidgetStore.loadSnapshot(context);
        Locale locale = "en".equals(snap.lang) ? Locale.US : new Locale("da", "DK");
        int firstDay = snap.weekStart == 0 ? Calendar.SUNDAY : Calendar.MONDAY;

        Calendar todayCal = Calendar.getInstance();
        int todayY = todayCal.get(Calendar.YEAR);
        int todayM = todayCal.get(Calendar.MONTH);
        int todayD = todayCal.get(Calendar.DAY_OF_MONTH);

        Set<String> busyDays = new HashSet<>();
        Calendar tmp = Calendar.getInstance();
        for (WidgetStore.EventItem ev : snap.events) {
            tmp.setTimeInMillis(ev.start);
            busyDays.add(tmp.get(Calendar.YEAR) + "-" + tmp.get(Calendar.MONTH) + "-" + tmp.get(Calendar.DAY_OF_MONTH));
        }

        for (int id : appWidgetIds) {
            WidgetStore.Config cfg = WidgetStore.loadConfig(context, id);
            WidgetTheme theme = WidgetTheme.resolve(context, cfg);

            Calendar target = Calendar.getInstance();
            target.set(Calendar.DAY_OF_MONTH, 1);
            target.add(Calendar.MONTH, WidgetStore.getMonthOffset(context, id));
            int targetYear = target.get(Calendar.YEAR);
            int targetMonth = target.get(Calendar.MONTH);

            String title = new SimpleDateFormat("MMMM yyyy", locale).format(target.getTime());
            if (!title.isEmpty()) title = Character.toUpperCase(title.charAt(0)) + title.substring(1);

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.brogaard_widget_month);
            views.setInt(R.id.widget_bg, "setColorFilter", theme.bgColor);
            views.setInt(R.id.widget_bg, "setImageAlpha", theme.bgAlpha);
            views.setTextViewText(R.id.month_title, title);
            views.setTextColor(R.id.month_title, theme.textColor);
            views.setInt(R.id.month_prev_btn, "setColorFilter", theme.textColor);
            views.setInt(R.id.month_next_btn, "setColorFilter", theme.textColor);
            views.setInt(R.id.month_add_btn, "setColorFilter", theme.textColor);

            views.setOnClickPendingIntent(R.id.month_prev_btn, navPi(context, id, ACTION_PREV, 4100 + id));
            views.setOnClickPendingIntent(R.id.month_next_btn, navPi(context, id, ACTION_NEXT, 4200 + id));

            Intent titleOpen = new Intent(context, MainActivity.class);
            titleOpen.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            titleOpen.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
            titleOpen.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, target.getTimeInMillis());
            views.setOnClickPendingIntent(R.id.month_title, actPi(context, 4400 + id, titleOpen));

            Intent addIntent = new Intent(context, MainActivity.class);
            addIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            addIntent.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "new-event");
            views.setOnClickPendingIntent(R.id.month_add_btn, actPi(context, 4300 + id, addIntent));

            // Weekday labels
            Calendar wdCal = Calendar.getInstance();
            wdCal.setFirstDayOfWeek(firstDay);
            wdCal.set(Calendar.DAY_OF_WEEK, firstDay);
            for (int i = 0; i < 7; i++) {
                String wd = new SimpleDateFormat("EEEEE", locale).format(wdCal.getTime()).toUpperCase(locale);
                views.setTextViewText(HEADER_IDS[i], wd);
                views.setTextColor(HEADER_IDS[i], theme.mutedTextColor);
                wdCal.add(Calendar.DAY_OF_MONTH, 1);
            }

            // Grid cells
            Calendar cursor = (Calendar) target.clone();
            int offset = (cursor.get(Calendar.DAY_OF_WEEK) - firstDay + 7) % 7;
            cursor.add(Calendar.DAY_OF_MONTH, -offset);

            for (int r = 0; r < 6; r++) {
                views.removeAllViews(ROW_IDS[r]);
                for (int c = 0; c < 7; c++) {
                    int y = cursor.get(Calendar.YEAR);
                    int m = cursor.get(Calendar.MONTH);
                    int d = cursor.get(Calendar.DAY_OF_MONTH);
                    boolean isThisMonth = (m == targetMonth && y == targetYear);
                    boolean isToday = (y == todayY && m == todayM && d == todayD);
                    boolean hasEvent = busyDays.contains(y + "-" + m + "-" + d);

                    RemoteViews cell = new RemoteViews(context.getPackageName(), R.layout.brogaard_month_cell);
                    cell.setTextViewText(R.id.cell_num, String.valueOf(d));

                    if (isToday) {
                        cell.setViewVisibility(R.id.cell_today_circle, View.VISIBLE);
                        cell.setInt(R.id.cell_today_circle, "setColorFilter", theme.accentColor);
                        cell.setTextColor(R.id.cell_num, 0xFFFFFFFF);
                    } else {
                        cell.setViewVisibility(R.id.cell_today_circle, View.GONE);
                        cell.setTextColor(R.id.cell_num, isThisMonth ? theme.textColor : theme.mutedTextColor);
                    }

                    cell.setViewVisibility(R.id.cell_dot, hasEvent ? View.VISIBLE : View.INVISIBLE);
                    cell.setInt(R.id.cell_dot, "setColorFilter", isToday ? 0xFFFFFFFF : theme.accentColor);

                    Intent openDay = new Intent(context, MainActivity.class);
                    openDay.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    openDay.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
                    openDay.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, cursor.getTimeInMillis());
                    cell.setOnClickPendingIntent(R.id.cell_root, actPi(context, 4500 + id * 50 + r * 7 + c, openDay));

                    views.addView(ROW_IDS[r], cell);
                    cursor.add(Calendar.DAY_OF_MONTH, 1);
                }
            }

            mgr.updateAppWidget(id, views);
        }
    }

    private static PendingIntent navPi(Context context, int widgetId, String action, int reqCode) {
        Intent i = new Intent(context, MonthWidget.class);
        i.setAction(action);
        i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, reqCode, i, flags);
    }

    private static PendingIntent actPi(Context context, int reqCode, Intent intent) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }
}
