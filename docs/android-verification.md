# Android standalone verification

> Archived evidence. The mobile builds and device checks are retired.

This is a build check for [#31](https://github.com/erritum-poc-ai/abs-explorer/issues/31), not Android distribution or production signing. It complements Android Expo Go smoke and JavaScript bundle export: a release-variant APK packages its own bundle instead of loading it from Metro.

Run **Android verification build** from GitHub Actions on `main`. The job uses a frozen pnpm install, provisions pinned Android command-line tools and SDK components (accepting the SDK licenses on the CI runner), uses a pinned Expo SDK 58 prebuild template, and checks the Gradle distribution checksum. It generates native sources only on the runner, appends `(verification)` to the test app's name, and assigns the throwaway package ID `dev.abs.explorer.verification`. The app configuration in the repository is not changed.

The job assembles the `x86_64` release variant, checks that the resulting APK is signed with the template's Android debug certificate, verifies the test package ID, and checks for native libraries and the embedded JavaScript bundle. No deployment identity, production signing credential, Play Store upload, or staging Access policy is involved. The Actions artifact is labelled `android-verification-test-only`, retained for seven days, and is **not** suitable for distribution. A public workflow artifact is not a private credential store.

For a device smoke, install that APK on an approved x86_64 Android emulator, without a Metro connection. Open the catalogue, render the CPI and unemployment charts, change a range, and confirm the data table opens. Record the run, APK hash, emulator version and outcome under #31. A build alone does not establish those runtime results. The [first verified hosted APK](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48722167511) passed the signature and bundle checks. Its [local API 37 emulator smoke](https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7611453698) passed without Metro: CPI rendered, its data table opened, unemployment rendered, and its range changed. The artifact is a debug-signed test build, not a production release APK.

After the build, a separate `static_scan` job downloads the APK and runs a digest-pinned MobSF static scan with no network. Its job summary shows counts only. It is informational and expects a High finding for the debug certificate. See [mobile security](mobile-security.md#automated-static-check-mobsf) for the limits, the MASVS mapping and the manual device checklist.

Still required for a real release: decide which native targets ship, choose a distribution identity and signing policy, build and test production-signed binaries on the intended architectures/devices, and perform applicable independent security verification. An iOS bundle export is not an iOS device or distribution build.
