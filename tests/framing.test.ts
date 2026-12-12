import { describe, expect, it } from 'vitest';
import { azimuthToDegrees, clamp, easeInOutCubic, fitDistance, formatDegrees, shortestTurn } from '../src/framing';

const DEG = Math.PI / 180;

describe('fitDistance', () => {
  it('backs away until the figure fills the asked share of the height', () => {
    const distance = fitDistance(0.5, 1.7, 30, 16 / 9, 0.9, 0.86);
    const visibleHeight = 2 * distance * Math.tan(15 * DEG);
    expect(1.7 / visibleHeight).toBeCloseTo(0.86, 5);
  });

  it('is limited by width on a narrow phone and a wide figure', () => {
    const aspect = 9 / 19.5;
    const distance = fitDistance(1.6, 1.7, 30, aspect, 0.9, 0.86);
    const visibleWidth = 2 * distance * Math.tan(15 * DEG) * aspect;
    expect(1.6 / visibleWidth).toBeCloseTo(0.9, 5);
  });

  it('never brings a larger figure closer', () => {
    expect(fitDistance(0.5, 2, 30, 0.5)).toBeGreaterThan(fitDistance(0.5, 1, 30, 0.5));
  });
});

describe('angles', () => {
  it('reads an angle as whole degrees from 0 to 359', () => {
    expect(azimuthToDegrees(0)).toBe(0);
    expect(azimuthToDegrees(Math.PI / 2)).toBe(90);
    expect(azimuthToDegrees(-Math.PI / 2)).toBe(270);
    expect(azimuthToDegrees(2 * Math.PI)).toBe(0);
    expect(azimuthToDegrees(-0.2 * DEG)).toBe(0);
  });

  it('turns the short way round', () => {
    expect(shortestTurn(350 * DEG, 10 * DEG)).toBeCloseTo(20 * DEG, 9);
    expect(shortestTurn(10 * DEG, 350 * DEG)).toBeCloseTo(-20 * DEG, 9);
    expect(shortestTurn(725 * DEG, 0)).toBeCloseTo(-5 * DEG, 9);
    expect(Math.abs(shortestTurn(0, Math.PI))).toBeCloseTo(Math.PI, 9);
  });

  it('writes three digits and a degree sign', () => {
    expect(formatDegrees(7)).toBe('007°');
    expect(formatDegrees(128)).toBe('128°');
  });
});

describe('helpers', () => {
  it('clamps', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  it('eases from 0 to 1 through the middle', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 9);
    expect(easeInOutCubic(1)).toBe(1);
  });
});
