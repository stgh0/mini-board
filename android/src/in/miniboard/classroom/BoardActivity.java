package in.miniboard.classroom;

import android.app.Activity;
import android.content.*;
import android.graphics.Insets;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.Collections;

/** A single local, non-navigable document. The WebView never needs network access. */
public final class BoardActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String HOME = ORIGIN + "/";
    private static final int OPEN = 10, SAVE = 11;
    private WebView board;
    private ValueCallback<Uri[]> picker;
    private WebMessagePort port;
    private BoardActions actions;
    private byte[] pendingSave;
    private final HandlerThread worker = new HandlerThread("Board exports");

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker.start();
        actions = new BoardActions(this);
        board = new WebView(this);
        WebSettings settings = board.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBlockNetworkLoads(true);
        board.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                String path = uri.getPath();
                if ("GET".equals(req.getMethod()) && "https".equals(uri.getScheme())
                        && "appassets.androidplatform.net".equals(uri.getAuthority()) && path != null
                        && (path.equals("/") || path.matches("/(assets|device)/[A-Za-z0-9_.-]+"))) {
                    String name = path.equals("/") ? "index.html" : path.substring(1);
                    try {
                        String type = mime(name);
                        String encoding = type.startsWith("text/") ? "UTF-8" : null;
                        return new WebResourceResponse(type, encoding, 200, "OK",
                                Collections.singletonMap("Content-Security-Policy",
                                        name.startsWith("assets/inkWorker-")
                                        ? "default-src 'none'; script-src blob: 'wasm-unsafe-eval'; connect-src blob:"
                                        : "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
                                        + "worker-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
                                        + "style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
                                        + "frame-ancestors 'none'; base-uri 'none'; form-action 'none'"),
                                getAssets().open(name));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Unavailable",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (!HOME.equals(url) || !HOME.equals(view.getUrl()) || isDestroyed()) return;
                if (port != null) port.close();
                WebMessagePort[] pair = view.createWebMessageChannel();
                port = pair[0];
                Handler io = new Handler(worker.getLooper());
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort source, WebMessage message) {
                        io.post(() -> {
                            String reply = actions.handle(message.getData());
                            runOnUiThread(() -> {
                                if (!isDestroyed() && source == port)
                                    source.postMessage(new WebMessage(reply));
                            });
                        });
                    }
                });
                view.postWebMessage(new WebMessage("mini-board-android", new WebMessagePort[]{pair[1]}),
                        Uri.parse(ORIGIN));
            }
        });
        board.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = result;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                            .putExtra(Intent.EXTRA_LOCAL_ONLY, true), OPEN);
                } catch (ActivityNotFoundException e) {
                    picker.onReceiveValue(null);
                    picker = null;
                    notifyUser("Install or enable Android’s file picker to open a backup.");
                }
                return true;
            }
        });
        FrameLayout root = new FrameLayout(this);
        root.addView(board);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setBackgroundColor(android.graphics.Color.WHITE);
            getWindow().getInsetsController().setSystemBarsAppearance(
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        board.loadUrl(HOME);
    }

    private static String mime(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".mjs") || name.endsWith(".js")) return "text/javascript";
        if (name.endsWith(".wasm")) return "application/wasm";
        if (name.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private void notifyUser(String message) {
        runOnUiThread(() -> {
            if (!isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        });
    }

    void save(String name, String type, byte[] data) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            if (pendingSave != null) {
                notifyUser("Finish saving the previous file first.");
                return;
            }
            pendingSave = data;
            try {
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(type)
                        .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                        .putExtra(Intent.EXTRA_TITLE, name), SAVE);
            } catch (ActivityNotFoundException e) {
                pendingSave = null;
                notifyUser("Enable Android’s file picker to save notes.");
            }
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent intent) {
        super.onActivityResult(code, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == OPEN && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri});
            picker = null;
        } else if (code == SAVE) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (bytes == null || uri == null) return;
            final Uri destination = uri;
            new Handler(worker.getLooper()).post(() -> {
                try {
                    try (OutputStream out = getContentResolver().openOutputStream(destination, "wt")) {
                        if (out == null) throw new IOException();
                        out.write(bytes);
                    }
                    notifyUser("Saved on this device.");
                } catch (IOException | RuntimeException error) {
                    notifyUser("Could not save. Check storage and try another folder.");
                }
            });
        }
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        if (port != null) port.close();
        new Handler(worker.getLooper()).post(actions::close);
        worker.quitSafely();
        ((ViewGroup) board.getParent()).removeView(board);
        board.destroy();
        super.onDestroy();
    }
}
