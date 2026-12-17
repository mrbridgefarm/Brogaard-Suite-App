package dk.mrbridgefarm.brogaardkalender;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.Credentials;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "BrogaardDav")
public class BrogaardDavPlugin extends Plugin {
    private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool();
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();

    public static final class HttpResult {
        public final int status;
        public final String url;
        public final Map<String, String> headers;
        public final String body;

        HttpResult(int status, String url, Map<String, String> headers, String body) {
            this.status = status;
            this.url = url;
            this.headers = headers;
            this.body = body;
        }
    }

    @PluginMethod
    public void request(PluginCall call) {
        final String method = call.getString("method", "GET").toUpperCase();
        final String url = call.getString("url", "");
        final String username = call.getString("username", "");
        final String password = call.getString("password", "");
        final String bodyText = call.getString("body", null);
        final JSObject headersObj = call.getObject("headers", new JSObject());

        if (url == null || url.isEmpty()) {
            call.reject("Missing URL");
            return;
        }

        final Map<String, String> headerMap = new HashMap<>();
        if (headersObj != null) {
            Iterator<String> keys = headersObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headersObj.getString(k);
                if (v != null) headerMap.put(k, v);
            }
        }

        EXECUTOR.execute(() -> {
            try {
                HttpResult res = executeRaw(method, url, username, password, bodyText, headerMap);
                JSObject resHeaders = new JSObject();
                for (Map.Entry<String, String> entry : res.headers.entrySet()) {
                    resHeaders.put(entry.getKey(), entry.getValue());
                }
                JSObject out = new JSObject();
                out.put("status", res.status);
                out.put("url", res.url);
                out.put("headers", resHeaders);
                out.put("body", res.body);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "CalDAV network error", e);
            }
        });
    }

    public static HttpResult executeRaw(
        String method,
        String url,
        String username,
        String password,
        String bodyText,
        Map<String, String> headersMap
    ) throws IOException {
        boolean hasCreds = (username != null && !username.isEmpty()) || (password != null && !password.isEmpty());
        String authHeader = hasCreds ? Credentials.basic(username, password, StandardCharsets.UTF_8) : null;

        Request req = buildRequest(method, url, authHeader, bodyText, headersMap);
        try (Response resp = CLIENT.newCall(req).execute()) {
            if (resp.code() == 401 && hasCreds) {
                String wwwAuth = resp.header("WWW-Authenticate");
                if (wwwAuth != null && wwwAuth.regionMatches(true, 0, "Digest ", 0, 7)) {
                    String digestAuth = buildDigestHeader(method, resp.request().url().encodedPath(), username, password, wwwAuth);
                    if (digestAuth != null) {
                        Request digestReq = buildRequest(method, url, digestAuth, bodyText, headersMap);
                        try (Response digestResp = CLIENT.newCall(digestReq).execute()) {
                            return toHttpResult(digestResp);
                        }
                    }
                }
            }
            return toHttpResult(resp);
        }
    }

    private static Request buildRequest(
        String method,
        String url,
        String authorization,
        String bodyText,
        Map<String, String> headersMap
    ) {
        Request.Builder builder = new Request.Builder().url(url);
        builder.header("User-Agent", "BrogaardKalender/0.1.3");
        builder.header("Accept-Charset", "utf-8, iso-8859-1;q=0.5");
        if (authorization != null) {
            builder.header("Authorization", authorization);
        }

        String contentType = "application/xml; charset=utf-8";
        if (headersMap != null) {
            for (Map.Entry<String, String> entry : headersMap.entrySet()) {
                String k = entry.getKey();
                String v = entry.getValue();
                if (v != null) {
                    builder.header(k, v);
                    if (k.equalsIgnoreCase("Content-Type")) {
                        contentType = v;
                    }
                }
            }
        }

        RequestBody body = null;
        if (bodyText != null) {
            body = RequestBody.create(bodyText, MediaType.parse(contentType));
        } else if (method.equals("PUT") || method.equals("PROPFIND") || method.equals("REPORT")) {
            body = RequestBody.create(new byte[0], null);
        }

        builder.method(method, body);
        return builder.build();
    }

    private static HttpResult toHttpResult(Response resp) throws IOException {
        Map<String, String> resHeaders = new HashMap<>();
        for (String name : resp.headers().names()) {
            String val = resp.header(name);
            if (val != null) {
                resHeaders.put(name.toLowerCase(), val);
            }
        }
        ResponseBody rb = resp.body();
        String body = rb != null ? decodeSmart(rb.bytes()) : "";
        return new HttpResult(resp.code(), resp.request().url().toString(), resHeaders, body);
    }

    private static String decodeSmart(byte[] raw) {
        if (raw == null || raw.length == 0) return "";
        try {
            return StandardCharsets.UTF_8
                .newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(raw))
                .toString();
        } catch (CharacterCodingException e) {
            return new String(raw, Charset.forName("windows-1252"));
        }
    }

    private static String buildDigestHeader(
        String method,
        String uri,
        String username,
        String password,
        String challenge
    ) {
        Map<String, String> params = new HashMap<>();
        Matcher m = Pattern.compile("(\\w+)=(?:\"([^\"]*)\"|([^,\\s]+))").matcher(challenge);
        while (m.find()) {
            String val = m.group(2) != null ? m.group(2) : m.group(3);
            params.put(m.group(1).toLowerCase(), val);
        }
        String realm = params.get("realm");
        String nonce = params.get("nonce");
        if (realm == null || nonce == null) return null;

        String algo = params.getOrDefault("algorithm", "MD5");
        String javaAlgo = algo.toUpperCase().startsWith("SHA-256") ? "SHA-256" : "MD5";
        String qop = params.get("qop");
        String cnonce = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String nc = "00000001";

        String ha1 = hashHex(javaAlgo, username + ":" + realm + ":" + password);
        String ha2 = hashHex(javaAlgo, method + ":" + uri);
        if (ha1 == null || ha2 == null) return null;

        String responseDigest;
        boolean useAuthQop = qop != null && (qop.contains("auth"));
        if (useAuthQop) {
            responseDigest = hashHex(javaAlgo, ha1 + ":" + nonce + ":" + nc + ":" + cnonce + ":auth:" + ha2);
        } else {
            responseDigest = hashHex(javaAlgo, ha1 + ":" + nonce + ":" + ha2);
        }
        if (responseDigest == null) return null;

        StringBuilder sb = new StringBuilder();
        sb.append("Digest username=\"").append(username)
          .append("\", realm=\"").append(realm)
          .append("\", nonce=\"").append(nonce)
          .append("\", uri=\"").append(uri)
          .append("\", algorithm=").append(algo)
          .append(", response=\"").append(responseDigest).append("\"");
        if (useAuthQop) {
            sb.append(", qop=auth, nc=").append(nc).append(", cnonce=\"").append(cnonce).append("\"");
        }
        if (params.containsKey("opaque")) {
            sb.append(", opaque=\"").append(params.get("opaque")).append("\"");
        }
        return sb.toString();
    }

    private static String hashHex(String algo, String input) {
        try {
            MessageDigest md = MessageDigest.getInstance(algo);
            byte[] bytes = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                hex.append(Character.forDigit((b >> 4) & 0xF, 16));
                hex.append(Character.forDigit(b & 0xF, 16));
            }
            return hex.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
