package dk.mrbridgefarm.brogaardkalender.updater;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/**
 * Periodic daily WorkManager job that silently checks GitHub Releases for a newer
 * Brogaard Kalender APK and posts an update notification if available.
 */
public class UpdateCheckWorker extends Worker {
    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        BrogaardUpdaterPlugin.checkInBackgroundIfDue(getApplicationContext());
        return Result.success();
    }
}
