package com.aurelius.ide;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Sirve la interfaz empaquetada (assets/www) bajo https://appassets.androidplatform.net
 * y los archivos del workspace bajo https://workspace.aurelius.invalid (vista previa).
 */
final class AssetServer {

    private final Context context;
    private final File workspace;
    private final String token;
    private byte[] indexCache;

    AssetServer(Context context, File workspace, String token) {
        this.context = context;
        this.workspace = workspace;
        this.token = token;
    }

    /**
     * index.html con el token del puente incrustado: la interfaz puede hablar con
     * Android desde el primer milisegundo, sin esperar a onPageFinished. Solo el
     * documento principal lo acepta (window.top === window).
     */
    private synchronized InputStream index() throws IOException {
        if (indexCache == null) {
            String html = new String(readAll(context.getAssets().open("www/index.html")), StandardCharsets.UTF_8);
            String inject = "<script>if(window.top===window)window.__aurBootToken=\"" + token + "\";</script>";
            html = html.replaceFirst("(?i)<head>", "<head>" + inject);
            indexCache = html.getBytes(StandardCharsets.UTF_8);
        }
        return new ByteArrayInputStream(indexCache);
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try (InputStream is = in) {
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toByteArray();
        }
    }

    WebResourceResponse serve(Uri url) {
        String path = url.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        try {
            if ("/index.html".equals(path)) return response("text/html", index(), "no-store");
            String assetPath = "www" + path;
            InputStream in = context.getAssets().open(assetPath);
            return response(mime(path), in, path.endsWith(".html") ? "no-cache" : "public, max-age=31536000, immutable");
        } catch (IOException e) {
            return notFound();
        }
    }

    WebResourceResponse serveWorkspace(Uri url) {
        String path = url.getPath();
        try {
            return serveWorkspace(path == null ? "" : path);
        } catch (IOException e) {
            return notFound();
        }
    }

    private WebResourceResponse serveWorkspace(String rel) throws IOException {
        File f = new File(workspace, rel);
        String canonRoot = workspace.getCanonicalPath();
        String canon = f.getCanonicalPath();
        if (!canon.equals(canonRoot) && !canon.startsWith(canonRoot + File.separator)) return notFound();
        if (f.isDirectory()) f = new File(f, "index.html");
        if (!f.isFile()) return notFound();
        return response(mime(f.getName()), new FileInputStream(f), "no-store");
    }

    private static WebResourceResponse response(String mime, InputStream in, String cache) {
        boolean text = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json")
                || mime.contains("xml") || mime.contains("svg");
        WebResourceResponse r = new WebResourceResponse(mime, text ? "utf-8" : null, in);
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", cache);
        h.put("Access-Control-Allow-Origin", "*");
        r.setResponseHeaders(h);
        return r;
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8",
                new ByteArrayInputStream("404".getBytes()));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    static String mime(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        int dot = n.lastIndexOf('.');
        String ext = dot >= 0 ? n.substring(dot + 1) : "";
        switch (ext) {
            case "html": case "htm": return "text/html";
            case "js": case "mjs": case "cjs": return "text/javascript";
            case "css": return "text/css";
            case "json": case "map": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "gif": return "image/gif";
            case "webp": return "image/webp";
            case "ico": return "image/x-icon";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "ttf": return "font/ttf";
            case "otf": return "font/otf";
            case "wasm": return "application/wasm";
            case "mp3": return "audio/mpeg";
            case "mp4": return "video/mp4";
            case "webm": return "video/webm";
            case "xml": return "application/xml";
            case "pdf": return "application/pdf";
            case "txt": case "md": return "text/plain";
            default: return "application/octet-stream";
        }
    }
}
