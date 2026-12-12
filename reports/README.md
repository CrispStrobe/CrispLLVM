# reports/

Qualification reports are produced by CI (`llvm-01-qualification` artifact of the
`build` workflow) and are copied here only when a result is cited as release
evidence, together with the run URL and commit they came from.

## LLVM-03 device runs

The manual harness runs the two-file C cases and the complete IndexedDB
suite in a browser you open yourself. It serves an extracted pack and its
adapter on two separate IPv4 loopback ports. Node 22.12 or newer is enough
on the host. This mode loads no Playwright dependency.

For example, on a Mac with the release extracted in `pkg/`, run

```sh
node tests/browser/qualify.mjs pkg --manual mac-safari --report-dir mac-safari-run
```

1. Open the printed URL in the browser under test. Keep the tab in the
   foreground. The host label is your choice. Use a new output directory
   and avoid personal details in the label.
2. Wait for both reports. After the online tests the browser installs the
   pack. Node closes the package server and the page reloads. The browser
   must fail to fetch the manifest, compile offline and detect damage. Node
   restarts the server before the recovery page reloads and reinstalls.
3. Check `llvm01-mac-safari.json` and `offline-mac-safari.json` in the
   output directory. Both must pass and match the published manifest hash.
   Review the observed user agent, WebDriver signal, operator label, OS and
   real browser version before citing the device. The label is self-reported.
   An automated test of this protocol provides no native Safari or mobile
   receipt. Nothing is uploaded.

The default run measures 20 cold starts and 20 warm builds. Every measured
artifact must match the online original at `-O0`. Use `--samples 1` for a
quick check. Runs below 20 samples carry `operator.shortRun: true`.
The timeout is 900 seconds per phase. Use `--timeout` to change it. A timeout
or early failure can leave an incomplete pair. The test uses a unique
`crispllvm-t7-` IndexedDB database and requires `indexedDB.databases()`.
A successful run removes the test database. Closing the browser mid-run may
leave that database on the test origin.


### Validate a receipt pair

Supply the SHA-256 pin from the reviewed release (not from the receipts),
and the exact extracted manifest. The verifier checks the manifest bytes,
the matching session and package, all 25 named cases, artifact identity,
install inventory, cold/warm sample counts and timing quantiles, and retry
accounting. It prints a JSON comparison summary. For example, with v0.4.0:

```sh
node tests/browser/verify-manual.mjs pkg/manifest.json \
  a923bbc6d0b2973dea97632080d31050e5ca03d1e05309c1741fc7869ec08987 \
  mac-safari-run/llvm01-mac-safari.json mac-safari-run/offline-mac-safari.json
```

The normal command requires at least 20 cold and 20 warm samples and an
explicitly false WebDriver flag. Use `--allow-smoke` to validate short or
automated reports structurally without treating them as device evidence.
The flag `eligibleForDeviceReview` is **not** device authentication: the
operator must still verify the actual OS, browser and device independently.
Only compare timing summaries for the same manifest, fixture and sample count.
Synthetic controls are available with
`node tests/browser/verify-manual.test.mjs` (no compiler pack required).

### USB-connected Android device

With an authorized test device, forward **both** printed ports using
`adb reverse`. Set `APP` to the port in the printed URL and `PACK` to the
separately printed package port. Use unused ports on the device.

```sh
adb reverse --no-rebind tcp:$APP tcp:$APP
adb reverse --no-rebind tcp:$PACK tcp:$PACK
```

Open the original loopback URL on the device. Keep both forwards until
the run finishes. Remove only the forwards created for this test.

```sh
adb reverse --remove tcp:$APP
adb reverse --remove tcp:$PACK
```

The harness does not expose a LAN listener or set up an iOS tunnel.

### Harness regression check

With Playwright and Chromium installed, run
`node tests/browser/manual.test.mjs pkg`. Optional arguments after the pack
are a Chromium executable path and a sample count. The test checks all four
navigations, the 25 checks, receipt metadata and isolation of an unrelated
database, then removes its temporary reports.
