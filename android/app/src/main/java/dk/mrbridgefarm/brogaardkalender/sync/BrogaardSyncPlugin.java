package dk.mrbridgefarm.brogaardkalender.sync;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "BrogaardSync")
public class BrogaardSyncPlugin extends Plugin {
    private static final String PERIODIC_WORK_NAME = "brogaard_caldav_periodic_sync";
    private static final String ONE_TIME_WORK_NAME = "brogaard_caldav_immediate_sync";

    @PluginMethod
    public void configure(PluginCall call) {
        String raw = call.getString("json", "{}");
        try {
            JSONObject cfg = new JSONObject(raw);
            int intervalMinutes = cfg.optInt("intervalMinutes", 15);
            JSONArray accounts = cfg.optJSONArray("accounts");
            boolean hasAccounts = accounts != null && accounts.length() > 0;
            boolean enabled = hasAccounts && intervalMinutes > 0;

            int effectivePeriodicMin = Math.max(15, intervalMinutes);
            BackgroundSyncStore.saveConfig(getContext(), raw, enabled, intervalMinutes);

            WorkManager wm = WorkManager.getInstance(getContext());
            if (!enabled) {
                wm.cancelUniqueWork(PERIODIC_WORK_NAME);
                call.resolve();
                return;
            }

            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();

            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(
                BackgroundSyncWorker.class,
                effectivePeriodicMin,
                TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .build();

            wm.enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                req
            );
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage(), e);
        }
    }

    @PluginMethod
    public void triggerNow(PluginCall call) {
        try {
            OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(BackgroundSyncWorker.class).build();
            WorkManager.getInstance(getContext()).enqueueUniqueWork(
                ONE_TIME_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                req
            );
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("enabled", BackgroundSyncStore.isEnabled(getContext()));
        res.put("intervalMinutes", BackgroundSyncStore.getIntervalMinutes(getContext()));
        res.put("lastRunMs", BackgroundSyncStore.getLastRunMs(getContext()));
        res.put("lastEvents", BackgroundSyncStore.getLastEvents(getContext()));
        res.put("lastTasks", BackgroundSyncStore.getLastTasks(getContext()));
        res.put("lastError", BackgroundSyncStore.getLastError(getContext()));
        call.resolve(res);
    }
}
