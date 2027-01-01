# Building and testing Handestro

Run commands from the repository root. Use Node 22 or newer, Go 1.24 or newer and tar. The [workflow](../.github/workflows/tests.yml) uses Node 24, Go 1.26 and Python 3.12. The Windows browser edition uses Edge or Chrome and needs no WebView2 SDK.

## Prepare the assets

```sh
node scripts/setup.mjs
```

This stages two official MediaPipe models and the PDF and PowerPoint renderers. The installers verify the [pinned hashes](../scripts/asset-manifest.mjs). Keep the [third-party notices](../NOTICE.md) with any redistributed build. The files are embedded at build time, so rebuild after changing any web or model file.

For offline setup, put `hand_landmarker.task`, `pose_landmarker_lite.task`, `pdfjs-dist-6.5.438.tgz` and `pptx-wasm-1.0.0.tgz` in one directory. The first command checks every file without changing the checkout. If it reports a failure, replace the affected file before proceeding.

```sh
node scripts/check-offline.mjs "path/to/offline assets"
node scripts/setup.mjs "path/to/offline assets"
```

Add `--json` for output that a build tool can read. It lists the four files in the same order, with the status `valid`, `missing`, `mismatched` or `unreadable`. The exit code is 0 only when every file is valid.

```sh
node scripts/check-offline.mjs --json "path/to/offline assets"
```

When every file is valid (exit code 0):

```json
[
  {
    "file": "hand_landmarker.task",
    "status": "valid"
  },
  {
    "file": "pose_landmarker_lite.task",
    "status": "valid"
  },
  {
    "file": "pdfjs-dist-6.5.438.tgz",
    "status": "valid"
  },
  {
    "file": "pptx-wasm-1.0.0.tgz",
    "status": "valid"
  }
]
```

When one file needs replacing (exit code 1), its entry shows why:

```json
  {
    "file": "pdfjs-dist-6.5.438.tgz",
    "status": "mismatched"
  }
```

## Build the Windows x64 browser edition

In PowerShell with 64-bit Go, run the following commands. The first adds the icon and version resources using the .NET Framework converter. It is optional for local testing and required for packaging.

```powershell
node Masaustu/kaynak.mjs
go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o Handestro.exe .
.\Handestro.exe
```

The optional WebView2 shell in [Masaustu](../Masaustu) requires its own SDK and build. The launcher checks for `Panel/Handestro.Panel.exe` beside `Handestro.exe`. Use `.\Handestro.exe --browser` to bypass the shell.

## Preview on Linux or macOS

Run `go run -buildvcs=false .` and open the printed loopback URL, including its private fragment, in Chromium. Keep the terminal open and never share the URL. The desktop driver is simulated. Stop with Ctrl+C.

For a Windows x64 cross-build, use `GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o Handestro.exe .`. On Linux, generating the Windows resources first requires `x86_64-w64-mingw32-windres`.

## Run tests

Start with `node --test web/signs/signs.test.mjs tests/reader-hands.test.mjs` for a camera-free check that needs no downloaded assets. Run the full suite after staging the assets.

```sh
node --test tests/*.test.mjs web/signs/*.test.mjs web/readers/*.test.mjs
go test -buildvcs=false -count=1 ./...
go vet -buildvcs=false ./...
python -m unittest discover -s tests
```

In PowerShell, use an explicit file list for the JavaScript suite.

```powershell
$tests = Get-ChildItem -Path tests,web/signs,web/readers -Filter '*.test.mjs' -File | ForEach-Object FullName
node --test @tests
```

For browser checks, activate a fresh Python 3.12 virtual environment and run the following commands. You can set `CHROMIUM_PATH` to an existing Chromium executable and skip the browser download.

```sh
python -m pip install -r tests/requirements-reader.txt
python -m playwright install chromium
python web/readers/smoke.py
python tests/camera_smoke.py
python tests/documents_layout.py
python tests/area_presets_smoke.py
python tests/locale_smoke.py
python tests/workspaces_smoke.py
```

Set `HANDESTRO_BROWSER_TEST=1` in the environment (PowerShell uses `$env:HANDESTRO_BROWSER_TEST='1'`). Then run `go test -buildvcs=false -count=1 -v -run '^TestBrowserSession$' .` to exercise the embedded site, real hand model, simulated video and panel reloads. A recording driver prevents real desktop input.

With the same setting, `go test -buildvcs=false -count=1 -v -run '^TestBrowserClose$' .` closes the last window without **Exit** after a reload. The browser's close request must end the session after the 4 seconds that a reload may take. The test allows 6 more seconds for an overloaded runner, and stops after 60 seconds in total. It needs no camera or model.

### Gesture module

The [standalone recognizer](../web/signs/README.md) has a separate version. Run `node web/signs/example.mjs` to see generated hand positions produce commands. Import the local module or use `npm pack ./web/signs`. The offline package test runs with `node --test tests/sign-package.test.mjs`.

### Private builds

The public build ships with an empty shelf. If you maintain a private `personal_decks.go`, migrate the two shelf IDs to `deck-1` and `deck-2` and use matching `deck-1.html` and `deck-2.html` files under `Kisisel_Sunumlar` next to the executable. The trusted file digest still has to match. Keep the source overrides, files, labels and digests out of public builds. Camera adapters now follow the deck interface independently of the slot.

## Package and release

1. Set the first line of [CHANGELOG.md](../CHANGELOG.md) to `# X.Y.Z` with the new numeric version. Update the UI, diagnostics, resource versions, panel assembly, documentation and download links. The JavaScript and Python tests check version consistency.
2. Build from a clean checkout with resources and run `python scripts/package_windows.py`. Check `dist/` for the Windows ZIP and its SHA-256 list. The ZIP has a separate list covering the contents. `python scripts/package_windows.py --version` prints the version.
3. Test the candidate branch. For a public release the repository owner pushes a commit to `main` with the exact single-line message `Release Handestro vX.Y.Z`, substituting the version from the changelog.
4. After the Linux, browser and Windows jobs pass, the workflow checks that the tested commit is still at the tip of `main`, the tag is unused and the ZIP matches its checksum. It publishes the Windows job’s tested artifact and checksum. Regular pushes, pull requests and manual test runs skip publication.
5. Download the published archive and verify it against the [instructions](USER_GUIDE.md#verify-the-download). Keep existing releases intact.

## Type definitions

Shared JSDoc types for detected hands, inspection results, tracker frames, and command events are defined in [`web/types.mjs`](../web/types.mjs).
