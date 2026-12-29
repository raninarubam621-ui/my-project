package com.achapot.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

public final class MainActivity extends Activity {
    private static final String APP_URL = BuildConfig.APP_URL;
    private static final Uri APP_URI = Uri.parse(APP_URL);
    private static final int LOCATION_PERMISSION_REQUEST = 4170;

    private WebView webView;
    private SwipeRefreshLayout refreshLayout;
    private GeolocationPermissions.Callback pendingLocationCallback;
    private String pendingLocationOrigin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(255, 250, 244));
        getWindow().setNavigationBarColor(Color.rgb(255, 250, 244));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(255, 250, 244));
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        refreshLayout = new SwipeRefreshLayout(this);
        refreshLayout.setColorSchemeColors(Color.rgb(244, 107, 63));
        refreshLayout.setOnRefreshListener(() -> webView.reload());

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback) {
                requestLocationPermission(origin, callback);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(Uri.parse(url));
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error) {
                if (request.isForMainFrame()) showServerUnavailable(view);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                refreshLayout.setRefreshing(false);
            }
        });

        refreshLayout.addView(
                webView,
                new ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(refreshLayout);
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(APP_URL);
        }
    }

    private boolean handleNavigation(Uri uri) {
        if (isAppUrl(uri)) return false;
        if ("https".equals(uri.getScheme())) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException error) {
                Toast.makeText(this, "No browser is available to open this link.", Toast.LENGTH_LONG).show();
            }
        }
        return true;
    }

    private boolean isAppUrl(Uri uri) {
        return APP_URI.getScheme().equalsIgnoreCase(uri.getScheme())
                && APP_URI.getHost().equalsIgnoreCase(uri.getHost())
                && APP_URI.getPort() == uri.getPort();
    }

    private void requestLocationPermission(
            String origin,
            GeolocationPermissions.Callback callback) {
        if (!isAppUrl(Uri.parse(origin))) {
            callback.invoke(origin, false, false);
            return;
        }

        if (hasLocationPermission()) {
            callback.invoke(origin, true, true);
            return;
        }

        if (pendingLocationCallback != null) {
            pendingLocationCallback.invoke(pendingLocationOrigin, false, false);
        }
        pendingLocationOrigin = origin;
        pendingLocationCallback = callback;
        requestPermissions(
                new String[] {
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                },
                LOCATION_PERMISSION_REQUEST);
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != LOCATION_PERMISSION_REQUEST || pendingLocationCallback == null) return;

        pendingLocationCallback.invoke(pendingLocationOrigin, hasLocationPermission(), true);
        pendingLocationCallback = null;
        pendingLocationOrigin = null;
    }

    private void showServerUnavailable(WebView view) {
        String html = "<!doctype html><html lang=\"en\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<meta name=\"theme-color\" content=\"#fffaf4\"><title>ACHAPOT is offline</title>"
                + "<body style=\"font:16px system-ui;background:#fffaf4;color:#24231f;padding:12vh 8vw\">"
                + "<h1>ACHAPOT is not connected</h1>"
                + "<p>Check that the ACHAPOT service is running on its host and that this device has an internet connection.</p>"
                + "<button style=\"padding:12px 18px\" onclick=\"location.reload()\">Try again</button>"
                + "</body></html>";
        view.loadDataWithBaseURL(APP_URL, html, "text/html", "UTF-8", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        super.onDestroy();
    }
}
