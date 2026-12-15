package com.texttaskai.shadylake.direct;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/**
 * No local server, Python, Linux or third-party SDK. Direct, HTTPS-only VeSync
 * Cloud API port of the documented pyvesync 3.6.0 Core200S BypassV2 contract.
 *
 * All credentials and tokens are kept in process memory only. Never log payloads,
 * account/device identifiers or passwords. Network work must run off UI thread.
 */
final class VeSyncClient {
    static final String API_US = "https://smartapi.vesync.com";
    private static final String APP_VERSION = "5.6.60";
    private static final String APP_ID = "eldodkfj";
    private final String base;
    private final String terminalId = "2" + UUID.randomUUID().toString().replace("-", "");
    private final String tz = TimeZone.getDefault().getID();
    private String token;
    private String accountId;
    private String country = "US";
    private Device device;

    static final class Device {
        final String id, name, configModule, kind;
        Device(String id, String name, String configModule, String kind) {
            this.id = id;
            this.name = name;
            this.configModule = configModule;
            this.kind = kind;
        }
        @Override public String toString() { return name; }
    }

    static final class Status {
        final boolean power;
        final String mode, fan;
        final Integer filterPercent;
        Status(boolean power, String mode, String fan, Integer filterPercent) {
            this.power = power;
            this.mode = mode;
            this.fan = fan;
            this.filterPercent = filterPercent;
        }
    }

    // Test injection only. Real app always calls the pinned official HTTPS origin.
    VeSyncClient() { this(API_US); }
    VeSyncClient(String base) { this.base = base; }

    private static String nonempty(String s, String name) throws IOException {
        if (s == null || s.trim().isEmpty()) throw new IOException("Missing " + name);
        return s;
    }

    private static JSONObject j(String key, Object value) throws JSONException {
        return new JSONObject().put(key, value);
    }

    private String trace() {
        return "APP" + terminalId.substring(terminalId.length() - 5)
            + (System.currentTimeMillis() / 1000) + "-" + UUID.randomUUID().toString().substring(0, 6);
    }

    private JSONObject basic() throws JSONException {
        return new JSONObject()
            .put("acceptLanguage", "en")
            .put("clientInfo", "pyvesync")
            .put("clientType", "vesyncApp")
            .put("clientVersion", "VeSync " + APP_VERSION)
            .put("debugMode", false)
            .put("osInfo", "Android")
            .put("terminalId", terminalId)
            .put("timeZone", tz)
            .put("token", "")
            .put("accountID", "")
            .put("userCountryCode", country)
            .put("traceId", trace());
    }

    private static String hashPassword(String plain) throws IOException {
        try {
            byte[] hash = MessageDigest.getInstance("MD5").digest(
                plain.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) hex.append(String.format(Locale.US, "%02x", b & 0xff));
            return hex.toString();
        } catch (Exception ex) { throw new IOException("Unable to prepare login", ex); }
    }

