package dk.mrbridgefarm.brogaardkalender.widgets;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import dk.mrbridgefarm.brogaardkalender.R;

public class ScheduleWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        return new Factory(getApplicationContext(), appWidgetId);
    }

    private static final class Row {
        static final int TYPE_TODAY_EMPTY = 0;
        static final int TYPE_WEEK_HEADER = 1;
        static final int TYPE_EVENT = 2;

        final int type;
        final String weekLabel;
        final boolean isToday;
        final boolean showDateLabel;
        final boolean showDividerBelow;
        final long dayMs;
        final String weekdayText;
        final String dayNumberText;
        final String emptyMessage;
        final WidgetStore.EventItem event;

        Row(
            int type,
            String weekLabel,
            boolean isToday,
            boolean showDateLabel,
            boolean showDividerBelow,
            long dayMs,
            String weekdayText,
            String dayNumberText,
            String emptyMessage,
            WidgetStore.EventItem event
        ) {
            this.type = type;
            this.weekLabel = weekLabel;
            this.isToday = isToday;
            this.showDateLabel = showDateLabel;
            this.showDividerBelow = showDividerBelow;
            this.dayMs = dayMs;
            this.weekdayText = weekdayText;
            this.dayNumberText = dayNumberText;
            this.emptyMessage = emptyMessage;
            this.event = event;
        }
    }

    private static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int appWidgetId;
        private List<Row> rows = new ArrayList<>();
        private WidgetTheme theme;
        private boolean isEnglish;
        private boolean hour12;
        private String cornerStyle = "rounded";
        private String fillStyle = "filled";
        private boolean dimPastEvents = true;
        private long nowMs;

        Factory(Context context, int appWidgetId) {
            this.context = context;
            this.appWidgetId = appWidgetId;
            this.theme = WidgetTheme.resolve(context, new WidgetStore.Config(WidgetStore.THEME_SYSTEM, 85));
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            try {
                WidgetStore.Config cfg = WidgetStore.loadConfig(context, appWidgetId);
                theme = WidgetTheme.resolve(context, cfg);

                WidgetStore.Snapshot snap = WidgetStore.loadSnapshot(context);
                isEnglish = "en".equals(snap.lang);
                hour12 = snap.hour12;
                cornerStyle = snap.eventCornerStyle != null ? snap.eventCornerStyle : "rounded";
                fillStyle = snap.eventFillStyle != null ? snap.eventFillStyle : "filled";
                dimPastEvents = snap.dimPastEvents;
                nowMs = System.currentTimeMillis();
                Locale locale = isEnglish ? Locale.US : new Locale("da", "DK");

                int lookaheadDays = Math.max(1, cfg.daysAhead);
                List<Row> built = new ArrayList<>();
                Calendar calToday = Calendar.getInstance();
                zeroTime(calToday);
                long todayStart = calToday.getTimeInMillis();
                calToday.add(Calendar.DAY_OF_MONTH, 1);
                long tomorrowStart = calToday.getTimeInMillis();
                calToday.add(Calendar.DAY_OF_MONTH, lookaheadDays);
                long rangeEnd = calToday.getTimeInMillis();

                String todayWeekday = shortWeekday(todayStart, locale);
                String todayNum = String.valueOf(dayOfMonth(todayStart));

                // 1. Collect today's remaining events (hide finished timed events, keep all-day events)
                boolean hadEndedEventsToday = false;
                List<WidgetStore.EventItem> todayEvents = new ArrayList<>();
                for (WidgetStore.EventItem ev : snap.events) {
                    if (ev.start < tomorrowStart && ev.end > todayStart) {
                        if (!ev.allDay && ev.end <= nowMs) {
                            hadEndedEventsToday = true;
                        } else {
                            todayEvents.add(ev);
                        }
                    }
                }

                if (todayEvents.isEmpty()) {
                    String emptyMsg = isEnglish
                        ? (hadEndedEventsToday ? "Nothing else today." : "No events today.")
                        : (hadEndedEventsToday ? "Der er ikke mere i dag." : "Ingen aftaler i dag.");
                    built.add(new Row(Row.TYPE_TODAY_EMPTY, null, true, true, true, todayStart, todayWeekday, todayNum, emptyMsg, null));
                } else {
                    for (int i = 0; i < todayEvents.size(); i++) {
                        boolean first = i == 0;
                        boolean last = i == todayEvents.size() - 1;
                        built.add(new Row(
                            Row.TYPE_EVENT,
                            null,
                            true,
                            first,
                            last,
                            todayStart,
                            todayWeekday,
                            todayNum,
                            null,
                            todayEvents.get(i)
                        ));
                    }
                }

                // 2. Group upcoming events (+1 .. +lookaheadDays) by Week -> Day
                Map<Long, Map<Long, List<WidgetStore.EventItem>>> weeks = new LinkedHashMap<>();
                int firstDayOfWeek = snap.weekStart == 0 ? Calendar.SUNDAY : Calendar.MONDAY;

                for (WidgetStore.EventItem ev : snap.events) {
                    long spanStart = Math.max(tomorrowStart, dayStartOf(ev.start));
                    long spanEnd = Math.min(rangeEnd - 86_400_000L, dayStartOf(Math.max(ev.start, ev.end - 1)));
                    for (long dayMs = spanStart; dayMs <= spanEnd; dayMs = addDays(dayMs, 1)) {
                        long wkStart = weekStartOf(dayMs, firstDayOfWeek);
                        Map<Long, List<WidgetStore.EventItem>> wkDays = weeks.get(wkStart);
                        if (wkDays == null) {
                            wkDays = new LinkedHashMap<>();
                            weeks.put(wkStart, wkDays);
                        }
                        List<WidgetStore.EventItem> list = wkDays.get(dayMs);
                        if (list == null) {
                            list = new ArrayList<>();
                            wkDays.put(dayMs, list);
                        }
                        list.add(ev);
                    }
                }

                for (Map.Entry<Long, Map<Long, List<WidgetStore.EventItem>>> wkEntry : weeks.entrySet()) {
                    long wkStart = wkEntry.getKey();
                    long wkEnd = addDays(wkStart, 6);
                    String weekHeader = formatWeekHeader(wkStart, wkEnd, locale, isEnglish);
                    built.add(new Row(Row.TYPE_WEEK_HEADER, weekHeader, false, false, false, wkStart, null, null, null, null));

                    for (Map.Entry<Long, List<WidgetStore.EventItem>> dayEntry : wkEntry.getValue().entrySet()) {
                        long dayMs = dayEntry.getKey();
                        String wkDay = shortWeekday(dayMs, locale);
                        String dayNum = String.valueOf(dayOfMonth(dayMs));
                        List<WidgetStore.EventItem> dayEvents = dayEntry.getValue();
                        for (int i = 0; i < dayEvents.size(); i++) {
                            built.add(new Row(
                                Row.TYPE_EVENT,
                                null,
                                false,
                                i == 0,
                                false,
                                dayMs,
                                wkDay,
                                dayNum,
                                null,
                                dayEvents.get(i)
                            ));
                        }
                    }
                }

                rows = built;
            } catch (Throwable ignored) {
                rows = new ArrayList<>();
            }
        }

        @Override
        public void onDestroy() {
            rows = new ArrayList<>();
        }

        @Override
        public int getCount() {
            return rows.size();
        }

        @Override
        public int getViewTypeCount() {
            return 3;
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= rows.size()) return getLoadingView();
            try {
                Row row = rows.get(position);

                if (row.type == Row.TYPE_TODAY_EMPTY) {
                    RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.brogaard_row_today_empty);
                    rv.setInt(R.id.today_badge_bg, "setColorFilter", theme.badgeBgColor);
                    rv.setTextViewText(R.id.today_badge_weekday, row.weekdayText);
                    rv.setTextColor(R.id.today_badge_weekday, theme.accentColor);
                    rv.setTextViewText(R.id.today_badge_num, row.dayNumberText);
                    rv.setTextColor(R.id.today_badge_num, theme.badgeTextColor);

                    String fallbackEmpty = isEnglish ? "No events today." : "Ingen aftaler i dag.";
                    rv.setTextViewText(
                        R.id.today_empty_text,
                        row.emptyMessage != null ? row.emptyMessage : fallbackEmpty
                    );
                    rv.setTextColor(R.id.today_empty_text, theme.mutedTextColor);
                    rv.setInt(R.id.row_divider, "setBackgroundColor", theme.dividerColor);
                    rv.setViewVisibility(R.id.row_divider, row.showDividerBelow ? View.VISIBLE : View.GONE);

                    Intent fill = new Intent();
                    fill.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
                    fill.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, row.dayMs);
                    rv.setOnClickFillInIntent(R.id.row_today_empty_root, fill);
                    return rv;
                }

                if (row.type == Row.TYPE_WEEK_HEADER) {
                    RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.brogaard_row_week_header);
                    rv.setTextViewText(R.id.week_header_text, row.weekLabel);
                    rv.setTextColor(R.id.week_header_text, theme.mutedTextColor);

                    Intent fill = new Intent();
                    fill.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-month");
                    fill.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, row.dayMs);
                    rv.setOnClickFillInIntent(R.id.week_header_text, fill);
                    return rv;
                }

                // TYPE_EVENT
                RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.brogaard_row_event);
                if (row.isToday) {
                    rv.setViewVisibility(R.id.row_day_col_regular, View.GONE);
                    rv.setViewVisibility(R.id.row_day_col_today, row.showDateLabel ? View.VISIBLE : View.INVISIBLE);
                    rv.setInt(R.id.today_badge_bg, "setColorFilter", theme.badgeBgColor);
                    rv.setTextViewText(R.id.today_badge_weekday, row.weekdayText);
                    rv.setTextColor(R.id.today_badge_weekday, theme.accentColor);
                    rv.setTextViewText(R.id.today_badge_num, row.dayNumberText);
                    rv.setTextColor(R.id.today_badge_num, theme.badgeTextColor);
                } else {
                    rv.setViewVisibility(R.id.row_day_col_today, View.GONE);
                    rv.setViewVisibility(R.id.row_day_col_regular, row.showDateLabel ? View.VISIBLE : View.INVISIBLE);
                    rv.setTextViewText(R.id.row_day_weekday, row.weekdayText);
                    rv.setTextColor(R.id.row_day_weekday, theme.mutedTextColor);
                    rv.setTextViewText(R.id.row_day_num, row.dayNumberText);
                    rv.setTextColor(R.id.row_day_num, theme.textColor);
                }

                WidgetStore.EventItem ev = row.event;
                boolean dimmed = dimPastEvents && ev.end > 0L && ev.end <= nowMs;
                int cardAlpha = dimmed ? 115 : 255;

                int textColor;
                if ("tonal".equals(fillStyle)) {
                    rv.setImageViewResource(R.id.row_event_pill_bg, tonalDrawableFor(cornerStyle));
                    rv.setInt(R.id.row_event_pill_bg, "setColorFilter", ev.color);
                    rv.setInt(R.id.row_event_pill_bg, "setImageAlpha", cardAlpha);
                    rv.setViewVisibility(R.id.row_event_pill_border, View.GONE);
                    rv.setViewVisibility(R.id.row_event_left_bar, View.GONE);
                    textColor = theme.textColor;
                } else if ("soft".equals(fillStyle)) {
                    rv.setImageViewResource(R.id.row_event_pill_bg, softDrawableFor(cornerStyle));
                    rv.setInt(R.id.row_event_pill_bg, "setColorFilter", ev.color);
                    rv.setInt(R.id.row_event_pill_bg, "setImageAlpha", cardAlpha);
                    rv.setViewVisibility(R.id.row_event_pill_border, View.GONE);
                    rv.setViewVisibility(R.id.row_event_left_bar, View.VISIBLE);
                    rv.setInt(R.id.row_event_left_bar, "setColorFilter", ev.color);
                    rv.setInt(R.id.row_event_left_bar, "setImageAlpha", cardAlpha);
                    textColor = theme.textColor;
                } else if ("outline".equals(fillStyle)) {
                    rv.setImageViewResource(R.id.row_event_pill_bg, backdropDrawableFor(cornerStyle));
                    rv.setInt(R.id.row_event_pill_bg, "setColorFilter", theme.isDark ? 0xFF0F172A : 0xFFFFFFFF);
                    rv.setInt(R.id.row_event_pill_bg, "setImageAlpha", dimmed ? 140 : 255);
                    rv.setViewVisibility(R.id.row_event_pill_border, View.VISIBLE);
                    rv.setImageViewResource(R.id.row_event_pill_border, outlineDrawableFor(cornerStyle));
                    rv.setInt(R.id.row_event_pill_border, "setColorFilter", ev.color);
                    rv.setInt(R.id.row_event_pill_border, "setImageAlpha", cardAlpha);
                    rv.setViewVisibility(R.id.row_event_left_bar, View.GONE);
                    textColor = theme.textColor;
                } else {
                    rv.setImageViewResource(
                        R.id.row_event_pill_bg,
                        dimmed ? filledDimDrawableFor(cornerStyle) : filledDrawableFor(cornerStyle)
                    );
                    rv.setInt(R.id.row_event_pill_bg, "setColorFilter", ev.color);
                    rv.setInt(R.id.row_event_pill_bg, "setImageAlpha", 255);
                    rv.setViewVisibility(R.id.row_event_pill_border, View.GONE);
                    rv.setViewVisibility(R.id.row_event_left_bar, View.GONE);
                    textColor = WidgetTheme.contrastTextColor(ev.color);
                }

                float density = context.getResources().getDisplayMetrics().density;
                int padStart = Math.round(density * ("soft".equals(fillStyle) ? 14f : 11f));
                int padEnd = Math.round(density * 11f);
                int padTop = Math.round(density * 7f);
                int padBottom = Math.round(density * 7f);
                rv.setViewPadding(R.id.row_event_content, padStart, padTop, padEnd, padBottom);

                int titleColor = dimmed ? WidgetTheme.withAlpha(textColor, 145) : textColor;
                int metaColor = dimmed ? WidgetTheme.withAlpha(textColor, 120) : WidgetTheme.withAlpha(textColor, 225);
                rv.setTextViewText(R.id.row_event_title, ev.title);
                rv.setTextColor(R.id.row_event_title, titleColor);

                String meta = buildMetaLine(ev, isEnglish ? Locale.US : new Locale("da", "DK"), hour12, isEnglish);
                if (meta.isEmpty()) {
                    rv.setViewVisibility(R.id.row_event_meta, View.GONE);
                } else {
                    rv.setViewVisibility(R.id.row_event_meta, View.VISIBLE);
                    rv.setTextViewText(R.id.row_event_meta, meta);
                    rv.setTextColor(R.id.row_event_meta, metaColor);
                }

                rv.setInt(R.id.row_divider, "setBackgroundColor", theme.dividerColor);
                rv.setViewVisibility(R.id.row_divider, row.showDividerBelow ? View.VISIBLE : View.GONE);

                Intent fill = new Intent();
                fill.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-event");
                fill.putExtra(BrogaardWidgetsPlugin.EXTRA_ITEM_ID, ev.id);
                fill.putExtra(BrogaardWidgetsPlugin.EXTRA_DAY_MS, row.dayMs);
                rv.setOnClickFillInIntent(R.id.row_event_root, fill);
                return rv;
            } catch (Throwable t) {
                return getLoadingView();
            }
        }

        @Override
        public RemoteViews getLoadingView() {
            return new RemoteViews(context.getPackageName(), R.layout.brogaard_row_loading);
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }

        private static int filledDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_filled_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_filled_round;
            return R.drawable.brogaard_pill_filled_rounded;
        }

        private static int filledDimDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_filled_dim_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_filled_dim_round;
            return R.drawable.brogaard_pill_filled_dim_rounded;
        }

        private static int tonalDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_tonal_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_tonal_round;
            return R.drawable.brogaard_pill_tonal_rounded;
        }

        private static int softDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_soft_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_soft_round;
            return R.drawable.brogaard_pill_soft_rounded;
        }

        private static int outlineDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_outline_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_outline_round;
            return R.drawable.brogaard_pill_outline_rounded;
        }

        private static int backdropDrawableFor(String corner) {
            if ("sharp".equals(corner)) return R.drawable.brogaard_pill_backdrop_sharp;
            if ("round".equals(corner)) return R.drawable.brogaard_pill_backdrop_round;
            return R.drawable.brogaard_pill_backdrop_rounded;
        }

        private static String buildMetaLine(WidgetStore.EventItem ev, Locale locale, boolean hour12, boolean en) {
            StringBuilder sb = new StringBuilder();
            if (ev.allDay) {
                sb.append(en ? "All day" : "Hele dagen");
            } else {
                SimpleDateFormat tf = new SimpleDateFormat(hour12 ? "h:mm a" : "HH:mm", locale);
                String startStr = tf.format(new Date(ev.start));
                sb.append(startStr);
                if (ev.end > ev.start) {
                    sb.append("–").append(tf.format(new Date(ev.end)));
                }
            }
            if (ev.location != null && !ev.location.isEmpty()) {
                if (sb.length() > 0) sb.append(en ? " at " : " · ");
                sb.append(ev.location);
            }
            return sb.toString();
        }

        private static void zeroTime(Calendar cal) {
            cal.set(Calendar.HOUR_OF_DAY, 0);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
        }

        private static long dayStartOf(long ms) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(ms);
            zeroTime(c);
            return c.getTimeInMillis();
        }

        private static long addDays(long dayMs, int delta) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(dayMs);
            c.add(Calendar.DAY_OF_MONTH, delta);
            zeroTime(c);
            return c.getTimeInMillis();
        }

        private static long weekStartOf(long dayMs, int firstDayOfWeek) {
            Calendar c = Calendar.getInstance();
            c.setFirstDayOfWeek(firstDayOfWeek);
            c.setTimeInMillis(dayMs);
            zeroTime(c);
            int current = c.get(Calendar.DAY_OF_WEEK);
            int diff = (current - firstDayOfWeek + 7) % 7;
            c.add(Calendar.DAY_OF_MONTH, -diff);
            return c.getTimeInMillis();
        }

        private static int dayOfMonth(long dayMs) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(dayMs);
            return c.get(Calendar.DAY_OF_MONTH);
        }

        private static String shortWeekday(long dayMs, Locale locale) {
            String raw = new SimpleDateFormat("EEE", locale).format(new Date(dayMs)).replace(".", "");
            if (raw.isEmpty()) return raw;
            return Character.toUpperCase(raw.charAt(0)) + raw.substring(1);
        }

        private static String formatWeekHeader(long wkStart, long wkEnd, Locale locale, boolean en) {
            Calendar s = Calendar.getInstance();
            s.setTimeInMillis(wkStart);
            Calendar e = Calendar.getInstance();
            e.setTimeInMillis(wkEnd);
            int d1 = s.get(Calendar.DAY_OF_MONTH);
            int d2 = e.get(Calendar.DAY_OF_MONTH);
            String m1 = new SimpleDateFormat("MMM", locale).format(s.getTime()).replace(".", "");
            String m2 = new SimpleDateFormat("MMM", locale).format(e.getTime()).replace(".", "");
            boolean sameMonth = s.get(Calendar.MONTH) == e.get(Calendar.MONTH);
            if (en) {
                return sameMonth ? (d1 + "–" + d2 + " " + m2) : (d1 + " " + m1 + "–" + d2 + " " + m2);
            }
            return sameMonth ? (d1 + ".–" + d2 + ". " + m2) : (d1 + ". " + m1 + "–" + d2 + ". " + m2);
        }
    }
}
