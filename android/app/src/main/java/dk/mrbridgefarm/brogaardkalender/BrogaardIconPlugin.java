package dk.mrbridgefarm.brogaardkalender;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BrogaardIcon")
public class BrogaardIconPlugin extends Plugin {
    @PluginMethod
    public void getIconStyle(PluginCall call) {
        JSObject res = new JSObject();
        res.put("style", DynamicIconManager.getIconStyle(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void setIconStyle(PluginCall call) {
        final String style = call.getString("style", DynamicIconManager.STYLE_CLASSIC);
        final Context app = getContext().getApplicationContext();

        JSObject res = new JSObject();
        res.put("style", DynamicIconManager.STYLE_MINIMAL.equals(style)
            ? DynamicIconManager.STYLE_MINIMAL
            : DynamicIconManager.STYLE_CLASSIC);
        call.resolve(res);

        // Flush on main thread shortly after resolving so IndexedDB persistence finishes cleanly
        new Handler(Looper.getMainLooper()).postDelayed(
            () -> DynamicIconManager.setIconStyle(app, style, true),
            250
        );
    }
}
