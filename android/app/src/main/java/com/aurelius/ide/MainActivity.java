package com.aurelius.ide;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

/**
 * Aurelius IDE para Android: una sola Activity con un WebView a pantalla completa.
 *
 * La interfaz (CodeMirror 6 + JS) se sirve desde los assets bajo un origen https
 * propio, para que sea un contexto seguro y los módulos ES funcionen sin CORS.
 * Los archivos del proyecto se sirven en /__ws/ para la vista previa en vivo.
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;
    /** Origen aparte para la vista previa: el código del usuario no ve el almacenamiento de la app. */
    static final String WS_HOST = "workspace.aurelius.invalid";

    private FrameLayout root;
    private WebView web;
    private NativeBridge bridge;
    private AssetServer assets;
    private boolean pageReady = false;
    private Intent pendingIntent;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B0C10"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B0C10"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(false);
        // Fluidez: el WebView rasteriza fuera de pantalla y su renderer no se degrada en primer plano.
        s.setOffscreenPreRaster(true);
        if (Build.VERSION.SDK_INT >= 26) web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);

        bridge = new NativeBridge(this, web);
        assets = new AssetServer(this, bridge.workspaceRoot(), bridge.token());
        web.addJavascriptInterface(bridge, "AureliusNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return assets.serve(url);
                if (WS_HOST.equals(url.getHost())) return assets.serveWorkspace(url);
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost()) || WS_HOST.equals(url.getHost())) return false;
                openExternal(url.toString());
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url == null || !url.startsWith(ORIGIN)) return;
                // El token solo llega al marco principal: los iframes de vista previa no pueden usar el puente.
                view.evaluateJavascript("window.__aurSetToken && __aurSetToken(" + JSONObject.quote(bridge.token()) + ")", null);
                pageReady = true;
                if (pendingIntent != null) {
                    Intent i = pendingIntent;
                    pendingIntent = null;
                    handleIncoming(i);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient());

        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        setupInsets();

        pendingIntent = getIntent();
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        if (web.getUrl() == null) web.loadUrl(ORIGIN + "/index.html");
    }

    /** Barras del sistema y teclado: el contenido nunca queda tapado (Android 15 fuerza edge-to-edge). */
    private void setupInsets() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    int bottom = Math.max(bars.bottom, ime.bottom);
                    v.setPadding(bars.left, bars.top, bars.right, bottom);
                    bridge.emit("insets", "{\"keyboard\":" + (ime.bottom > 0) + "}");
                    return WindowInsets.CONSUMED;
                }
            });
        }
    }

    /** Llamado desde JS cuando cambia el tema: colorea barras y elige íconos claros/oscuros. */
    void applyTheme(final String bg, final boolean light) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                int color;
                try {
                    color = Color.parseColor(bg);
                } catch (Exception e) {
                    color = Color.parseColor("#0B0C10");
                }
                root.setBackgroundColor(color);
                web.setBackgroundColor(color);
                Window w = getWindow();
                if (Build.VERSION.SDK_INT < 35) {
                    w.setStatusBarColor(color);
                    w.setNavigationBarColor(color);
                }
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController c = w.getInsetsController();
                    if (c != null) {
                        int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        c.setSystemBarsAppearance(light ? mask : 0, mask);
                    }
                } else {
                    View decor = w.getDecorView();
                    int flags = decor.getSystemUiVisibility();
                    if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) {
                        if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    decor.setSystemUiVisibility(flags);
                }
            }
        });
    }

    void setKeepAwake(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    /** Modo inmersivo: oculta las barras del sistema (se muestran deslizando desde el borde). */
    void setFullscreen(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Window w = getWindow();
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController c = w.getInsetsController();
                    if (c == null) return;
                    if (on) {
                        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        c.hide(WindowInsets.Type.systemBars());
                    } else {
                        c.show(WindowInsets.Type.systemBars());
                    }
                } else {
                    View decor = w.getDecorView();
                    int immersive = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
                    int flags = decor.getSystemUiVisibility();
                    decor.setSystemUiVisibility(on ? flags | immersive : flags & ~immersive);
                }
            }
        });
    }

    void openExternal(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException ignored) {
            // sin navegador
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (pageReady) handleIncoming(intent);
        else pendingIntent = intent;
    }

    /** "Abrir con" / "Compartir" hacia Aurelius: entrega el contenido a la interfaz. */
    private void handleIncoming(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        try {
            JSONObject payload = null;
            if (Intent.ACTION_VIEW.equals(action) || Intent.ACTION_EDIT.equals(action)) {
                Uri uri = intent.getData();
                if (uri != null) payload = bridge.describeIncoming(uri);
            } else if (Intent.ACTION_SEND.equals(action)) {
                Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (uri != null) {
                    payload = bridge.describeIncoming(uri);
                } else {
                    String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                    if (text != null) {
                        payload = new JSONObject();
                        payload.put("name", "compartido.txt");
                        payload.put("text", text);
                    }
                }
            }
            if (payload != null) bridge.emit("incoming", payload.toString());
        } catch (Exception e) {
            bridge.emit("toast", JSONObject.quote("No se pudo abrir: " + e.getMessage()));
        }
        intent.setAction(null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        bridge.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.AureliusApp ? AureliusApp.back() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (!"true".equals(value)) {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    protected void onPause() {
        web.evaluateJavascript("window.AureliusApp && AureliusApp.flush()", null);
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        bridge.shutdown();
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
