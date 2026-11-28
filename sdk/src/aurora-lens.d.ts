export declare const VERSION: string;

export type Direction = 'north' | 'south' | 'overhead';

export interface Pose {
  /** Degrees clockwise from north; null when pointing straight up or down. */
  heading: number | null;
  /** Degrees above the horizon (negative = below). */
  pitch: number;
  /** Degrees of camera roll. */
  roll: number;
}

export interface Target {
  bearing: number | null;
  elevation: number | null;
  direction: Direction;
  text: string;
}

export interface Guidance {
  turn: number | null;
  tilt: number | null;
  onTarget: boolean;
  text: string;
  /** The same cue in plain words, for screen readers. */
  speech: string;
}

export interface Theme {
  ink: string; muted: string; accent: string; star: string; shadow: string; font: string;
}

export interface StatusMessage {
  code:
    | 'static' | 'requesting' | 'calibrate-flat' | 'lift' | 'waiting' | 'live' | 'stale' | 'simulated' | 'rotate-portrait'
    | 'unsupported' | 'insecure' | 'denied' | 'front-only' | 'timeout' | 'stopped' | 'ended';
  message: string;
}

export declare const GEOMAGNETIC_POLE: Readonly<{ lat: number; lon: number }>;
export declare const STAR_PATTERNS: ReadonlyArray<{ name: string; points: [number, number][] }>;
export declare const DEFAULT_THEME: Readonly<Theme>;

export declare function compassWord(bearing: number): string;
export declare function auroraBearing(lat: number, lon: number, direction?: Direction, pole?: { lat: number; lon: number }): number | null;
export declare function ovalElevation(latGap: number | null, altitudeKm?: number): number | null;
export declare function auroraTarget(o: { lat: number; lon: number; direction?: Direction; latGap?: number | null; altitudeKm?: number }): Target;
export declare function starPosition(raHours: number, decDeg: number, lat: number, lon: number, time?: number): { azimuth: number; altitude: number };
export declare function poseFromOrientation(angles: { alpha: number; beta: number; gamma: number }, yawOffset?: number): Pose;
export declare function projectToScreen(azimuth: number, altitude: number, pose: Pose, width: number, height: number, fov?: number): { x: number; y: number } | null;
export declare function guidance(target: Pick<Target, 'bearing' | 'elevation'>, pose: Pick<Pose, 'heading' | 'pitch'>, tolerance?: number): Guidance;

export interface OrientationTracker {
  start(): Promise<boolean>;
  stop(): void;
  recalibrate(): void;
  readonly running: boolean;
}
export declare function createOrientationTracker(o?: {
  onPose?: (pose: Pose & { source: 'ios' | 'absolute' }) => void;
  onStatus?: (s: StatusMessage) => void;
  timeoutMs?: number;
  requirePortrait?: boolean;
  target?: EventTarget;
}): OrientationTracker;

export declare function openRearCamera(video?: HTMLVideoElement): Promise<{ stream: MediaStream; track: MediaStreamTrack; stop(): void }>;

export declare function drawCompass(ctx: CanvasRenderingContext2D, width: number, height: number, target: Pick<Target, 'bearing' | 'direction'>, theme?: Theme): void;
export declare function drawOverlay(ctx: CanvasRenderingContext2D, width: number, height: number, o: {
  pose: Pose; target: Partial<Target>; stars?: { lat: number; lon: number; time?: number } | null;
  fov?: number; theme?: Theme; horizon?: boolean;
}): string[] | null;

export interface LensOptions {
  lat: number;
  lon: number;
  direction?: Direction;
  /** Degrees of latitude between the viewer and the visible edge of the oval. */
  latGap?: number | null;
  /** Magnetic declination in degrees, east positive. */
  declination?: number | null;
  stars?: boolean;
  fov?: number;
  altitudeKm?: number;
  theme?: Theme;
  showCue?: boolean;
  /** Read cue changes to screen readers (polite live region, throttled). Default true. */
  announce?: boolean;
  /** After the camera opens, release it if no usable compass reading arrives in this time. */
  timeoutMs?: number;
  /** Flag the pose as possibly out of date (status 'stale') after this long without a reading. Default 10000. */
  staleMs?: number;
}

export interface LensState {
  mode: 'static' | 'live' | 'simulated';
  session: 'idle' | 'starting' | 'aiming' | 'live';
  /** True while the camera session is owned (starting, aiming or live). */
  active: boolean;
  target: Target & { magneticBearing: number | null; magneticEstimate: boolean };
  pose: Pose | null;
  guidance: Guidance | null;
  visibleStars: string[] | null;
  status: StatusMessage;
}

export interface AuroraLens {
  state: LensState | null;
  start(): Promise<boolean>;
  stop(): void;
  set(options: Partial<LensOptions>): void;
  simulate(pose: { heading: number; pitch: number; roll?: number; time?: number } | null): void;
  recalibrate(): void;
  on(type: 'change', fn: (s: LensState) => void): () => void;
  on(type: 'status', fn: (s: StatusMessage) => void): () => void;
  off(type: string, fn: (...args: any[]) => void): void;
  destroy(): void;
  elements: { root: HTMLDivElement; video: HTMLVideoElement; canvas: HTMLCanvasElement; cue: HTMLParagraphElement; speech: HTMLParagraphElement };
}
export declare function createAuroraLens(container: HTMLElement, options: LensOptions): AuroraLens;

declare const AuroraLensSDK: {
  VERSION: typeof VERSION; createAuroraLens: typeof createAuroraLens; createOrientationTracker: typeof createOrientationTracker;
  openRearCamera: typeof openRearCamera; auroraTarget: typeof auroraTarget; auroraBearing: typeof auroraBearing;
  ovalElevation: typeof ovalElevation; starPosition: typeof starPosition; poseFromOrientation: typeof poseFromOrientation;
  projectToScreen: typeof projectToScreen; guidance: typeof guidance; compassWord: typeof compassWord;
  drawCompass: typeof drawCompass; drawOverlay: typeof drawOverlay; STAR_PATTERNS: typeof STAR_PATTERNS;
  GEOMAGNETIC_POLE: typeof GEOMAGNETIC_POLE; DEFAULT_THEME: typeof DEFAULT_THEME;
};
export default AuroraLensSDK;
