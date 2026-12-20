# Ultron Android Native APK Project

This native Android project wraps your Ultron assistant (https://ais-pre-h5gax62zoricf7czsz2hjq-1016347815318.asia-southeast1.run.app) with:
- **Always-on background wake-word service** (`UltronWakeService`) listening for "ultron" even when the app is closed.
- **System Digital Assistant support** (`VoiceInteractionService`) so you can replace Google Assistant in Android Settings -> Apps -> Default apps -> Digital assistant app -> Ultron.
- **Direct hardware flashlight, calling, app launching, and Accessibility bridge**.

## Build the APK (2 Ways)

### Option 1: Free Cloud APK Build via GitHub Actions (No PC Setup Needed)
1. Create a new GitHub repository and upload the contents of `ultron-android/`.
2. Open the **Actions** tab -> **Build Ultron Android APK** -> **Run workflow**.
3. Download **Ultron-Assistant-APK** (`app-debug.apk`) and install it on your phone.

### Option 2: Android Studio
1. Open the `ultron-android` folder in Android Studio.
2. Click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
3. Install `app/build/outputs/apk/debug/app-debug.apk` on your Android phone.

## Phone Setup After Installing APK
1. Open Ultron once and allow **Microphone**, **Camera**, **Phone**, and **Notifications**.
2. Allow **Display over other apps** and set Battery usage to **Unrestricted** so Android does not kill the background "ultron" listener.
3. (Optional, like Siri / Google Assistant) Go to **Android Settings -> Apps -> Default apps -> Digital assistant app** and pick **Ultron**.