    private JSONObject post(String path, JSONObject body, boolean bypass) throws IOException {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base + path).openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(14000);
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("Accept", "application/json");
            if (bypass) connection.setRequestProperty("User-Agent", "okhttp/3.12.1");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            int code = connection.getResponseCode();
            if (code != 200) throw new IOException(
                code == 429 ? "VeSync rate limit. Try again later." :
                "VeSync cloud HTTP " + code);
            try (InputStream in = connection.getInputStream();
                 ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int n;
                while ((n = in.read(buffer)) >= 0) {
                    data.write(buffer, 0, n);
                    if (data.size() > 1024 * 1024) throw new IOException("Cloud response too large");
                }
                JSONObject result = new JSONObject(data.toString("UTF-8"));
                if (!result.has("code") || result.isNull("code") ||
                    result.optInt("code", Integer.MIN_VALUE) != 0)
                    throw new IOException("VeSync rejected request (code " +
                        result.optInt("code", -1) + "). Check login/connection.");
                return result;
            }
        } catch (JSONException ex) {
            throw new IOException("Unexpected VeSync cloud response", ex);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    void login(String email, String password) throws IOException {
        nonempty(email, "email");
        nonempty(password, "password");
        token = null;
        accountId = null;
        device = null;
        try {
            JSONObject step1 = basic()
                .put("email", email.trim())
                .put("method", "authByPWDOrOTM")
                .put("password", hashPassword(password))
                .put("authProtocolType", "generic")
                .put("appID", APP_ID).put("sourceAppID", APP_ID);
            JSONObject response1 = post("/globalPlatform/api/accountAuth/v1/authByPWDOrOTM",
                step1, false);
            JSONObject result1 = response1.optJSONObject("result");
            if (result1 == null) throw new IOException("Missing authorization response");
            String code = nonempty(result1.optString("authorizeCode"), "authorization code");
            JSONObject step2 = basic().put("method", "loginByAuthorizeCode4Vesync")
                .put("authorizeCode", code).put("emailSubscriptions", false);
            JSONObject response2 = post(
                "/user/api/accountManage/v1/loginByAuthorizeCode4Vesync", step2, false);
            JSONObject result2 = response2.optJSONObject("result");
            if (result2 == null) throw new IOException("Missing login result");
            token = nonempty(result2.optString("token"), "session token");
            accountId = nonempty(result2.optString("accountID"), "account ID");
            country = result2.optString("countryCode", "US");
        } catch (JSONException ex) {
            throw new IOException("VeSync login response was malformed", ex);
        }
    }

    List<Device> devices() throws IOException {
        nonempty(token, "VeSync session");
        try {
            JSONObject body = new JSONObject()
                .put("token", token).put("accountID", accountId)
                .put("timeZone", tz).put("method", "devices")
                .put("pageNo", 1).put("pageSize", 100)
                .put("appVersion", APP_VERSION)
                .put("phoneBrand", "pyvesync").put("phoneOS", "Android")
                .put("acceptLanguage", "en").put("traceId", trace());
            JSONObject response = post("/cloud/v1/deviceManaged/devices", body, true);
            JSONObject result = response.optJSONObject("result");
            JSONArray list = result == null ? null : result.optJSONArray("list");
            if (list == null) throw new IOException("VeSync returned no readable device list");
            List<Device> matches = new ArrayList<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                String type = item.optString("deviceType", "");
                String kind = item.optString("type", "");
                if (!type.toLowerCase(Locale.US).contains("core200s") &&
                    !kind.toLowerCase(Locale.US).contains("core200s")) continue;
                String cid = item.optString("cid", "");
                if (cid.isEmpty()) cid = item.optString("uuid", "");
                if (cid.isEmpty()) continue;
                String module = item.optString("configModule", "");
                if (module.isEmpty()) continue;
                matches.add(new Device(cid, item.optString("deviceName", "Core 200S"),
                    module, type));
            }
            if (matches.isEmpty()) throw new IOException("No Core 200S found in this VeSync account");
            device = matches.get(0);
            return matches;
        } catch (JSONException ex) {
            throw new IOException("VeSync device list malformed", ex);
        }
    }

    void select(Device selected) { device = selected; }

    void logout() {
        token = null;
        accountId = null;
        device = null;
    }

    private JSONObject bypass(String method, JSONObject data) throws IOException {
        nonempty(token, "VeSync session");
        if (device == null) throw new IOException("No Core 200S selected");
        try {
            JSONObject envelope = new JSONObject()
                .put("acceptLanguage", "en")
                .put("accountID", accountId)
                .put("appVersion", APP_VERSION)
                .put("cid", device.id)
                .put("configModel", device.configModule)
                .put("configModule", device.configModule)
                .put("debugMode", false)
                .put("deviceId", device.id)
                .put("method", "bypassV2")
                .put("payload", new JSONObject()
                    .put("data", data).put("method", method).put("source", "APP"))
                .put("phoneBrand", "pyvesync")
                .put("phoneOS", "Android")
                .put("timeZone", tz)
                .put("token", token)
                .put("traceId", trace())
                .put("userCountryCode", country);
            JSONObject result = post("/cloud/v2/deviceManaged/bypassV2", envelope, true);
            JSONObject outer = result.optJSONObject("result");
            if (outer == null || outer.optInt("code", Integer.MIN_VALUE) != 0)
                throw new IOException("Purifier did not confirm the cloud request");
            return outer;
        } catch (JSONException ex) {
            throw new IOException("Purifier cloud request was malformed", ex);
        }
    }

    Status read() throws IOException {
        JSONObject envelope = bypass("getPurifierStatus", new JSONObject());
        JSONObject details = envelope.optJSONObject("result");
        if (details == null || !(details.opt("enabled") instanceof Boolean))
            throw new IOException("Cloud power state unavailable");
        boolean power = details.optBoolean("enabled");
        String mode = details.optString("mode", "");
        int level = details.optInt("level", -1);
        String fan = null;
        if (power && "sleep".equals(mode)) fan = "Sleep";
        else if (power && "manual".equals(mode)) {
            if (level == 1) fan = "Low";
            if (level == 2) fan = "Medium";
            if (level == 3) fan = "High";
        }
        if (!power) { fan = null; mode = null; }
        if (power && fan == null) mode = null;
        Integer filter = details.opt("filter_life") instanceof Number
            ? ((Number) details.opt("filter_life")).intValue() : null;
        if (filter != null && (filter < 0 || filter > 100)) filter = null;
        return new Status(power, mode, fan, filter);
    }

    /**
     * Validate against a NEW cloud state immediately before a single write.
     * No automatic command retry. A post-command read determines whether the
     * UI can claim the target, not merely whether the write returned HTTP 200.
     */
    boolean writeOnce(String kind, boolean expectedPower, Integer speed) throws IOException {
        Status before = read();
        if (before.power != expectedPower)
            throw new IOException("Power changed since you tapped; no command sent");
        if (!"power".equals(kind) && !before.power)
            throw new IOException("Turn the purifier ON before changing its mode");
        if ("power".equals(kind)) {
            try {
                bypass("setSwitch", new JSONObject()
                    .put("enabled", !expectedPower).put("id", 0));
            } catch (JSONException ex) { throw new IOException("Invalid power command", ex); }
        } else if ("speed".equals(kind) && speed != null && speed >= 1 && speed <= 3) {
            try {
                bypass("setLevel", new JSONObject()
                    .put("id", 0).put("level", speed).put("type", "wind"));
            } catch (JSONException ex) { throw new IOException("Invalid speed command", ex); }
        } else if ("sleep".equals(kind)) {
            try {
                bypass("setPurifierMode", j("mode", "sleep"));
            } catch (JSONException ex) { throw new IOException("Invalid Sleep command", ex); }
        } else throw new IOException("Unsupported device command");
        return true;
    }
}
