# Mobile security: OWASP MASVS mapping and native test plan

> Archived evidence. The mobile builds and device checks are retired.

**Status:** candidate mapping and test plan for [#176](https://github.com/erritum-poc-ai/abs-explorer/issues/176). This is **not a MASVS verification, assessment or compliance claim**. The first public release is web only (see the [private staging review scope](private-staging-review-scope.md)). Android and iOS exist only as test builds: the [Android verification APK](android-verification.md) is signed with the template debug certificate, and the [iOS simulator build](ios-verification.md) is unsigned. Before any native release, the security owner (unassigned) must confirm this mapping against the production-signed binaries, complete the manual device pass below and record redacted evidence under `docs/evidence/`.

References: [OWASP MASVS](https://mas.owasp.org/MASVS/) v2.1.0 controls and [OWASP MASTG](https://mas.owasp.org/MASTG/) test IDs, taken from the MASTG repository in December 2026. Most of the current MASTG v2 tests are still marked beta, and the older v1 tests (for example MASTG-TEST-0001) are deprecated, so only v2 IDs are listed. Re-check the IDs when MASTG publishes a new release.

## What the native app does

These facts decide which controls apply. Re-check them whenever the app changes.

| Property | Native behaviour today | Evidence |
| --- | --- | --- |
| Data | Public ABS statistics, bundled as snapshots at build time. No personal data, accounts or user content. | `apps/explorer/data`, [security baseline](security.md) V14 |
| Network | App code makes no network requests. ABS source links call `Linking.openURL`, which hands an allowlisted `https://` ABS URL to the system browser. | `trustedAbsUrl` in `packages/core/src/domain.ts`, `apps/explorer/src/App.tsx` |
| Storage | No storage, preferences, database, keychain or file APIs. CSV download is web only. | `download()` returns early unless `Platform.OS === 'web'` |
| Clipboard | "Copy chart link" is web only. Native has no pasteboard use. | `App.tsx` renders the button only on web |
| Deep links | Expo registers the `abs-explorer` custom scheme. Native ignores URL parameters; only the web build reads `?series`, `start` and `end`, and it validates them. | `initialView()` reads `window.location` only on web |
| WebViews | None. | No WebView dependency in `apps/explorer/package.json` |
| Cryptography and authentication | None in the app. | — |
| Analytics, ads, crash reporting | None. Verification builds also set `EXPO_NO_TELEMETRY=1`. | No such dependency in `apps/explorer/package.json` |
| Permissions | None requested by app code. The Expo prebuild template adds defaults (see [template defaults to review](#template-defaults-to-review)). | Expo template `expo-template-bare-minimum@58.0.38` |
| Platform versions | React Native 0.88 defaults to Android `minSdk` 24 (Android 7.0) and `targetSdk` 36. The Expo template sets iOS deployment target 16.4. Confirm both in the generated project before a release. | `react-native` Gradle version catalogue, Expo template Podfile |

## MASVS mapping

"Applies" means the control is relevant and needs evidence. "N/A" means the app has no feature the control covers. Each N/A depends on the facts above and must be re-assessed if that feature is added.

| Control | Applies? | Rationale and current evidence | MASTG tests (Android / iOS) |
| --- | --- | --- | --- |
| **MASVS-STORAGE-1** Securely store sensitive data | N/A | The app holds no sensitive data and writes nothing; bundled data is public. Confirm on a device that no files are written outside the app bundle. | Confirm with 0207 and 0200 / 0301 and 0299 during the manual pass |
| **MASVS-STORAGE-2** Prevent leakage of sensitive data | Applies (low) | Logs and backups must not carry anything unexpected. The app has no logging calls; React Native may log errors. Backup settings come from the Expo template. | 0203, 0231, 0262, 0216 / 0296, 0297, 0215, 0298 |
| **MASVS-CRYPTO-1** Strong cryptography | N/A | No cryptography in the app. TLS is provided by the operating system for the system browser. MobSF reports weak crypto API use in bundled libraries; review any such finding. | 0221, 0232, 0204 / 0210, 0211, 0311 (only if MobSF flags app-reachable code) |
| **MASVS-CRYPTO-2** Key management | N/A | No keys. Hardcoded-key checks still help catch an accidental embedded secret. | 0212 / 0213, 0214 |
| **MASVS-AUTH-1/2/3** Authentication, local authentication, step-up | N/A | No accounts, sign-in, biometrics or sensitive operations. | — |
| **MASVS-NETWORK-1** Secure all network traffic | Applies | The app makes no requests, but the platform config must still forbid cleartext so a future change cannot add it silently. Check Android cleartext settings and iOS ATS exceptions in the release build. | 0235, 0233, 0286, 0236 / 0322, 0342, 0321 |
| **MASVS-NETWORK-2** Identity pinning | N/A | There are no app-controlled endpoints. Outbound links open in the system browser, which does its own TLS validation. | — |
| **MASVS-PLATFORM-1** Secure IPC | Applies | The launcher activity is exported (required), and the `abs-explorer` scheme lets any app or web page open the app. Native must ignore or validate link input and must not expose other components. | 0364, 0365, 0366, 0394, 0393 / 0370, 0371 |
| **MASVS-PLATFORM-2** Secure WebViews | N/A | No WebViews. MobSF flags WebView use if a dependency adds one. | — |
| **MASVS-PLATFORM-3** Secure UI | Applies (low) | No sensitive screens, so screenshot protection and keyboard-cache controls are not needed. The overlay permission from the template should be removed. | 0258, 0340 / 0313 |
| **MASVS-CODE-1** Up-to-date platform | Applies | Minimum and target SDK versions come from React Native and Expo. Record them for each release. | 0245 / — |
| **MASVS-CODE-2** Enforced updates | N/A | Data is public and has no security impact if stale. Each build shows its snapshot dates. | — |
| **MASVS-CODE-3** No known-vulnerable components | Applies | `security:audit` and OSV-Scanner cover the JavaScript lockfile. Native libraries pulled in by prebuild (Gradle, CocoaPods) are not yet scanned. | 0272, 0274 / 0273, 0275 |
| **MASVS-CODE-4** Validate untrusted input | Applies | Deep-link input (native) and share URLs (web) are the only external input. Native ignores the parameters; the web parser validates them (unit tests in `tests/`). Source links are allowlisted. | 0394 / 0370 |
| **MASVS-CODE** binary hardening (PIC, stack canaries, ARC) | Applies | Release native code should keep the toolchain defaults. MobSF reports these from the binaries. | 0222, 0223 / 0228, 0229, 0230 |
| **MASVS-RESILIENCE-1** Platform integrity (root/jailbreak) | N/A | Public read-only data. There is nothing to protect from a compromised device, and detection would hurt accessibility without lowering risk. | — |
| **MASVS-RESILIENCE-2** Anti-tampering | Applies (signing only) | Only correct release signing is needed: debuggable must be off and the signature scheme current. Repackaging protection is N/A. | 0224, 0225, 0226 / 0220, 0261 |
| **MASVS-RESILIENCE-3** Anti-static analysis | N/A | Nothing confidential in the bundle; the source is public. Debug symbols in release native libraries are a size and hygiene check only. | 0288 / 0219 |
| **MASVS-RESILIENCE-4** Anti-dynamic analysis | N/A | No secrets or business logic to protect. | — |
| **MASVS-PRIVACY-1** Minimise access to data and resources | Applies | No permissions are needed. The template's default permissions should be removed before release. | 0254, 0318 / 0360, 0362 |
| **MASVS-PRIVACY-2** Prevent user identification | Applies (low) | No identifiers, analytics or trackers. MobSF reports known tracker libraries. | 0206 / 0281 |
| **MASVS-PRIVACY-3** Transparency | Applies (store listing) | Store privacy labels (Google Play data safety, Apple privacy nutrition label and privacy manifest) must say "no data collected". An owner or legal decision before a native release. | — |
| **MASVS-PRIVACY-4** User control over data | N/A | No user data is collected or stored. | — |

**Suggested target:** MASVS L1-equivalent coverage for STORAGE-2, NETWORK-1, PLATFORM-1/3, CODE-1/3/4, RESILIENCE-2 (signing) and PRIVACY-1/2/3. MASVS-RESILIENCE (the "R" profile) is not recommended for this app. The security owner should confirm this.

### Template defaults to review

The native project is generated on the runner from `expo-template-bare-minimum@58.0.38`. Expo config plugins then apply `apps/explorer/app.json`. The template's defaults include:

- Android permissions `SYSTEM_ALERT_WINDOW`, `VIBRATE` and `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` (up to API 32). The app needs none of them. Before a native release, consider blocking them in the app config (for example with Expo's `android.blockedPermissions`) and confirm with MASTG-TEST-0254.
- `android:allowBackup`. The template sets `false`, but Expo's config plugin can override it from `app.json`. Check the generated manifest.
- iOS ATS sets `NSAllowsArbitraryLoads` to `false` and `NSAllowsLocalNetworking` to `true`. Local networking is a development convenience; check whether it should be removed from release builds (MASTG-TEST-0322).
- The Android `debug` manifest allows cleartext for Metro. It must not reach the release variant (MASTG-TEST-0235).
- The verification APK is signed with the Android debug certificate on purpose. MobSF will report this as High. It is expected for the test build and does not apply to a production-signed release.

## Automated static check (MobSF)

Both verification workflows have a `static_scan` job. After the build job uploads its test-only artefact, it:

1. Runs on `ubuntu-latest`. iOS needs this too, because GitHub's macOS runners have no Docker.
2. Downloads that run's artefact. The iOS `.app` zip is repackaged into the `Payload/` IPA layout MobSF expects. It is still an unsigned simulator build.
3. Pulls MobSF **v4.7.1** pinned by its multi-architecture index digest, `opensecurity/mobile-security-framework-mobsf@sha256:1b45341273da0e3e520a979903b5c75a5814d165e31e3093fe20540ae70dec96`. On 17 December 2026 this digest was checked against both the Docker Hub tag listing and the registry manifest for `v4.7.1`, the latest GitHub release of MobSF at that time.
4. Starts the container with `--network none`, `--cap-drop ALL`, `no-new-privileges` and the artefact mounted read-only. The REST API is reached with `docker exec` on the container's own loopback interface, so no port is published. The API key is random for each run and is passed through the environment, not the command line. MobSF's domain-malware lookup is also disabled; with no network the container cannot make external lookups.
5. Uploads, scans and fetches MobSF's scorecard. `tools/native-static-scan.mjs` prints only the MobSF version, the count of findings per severity (High, Warning, Info, Secure, Hotspot), counts per fixed section name, MobSF's heuristic score and the number of tracker libraries. Finding titles, descriptions, file paths and the raw report are never printed or uploaded.

**Limits:**

- The workflows are manual and run only on `main`, with read-only `contents` permission, `persist-credentials: false` and no secrets or environments. Fork PRs cannot trigger them.
- The check is **informational** and has **not yet run on a hosted runner**. It fails only if the scan cannot complete. After the first run, the security owner should triage the counts by running MobSF locally on the same artefact (kept for seven days) and record accepted findings. A gate could then fail on new High findings. Until a run passes, the verify summary row "Penetration testing and native security testing" stays "Not configured".
- The digest pins the image content, not its trustworthiness. MobSF images are not signed, so there is no signature or provenance to verify. The pin is not updated automatically: refresh it by hand from a MobSF GitHub release, check the registry digest, and update both workflows together (`tests/native-static-scan.test.mjs` checks they match).
- MobSF scans debug-signed or simulator builds, not production-signed release binaries, and it does not cover native dependency CVEs (MASTG-TEST-0272/0273). A static scan does not replace the manual pass below.

## Manual device test checklist

**Proposed device matrix (owner to confirm):** the oldest supported and the current major version on each platform. On current defaults that is Android 7.0 (API 24) and the latest stable Android on an x86_64 emulator or device, and iOS 16.4 and the latest iOS on a simulator. Signing, backup and keychain behaviour need a physical device with a signed build once one exists. For each run, record the workflow run, artefact SHA-256, device or emulator model and OS version.

Use only the test artefacts, approved devices and your own network. Do not intercept traffic from other people or other apps. Store raw captures privately.

| # | Check | How | Expected | MASTG |
| --- | --- | --- | --- | --- |
| 1 | Release build is not debuggable | Android: `aapt dump badging` and `adb shell run-as dev.abs.explorer.verification` (should fail). iOS signed build: no `get-task-allow` entitlement. | Not debuggable | 0226 / 0261 |
| 2 | Signature | `apksigner verify --print-certs`. A production build uses a v2+ scheme and no debug certificate. | Debug certificate only on test builds | 0224, 0225 / 0220 |
| 3 | No app-initiated network traffic | Route the device through an intercepting proxy you control. Launch the app, browse the catalogue, open several series and change ranges. | No requests from the app | 0236 / — |
| 4 | Cleartext blocked | Inspect the merged release manifest or network security config, and Info.plist ATS keys. | No cleartext, no arbitrary loads | 0235 / 0322, 0342 |
| 5 | External links | Tap each ABS source link. | Opens the system browser on an `https://*.abs.gov.au` URL; no in-app browser | 0233 / 0321 |
| 6 | Deep links | Android: `adb shell am start -a android.intent.action.VIEW -d 'abs-explorer://x?series=../../etc&start=9999'`. iOS: `xcrun simctl openurl booted 'abs-explorer://x?series=%00'`. Try long, malformed and unknown paths. | App opens on the catalogue or stays put; no crash, no parameter applied | 0394 / 0370, 0371 |
| 7 | Exported components | `aapt dump xmltree` on the manifest, or the MobSF manifest section counts. | Only the launcher activity is exported | 0364–0366 |
| 8 | Storage | Rooted emulator (`adb root`) or `xcrun simctl get_app_container booted dev.abs.explorer.verification data`. List files before and after use. | Nothing beyond framework caches; no user data | 0207, 0200 / 0301, 0299 |
| 9 | Logs | `adb logcat --pid=<pid>` or Console/`log stream` filtered to the app while using it. | No stack traces with internal paths, no unexpected data | 0203 / 0296 |
| 10 | Backups | Android: check `allowBackup` and data extraction rules. iOS: check that files in step 8 hold nothing worth excluding. | Backup holds nothing sensitive | 0216, 0262 / 0215 |
| 11 | Permissions | Settings → App info / Privacy. Watch for runtime prompts during use. | No permissions requested or granted | 0254 / 0360 |
| 12 | Clipboard and screenshots | Use the app, then background it and check the app switcher. Check that nothing is read from or written to the clipboard. | Only public data visible; no pasteboard use | 0289 / 0276, 0290 |
| 13 | Accessibility | Use TalkBack/VoiceOver on the catalogue, chart and data table. | Labels present; nothing sensitive exposed | 0403 |

Record results in a new file under `docs/evidence/` (for example `mobile-security-YYYY-MM.md`): date, tester role, build and hash, device matrix, pass/fail per row and follow-up issues. Redact device serials, account names, email addresses and network details, and do not commit screenshots or raw captures. Track any security finding as a private security advisory, as described in the [penetration test scope](penetration-test-scope.md#findings-tracking).
