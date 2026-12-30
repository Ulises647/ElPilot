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
 * Result of `inspectHand()`, normalizing finger extensions and pinch distances relative to hand size.
 * @typedef {Object} HandInspection
 * @property {number} palmX - Mirrored palm center X in `[0, 1]`.
 * @property {number} palmY - Palm center Y in `[0, 1]`.
 * @property {number} size - Reference hand size in normalized viewport units.
 * @property {boolean} indexUp - Whether the index finger is extended.
 * @property {boolean} middleUp - Whether the middle finger is extended.
 * @property {boolean} ringUp - Whether the ring finger is extended.
 * @property {boolean} pinkyUp - Whether the pinky finger is extended.
 */

/**
 * A video/tracker frame emitted by the tracking pipeline.
 * @typedef {Object} TrackerFrame
 * @property {number} timestampMs - Frame timestamp in milliseconds on the window clock.
 * @property {DetectedHand[]} hands - Detected hands in the frame (unmirrored).
 */

/**
 * A command event emitted by the gesture engine to the desktop/presentation bridge.
 * @typedef {Object} CommandEvent
 * @property {string} type - Command identifier (e.g. `"click"`, `"drag"`, `"scroll"`, `"slide"`, `"pause"`).
 * @property {number} [x] - Mirrored screen X coordinate in `[0, 1]`.
 * @property {number} [y] - Screen Y coordinate in `[0, 1]`.
 * @property {number} [delta] - Signed step or scroll delta.
 */
