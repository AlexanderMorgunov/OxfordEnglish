package ru.dayenglish.app;

import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.net.Uri;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private BundledAppLoader bundledAppLoader;
    private ConnectivityManager connectivity;
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        private Network validated;

        @Override
        public void onAvailable(Network network) {
            notifyWebView("dayenglish-network-online");
        }

        @Override
        public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
            notifyWebView("dayenglish-network-change");
            if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                validated = null;
            } else if (!network.equals(validated)) {
                validated = network;
                notifyWebView("dayenglish-network-online");
            }
        }

        @Override
        public void onLost(Network network) {
            validated = null;
            notifyWebView("dayenglish-network-offline");
        }
    };

    private void notifyWebView(String event) {
        runOnUiThread(() -> {
            if (connectivity != null && bridge != null && !isDestroyed()) bridge.triggerWindowJSEvent(event);
        });
    }

    /**
     * Web contents debugging, in debug builds only.
     *
     * It used to be on through capacitor.config, which has no idea which build type it is in — so a
     * release from the store shipped with the WebView open to anyone who plugged the phone into a
     * computer. The config now says false and this turns it back on where it belongs.
     */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EnglishSpeechPlugin.class);
        registerPlugin(GameRuntimePlugin.class);
        registerPlugin(CourseNetworkPlugin.class);
        super.onCreate(savedInstanceState);
        connectivity = getSystemService(ConnectivityManager.class);
        if (connectivity != null) connectivity.registerDefaultNetworkCallback(networkCallback);
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        if (bridge != null && bridge.getServerUrl() == null) {
            Uri url = Uri.parse(bridge.getAppUrl());
            if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                bundledAppLoader = new BundledAppLoader(bridge.getWebView(), bridge.getAppUrl());
                bundledAppLoader.start(url.getScheme() + "://" + url.getAuthority());
            }
        }
    }

    @Override
    public void onDestroy() {
        if (connectivity != null) {
            connectivity.unregisterNetworkCallback(networkCallback);
            connectivity = null;
        }
        if (bundledAppLoader != null) bundledAppLoader.cancel();
        super.onDestroy();
    }
}
