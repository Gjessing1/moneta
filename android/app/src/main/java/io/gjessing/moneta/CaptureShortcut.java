package io.gjessing.moneta;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.IOException;

final class CaptureShortcut {
    static final String ACTION = "io.gjessing.moneta.CAPTURE_RECEIPT";
    private static final String PHOTO_STATE = "moneta.shortcut.photo";
    private final ComponentActivity activity;
    private final CaptureInbox inbox;
    private final Runnable ready;
    private final ActivityResultLauncher<String> permission;
    private final ActivityResultLauncher<Intent> camera;
    private File photo;

    CaptureShortcut(ComponentActivity activity, CaptureInbox inbox, Runnable ready, Bundle state) {
        this.activity = activity;
        this.inbox = inbox;
        this.ready = ready;
        String path = state == null ? null : state.getString(PHOTO_STATE);
        if (path != null) photo = new File(path);
        permission = activity.registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (granted) launchCamera();
            else inbox.openCapture("Allow camera access to photograph a receipt.", ready);
        });
        camera = activity.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
            File captured = photo;
            photo = null;
            if (captured == null) return;
            if (result.getResultCode() == Activity.RESULT_OK) {
                inbox.photo(photoUri(captured), ready, captured::delete);
            } else {
                captured.delete();
            }
        });
    }

    void open() {
        if (photo != null) return;
        // This also takes the app to Capture when the user cancels the native camera.
        inbox.openCapture(null, ready);
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            launchCamera();
        } else {
            permission.launch(Manifest.permission.CAMERA);
        }
    }

    void save(Bundle state) {
        if (photo != null) state.putString(PHOTO_STATE, photo.getAbsolutePath());
    }

    private void launchCamera() {
        try {
            File directory = activity.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
            if (directory == null) throw new IOException("Camera storage is unavailable");
            photo = File.createTempFile("moneta-receipt-", ".jpg", directory);
            Uri uri = photoUri(photo);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("Receipt photo", uri));
            camera.launch(intent);
        } catch (IOException | ActivityNotFoundException | IllegalArgumentException | SecurityException error) {
            if (photo != null) photo.delete();
            photo = null;
            inbox.openCapture("Could not open the camera. You can still upload a photo.", ready);
        }
    }

    private Uri photoUri(File file) {
        return FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
    }
}
