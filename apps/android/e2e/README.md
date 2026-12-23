# Android capture regression

Use the shared `atlas_test` AVD in read-only mode. The debug APK connects over `adb reverse`
to a temporary loopback archive on the host. Fixtures are synthetic and file into that archive.
This exercises the app's session handling with a local test sign-in. Pocket ID and its passkey
require a separate check against the live sign-in screen.

From the repo root, use Node 24 and the Android SDK. Use a fresh, dedicated emulator session since
the harness installs a debug APK and points it at the temporary server.

```sh
source ~/android-sdk/env.sh
VITE_MONETA_GIT_SHA=moneta-harness-a npm run build
npm run android:build:debug
emulator -avd atlas_test -port 5570 -read-only -no-snapshot -no-window -no-audio -camera-back virtualscene
```

Then, from a second terminal:

```sh
node apps/android/e2e/capture.mjs emulator-5570
```

The run uses Files and the Android share sheet to deliver a PDF to a stopped app and a PDF/image
batch to a running app. It checks that the shared filenames and bytes survive filing, that the
session survives restart, and that Settings reports the installed APK version. It invokes the
published shortcut's intent, takes a photo with the emulated rear camera and checks the archive.

- `adb push` alone does not index a document in Downloads. The harness requests a media scan.
- The Android share sheet initially displays only its first row of apps. Expand it before looking
  for Moneta. `dumpsys shortcut` reports manifest shortcuts even when `cmd shortcut get-shortcuts`
  only prints `Success`.
- The cold-share check is sensitive to double delivery. Capacitor invokes `onNewIntent` with the
  initial intent during activity creation, before Moneta's capture launchers are ready.
- The restart check backgrounds Moneta first so `onStop` can flush the WebView cookies before adb
  stops the process. Force-stopping a foreground app skips that lifecycle callback.
