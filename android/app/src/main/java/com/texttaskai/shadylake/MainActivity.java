package com.texttaskai.shadylake;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private static final String DASHBOARD_URL = "https://shady-lake-demo-production.up.railway.app/";
    private static final String DASHBOARD_HOST = "shady-lake-demo-production.up.railway.app";
    private static final int MIC_PERMISSION_CODE = 412;
    private WebView dashboard;
    private PermissionRequest pendingMicRequest;

    private static boolean isDashboard(Uri uri) {
        return uri != null
            && "https".equalsIgnoreCase(uri.getScheme())
            && DASHBOARD_HOST.equalsIgnoreCase(uri.getHost());
    }

    private static boolean isAtlasLink(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost();
        return host != null && ("chatgpt.com".equalsIgnoreCase(host)
            || host.toLowerCase(java.util.Locale.ROOT).endsWith(".chatgpt.com"));
    }

    private void openAtlas(Uri uri) {
        if (!isAtlasLink(uri)) return;
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        if (intent.resolveActivity(getPackageManager()) != null) startActivity(intent);
    }

    private void enterWallMode() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        enterWallMode();

        dashboard = new WebView(this);
        dashboard.setBackgroundColor(Color.rgb(23, 28, 25));
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = dashboard.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        dashboard.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isDashboard(uri)) return false;
                if (request.isForMainFrame()) openAtlas(uri);
                return true;
            }
        });
        dashboard.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleMicRequest(request));
            }

            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (pendingMicRequest == request) pendingMicRequest = null;
                });
            }

            @Override public boolean onCreateWindow(
                    WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                if (!isUserGesture) return false;
                WebView popup = new WebView(MainActivity.this);
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(
                            WebView child, WebResourceRequest request) {
                        if (request.isForMainFrame()) openAtlas(request.getUrl());
                        child.post(child::destroy);
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popup);
                resultMsg.sendToTarget();
                return true;
            }
        });
        setContentView(dashboard);
        dashboard.loadUrl(DASHBOARD_URL);
    }

    private void handleMicRequest(PermissionRequest request) {
        if (!isDashboard(request.getOrigin())) {
            request.deny();
            return;
        }
        String[] resources = request.getResources();
        if (resources.length != 1
            || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else {
            if (pendingMicRequest != null) pendingMicRequest.deny();
            pendingMicRequest = request;
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC_PERMISSION_CODE);
        }
    }

    @Override public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != MIC_PERMISSION_CODE || pendingMicRequest == null) return;
        PermissionRequest request = pendingMicRequest;
        pendingMicRequest = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else request.deny();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterWallMode();
    }

    @Override public void onBackPressed() {
        if (dashboard != null && dashboard.canGoBack()) dashboard.goBack();
        else super.onBackPressed();
    }

    @Override public void onDestroy() {
        if (pendingMicRequest != null) pendingMicRequest.deny();
        pendingMicRequest = null;
        if (dashboard != null) dashboard.destroy();
        super.onDestroy();
    }
}
