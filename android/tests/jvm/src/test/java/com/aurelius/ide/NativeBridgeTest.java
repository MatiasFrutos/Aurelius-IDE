package com.aurelius.ide;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.net.Uri;
import android.webkit.WebResourceResponse;

import com.sun.net.httpserver.HttpServer;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Prueba la parte nativa sin dispositivo (framework real de Android en la JVM). */
public class NativeBridgeTest {

    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    private NativeBridge bridge;
    private File ws;
    private final List<String> sent = new CopyOnWriteArrayList<>();

    @Before
    public void setUp() throws Exception {
        bridge = new NativeBridge(new File(tmp.getRoot(), "files/workspace"));
        bridge.setSink(sent::add);
        ws = bridge.workspaceRoot();
    }

    @After
    public void tearDown() {
        bridge.shutdown();
    }

    private Object d(String method, String json) throws Exception {
        return bridge.dispatch("t", method, new JSONObject(json));
    }

    private static String q(String s) {
        return JSONObject.quote(s);
    }

    private boolean waitFor(java.util.function.BooleanSupplier cond, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            if (cond.getAsBoolean()) return true;
            Thread.sleep(15);
        }
        return cond.getAsBoolean();
    }

    /* ------------------------------------------------------------ archivos */

    @Test
    public void writeReadListAndStat() throws Exception {
        d("fs.write", "{\"path\":\"p/src/app.js\",\"text\":" + q("console.log('ñandú ✓');\n") + "}");
        JSONObject r = (JSONObject) d("fs.read", "{\"path\":\"p/src/app.js\"}");
        assertEquals("console.log('ñandú ✓');\n", r.getString("text"));

        JSONArray root = (JSONArray) d("fs.list", "{\"path\":\"p\"}");
        assertEquals(1, root.length());
        assertEquals("src", root.getJSONObject(0).getString("name"));
        assertTrue(root.getJSONObject(0).getBoolean("dir"));

        JSONObject st = (JSONObject) d("fs.stat", "{\"path\":\"p/src/app.js\"}");
        assertTrue(st.getBoolean("exists"));
        assertFalse(st.getBoolean("dir"));
        assertFalse(((JSONObject) d("fs.stat", "{\"path\":\"p/nada\"}")).getBoolean("exists"));

        d("fs.write", "{\"path\":\"p/b.txt\",\"text\":\"b\"}");
        d("fs.mkdir", "{\"path\":\"p/zz\"}");
        JSONArray list = (JSONArray) d("fs.list", "{\"path\":\"p\"}");
        // carpetas primero, luego archivos, en orden alfabético
        assertEquals("src", list.getJSONObject(0).getString("name"));
        assertEquals("zz", list.getJSONObject(1).getString("name"));
        assertEquals("b.txt", list.getJSONObject(2).getString("name"));
    }

    @Test
    public void treeSkipsHeavyFolders() throws Exception {
        d("fs.write", "{\"path\":\"p/a.js\",\"text\":\"1\"}");
        d("fs.write", "{\"path\":\"p/node_modules/x/i.js\",\"text\":\"1\"}");
        d("fs.write", "{\"path\":\"p/.git/HEAD\",\"text\":\"ref\"}");
        d("fs.write", "{\"path\":\"p/src/b.js\",\"text\":\"1\"}");
        JSONArray t = (JSONArray) d("fs.tree", "{\"path\":\"p\"}");
        assertEquals(2, t.length());
        assertEquals("p/src/b.js", t.getString(0));
        assertEquals("p/a.js", t.getString(1));
    }

    @Test
    public void renameCopyDelete() throws Exception {
        d("fs.write", "{\"path\":\"p/dir/a.txt\",\"text\":\"A\"}");
        d("fs.rename", "{\"from\":\"p/dir\",\"to\":\"p/moved/dir2\"}");
        assertEquals("A", ((JSONObject) d("fs.read", "{\"path\":\"p/moved/dir2/a.txt\"}")).getString("text"));
        d("fs.copy", "{\"from\":\"p/moved\",\"to\":\"p/copia\"}");
        assertEquals("A", ((JSONObject) d("fs.read", "{\"path\":\"p/copia/dir2/a.txt\"}")).getString("text"));
        d("fs.write", "{\"path\":\"p/x.txt\",\"text\":\"x\"}");
        try {
            d("fs.rename", "{\"from\":\"p/x.txt\",\"to\":\"p/copia\"}");
            fail("debería fallar: el destino existe");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("Ya existe"));
        }
        d("fs.delete", "{\"path\":\"p/moved\"}");
        assertFalse(new File(ws, "p/moved").exists());
    }

    @Test
    public void rejectsPathTraversal() throws Exception {
        for (String bad : new String[]{"../fuera.txt", "p/../../fuera.txt", "/../../etc/passwd"}) {
            try {
                d("fs.write", "{\"path\":" + q(bad) + ",\"text\":\"x\"}");
                fail("no debería escribir fuera del workspace: " + bad);
            } catch (SecurityException expected) {
                // correcto
            }
        }
        assertFalse(new File(ws.getParentFile(), "fuera.txt").exists());
    }

    @Test
    public void detectsBinaryAndHandlesBase64() throws Exception {
        byte[] bin = new byte[300];
        for (int i = 0; i < bin.length; i++) bin[i] = (byte) i;
        String b64 = android.util.Base64.encodeToString(bin, android.util.Base64.NO_WRAP);
        d("fs.writeB64", "{\"path\":\"p/img.bin\",\"b64\":" + q(b64) + "}");
        JSONObject r = (JSONObject) d("fs.read", "{\"path\":\"p/img.bin\"}");
        assertTrue(r.optBoolean("binary"));
        JSONObject back = (JSONObject) d("fs.readB64", "{\"path\":\"p/img.bin\"}");
        assertEquals(b64, back.getString("b64"));
        assertEquals(300, back.getInt("size"));
    }

    @Test
    public void readManyAndDu() throws Exception {
        d("fs.write", "{\"path\":\"p/a.txt\",\"text\":\"hola\"}");
        d("fs.write", "{\"path\":\"p/sub/b.txt\",\"text\":\"mundo!\"}");
        JSONObject many = (JSONObject) d("fs.readMany", "{\"paths\":[\"p/a.txt\",\"p/sub/b.txt\",\"p/no.txt\"]}");
        assertEquals("hola", many.getString("p/a.txt"));
        assertEquals("mundo!", many.getString("p/sub/b.txt"));
        assertTrue(many.isNull("p/no.txt"));
        JSONObject du = (JSONObject) d("fs.du", "{\"path\":\"p\"}");
        assertEquals(2, du.getInt("files"));
        assertEquals(1, du.getInt("dirs"));
        assertEquals(10, du.getInt("bytes"));
    }

    @Test
    public void searchPlainRegexAndCase() throws Exception {
        d("fs.write", "{\"path\":\"p/a.js\",\"text\":" + q("const Foo = 1;\nlet foo = 2;\n// fooBar\n") + "}");
        d("fs.write", "{\"path\":\"p/node_modules/m.js\",\"text\":\"foo\"}");
        JSONArray ci = (JSONArray) d("fs.search", "{\"path\":\"p\",\"query\":\"foo\"}");
        assertEquals(3, ci.length());
        JSONArray cs = (JSONArray) d("fs.search", "{\"path\":\"p\",\"query\":\"foo\",\"caseSensitive\":true}");
        assertEquals(2, cs.length());
        JSONArray rx = (JSONArray) d("fs.search", "{\"path\":\"p\",\"query\":\"^let\\\\s+(\\\\w+)\",\"regex\":true}");
        assertEquals(1, rx.length());
        assertEquals(2, rx.getJSONObject(0).getInt("line"));
        assertEquals(0, rx.getJSONObject(0).getInt("col"));
    }

    /* ------------------------------------------------------------ zip */

    @Test
    public void zipRoundTripAndZipSlip() throws Exception {
        d("fs.write", "{\"path\":\"proj/src/a.js\",\"text\":\"A\"}");
        d("fs.write", "{\"path\":\"proj/README.md\",\"text\":\"R\"}");
        d("fs.write", "{\"path\":\"proj/node_modules/x.js\",\"text\":\"X\"}");
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(bo)) {
            NativeBridge.zipRec(z, new File(ws, "proj"), "proj");
        }
        File dest = new File(ws, "importado");
        assertTrue(dest.mkdirs());
        bridge.unzip(new ByteArrayInputStream(bo.toByteArray()), dest);
        NativeBridge.flattenSingleRoot(dest);
        assertEquals("A", ((JSONObject) d("fs.read", "{\"path\":\"importado/src/a.js\"}")).getString("text"));
        assertEquals("R", ((JSONObject) d("fs.read", "{\"path\":\"importado/README.md\"}")).getString("text"));
        assertFalse("node_modules no se exporta", new File(dest, "node_modules").exists());

        ByteArrayOutputStream evil = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(evil)) {
            z.putNextEntry(new ZipEntry("../../escape.txt"));
            z.write("mal".getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
            z.putNextEntry(new ZipEntry("ok.txt"));
            z.write("bien".getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
        }
        File dest2 = new File(ws, "seguro");
        assertTrue(dest2.mkdirs());
        bridge.unzip(new ByteArrayInputStream(evil.toByteArray()), dest2);
        assertTrue(new File(dest2, "ok.txt").exists());
        assertFalse(new File(ws, "escape.txt").exists());
        assertFalse(new File(ws.getParentFile(), "escape.txt").exists());
    }

    /* ------------------------------------------------------------ token del puente */

    @Test
    public void callRequiresToken() throws Exception {
        d("fs.write", "{\"path\":\"p/a.txt\",\"text\":\"x\"}");
        bridge.call("token-falso", "c1", "fs.read", "{\"path\":\"p/a.txt\"}");
        Thread.sleep(200);
        assertTrue("sin token no hay respuesta", sent.isEmpty());

        bridge.call(bridge.token(), "c2", "fs.read", "{\"path\":\"p/a.txt\"}");
        assertTrue(waitFor(() -> !sent.isEmpty(), 3000));
        String js = sent.get(0);
        assertTrue(js, js.contains("__aurNative.done(\"c2\",true"));
        assertTrue(js, js.contains("\\\"text\\\":\\\"x\\\""));

        bridge.call(bridge.token(), "c3", "fs.read", "{\"path\":\"p/no-existe\"}");
        assertTrue(waitFor(() -> sent.size() >= 2, 3000));
        assertTrue(sent.get(1), sent.get(1).contains("__aurNative.done(\"c3\",false"));
    }

    /* ------------------------------------------------------------ assets / vista previa */

    @Test
    public void workspaceServerServesFilesAndBlocksTraversal() throws Exception {
        d("fs.write", "{\"path\":\"web/index.html\",\"text\":\"<h1>hola</h1>\"}");
        d("fs.write", "{\"path\":\"web/css/s.css\",\"text\":\"a{}\"}");
        AssetServer srv = new AssetServer(null, ws, bridge.token());
        WebResourceResponse page = srv.serveWorkspace(Uri.parse("https://workspace.aurelius.invalid/web/"));
        assertEquals("text/html", page.getMimeType());
        assertEquals("<h1>hola</h1>", read(page.getData()));
        WebResourceResponse css = srv.serveWorkspace(Uri.parse("https://workspace.aurelius.invalid/web/css/s.css"));
        assertEquals("text/css", css.getMimeType());
        WebResourceResponse missing = srv.serveWorkspace(Uri.parse("https://workspace.aurelius.invalid/web/nada.js"));
        assertEquals(404, missing.getStatusCode());
        File secret = new File(ws.getParentFile(), "secreto.txt");
        try (OutputStream o = new FileOutputStream(secret)) {
            o.write("no".getBytes(StandardCharsets.UTF_8));
        }
        WebResourceResponse escape = srv.serveWorkspace(Uri.parse("https://workspace.aurelius.invalid/web/%2E%2E/%2E%2E/secreto.txt"));
        assertEquals(404, escape.getStatusCode());
        assertEquals("text/javascript", AssetServer.mime("app.MJS"));
        assertEquals("font/woff2", AssetServer.mime("f.woff2"));
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        int n;
        while ((n = in.read(b)) > 0) bo.write(b, 0, n);
        return bo.toString("UTF-8");
    }

    /* ------------------------------------------------------------ terminal */

    @Test
    public void shellKeepsStateBetweenCommands() throws Exception {
        final StringBuffer out = new StringBuffer();
        final int[] exit = {Integer.MIN_VALUE};
        File cwd = new File(ws, "proj");
        assertTrue(cwd.mkdirs());
        Map<String, String> env = new HashMap<>();
        env.put("HOME", ws.getAbsolutePath());
        ShellSession sh = new ShellSession("s1", cwd, env, new ShellSession.Listener() {
            @Override
            public void onOutput(String id, String chunk) {
                out.append(chunk);
            }

            @Override
            public void onExit(String id, int code) {
                exit[0] = code;
            }
        });
        sh.start(Executors.newCachedThreadPool());
        sh.write("echo hola mundo\nmkdir -p sub && cd sub\nprintf '\\036%s|%s\\036\\n' \"$?\" \"$PWD\"\n");
        assertTrue(out.toString(), waitFor(() -> out.toString().contains("\u001e"), 5000));
        assertTrue(out.toString().contains("hola mundo"));
        assertTrue(out.toString(), out.toString().contains("\u001e0|" + new File(cwd, "sub").getCanonicalPath()) || out.toString().contains("|" + new File(cwd, "sub").getAbsolutePath()));
        sh.write("exit 3\n");
        assertTrue(waitFor(() -> exit[0] != Integer.MIN_VALUE, 5000));
        assertEquals(3, exit[0]);
    }

    /* ------------------------------------------------------------ HTTP */

    @Test
    public void httpStreamsTextBinaryAndErrors() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/sse", ex -> {
            ex.getResponseHeaders().add("Content-Type", "text/event-stream");
            ex.sendResponseHeaders(200, 0);
            OutputStream o = ex.getResponseBody();
            for (int i = 0; i < 3; i++) {
                o.write(("data: trozo" + i + "\n\n").getBytes(StandardCharsets.UTF_8));
                o.flush();
                try { Thread.sleep(40); } catch (InterruptedException ignored) { }
            }
            o.close();
        });
        server.createContext("/echo", ex -> {
            byte[] body = ex.getRequestBody().readAllBytes();
            String auth = ex.getRequestHeaders().getFirst("x-api-key");
            byte[] resp = (auth + ":" + new String(body, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/bin", ex -> {
            byte[] body = ex.getRequestBody().readAllBytes();
            byte[] resp = new byte[250_000];
            for (int i = 0; i < resp.length; i++) resp[i] = (byte) (i * 7 + body.length);
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/err", ex -> {
            byte[] resp = "{\"error\":{\"message\":\"clave inválida\"}}".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(401, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.start();
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        try {
            List<JSONObject> ev = run(new JSONObject().put("url", base + "/sse"));
            StringBuilder text = new StringBuilder();
            for (JSONObject e : ev) if ("data".equals(e.getString("type"))) text.append(e.getString("data"));
            assertEquals(200, ev.get(0).getInt("status"));
            assertEquals("data: trozo0\n\ndata: trozo1\n\ndata: trozo2\n\n", text.toString());
            assertEquals("end", ev.get(ev.size() - 1).getString("type"));

            ev = run(new JSONObject().put("url", base + "/echo").put("method", "POST")
                    .put("headers", new JSONObject().put("x-api-key", "k1")).put("body", "{\"a\":\"ñ\"}"));
            assertEquals("k1:{\"a\":\"ñ\"}", ev.get(1).getString("data"));

            byte[] sentBytes = new byte[]{1, 2, 3, 4, 5};
            ev = run(new JSONObject().put("url", base + "/bin").put("method", "POST").put("binary", true)
                    .put("bodyB64", android.util.Base64.encodeToString(sentBytes, android.util.Base64.NO_WRAP)));
            ByteArrayOutputStream got = new ByteArrayOutputStream();
            for (JSONObject e : ev) if ("data".equals(e.getString("type"))) got.write(android.util.Base64.decode(e.getString("b64"), android.util.Base64.DEFAULT));
            byte[] g = got.toByteArray();
            assertEquals(250_000, g.length);
            for (int i = 0; i < g.length; i++) if (g[i] != (byte) (i * 7 + 5)) fail("byte " + i);

            ev = run(new JSONObject().put("url", base + "/err"));
            assertEquals(401, ev.get(0).getInt("status"));
            assertTrue(ev.get(1).getString("data").contains("clave inválida"));

            ev = run(new JSONObject().put("url", "http://127.0.0.1:1/nadie"));
            assertEquals("error", ev.get(ev.size() - 1).getString("type"));
        } finally {
            server.stop(0);
        }
    }

    private List<JSONObject> run(JSONObject req) throws Exception {
        final List<JSONObject> events = new ArrayList<>();
        final boolean[] closed = {false};
        HttpStream h = new HttpStream("h", req, new HttpStream.Listener() {
            @Override
            public void onEvent(String json) {
                try {
                    synchronized (events) {
                        events.add(new JSONObject(json));
                    }
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }

            @Override
            public void onClose(String id) {
                closed[0] = true;
            }
        });
        Thread t = new Thread(h);
        t.start();
        t.join(10000);
        assertTrue("la petición debe terminar", closed[0]);
        assertNotNull(events);
        return events;
    }
}
