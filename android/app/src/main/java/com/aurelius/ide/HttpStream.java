package com.aurelius.ide;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.Reader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Petición HTTP nativa con respuesta en streaming. Evita CORS y permite hablar
 * con Ollama en la red local. Eventos: status, data (texto), end, error.
 */
final class HttpStream implements Runnable {

    interface Listener {
        void onEvent(String json);

        void onClose(String id);
    }

    private final String id;
    private final JSONObject req;
    private final Listener listener;
    private volatile HttpURLConnection conn;
    private volatile boolean aborted;

    HttpStream(String id, JSONObject req, Listener listener) {
        this.id = id;
        this.req = req;
        this.listener = listener;
    }

    void abort() {
        aborted = true;
        HttpURLConnection c = conn;
        if (c != null) c.disconnect();
    }

    private void send(String type, String key, Object value) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("type", type);
            if (key != null) o.put(key, value);
            listener.onEvent(o.toString());
        } catch (Exception ignored) {
            // nada
        }
    }

    /** Lee hasta llenar el búfer o hasta el final del flujo. */
    private static int readFully(InputStream in, byte[] buf) throws java.io.IOException {
        int total = 0;
        while (total < buf.length) {
            int n = in.read(buf, total, buf.length - total);
            if (n < 0) break;
            total += n;
            if (in.available() <= 0 && total > 0) break;
        }
        return total;
    }

    @Override
    public void run() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(req.getString("url")).openConnection();
            conn = c;
            String method = req.optString("method", "GET").toUpperCase();
            c.setRequestMethod(method);
            c.setConnectTimeout(req.optInt("connectTimeout", 20000));
            c.setReadTimeout(req.optInt("timeout", 300000));
            c.setInstanceFollowRedirects(true);
            c.setUseCaches(false);
            JSONObject headers = req.optJSONObject("headers");
            if (headers != null) {
                Iterator<String> it = headers.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    c.setRequestProperty(k, headers.optString(k));
                }
            }
            String body = req.has("body") && !req.isNull("body") ? req.optString("body") : null;
            byte[] bytes = null;
            if (req.has("bodyB64") && !req.isNull("bodyB64")) {
                bytes = android.util.Base64.decode(req.optString("bodyB64"), android.util.Base64.DEFAULT);
            } else if (body != null) {
                bytes = body.getBytes(StandardCharsets.UTF_8);
            }
            if (bytes != null && !"GET".equals(method)) {
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream os = c.getOutputStream()) {
                    os.write(bytes);
                }
            }
            int status = c.getResponseCode();
            JSONObject status0 = new JSONObject();
            status0.put("id", id);
            status0.put("type", "status");
            status0.put("status", status);
            JSONObject h = new JSONObject();
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                if (e.getKey() != null && !e.getValue().isEmpty()) h.put(e.getKey().toLowerCase(), e.getValue().get(0));
            }
            status0.put("headers", h);
            listener.onEvent(status0.toString());

            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null && req.optBoolean("binary")) {
                // Respuesta binaria (Git): bloques en base64.
                byte[] buf = new byte[96 * 1024];
                try (InputStream is = in) {
                    int n;
                    while (!aborted && (n = readFully(is, buf)) > 0) {
                        send("data", "b64", android.util.Base64.encodeToString(buf, 0, n, android.util.Base64.NO_WRAP));
                    }
                }
            } else if (in != null) {
                char[] buf = new char[8192];
                StringBuilder sb = new StringBuilder();
                try (Reader r = new InputStreamReader(in, StandardCharsets.UTF_8)) {
                    int n;
                    while (!aborted && (n = r.read(buf)) > 0) {
                        sb.append(buf, 0, n);
                        while (sb.length() < 64 * 1024 && r.ready() && (n = r.read(buf)) > 0) sb.append(buf, 0, n);
                        send("data", "data", sb.toString());
                        sb.setLength(0);
                    }
                }
            }
            if (aborted) send("error", "message", "abortado");
            else send("end", null, null);
        } catch (Exception e) {
            send("error", "message", aborted ? "abortado" : (e.getMessage() != null ? e.getMessage() : e.toString()));
        } finally {
            HttpURLConnection c = conn;
            if (c != null) c.disconnect();
            listener.onClose(id);
        }
    }
}
