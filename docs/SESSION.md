# Session protocol

How the browser and the local Go server agree on who controls the computer, and what happens on a pause, a lost hand or a reload.

The server owns the state. Every reply from `POST /api` carries it, and the browser follows. The server side is `hub` in [`main.go`](../main.go). The browser side is `Bridge` in [`web/bridge.mjs`](../web/bridge.mjs), used by [`web/app.mjs`](../web/app.mjs) and [`web/documents.mjs`](../web/documents.mjs).

## The numbers

| Field | What it is for | Changes when |
| --- | --- | --- |
| `session` | Identifies one page load. A late `detach` from an old page carries the old number and is ignored. | Each `hello` adds one. |
| `rev` | Identifies one period of permission. Apart from `hello`, `pause`, `detach` and `quit`, a request with another revision is ignored. | Each arm and each pause adds one. |
| `ticket` | The server's clock, in milliseconds since it started. The browser returns the latest one so the server can tell how old a request is. | Every reply. |
| `seq` | Orders input within one session. An `arm` or `frame` whose number is not higher than the last accepted one is ignored. | The browser adds one per request. |

An `arm` may be at most 1500 ms old and a `frame` at most 500 ms.

## The operations

| Operation | Sent when | Server | Browser |
| --- | --- | --- | --- |
| `hello` | The page starts | Starts a new session with control off and returns the screens | Stores `session`, `rev` and `ticket`, then polls about every 320 ms |
| `poll` | At each interval, unless a recent frame is in flight | Marks the page as alive and returns the state | Applies the state if `rev` changed |
| `arm` | The user turns control on | Sets the mode and adds one to `rev` | Uses the new `rev` for frames |
| `frame` | There is a hand update | Checks age, mode and events, then applies the input. `tracking: false` pauses | Sends one at a time and queues at most a few events |
| `pause` | The user stops, or input is too late to be safe | Releases the pointer, turns control off and adds one to `rev` | Empties its queue before the reply arrives |
| `detach` | The page goes away (`pagehide`) | Pauses and waits 4 seconds for a new `hello` | Stops polling and sends nothing more |
| `quit` | The user exits | Pauses and closes the program without waiting | Stops polling and sends nothing more |

## Why it stopped: `reasonCode`

Each pause has a stable code, such as `hotkey` or `trackingLost`. Decide with `reasonCode`, never with `reason`: that text is a Turkish fallback for display. All the codes are in `stopReasons` in `main.go`, with the English text in `stopText` in [`web/classic-language.mjs`](../web/classic-language.mjs). A test fails if the two lists differ, so change them together.

The browser treats some codes differently:

- `hotkey` and `tray` come from the operator. `operatorPaused` recognizes them, and the coach, studio, theatre and reader stop too.
- `streamStopped` during live control makes the main page wait for the hand again. So does `trackingLost` while the page is already looking for it.

## Three examples

The values are invented.

### F8 during a drag

| Step | Request | State afterwards |
| --- | --- | --- |
| 1 | `frame` `rev: 7`, event `down` | `mode: desktop`, `rev: 7`, dragging |
| 2 | The server sees F8 | The button is released. `mode: off`, `rev: 8`, `reasonCode: hotkey` |
| 3 | `frame` `rev: 7`, event `move`, already on its way | Ignored, because `rev` is old. The reply brings `rev: 8` |
| 4 | none | The browser clears its queue and shows the reason |

### The hand is lost

| Step | Request | State afterwards |
| --- | --- | --- |
| 1 | `frame` `rev: 12`, event `down` | `mode: desktop`, `rev: 12`, dragging |
| 2 | `frame` `rev: 12`, `tracking: false` | The button is released. `mode: off`, `rev: 13`, `reasonCode: trackingLost` |
| 3 | `frame` `rev: 12`, event `up` or `move` | Ignored |

The browser does not wait for its queue here: `interrupt` drops it and sends the loss at once.

### F5

| Step | Request | State afterwards |
| --- | --- | --- |
| 1 | `detach` `session: 3` | The button is released. `mode: off`, `rev: 21`, and 4 seconds to reconnect |
| 2 | Any old `frame` or `arm` | Ignored during those 4 seconds |
| 3 | `hello` from the new page | `session: 4`, `rev: 22`, `mode: off` |
| 4 | A second, late `detach` `session: 3` | Ignored, because the session is now 4 |

Without a `hello` in time, the program closes. Control never comes back by itself after a reload: the user has to turn it on.

## Why a stopped drag cannot resume

Permission belongs to a revision, not to a frame. A pause releases the button and adds one to `rev`, so every frame made before it is out of date, however late it arrives. The only way back is `arm`, which the server accepts only with the current `rev`, a recent `ticket` and control off. After that, a drag needs a new `down`.

## Tests

| Behavior | Test |
| --- | --- |
| Reload, late detach, close deadline and pause codes | [`reload_test.go`](../reload_test.go) |
| Loss of tracking invalidates pending input | `TestLossInvalidatesEveryPendingInput` in [`main_test.go`](../main_test.go) |
| The browser drops its queue on loss, pause and detach | [`tests/bridge.test.mjs`](../tests/bridge.test.mjs) |
| The codes match in Go and JavaScript | [`tests/classic-language.test.mjs`](../tests/classic-language.test.mjs) |

```bash
go test -buildvcs=false -count=1 ./...
node --test tests/bridge.test.mjs tests/classic-language.test.mjs
```

The Go tests need the asset setup from the [build guide](BUILDING.md).
