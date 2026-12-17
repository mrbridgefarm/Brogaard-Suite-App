package dk.mrbridgefarm.brogaardkalender;

import android.content.Intent;
import android.os.Bundle;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

import dk.mrbridgefarm.brogaardkalender.reminders.BrogaardRemindersPlugin;
import dk.mrbridgefarm.brogaardkalender.sync.BrogaardSyncPlugin;
import dk.mrbridgefarm.brogaardkalender.updater.BrogaardUpdaterPlugin;
import dk.mrbridgefarm.brogaardkalender.widgets.BrogaardWidgetsPlugin;
import dk.mrbridgefarm.brogaardkalender.widgets.DateIconWidget;
import dk.mrbridgefarm.brogaardkalender.widgets.WidgetUpdater;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(BrogaardDavPlugin.class);
        registerPlugin(BrogaardRemindersPlugin.class);
        registerPlugin(BrogaardWidgetsPlugin.class);
        registerPlugin(BrogaardSyncPlugin.class);
        registerPlugin(BrogaardUpdaterPlugin.class);
        registerPlugin(BrogaardIconPlugin.class);

        BrogaardWidgetsPlugin.captureLaunchIntent(getIntent());
        super.onCreate(savedInstanceState);

        DynamicIconManager.scheduleMidnightUpdate(this);
        BrogaardUpdaterPlugin.scheduleDailyCheck(this);
        DateIconWidget.updateAll(this);
        WidgetUpdater.updateAll(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        BrogaardWidgetsPlugin.captureLaunchIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        DynamicIconManager.setAppInForeground(true);
        DateIconWidget.updateAll(this);
    }

    @Override
    public void onPause() {
        DynamicIconManager.setAppInForeground(false);
        super.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        DynamicIconManager.syncToday(getApplicationContext(), false);
    }
}
