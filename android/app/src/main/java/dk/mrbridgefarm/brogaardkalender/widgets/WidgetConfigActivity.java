package dk.mrbridgefarm.brogaardkalender.widgets;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.SeekBar;
import android.widget.TextView;

import dk.mrbridgefarm.brogaardkalender.R;

public class WidgetConfigActivity extends Activity {
    private int appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private int selectedTheme = WidgetStore.THEME_SYSTEM;
    private int selectedOpacity = 85;
    private int selectedDaysAhead = WidgetStore.DEFAULT_DAYS_AHEAD;

    private View previewCard;
    private TextView previewTitle;
    private TextView previewSub;
    private TextView opacityLabel;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);

        Intent intent = getIntent();
        if (intent != null && intent.getExtras() != null) {
            appWidgetId = intent.getExtras().getInt(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID
            );
        }
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        setContentView(R.layout.brogaard_widget_config);

        WidgetStore.Config current = WidgetStore.loadConfig(this, appWidgetId);
        selectedTheme = current.theme;
        selectedOpacity = current.opacity;
        selectedDaysAhead = current.daysAhead;

        previewCard = findViewById(R.id.config_preview_card);
        previewTitle = findViewById(R.id.config_preview_title);
        previewSub = findViewById(R.id.config_preview_sub);
        opacityLabel = findViewById(R.id.config_opacity_value);

        RadioGroup themeGroup = findViewById(R.id.config_theme_group);
        RadioButton rbSystem = findViewById(R.id.config_theme_system);
        RadioButton rbDark = findViewById(R.id.config_theme_dark);
        RadioButton rbLight = findViewById(R.id.config_theme_light);

        if (selectedTheme == WidgetStore.THEME_DARK) rbDark.setChecked(true);
        else if (selectedTheme == WidgetStore.THEME_LIGHT) rbLight.setChecked(true);
        else rbSystem.setChecked(true);

        themeGroup.setOnCheckedChangeListener((group, checkedId) -> {
            if (checkedId == R.id.config_theme_dark) selectedTheme = WidgetStore.THEME_DARK;
            else if (checkedId == R.id.config_theme_light) selectedTheme = WidgetStore.THEME_LIGHT;
            else selectedTheme = WidgetStore.THEME_SYSTEM;
            refreshPreview();
        });

        SeekBar seekBar = findViewById(R.id.config_opacity_seek);
        seekBar.setProgress(selectedOpacity);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                selectedOpacity = progress;
                refreshPreview();
            }

            @Override
            public void onStartTrackingTouch(SeekBar bar) {}

            @Override
            public void onStopTrackingTouch(SeekBar bar) {}
        });

        RadioGroup daysGroup = findViewById(R.id.config_days_group);
        RadioButton rbDays7 = findViewById(R.id.config_days_7);
        RadioButton rbDays14 = findViewById(R.id.config_days_14);
        RadioButton rbDays30 = findViewById(R.id.config_days_30);
        RadioButton rbDays90 = findViewById(R.id.config_days_90);

        if (selectedDaysAhead <= 7) {
            selectedDaysAhead = 7;
            rbDays7.setChecked(true);
        } else if (selectedDaysAhead <= 14) {
            selectedDaysAhead = 14;
            rbDays14.setChecked(true);
        } else if (selectedDaysAhead <= 30) {
            selectedDaysAhead = 30;
            rbDays30.setChecked(true);
        } else {
            selectedDaysAhead = 90;
            rbDays90.setChecked(true);
        }

        daysGroup.setOnCheckedChangeListener((group, checkedId) -> {
            if (checkedId == R.id.config_days_14) selectedDaysAhead = 14;
            else if (checkedId == R.id.config_days_30) selectedDaysAhead = 30;
            else if (checkedId == R.id.config_days_90) selectedDaysAhead = 90;
            else selectedDaysAhead = 7;
        });

        Button saveBtn = findViewById(R.id.config_save_btn);
        saveBtn.setOnClickListener(v -> {
            WidgetStore.saveConfig(this, appWidgetId, selectedTheme, selectedOpacity, selectedDaysAhead);
            WidgetUpdater.updateAll(this);
            Intent result = new Intent();
            result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
            setResult(RESULT_OK, result);
            finish();
        });

        refreshPreview();
    }

    private void refreshPreview() {
        opacityLabel.setText(selectedOpacity + "%");
        WidgetTheme theme = WidgetTheme.resolve(this, new WidgetStore.Config(selectedTheme, selectedOpacity));

        int argb = Color.argb(
            theme.bgAlpha,
            Color.red(theme.bgColor),
            Color.green(theme.bgColor),
            Color.blue(theme.bgColor)
        );
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(32f);
        bg.setColor(argb);
        bg.setStroke(2, 0x33FFFFFF);
        previewCard.setBackground(bg);
        previewTitle.setTextColor(theme.textColor);
        previewSub.setTextColor(theme.mutedTextColor);
    }
}
