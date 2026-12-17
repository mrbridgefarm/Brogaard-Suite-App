package dk.mrbridgefarm.brogaardkalender.updater;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import dk.mrbridgefarm.brogaardkalender.MainActivity;
import dk.mrbridgefarm.brogaardkalender.R;
import dk.mrbridgefarm.brogaardkalender.widgets.BrogaardWidgetsPlugin;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "BrogaardUpdater")
public class BrogaardUpdaterPlugin extends Plugin {
    public static final String DEFAULT_REPO = "mrbridgefarm/Brogaard-Suite-App";
    public static final String UPDATE_CHANNEL_ID = "brogaard_app_updates";

    private static final String PREFS = "brogaard_updater_prefs";
    private static final String KEY_LAST_CHECK_MS = "last_check_ms";
    private static final String KEY_LAST_NOTIFIED_VERSION = "last_notified_version";
    private static final String KEY_GITHUB_TOKEN = "github_token";
    private static final String KEY_LANG = "lang";
    private static final String PERIODIC_UPDATE_WORK = "brogaard_daily_update_check";

    private static final int UPDATE_NOTIF_ID = 9501;
    private static final long CHECK_INTERVAL_MS = 24L * 3_600_000L;
    private static final long RETRY_ON_ERROR_MS = 3_600_000L;

    private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool();
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();

    private static final class ReleaseCheckData {
        final String currentVersion;
        final String latestVersion;
        final String tagName;
        final boolean updateAvailable;
        final String releaseNotes;
        final String releaseUrl;
        final String publishedAt;
        final String apkName;
        final String apkDownloadUrl;
        final String apkApiUrl;
        final long apkSize;

        ReleaseCheckData(
            String currentVersion,
            String latestVersion,
            String tagName,
            boolean updateAvailable,
            String releaseNotes,
            String releaseUrl,
            String publishedAt,
            String apkName,
            String apkDownloadUrl,
            String apkApiUrl,
            long apkSize
        ) {
            this.currentVersion = currentVersion;
            this.latestVersion = latestVersion;
            this.tagName = tagName;
            this.updateAvailable = updateAvailable;
            this.releaseNotes = releaseNotes;
            this.releaseUrl = releaseUrl;
            this.publishedAt = publishedAt;
            this.apkName = apkName;
            this.apkDownloadUrl = apkDownloadUrl;
            this.apkApiUrl = apkApiUrl;
            this.apkSize = apkSize;
        }
    }

    private static final class ReleaseHttpException extends Exception {
        ReleaseHttpException(String message) {
            super(message);
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String normalizeVersion(String raw) {
        if (raw == null) return "0.0.0";
        String trimmed = raw.trim();
        if (trimmed.startsWith("v") || trimmed.startsWith("V")) {
            trimmed = trimmed.substring(1);
        }
        int dash = trimmed.indexOf('-');
        if (dash >= 0) trimmed = trimmed.substring(0, dash);
        int plus = trimmed.indexOf('+');
        if (plus >= 0) trimmed = trimmed.substring(0, plus);
        return trimmed.isEmpty() ? "0.0.0" : trimmed;
    }

    private static int compareSemver(String a, String b) {
        String[] pa = normalizeVersion(a).split("\\.");
        String[] pb = normalizeVersion(b).split("\\.");
        int maxLen = Math.max(pa.length, pb.length);
        for (int i = 0; i < maxLen; i++) {
            int na = parsePart(i < pa.length ? pa[i] : "0");
            int nb = parsePart(i < pb.length ? pb[i] : "0");
            if (na != nb) return Integer.compare(na, nb);
        }
        return 0;
    }

    private static int parsePart(String part) {
        try {
            String digits = part.replaceAll("[^0-9]", "");
            return digits.isEmpty() ? 0 : Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String readInstalledVersionName(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "0.0.0";
        } catch (PackageManager.NameNotFoundException e) {
            return "0.0.0";
        }
    }

    private static long readInstalledVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            @SuppressWarnings("deprecation")
            long legacy = info.versionCode;
            return legacy;
        } catch (PackageManager.NameNotFoundException e) {
            return 0L;
        }
    }

    private static ReleaseCheckData fetchLatestRelease(Context ctx, String repo, String token) throws Exception {
        Request.Builder rb = new Request.Builder()
            .url("https://api.github.com/repos/" + repo + "/releases/latest")
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "Brogaard-Kalender-Android")
            .get();
        if (token != null && !token.isEmpty()) {
            rb.header("Authorization", "Bearer " + token);
        }

