// Pure camera maths, kept free of three.js so it can be unit-tested.

const DEG = Math.PI / 180;

/**
 * Distance at which a box of `width` x `height` fills the given share of the
 * viewport, for a perspective camera with vertical field of view `vFovDeg`.
 */
export function fitDistance(
  width: number,
  height: number,
  vFovDeg: number,
  aspect: number,
  fillW = 0.86,
  fillH = 0.86,
): number {
  const vHalf = (vFovDeg * DEG) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const byHeight = height / (2 * Math.tan(vHalf) * fillH);
  const byWidth = width / (2 * Math.tan(hHalf) * fillW);
  return Math.max(byHeight, byWidth);
}

/** Camera azimuth in whole degrees, 0 to 359, where 0 is the front view. */
export function azimuthToDegrees(radians: number): number {
  const deg = Math.round(radians / DEG) % 360;
  // "+ 0" turns a negative zero into a plain zero.
  return (deg < 0 ? deg + 360 : deg) + 0;
}

/** Shortest signed turn from one angle to another, in radians. */
export function shortestTurn(from: number, to: number): number {
  let delta = (to - from) % (2 * Math.PI);
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function formatDegrees(deg: number): string {
  return `${String(deg).padStart(3, '0')}°`;
}
