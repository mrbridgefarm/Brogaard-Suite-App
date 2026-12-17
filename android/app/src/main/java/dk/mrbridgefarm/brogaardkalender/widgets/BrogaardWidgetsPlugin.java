package dk.mrbridgefarm.brogaardkalender.widgets;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BrogaardWidgets")
public class BrogaardWidgetsPlugin extends Plugin {
    public static final String EXTRA_ACTION = "brogaard_widget_action";
    public static final String EXTRA_ITEM_ID = "brogaard_widget_item_id";
    public static final String EXTRA_DAY_MS = "brogaard_widget_day_ms";

    private static volatile String pendingAction;
    private static volatile String pendingItemId;
    private static volatile long pendingDayMs;

    public static void captureLaunchIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(EXTRA_ACTION);
        if (action == null || action.isEmpty()) return;
        pendingAction = action;
        pendingItemId = intent.getStringExtra(EXTRA_ITEM_ID);
        pendingDayMs = intent.getLongExtra(EXTRA_DAY_MS, 0L);
    }

    @PluginMethod
    public void saveSnapshot(PluginCall call) {
        String json = call.getString("json", "{}");
        WidgetStore.saveSnapshotJson(getContext(), json);
        WidgetUpdater.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumeLaunchAction(PluginCall call) {
        JSObject out = new JSObject();
        if (pendingAction != null) {
            out.put("action", pendingAction);
            if (pendingItemId != null) out.put("itemId", pendingItemId);
            if (pendingDayMs > 0L) out.put("dayMs", pendingDayMs);
            pendingAction = null;
            pendingItemId = null;
            pendingDayMs = 0L;
        }
        call.resolve(out);
    }
}
