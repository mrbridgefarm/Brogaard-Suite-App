package dk.mrbridgefarm.brogaardkalender;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import dk.mrbridgefarm.brogaardkalender.updater.BrogaardUpdaterPlugin;
import dk.mrbridgefarm.brogaardkalender.widgets.WidgetUpdater;

/**
 * Updates the dynamic date launcher icon and home screen widgets at midnight
 * and on date/time/boot events.
 */
public class MidnightIconReceiver extends BroadcastReceiver {
    public static final String ACTION_MIDNIGHT_ICON = "dk.mrbridgefarm.brogaardkalender.ACTION_MIDNIGHT_ICON";

    @Override
    public void onReceive(Context context, Intent intent) {
        DynamicIconManager.syncToday(context);
        DynamicIconManager.scheduleMidnightUpdate(context);
        BrogaardUpdaterPlugin.scheduleDailyCheck(context);
        WidgetUpdater.updateAll(context);
    }
}
