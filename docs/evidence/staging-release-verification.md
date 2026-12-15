# Private web staging release evidence

Evidence reviewed on 2026-12-11 for [release blocker #31](https://github.com/erritum-poc-ai/abs-explorer/issues/31). The scope is the private staging web app, **not** a public release or native release sign-off.

| Control | Evidence and limit |
| --- | --- |
| Private staging deployment | The [latest verified deployment](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48712298553) checked the signed archive and inventory before deployment. Signed-out requests remained blocked. |
| Built artifact integrity and inventory | The verified archive had three files and 21 bundle-attributed npm packages. No source maps shipped. Provenance and the signed inventory cover this build and not unrelated external assets. See the [inventory verification record](https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7609737862). |
| Rollback | The [supervised rollback drill](https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7607686238) restored a known-good build and passed signed-out Access and authenticated chart checks. This does not make every deployment recoverable or establish a backup retention policy. |
| Archive recovery | Downloaded the [signed staging archive](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48716646644), verified both attestations and restored four files into an empty local directory. The web smoke passed against the recovered files with the archived browser headers applied. This was a local restore, not a deploy or a backup of user data. |
| Manual alerting | The owner received email for the [intentionally failing notification drill](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48696385243). No authenticated probe was run during that drill. |
| Independent staging review | Completed Checks 1–6 on private staging (`ac71e2b` / `e25cc6cd`) with no findings in the tested scope; see the [private staging security review report](private-staging-security-review.md). Automated checks ran in Chrome via Hermes after `@erritum` signed in. Formula-prefixing on adversarial CSV rows, live external ABS links, and current-build rollback were not executed during this review. |
| Scheduled monitoring and alerts | A [scheduled monitor run](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48844650887) passed the signed-out and authenticated checks. Scheduled failure delivery still needs the [separate alert drill](../private-staging-review-scope.md#scheduled-alert-drill). |

## Initial synthetic timing sample

The monitor runs on GitHub-hosted Chromium and times navigation and the first chart flow, including searching for and opening the CPI series. These seven manual runs cover more than one staging build. They are a small staging sample, not production telemetry, a representative-device benchmark, or an uptime SLA. Each passed its series switch and reported no uncaught browser errors; this is not an app-wide error rate.

| Hosted run | Homepage DOM ready (ms) | First chart flow (ms) |
| --- | ---: | ---: |
| [48695453964](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48695453964) | 652 | 796 |
| [48698277860](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48698277860) | 446 | 568 |
| [48698473306](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48698473306) | 306 | 475 |
| [48702803555](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48702803555) | 367 | 570 |
| [48704057311](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48704057311) | 329 | 491 |
| [48707333071](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48707333071) | 953 | 1199 |
| [48712527608](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48712527608) | 678 | 832 |

Nearest-rank p75: **678 ms** for homepage DOM ready and **832 ms** for the first chart flow. The sample predates the check that waits for a visible SVG mark; future measurements include that wait. Compare timing only under like-for-like run and device conditions before adopting the [proposed performance target](../operations.md).

## Outstanding release sign-off

- Complete the independent private staging review (recorded in [the staging review report](private-staging-security-review.md) — confirm owner sign-off and any remaining follow-ups).
- Confirm a scheduled failure alert reaches the intended operator. If GitHub does not deliver scheduled runs consistently, review a separate monitored scheduler or uptime provider before relying on it for release.
- The [Android verification build](../android-verification.md) and standalone emulator smoke passed. The separate [iOS simulator verification build](../ios-verification.md) needs a hosted run and runtime smoke. Confirm native release scope, verify production-signed device builds and applicable access controls, and record recovery and artifact retention for launch. There is currently no persistent application database to restore.
