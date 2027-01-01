// Shared JSDoc type definitions for Handestro's gesture, tracking, and bridge modules.
// This file contains only type-level JSDoc comments and no runtime behavior.

/**
 * A 3D hand landmark `[x, y, z]` in normalized unmirrored MediaPipe coordinates (`[0, 1]` for x/y, depth relative to wrist) or meters in world space.
 * @typedef {[number, number, number?]} Landmark
 */

/**
 * A detected hand from MediaPipe. Inputs are unmirrored; outputs use mirrored screen coordinates.
 * @typedef {Object} DetectedHand
 * @property {Landmark[]} lm - 21 normalized 2D/3D landmarks (`x`, `y` in `[-0.15, 1.15]`).
 * @property {Landmark[]} [world] - Optional 21 3D world landmarks in meters.
 * @property {number} [score] - Detection confidence in `[0, 1]`.
 * @property {string} [handed] - Anatomical handedness label (`"Left"` or `"Right"`).
 */

/**
 * Result of `inspectHand()`. Positions are mirrored screen coordinates, usually in `[0, 1]` and slightly outside it near the image edge.
 * Lengths ending in `Gap`, and `gap`, are relative to the hand size.
 * @typedef {Object} HandInspection
 * @property {number} x - Mirrored X of the index fingertip, or of `guide` when there is one.
 * @property {number} y - Y of the index fingertip, or of `guide` when there is one.
 * @property {{x: number, y: number, blend: number} | null} guide - Estimated tip of a bent pointing finger (mirrored X). `blend` is how much of the estimate is used, above 0 and up to 1.
 * @property {number} palmX - Mirrored X of the palm center.
 * @property {number} palmY - Y of the palm center.
 * @property {number} size - Hand size in image heights.
 * @property {number} gap - Distance from thumb to index fingertip, used for pinches.
 * @property {number} middleGap - Distance from thumb to middle fingertip.
 * @property {number} rawGap - `gap` before the correction for an occluded fingertip.
 * @property {number} projectedGap - Distance from thumb to index fingertip in the 2D image only.
 * @property {boolean} contactAdjusted - Whether the correction made `gap` smaller than `rawGap`.
 * @property {number} far - `0` for a near hand, up to `1` for a small, distant one.
 * @property {boolean} aim - The index finger is pointing.
 * @property {boolean} v - Index and middle fingers form a V.
 * @property {boolean} open - The palm is open.
 * @property {boolean} folded - All fingers are folded.
 * @property {number} tilt - `1` for thumb up, `-1` for thumb down, otherwise `0`.
 * @property {boolean} leftShape - The hand shape allows a left-click pinch.
 * @property {boolean} rightShape - The hand shape allows a right-click pinch.
 * @property {'Left' | 'Right' | 'any'} side - Anatomical hand, or `'any'` if the detector gave no label.
 */

/**
 * The result that `Tracker` passes to `onResult`. Only the main fields are listed.
 * @typedef {Object} TrackerFrame
 * @property {number} ts - Capture time in milliseconds, on the `performance.now()` clock.
 * @property {DetectedHand[]} hands - Detected hands, unmirrored.
 * @property {number} ms - Processing time in the worker, in milliseconds.
 * @property {number} w - Image width in pixels.
 * @property {number} h - Image height in pixels.
 */

/**
 * An event sent to the bridge.
 *
 * - Pointer: `move`, `click`, `right`, `down` and `up` (start and end of a drag), `wheel`.
 * - Slides: `next`, `prev`. Browser navigation: `forward`, `back`.
 * - Two hands: `zoom`, `taskview`, `minimize`, `maximize`.
 * - `pause`: the user asked to stop.
 * @typedef {Object} CommandEvent
 * @property {'move' | 'click' | 'right' | 'down' | 'up' | 'wheel' | 'next' | 'prev' | 'forward' | 'back' | 'zoom' | 'taskview' | 'minimize' | 'maximize' | 'pause'} type
 * @property {number} [x] - Mirrored screen X in `[0, 1]`. Set for `move`, `click`, `right` and `down`.
 * @property {number} [y] - Screen Y in `[0, 1]`. Set for the same events.
 * @property {number} [delta] - Signed scroll steps for `wheel`, `1` (in) or `-1` (out) for `zoom`.
 */
