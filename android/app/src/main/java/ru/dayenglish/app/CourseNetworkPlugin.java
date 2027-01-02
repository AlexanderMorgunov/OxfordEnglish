package ru.dayenglish.app;

import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "CourseNetwork")
public class CourseNetworkPlugin extends Plugin {
    private Network unmeteredWifi() {
        ConnectivityManager cm = getContext().getSystemService(ConnectivityManager.class);
        Network network = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : cm.getNetworkCapabilities(network);
        boolean wifi = caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        return wifi ? network : null;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(new JSObject().put("wifi", unmeteredWifi() != null));
    }

    // Preserve original JSON bytes for verification even when the CDN does not allow WebView CORS.
    @PluginMethod
    public void read(PluginCall call) {
        String path = call.getString("path", "");
        String hash = call.getString("hash", "");
        if (!path.matches("[a-zA-Z0-9_./-]+\\.(json|mp3|png|jpg|wav|svg)") || path.contains("..")
                || !hash.matches("[a-f0-9]{0,64}")) {
            call.reject("Invalid course path");
            return;
        }
        new Thread(() -> {
            HttpsURLConnection connection = null;
            try {
                URL url = new URL("https://dayenglish.ru/packs/dev-english-a2/" + path + "?revision=" + hash);
                boolean wifiOnly = call.getBoolean("wifiOnly", false);
                Network wifi = wifiOnly ? unmeteredWifi() : null;
                if (wifiOnly && wifi == null) throw new IOException();
                connection = (HttpsURLConnection) (wifiOnly ? wifi.openConnection(url) : url.openConnection());
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(20000);
                if (connection.getResponseCode() != 200) throw new IOException();
                try (InputStream in = connection.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buffer = new byte[16384];
                    int count;
                    while ((count = in.read(buffer)) != -1) {
                        if (wifiOnly && !wifi.equals(unmeteredWifi())) throw new IOException();
                        if (out.size() + count > 8388608) throw new IOException();
                        out.write(buffer, 0, count);
                    }
                    call.resolve(new JSObject().put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)));
                }
            } catch (IOException e) {
                call.reject("Course file unavailable");
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "CourseNetwork").start();
    }
}
