# Contribute to Handestro

Start with a task you can reproduce. Check for an existing issue or write a short description with expected behavior, platform and a minimal public example. Contributions are welcome in English or Turkish.

## Finding and submitting work

1. Look through the [open issues](https://github.com/Ulises647/Handestro/issues). If someone is already working on a task, coordinate before starting a second implementation.
2. Explain the behavior you want to change and how you will test it. Fork the repository and create a branch for that change.
3. Reproduce the behavior with a small, invented example. Keep the change focused. Include a failing case before a fix when practical.
4. Open a pull request into `main`. Reference the issue, include the verification steps and separate observations from assumptions. The maintainer will review the result against its acceptance criteria.

## Checks by area

| Area | Where to start | Focused check |
| --- | --- | --- |
| Camera selection | `web/camera-picker.mjs` | `python tests/camera_smoke.py` |
| Gestures | `web/signs/index.mjs` | `node --test web/signs/signs.test.mjs` |
| Reader UI | `web/documents.mjs` | `node --test tests/documents.test.mjs tests/reader-hands.test.mjs` |
| Imported files | `web/readers/` | [Generated browser fixtures](web/readers/README.md) |
| Desktop input | `main.go`, `win_windows.go` | `go test -buildvcs=false -count=1 ./...` after the asset setup |

Before you change how the browser and the Go server talk to each other, read the [session protocol](docs/SESSION.md).

For camera checks, install Python Playwright and Chromium with `python -m pip install -r tests/requirements-reader.txt` and `python -m playwright install chromium`. The camera test uses synthetic media devices and workers. It cannot measure camera quality or Windows driver behavior. For physical checks, report the browser, camera category, lighting and observed result. Leave device IDs and images out of reports.

## Useful first contributions

- Correct a label in your language, including the narrow layout and screen-reader name. Update the locale coverage test if a new key is needed.
- Provide a generated example of a PDF, slide or Word layout that renders poorly. Explain what the expected rendering should show.
- Test the one-hand commands with either hand. Include only aggregate counts, camera distance and approximate lighting. Participation is voluntary. Never upload identifiable videos, real user templates or signatures.
- Add a deterministic test of tracking loss, false triggers or cancel behavior. Keep the keyboard and camera-off paths usable.

## Maintaining the contributor tasks

The repository owner can preview the [task list](.github/contributor-tasks.json) from **Actions → Open contributor issues → Run workflow** on `main`. A blank input previews the missing tasks. Entering `HANDESTRO` on a separate manual run creates the missing issues. The importer checks open and closed issues using the task marker or title. It never reopens closed work or assigns a contributor. Check changes to the task list and workflow before running. The importer tests use a simulated API and run with `python -m unittest discover -s tests`.

## Changes

Run the verification commands in the [build guide](docs/BUILDING.md#run-tests). Include a focused change, a test and any limits you observed. The input driver accepts a fixed set of operations. Never add unrestricted key sequences or commands from imported HTML. Keep the local server bound to loopback. Avoid telemetry and network use in the document viewer.

Contribute only work you may distribute under MIT. Identify dependencies, sources and license terms. AI assistance should be reviewed by the contributor. Report sensitive findings privately as described in [SECURITY.md](SECURITY.md).
