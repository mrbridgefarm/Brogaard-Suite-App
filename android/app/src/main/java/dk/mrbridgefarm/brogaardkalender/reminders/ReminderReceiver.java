package dk.mrbridgefarm.brogaardkalender.reminders;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;
import dk.mrbridgefarm.brogaardkalender.widgets.BrogaardWidgetsPlugin;

public class ReminderReceiver extends BroadcastReceiver {
    public static final String ACTION_SNOOZE = "dk.mrbridgefarm.brogaardkalender.ACTION_SNOOZE_REMINDER";
    private static final long SNOOZE_DURATION_MS = 10 * 60 * 1000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        BrogaardRemindersPlugin.ensureChannel(context);

        String eventId = intent.getStringExtra("eventId");
        String title = intent.getStringExtra("title");
        if (title == null || title.isEmpty()) {
            title = context.getString(R.string.reminder_generic_title);
        }
        String location = intent.getStringExtra("location");
        int notifId = intent.getIntExtra("notifId", (int) System.currentTimeMillis());

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);

        if (ACTION_SNOOZE.equals(intent.getAction())) {
            if (nm != null) {
                nm.cancel(notifId);
            }
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                Intent fireIntent = new Intent(context, ReminderReceiver.class);
                fireIntent.putExtra("eventId", eventId);
                fireIntent.putExtra("title", title);
                fireIntent.putExtra("location", location);
                fireIntent.putExtra("notifId", notifId);

                int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    piFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent firePi = PendingIntent.getBroadcast(context, notifId, fireIntent, piFlags);
                long triggerAt = System.currentTimeMillis() + SNOOZE_DURATION_MS;
                boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    if (canExact) {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                    } else {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                    }
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, firePi);
                }
            }
            return;
        }

        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (eventId != null && !eventId.isEmpty()) {
            open.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-event");
            open.putExtra(BrogaardWidgetsPlugin.EXTRA_ITEM_ID, eventId);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, notifId, open, flags);

        Intent snoozeIntent = new Intent(context, ReminderReceiver.class);
        snoozeIntent.setAction(ACTION_SNOOZE);
        snoozeIntent.putExtra("eventId", eventId);
        snoozeIntent.putExtra("title", title);
        snoozeIntent.putExtra("location", location);
        snoozeIntent.putExtra("notifId", notifId);
        PendingIntent snoozePi = PendingIntent.getBroadcast(context, notifId ^ 0x5A5A, snoozeIntent, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, BrogaardRemindersPlugin.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_brogaard_stat)
            .setContentTitle(title)
            .setContentText(location != null && !location.isEmpty() ? location : context.getString(R.string.app_name))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .addAction(0, context.getString(R.string.reminder_snooze_10m), snoozePi);

        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
    }
}
