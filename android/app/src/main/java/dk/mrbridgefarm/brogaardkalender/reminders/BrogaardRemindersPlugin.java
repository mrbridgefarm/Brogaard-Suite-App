package dk.mrbridgefarm.brogaardkalender.reminders;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;

@CapacitorPlugin(
    name = "BrogaardReminders",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class BrogaardRemindersPlugin extends Plugin {
    static final String PREFS = "brogaard_reminders_prefs";
    static final String KEY_JSON = "reminders_json";
    static final String KEY_SCHEDULED_IDS = "scheduled_ids";
    static final String CHANNEL_ID = "brogaard_reminders";

    @Override
    public void load() {
        ensureChannel(getContext());
    }

    private static boolean hasPostNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", hasPostNotificationPermission(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (hasPostNotificationPermission(getContext()) || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", hasPostNotificationPermission(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void sendTestNotification(PluginCall call) {
        Context context = getContext();
        ensureChannel(context);
        boolean granted = hasPostNotificationPermission(context);
        if (!granted) {
            JSObject res = new JSObject();
            res.put("sent", false);
            res.put("granted", false);
            call.resolve(res);
            return;
        }

        String title = call.getString("title", context.getString(R.string.app_name));
        String body = call.getString("body", context.getString(R.string.reminder_generic_title));

        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, 9901, open, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_brogaard_stat)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(pi);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(9901, builder.build());
        }

        JSObject res = new JSObject();
        res.put("sent", nm != null);
        res.put("granted", true);
        call.resolve(res);
    }

    @PluginMethod
    public void sync(PluginCall call) {
        String json = call.getString("json", "[]");
        syncFromBackground(getContext(), json);
        call.resolve();
    }

    public static void syncFromBackground(Context context, String json) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_JSON, json).apply();
        rescheduleAll(context);
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.reminder_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription(context.getString(R.string.reminder_channel_description));
        nm.createNotificationChannel(ch);
    }

    public static void rescheduleAll(Context context) {
        ensureChannel(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        // Cancel previously scheduled alarms before scheduling fresh ones
        Set<String> previous = prefs.getStringSet(KEY_SCHEDULED_IDS, null);
        if (previous != null) {
            for (String codeStr : previous) {
                try {
                    int reqCode = Integer.parseInt(codeStr);
                    Intent cancelIntent = new Intent(context, ReminderReceiver.class);
                    PendingIntent existing = PendingIntent.getBroadcast(
                        context,
                        reqCode,
                        cancelIntent,
                        PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
                    );
                    if (existing != null) {
                        am.cancel(existing);
                        existing.cancel();
                    }
                } catch (Exception ignored) {
                    // Ignore invalid stored request code
                }
            }
        }

        String raw = prefs.getString(KEY_JSON, "[]");
        long now = System.currentTimeMillis();
        Set<String> scheduledNow = new HashSet<>();

        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("id", "");
                String eventId = item.optString("eventId", id);
                String title = item.optString("title", "");
                long atMs = item.optLong("atMs", 0L);
                String location = item.optString("location", "");
                if (id.isEmpty() || atMs <= now - 30_000L) continue;

                long triggerAt = Math.max(now + 1000L, atMs);
                int reqCode = Math.abs(id.hashCode());
                scheduledNow.add(String.valueOf(reqCode));

                Intent intent = new Intent(context, ReminderReceiver.class);
                intent.putExtra("id", id);
                intent.putExtra("eventId", eventId);
                intent.putExtra("title", title);
                intent.putExtra("location", location);
                intent.putExtra("notifId", reqCode);

                PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, intent, flags);
                boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    if (canExact) {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                    } else {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                    }
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
            }
        } catch (Exception ignored) {
            // Ignore malformed JSON
        }

        prefs.edit().putStringSet(KEY_SCHEDULED_IDS, scheduledNow).apply();
    }
}
