package io.gjessing.moneta;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.webkit.WebResourceResponse;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class CaptureInbox {
    static final String WEB_PATH = "/_moneta_capture/";
    // Copy while the Android intent's URI grant is still valid. The web app may first have to log in.
    private static final ExecutorService transfers = Executors.newSingleThreadExecutor();
    private static final long MAX_ORIGINAL_BYTES = 50 * 1024 * 1024;
    private final Context context;
    private final File root;

    CaptureInbox(Context context) {
        this.context = context.getApplicationContext();
        root = new File(context.getCacheDir(), "capture-inbox");
    }

    void share(List<Uri> uris, Runnable ready) {
        transfers.execute(() -> stage(uris, "share", uris.isEmpty() ? "No files were shared." : null, ready));
    }

    void photo(Uri uri, Runnable ready, Runnable cleanup) {
        transfers.execute(() -> {
            try {
                stage(Collections.singletonList(uri), "camera", null, ready);
            } finally {
                cleanup.run();
            }
        });
    }

    void openCapture(String message, Runnable ready) {
        transfers.execute(() -> stage(Collections.emptyList(), "camera", message, ready));
    }

    private void stage(List<Uri> uris, String source, String message, Runnable ready) {
        String id = UUID.randomUUID().toString();
        File staging = new File(root, "." + id);
        try {
            if (!staging.mkdirs()) throw new IOException("Could not prepare capture files");
            JSONArray files = new JSONArray();
            JSONArray errors = new JSONArray();
            if (message != null) errors.put(message);
            for (Uri uri : uris) {
                String name = "Shared file";
                File destination = new File(staging, Integer.toString(files.length()));
                try {
                    ContentResolver resolver = context.getContentResolver();
                    if (!"content".equals(uri.getScheme())) throw new IOException("Unsupported file link.");
                    name = displayName(resolver, uri, source);
                    String type = resolver.getType(uri);
                    copy(resolver, uri, destination);
                    files.put(new JSONObject().put("name", name).put("type", type == null ? "" : type));
                } catch (IOException | RuntimeException error) {
                    destination.delete();
                    String reason = error instanceof IOException ? error.getMessage() : "Could not read this file.";
                    errors.put(name + ": " + reason);
                }
            }
            JSONObject batch = new JSONObject().put("id", id).put("source", source)
                .put("files", files).put("errors", errors);
            try (FileOutputStream output = new FileOutputStream(new File(staging, "batch.json"))) {
                output.write(batch.toString().getBytes(StandardCharsets.UTF_8));
            }
            // Publish the whole batch at once so a warm WebView never reads a partial copy.
            if (!staging.renameTo(new File(root, id))) throw new IOException("Could not keep the capture files");
            ready.run();
        } catch (IOException | JSONException error) {
            remove(staging);
            android.util.Log.w("MonetaCapture", "Could not stage a capture", error);
            new Handler(Looper.getMainLooper()).post(() ->
                Toast.makeText(context, R.string.capture_storage_error, Toast.LENGTH_LONG).show());
        }
    }

    private static String displayName(ContentResolver resolver, Uri uri, String source) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) return name;
            }
        }
        return "camera".equals(source) ? "Receipt.jpg" : "Shared file";
    }

    private static void copy(ContentResolver resolver, Uri uri, File destination) throws IOException {
        try (InputStream input = resolver.openInputStream(uri)) {
            if (input == null) throw new IOException("Could not open this file.");
            try (FileOutputStream output = new FileOutputStream(destination)) {
                byte[] buffer = new byte[16 * 1024];
                long size = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    size += count;
                    if (size > MAX_ORIGINAL_BYTES) throw new IOException("The file is larger than 50 MB.");
                    output.write(buffer, 0, count);
                }
            }
        }
    }

    JSONObject next() {
        File[] directories = root.listFiles(file -> validId(file.getName()));
        if (directories == null) return null;
        Arrays.sort(directories, Comparator.comparingLong(File::lastModified));
        for (File directory : directories) {
            try (InputStreamReader reader = new InputStreamReader(
                new FileInputStream(new File(directory, "batch.json")), StandardCharsets.UTF_8)) {
                StringBuilder json = new StringBuilder();
                char[] buffer = new char[4096];
                int count;
                while ((count = reader.read(buffer)) != -1) json.append(buffer, 0, count);
                return new JSONObject(json.toString());
            } catch (IOException | JSONException error) {
                remove(directory);
            }
        }
        return null;
    }

    void acknowledge(String id) {
        if (validId(id)) remove(new File(root, id));
    }

    WebResourceResponse openFile(String path) {
        String[] parts = path.substring(WEB_PATH.length()).split("/", -1);
        if (parts.length == 2 && validId(parts[0]) && parts[1].matches("[0-9]+")) {
            try {
                File file = new File(new File(root, parts[0]), parts[1]);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers, new FileInputStream(file));
            } catch (IOException ignored) {
                // The page may already have acknowledged this batch.
            }
        }
        return new WebResourceResponse("text/plain", null, 404, "Not Found", Collections.singletonMap("Cache-Control", "no-store"), null);
    }

    private static boolean validId(String id) {
        return id != null && id.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    }

    private static void remove(File directory) {
        File[] files = directory.listFiles();
        if (files != null) for (File file : files) file.delete();
        directory.delete();
    }
}