        try (Response response = CLIENT.newCall(rb.build()).execute()) {
            int code = response.code();
            ResponseBody body = response.body();
            String bodyStr = body != null ? body.string() : "";

            if (code == 401 || code == 403) {
                throw new ReleaseHttpException(
                    "GitHub afviste adgang (HTTP " + code + "). Hvis repoet er privat, skal du angive et gyldigt GitHub-token under Indstillinger."
                );
            }
            if (code == 404) {
                throw new ReleaseHttpException(
                    "Ingen release fundet på GitHub (HTTP 404). Hvis repoet er privat, kræves et GitHub-token med repo-adgang."
                );
            }
            if (code < 200 || code >= 300) {
                throw new ReleaseHttpException("GitHub-tjek fejlede (HTTP " + code + ").");
            }

            JSONObject json = new JSONObject(bodyStr);
            String tagName = json.optString("tag_name", "");
            String latestVersion = normalizeVersion(tagName);
            String currentVersion = readInstalledVersionName(ctx);
            String releaseNotes = json.optString("body", "");
            String releaseUrl = json.optString("html_url", "");
            String publishedAt = json.optString("published_at", "");

            JSONArray assets = json.optJSONArray("assets");
            JSONObject chosen = null;
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.optJSONObject(i);
                    if (a == null) continue;
                    String name = a.optString("name", "");
                    if ("Brogaard-Kalender-release.apk".equalsIgnoreCase(name)) {
                        chosen = a;
                        break;
                    }
                    String lower = name.toLowerCase();
                    if (chosen == null && lower.endsWith(".apk")
                        && !lower.contains("debug") && !lower.contains("unsigned")) {
                        chosen = a;
                    }
                }
            }

            String apkName = chosen != null ? chosen.optString("name", "") : "";
            String apkDownloadUrl = chosen != null ? chosen.optString("browser_download_url", "") : "";
            String apkApiUrl = chosen != null ? chosen.optString("url", "") : "";
            long apkSize = chosen != null ? chosen.optLong("size", 0L) : 0L;

            boolean updateAvailable = !tagName.isEmpty()
                && !apkDownloadUrl.isEmpty()
                && compareSemver(latestVersion, currentVersion) > 0;

