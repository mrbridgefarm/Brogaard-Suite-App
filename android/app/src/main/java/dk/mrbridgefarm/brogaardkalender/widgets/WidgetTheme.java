package dk.mrbridgefarm.brogaardkalender.widgets;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;

public final class WidgetTheme {
    public final boolean isDark;
    public final int bgColor;
    public final int bgAlpha; // 0..255
    public final int textColor;
    public final int mutedTextColor;
    public final int dividerColor;
    public final int badgeBgColor;
    public final int badgeTextColor;
    public final int accentColor;

    private WidgetTheme(boolean isDark, int opacityPercent) {
        this.isDark = isDark;
        this.bgAlpha = Math.round(Math.max(0, Math.min(100, opacityPercent)) * 255f / 100f);
        if (isDark) {
            this.bgColor = 0xFF0F172A;
            this.textColor = 0xFFF8FAFC;
            this.mutedTextColor = 0xFF94A3B8;
            this.dividerColor = 0x2EFFFFFF;
            this.badgeBgColor = 0xFF2563EB;
            this.badgeTextColor = 0xFFFFFFFF;
            this.accentColor = 0xFF60A5FA;
        } else {
            this.bgColor = 0xFFFFFFFF;
            this.textColor = 0xFF0F172A;
            this.mutedTextColor = 0xFF64748B;
            this.dividerColor = 0x240F172A;
            this.badgeBgColor = 0xFF2563EB;
            this.badgeTextColor = 0xFFFFFFFF;
            this.accentColor = 0xFF1D4ED8;
        }
    }

    public static WidgetTheme resolve(Context context, WidgetStore.Config config) {
        boolean dark;
        if (config.theme == WidgetStore.THEME_DARK) {
            dark = true;
        } else if (config.theme == WidgetStore.THEME_LIGHT) {
            dark = false;
        } else {
            int mode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
            dark = mode == Configuration.UI_MODE_NIGHT_YES;
        }
        return new WidgetTheme(dark, config.opacity);
    }

    public static int contrastTextColor(int bgColor) {
        double r = Color.red(bgColor) / 255.0;
        double g = Color.green(bgColor) / 255.0;
        double b = Color.blue(bgColor) / 255.0;
        double luma = 0.299 * r + 0.587 * g + 0.114 * b;
        return luma > 0.65 ? 0xFF0F172A : 0xFFFFFFFF;
    }

    public static int withAlpha(int color, int alpha255) {
        int a = Math.max(0, Math.min(255, alpha255));
        return (color & 0x00FFFFFF) | (a << 24);
    }
}
