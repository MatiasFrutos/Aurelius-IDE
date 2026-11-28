package com.aurelius.ide;

import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ExecutorService;

/**
 * Sesión de terminal: un /system/bin/sh persistente (sin PTY). La interfaz
 * escribe comandos por stdin y recibe stdout+stderr agrupados en bloques.
 */
final class ShellSession {

    interface Listener {
        void onOutput(String id, String chunk);

        void onExit(String id, int code);
    }

    private final String id;
    private final File cwd;
    private final Map<String, String> env;
    private final Listener listener;
    private Process process;
    private OutputStream stdin;

    ShellSession(String id, File cwd, Map<String, String> env, Listener listener) {
        this.id = id;
        this.cwd = cwd;
        this.env = env;
        this.listener = listener;
    }

    void start(ExecutorService pool) throws IOException {
        String shell = new File("/system/bin/sh").exists() ? "/system/bin/sh" : "sh";
        ProcessBuilder pb = new ProcessBuilder(shell);
        pb.directory(cwd.isDirectory() ? cwd : cwd.getParentFile());
        pb.redirectErrorStream(true);
        pb.environment().putAll(env);
        process = pb.start();
        stdin = process.getOutputStream();
        pool.execute(new Runnable() {
            @Override
            public void run() {
                pump();
            }
        });
    }

    private void pump() {
        char[] buf = new char[8192];
        StringBuilder sb = new StringBuilder();
        try (Reader r = new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8)) {
            int n;
            while ((n = r.read(buf)) > 0) {
                sb.append(buf, 0, n);
                // agrupa lo que ya está disponible para no inundar la interfaz con eventos pequeños
                while (sb.length() < 32 * 1024 && r.ready() && (n = r.read(buf)) > 0) sb.append(buf, 0, n);
                listener.onOutput(id, sb.toString());
                sb.setLength(0);
            }
        } catch (IOException ignored) {
            // proceso terminado
        }
        int code = -1;
        try {
            code = process.waitFor();
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        listener.onExit(id, code);
    }

    synchronized void write(String data) throws IOException {
        stdin.write(data.getBytes(StandardCharsets.UTF_8));
        stdin.flush();
    }

    void kill() {
        if (process != null) process.destroy();
    }
}
