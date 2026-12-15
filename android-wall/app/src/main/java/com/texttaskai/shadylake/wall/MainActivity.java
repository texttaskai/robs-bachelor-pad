package com.texttaskai.shadylake.wall;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Shady Lake GE Stereo Android wall client.
 * Connects to the homeowner's private Chromebook Linux bridge; never to
 * the public Railway demo. Does not store VeSync credentials or the wall passphrase.
 * The only retained value is the private LAN server address.
 */
public final class MainActivity extends Activity {
    private static final String PREFS = "shadylake_wall";
    private static final String ADDRESS = "private_bridge";
    private static final int MIC_REQUEST = 181;
    private static final int WOOD = Color.rgb(40, 51, 39);
    private static final int CREAM = Color.rgb(236, 222, 192);
    private static final Pattern IPV4 =
        Pattern.compile("^[0-9]{1,3}(\\.[0-9]{1,3}){3}$");

    private FrameLayout root;
    private WebView dashboard;
    private String baseUrl;
    private PermissionRequest pendingMicrophone;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.rgb(19, 24, 20));
        getWindow().setNavigationBarColor(Color.rgb(19, 24, 20));
        baseUrl = getPreferences(MODE_PRIVATE).getString(ADDRESS, "");
        // Always show the approved GE stereo dashboard, even before network setup.
        // Configuration is a secondary action, never the first thing the owner sees.
        if (baseUrl.isEmpty()) showOffline();
        else openDashboard(baseUrl);
    }

    private int dp(float amount) {
        return Math.round(amount * getResources().getDisplayMetrics().density);
    }
    private TextView text(String content, int size, int color) {
        TextView t = new TextView(this);
        t.setText(content);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setPadding(dp(4), dp(7), dp(4), dp(7));
        return t;
    }

    private String canonicalAddress(String raw) {
        try {
            String value = raw.trim();
            if (!value.contains("://")) value = "http://" + value;
            URI uri = URI.create(value);
            if (!"http".equalsIgnoreCase(uri.getScheme()) ||
                uri.getRawUserInfo() != null || uri.getRawQuery() != null ||
                uri.getRawFragment() != null ||
                (uri.getPath() != null && !uri.getPath().equals("") &&
                 !uri.getPath().equals("/"))) return null;
            String host = uri.getHost();
            if (host == null || uri.getPort() != 8787) return null;
            host = host.toLowerCase(Locale.US);
            if (!privateHost(host)) return null;
            return "http://" + host + ":8787";
        } catch (Exception ex) {
            return null;
        }
    }

    private boolean privateHost(String host) {
        if (host.equals("localhost") || host.endsWith(".local")) return true;
        if (!IPV4.matcher(host).matches()) return false;
        String[] parts = host.split("\\.");
        int[] v = new int[4];
        for (int i = 0; i < 4; i++) {
            v[i] = Integer.parseInt(parts[i]);
            if (v[i] < 0 || v[i] > 255) return false;
        }
        return v[0] == 10 || v[0] == 127 ||
            (v[0] == 192 && v[1] == 168) ||
            (v[0] == 172 && v[1] >= 16 && v[1] <= 31) ||
            (v[0] == 100 && v[1] >= 64 && v[1] <= 127);
    }

    private void showSetup(String problem) {
        if (dashboard != null) {
            dashboard.stopLoading();
            if (dashboard.getParent() instanceof ViewGroup) {
                ((ViewGroup) dashboard.getParent()).removeView(dashboard);
            }
            dashboard.destroy();
            dashboard = null;
        }
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(24), dp(12), dp(24), dp(14));
        panel.setBackgroundColor(WOOD);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(panel);

        TextView brand = text("SHADY LAKE  /  GE STEREO EDITION", 26, CREAM);
        panel.addView(brand);
        panel.addView(text("LENOVO WALL 0.9.2 FIX  •  PRIVATE LIVE CONTROL", 15,
            Color.rgb(176, 191, 151)));
        if (!problem.isEmpty()) panel.addView(text(problem, 15,
            Color.rgb(255, 191, 135)));
        panel.addView(text(
            "Start Shady Lake Linux on your Chromebook. On the Lenovo, enter " +
            "the Chromebook Wi-Fi IP address followed by :8787. Both devices " +
            "must be on the same trusted private Wi-Fi network.", 15, CREAM));

        EditText address = new EditText(this);
        address.setSingleLine(true);
        address.setTextColor(CREAM);
        address.setHintTextColor(Color.rgb(173, 178, 160));
        address.setHint("http://192.168.1.20:8787");
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT |
            android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setText(baseUrl == null ? "" : baseUrl);
        panel.addView(address);

        Button connect = new Button(this);
        connect.setText("CONNECT TO SHADY LAKE");
        panel.addView(connect);
        connect.setOnClickListener(v -> {
            String next = canonicalAddress(address.getText().toString());
            if (next == null) {
                address.setError("Use a private IP or .local host on port 8787.");
                return;
            }
            baseUrl = next;
            getPreferences(MODE_PRIVATE).edit().putString(ADDRESS, next).apply();
            openDashboard(next);
        });

        panel.addView(text("Your VeSync account remains on the Chromebook. " +
            "Only your private server address is saved on this tablet. " +
            "The wall passphrase is entered in the GE panel and is not stored " +
            "by the Android app.", 13, CREAM));
        panel.addView(text("SECURITY: This trusted-LAN beta uses unencrypted " +
            "local HTTP. Do not use it on guest/public Wi-Fi or port-forward " +
            "TCP 8787 to the Internet.", 13, Color.rgb(255, 191, 135)));

        setContentView(scroll);
    }

    private boolean sameDashboard(Uri uri) {
        try {
            URI expected = URI.create(baseUrl);
            return uri != null &&
                expected.getScheme().equalsIgnoreCase(uri.getScheme()) &&
                expected.getHost().equalsIgnoreCase(uri.getHost()) &&
                expected.getPort() == uri.getPort();
        } catch (Exception ex) { return false; }
    }

    private void openExternal(Uri uri) {
        if (uri != null && "https".equalsIgnoreCase(uri.getScheme()) &&
            ("chatgpt.com".equalsIgnoreCase(uri.getHost()) ||
             "www.chatgpt.com".equalsIgnoreCase(uri.getHost()))) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
            catch (Exception ignored) {}
        }
    }

    private void showOffline() {
        openDashboard(null);
    }

    private String bundledDashboard() throws Exception {
        try (InputStream in = getAssets().open("shady-lake-offline.html");
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            return out.toString("UTF-8");
        }
    }

    private void openDashboard(String address) {
        if (address != null) baseUrl = address;
        // Release the old WebView when reconnecting/falling back.
        if (dashboard != null) {
            dashboard.stopLoading();
            if (dashboard.getParent() instanceof ViewGroup) {
                ((ViewGroup) dashboard.getParent()).removeView(dashboard);
            }
            dashboard.destroy();
            dashboard = null;
        }
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(20, 28, 22));
        dashboard = new WebView(this);
        dashboard.setBackgroundColor(Color.rgb(20, 28, 22));
        dashboard.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = dashboard.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        dashboard.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view,
                    WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (sameDashboard(uri)) return false;
                if (request.hasGesture()) openExternal(uri);
                return true;
            }
            @Override public void onReceivedError(WebView view,
                    WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    // Never replace the owner's dashboard with a setup form
                    // because Linux is offline or port forwarding isn't ready.
                    runOnUiThread(() -> showOffline());
                }
            }
        });
        dashboard.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!sameDashboard(request.getOrigin())) {
                        request.deny();
                        return;
                    }
                    boolean audio = false, other = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audio = true;
                        else other = true;
                    }
                    if (!audio || other) { request.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingMicrophone = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_REQUEST);
                    }
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == pendingMicrophone) pendingMicrophone = null;
            }
        });
        root.addView(dashboard, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        Button server = new Button(this);
        server.setText(address == null ? "CONNECT" : "SERVER");
        server.setTextSize(9);
        server.setAllCaps(true);
        server.setAlpha(.80f);
        FrameLayout.LayoutParams buttonParams = new FrameLayout.LayoutParams(
            dp(74), dp(42), Gravity.RIGHT | Gravity.TOP);
        root.addView(server, buttonParams);
        server.setOnClickListener(v -> showSetup(""));
        if (address == null) {
            TextView offline = text("OFFLINE PREVIEW • NO HARDWARE CONTROL", 12,
                Color.rgb(255, 224, 173));
            offline.setGravity(Gravity.CENTER);
            offline.setBackgroundColor(Color.rgb(41, 52, 42));
            FrameLayout.LayoutParams banner = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
            root.addView(offline, banner);
        }
        setContentView(root);
        if (address == null) {
            try {
                dashboard.loadDataWithBaseURL("https://offline.shady-lake.invalid/",
                    bundledDashboard(), "text/html", "UTF-8", null);
            } catch (Exception ignored) {
                // Unavailable asset is a packaging error, not a device failure.
                TextView error = text("Shady Lake UI asset missing", 20, CREAM);
                root.addView(error);
            }
        } else {
            dashboard.loadUrl(address + "/");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions,
            int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == MIC_REQUEST && pendingMicrophone != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                pendingMicrophone.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else pendingMicrophone.deny();
            pendingMicrophone = null;
        }
    }

    @Override public void onBackPressed() {
        if (dashboard != null) showSetup("");
        else super.onBackPressed();
    }

    @Override public void onDestroy() {
        if (dashboard != null) { dashboard.destroy(); dashboard = null; }
        super.onDestroy();
    }
}
