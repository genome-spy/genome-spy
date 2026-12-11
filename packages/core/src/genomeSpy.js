/**
 * Events that are broadcasted to all views.
 * @typedef {"dataFlowBuilt" | "layout" | "layoutComputed" | "subtreeDataReady"} BroadcastEventType
 */

// These side-effect imports make the default runtime fat for convenience.
import "./data/formats/registerBuiltInFormats.js";
import "./data/sources/lazy/registerBuiltInLazySources.js";
import "./rendering/registerCanvas.js";
import "./rendering/registerSvg.js";
import "./rendering/registerWebGL.js";

export { default } from "./genomeSpyBase.js";