            return new ReleaseCheckData(
                currentVersion,
                latestVersion,
                tagName,
                updateAvailable,
                releaseNotes,
                releaseUrl,
                publishedAt,
                apkName,
                apkDownloadUrl,
                apkApiUrl,
                apkSize
            );
        }
    }

    public static void scheduleDailyCheck(Context context) {
        Context app = context.getApplicationContext();
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(
            UpdateCheckWorker.class,
            24,
            TimeUnit.HOURS
        )
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(
            PERIODIC_UPDATE_WORK,
            ExistingPeriodicWorkPolicy.KEEP,
            req
        );
    }

    public static void checkInBackgroundIfDue(Context context) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        long now = System.currentTimeMillis();
        long lastCheck = p.getLong(KEY_LAST_CHECK_MS, 0L);
        if (lastCheck > 0L && now - lastCheck < CHECK_INTERVAL_MS) {
            return;
        }

        String token = p.getString(KEY_GITHUB_TOKEN, "");
        String lang = p.getString(KEY_LANG, "da");

        try {
            ReleaseCheckData data = fetchLatestRelease(app, DEFAULT_REPO, token != null ? token.trim() : "");
            p.edit().putLong(KEY_LAST_CHECK_MS, now).apply();

            if (!data.updateAvailable) {
                return;
            }
            String lastNotified = p.getString(KEY_LAST_NOTIFIED_VERSION, "");
            if (data.latestVersion.equals(lastNotified)) {
                return;
            }

            if (showUpdateNotification(app, data.latestVersion, lang)) {
                p.edit().putString(KEY_LAST_NOTIFIED_VERSION, data.latestVersion).apply();
            }
        } catch (Exception ignored) {
            // Back off for 1 hour on network errors rather than waiting 24 hours
            p.edit().putLong(KEY_LAST_CHECK_MS, now - (CHECK_INTERVAL_MS - RETRY_ON_ERROR_MS)).apply();
        }
    }

    private static boolean hasNotificationPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private static void ensureUpdateChannel(Context ctx, String lang) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        String name = "en".equals(lang) ? "App updates" : "App-opdateringer";
        NotificationChannel ch = new NotificationChannel(
            UPDATE_CHANNEL_ID,
            name,
            NotificationManager.IMPORTANCE_DEFAULT
        );
        nm.createNotificationChannel(ch);
    }

    private static boolean showUpdateNotification(Context ctx, String latestVersion, String lang) {
        if (!hasNotificationPermission(ctx)) return false;
        ensureUpdateChannel(ctx, lang);

        Intent open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra(BrogaardWidgetsPlugin.EXTRA_ACTION, "open-update");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(ctx, UPDATE_NOTIF_ID, open, flags);

        String title = ctx.getString(R.string.app_name) + " v" + latestVersion;
        String body = "en".equals(lang)
            ? "New version ready – tap to update"
            : "Ny version klar – tryk for at opdatere";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, UPDATE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_brogaard_stat)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pi);

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;
        nm.notify(UPDATE_NOTIF_ID, builder.build());
        return true;
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        res.put("versionName", readInstalledVersionName(ctx));
        res.put("versionCode", readInstalledVersionCode(ctx));
        call.resolve(res);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        String tokenRaw = call.getString("token", "");
        String token = tokenRaw != null ? tokenRaw.trim() : "";
        String lang = call.getString("lang", "da");

        prefs(getContext()).edit()
            .putString(KEY_GITHUB_TOKEN, token)
            .putString(KEY_LANG, lang != null ? lang : "da")
            .apply();
        scheduleDailyCheck(getContext());
        call.resolve();
    }

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        final String repoRaw = call.getString("repo", DEFAULT_REPO);
        final String repo = (repoRaw == null || repoRaw.trim().isEmpty()) ? DEFAULT_REPO : repoRaw.trim();
        final String tokenRaw = call.getString("token", "");
        final String token = tokenRaw != null ? tokenRaw.trim() : "";

        EXECUTOR.execute(() -> {
            try {
                ReleaseCheckData data = fetchLatestRelease(getContext(), repo, token);
                prefs(getContext()).edit()
                    .putLong(KEY_LAST_CHECK_MS, System.currentTimeMillis())
                    .apply();

                JSObject res = new JSObject();
                res.put("currentVersion", data.currentVersion);
                res.put("latestVersion", data.latestVersion);
                res.put("tagName", data.tagName);
                res.put("updateAvailable", data.updateAvailable);
                res.put("releaseNotes", data.releaseNotes);
                res.put("releaseUrl", data.releaseUrl);
                res.put("publishedAt", data.publishedAt);
                res.put("apkName", data.apkName);
                res.put("apkDownloadUrl", data.apkDownloadUrl);
                res.put("apkApiUrl", data.apkApiUrl);
                res.put("apkSize", data.apkSize);
                call.resolve(res);
            } catch (ReleaseHttpException e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject("Kunne ikke tjekke for opdateringer: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        final String downloadUrl = call.getString("apkDownloadUrl", "");
        final String apiUrl = call.getString("apkApiUrl", "");
        final String tokenRaw = call.getString("token", "");
        final String token = tokenRaw != null ? tokenRaw.trim() : "";

        if ((downloadUrl == null || downloadUrl.isEmpty()) && (apiUrl == null || apiUrl.isEmpty())) {
            call.reject("Mangler download-URL til APK.");
            return;
        }

        final Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent permIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + ctx.getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(permIntent);

            JSObject res = new JSObject();
            res.put("started", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        EXECUTOR.execute(() -> {
            try {
                File updateDir = new File(ctx.getCacheDir(), "updates");
                if (!updateDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    updateDir.mkdirs();
                }
                File outFile = new File(updateDir, "Brogaard-Kalender-update.apk");
                if (outFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                }

                Request.Builder rb = new Request.Builder()
                    .header("User-Agent", "Brogaard-Kalender-Android")
                    .get();

                if (!token.isEmpty() && apiUrl != null && !apiUrl.isEmpty()) {
                    rb.url(apiUrl)
                        .header("Accept", "application/octet-stream")
                        .header("Authorization", "Bearer " + token);
                } else {
                    rb.url(downloadUrl);
                }

                try (Response response = CLIENT.newCall(rb.build()).execute()) {
                    if (!response.isSuccessful()) {
                        call.reject("Kunne ikke hente APK fra GitHub (HTTP " + response.code() + ").");
                        return;
                    }
                    ResponseBody body = response.body();
                    if (body == null) {
                        call.reject("Tomt svar ved download af APK.");
                        return;
                    }

                    long totalBytes = body.contentLength();
                    long downloaded = 0L;
                    long lastEmitMs = 0L;

                    try (InputStream in = new BufferedInputStream(body.byteStream());
                         FileOutputStream out = new FileOutputStream(outFile)) {
                        byte[] buf = new byte[16 * 1024];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            out.write(buf, 0, read);
                            downloaded += read;
                            long now = System.currentTimeMillis();
                            if (now - lastEmitMs >= 120) {
                                lastEmitMs = now;
                                emitProgress(downloaded, totalBytes);
                            }
                        }
                        out.flush();
                    }
                    emitProgress(downloaded, totalBytes > 0 ? totalBytes : downloaded);
                }

                // Verify APK is a valid ZIP archive (PK\x03\x04) and > 100 KB so corrupt/HTML pages are rejected
                if (outFile.length() < 100 * 1024 || !hasZipMagic(outFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                    call.reject("Den hentede fil er ikke en gyldig Android APK.");
                    return;
                }

                Uri apkUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".updateprovider",
                    outFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject res = new JSObject();
                res.put("started", true);
                res.put("needsPermission", false);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Opdateringsdownload fejlede: " + e.getMessage(), e);
            }
        });
    }

    private void emitProgress(long downloadedBytes, long totalBytes) {
        int percent = totalBytes > 0
            ? (int) Math.min(100, Math.round((downloadedBytes * 100.0) / totalBytes))
            : 0;
        JSObject obj = new JSObject();
        obj.put("percent", percent);
        obj.put("downloadedBytes", downloadedBytes);
        obj.put("totalBytes", totalBytes);
        notifyListeners("updateProgress", obj);
    }

    private static boolean hasZipMagic(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] header = new byte[4];
            if (fis.read(header) != 4) return false;
            return header[0] == 0x50 && header[1] == 0x4B && header[2] == 0x03 && header[3] == 0x04;
        } catch (Exception e) {
            return false;
        }
    }
}
