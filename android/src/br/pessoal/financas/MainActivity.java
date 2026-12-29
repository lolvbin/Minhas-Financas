package br.pessoal.financas;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Mostra as telas (HTML) guardadas dentro do APK e cuida dos arquivos de backup. */
public class MainActivity extends Activity {
    private static final String HOST = "app.local";
    private static final int PICK_FOLDER = 1;
    private static final int PICK_FILE = 2;
    private static final int SAVE_COPY = 3;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingCopy;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.addJavascriptInterface(new Bridge(), "Android");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!HOST.equals(url.getHost())) return null;
                String path = url.getPath().substring(1);
                if (path.isEmpty()) path = "index.html";
                String type = path.endsWith(".js") ? "text/javascript"
                        : path.endsWith(".css") ? "text/css"
                        : path.endsWith(".png") ? "image/png"
                        : path.endsWith(".html") ? "text/html"
                        : "application/json";
                try {
                    return new WebResourceResponse(type, "utf-8", getAssets().open(path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
            }

            // Sem @Override: esta versão do método é do Android 7, e o SDK usado aqui é o 6.
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });

        // O WebChromeClient também faz funcionar os avisos e confirmações das telas.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                open(intent, PICK_FILE);
                return true;
            }
        });

        setContentView(web);
        web.loadUrl("https://" + HOST + "/");
    }

    private void open(Intent intent, int code) {
        try {
            startActivityForResult(intent, code);
        } catch (ActivityNotFoundException e) {
            toast("Este celular não tem um seletor de arquivos.");
        }
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(uri == null ? null : new Uri[] { uri });
            fileCallback = null;
        } else if (code == PICK_FOLDER && uri != null) {
            getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            prefs().edit().putString("folder", uri.toString()).remove("last").apply();
            web.evaluateJavascript("window.onFolderChosen()", null);
        } else if (code == SAVE_COPY && uri != null && pendingCopy != null) {
            try {
                write(uri, pendingCopy);
                toast("Arquivo salvo.");
            } catch (Exception e) {
                toast("Não consegui salvar o arquivo.");
            }
            pendingCopy = null;
        }
    }

    // O botão voltar fecha o formulário ou volta ao Início antes de sair do app.
    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
                "(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return true}"
                        + "var b=document.querySelector('[data-back]');if(b){b.click();return true}"
                        + "var h=document.querySelector('nav [data-tab=home]');"
                        + "if(!h.hasAttribute('aria-current')){h.click();return true}return false})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String closed) {
                        if (!"true".equals(closed)) finish();
                    }
                });
    }

    private boolean askedNotifications;

    // A partir do Android 13 o usuário precisa permitir as notificações.
    private void askNotifications() {
        if (Build.VERSION.SDK_INT < 33 || askedNotifications) return;
        final String permission = "android.permission.POST_NOTIFICATIONS";
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return;
        askedNotifications = true;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                requestPermissions(new String[] { permission }, 4);
            }
        });
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("backup", MODE_PRIVATE);
    }

    private void write(Uri file, String text) throws IOException {
        OutputStream out = getContentResolver().openOutputStream(file, "wt");
        if (out == null) throw new IOException("sem acesso ao arquivo");
        try {
            out.write(text.getBytes("UTF-8"));
        } finally {
            out.close();
        }
    }

    private Uri findInFolder(Uri tree, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        Cursor cursor = getContentResolver().query(children, columns, null, null, null);
        if (cursor == null) return null;
        try {
            while (cursor.moveToNext()) {
                if (name.equals(cursor.getString(1))) {
                    return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                }
            }
            return null;
        } finally {
            cursor.close();
        }
    }

    /** Funções que o JavaScript chama como window.Android. */
    private class Bridge {
        @JavascriptInterface
        public boolean hasFolder() {
            return prefs().contains("folder");
        }

        @JavascriptInterface
        public String lastBackup() {
            return prefs().getString("last", "");
        }

        @JavascriptInterface
        public void chooseFolder() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    open(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER);
                }
            });
        }

        @JavascriptInterface
        public void setReminders(String json) {
            Reminders.replace(MainActivity.this, json);
            if (!"[]".equals(json)) askNotifications();
        }

        @JavascriptInterface
        public void testReminder() {
            askNotifications();
            Reminders.test(MainActivity.this);
        }

        /** Abre a impressão do Android, que tem a opção "Salvar como PDF". */
        @JavascriptInterface
        public void print(final String name) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    PrintManager manager = (PrintManager) getSystemService(PRINT_SERVICE);
                    manager.print(name, web.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
                }
            });
        }

        /** Um arquivo por dia na pasta escolhida. Devolve false se não conseguiu gravar. */
        @JavascriptInterface
        public synchronized boolean backup(String name, String json) {
            String folder = prefs().getString("folder", null);
            if (folder == null) return true;
            try {
                Uri tree = Uri.parse(folder);
                Uri file = findInFolder(tree, name);
                if (file == null) {
                    Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                    file = DocumentsContract.createDocument(getContentResolver(), dir, "application/json", name);
                }
                if (file == null) return false;
                write(file, json);
                String now = new SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.US).format(new Date());
                prefs().edit().putString("last", now).apply();
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingCopy = text;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(mime);
                    intent.putExtra(Intent.EXTRA_TITLE, name);
                    open(intent, SAVE_COPY);
                }
            });
        }
    }
}
