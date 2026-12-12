import { formatDegrees } from './framing';

const DEG = Math.PI / 180;
/** Width of one degree on the scale, in CSS pixels. */
const PX_PER_DEG = 3.4;

/**
 * The angle scale under the figure. It shows where the camera stands around
 * the figure and can be dragged like a tape measure to turn the view.
 */
export class AngleDial {
  /** Called with the turn the visitor asked for, in radians. */
  onTurn: (radians: number) => void = () => {};
  /** Called with -1 or 1 for a keyboard step, 0 for "back to the front". */
  onStep: (direction: -1 | 0 | 1) => void = () => {};

  private readonly context: CanvasRenderingContext2D | null;
  private degrees = 0;
  private shown = -1;
  private width = 0;
  private height = 0;
  private ink = '#17191b';
  private dragX: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly tape: HTMLCanvasElement,
    private readonly value: HTMLElement,
  ) {
    this.context = tape.getContext('2d');

    root.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      this.dragX = event.clientX;
      root.setPointerCapture(event.pointerId);
    });
    root.addEventListener('pointermove', (event) => {
      if (this.dragX === null) return;
      const dx = event.clientX - this.dragX;
      this.dragX = event.clientX;
      // The scale follows the finger, so the reading falls as it moves right.
      if (dx !== 0) this.onTurn((-dx / PX_PER_DEG) * DEG);
    });
    const release = (): void => {
      this.dragX = null;
    };
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);

    root.addEventListener('keydown', (event) => {
      if (event.target !== root) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') this.onStep(-1);
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') this.onStep(1);
      else if (event.key === 'Home') this.onStep(0);
      else return;
      event.preventDefault();
    });

    new ResizeObserver(() => this.measure()).observe(tape);
    this.measure();
  }

  /** Shows a camera angle, given in radians. */
  set(radians: number): void {
    const degrees = (((radians / DEG) % 360) + 360) % 360;
    if (Math.abs(degrees - this.degrees) < 0.02) return;
    this.degrees = degrees;
    const whole = Math.round(degrees) % 360;
    if (whole !== this.shown) {
      this.shown = whole;
      this.value.textContent = formatDegrees(whole);
      this.root.setAttribute('aria-valuenow', String(whole));
      this.root.setAttribute('aria-valuetext', `${whole}°`);
    }
    this.draw();
  }

  /** Re-reads the text colour, after the finish (and so the theme) changed. */
  refresh(): void {
    this.ink = getComputedStyle(this.root).color || this.ink;
    this.draw();
  }

  private measure(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    this.width = this.tape.clientWidth;
    this.height = this.tape.clientHeight;
    this.tape.width = Math.max(1, Math.round(this.width * ratio));
    this.tape.height = Math.max(1, Math.round(this.height * ratio));
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.refresh();
  }

  private draw(): void {
    const context = this.context;
    if (!context || this.width === 0) return;
    const { width, height, degrees } = this;
    const centre = width / 2;
    context.clearRect(0, 0, width, height);
    context.fillStyle = this.ink;
    context.font = '500 9px "Plex Mono", ui-monospace, monospace';
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';

    const span = centre / PX_PER_DEG + 5;
    const first = Math.ceil((degrees - span) / 5) * 5;
    for (let mark = first; mark <= degrees + span; mark += 5) {
      const x = Math.round(centre + (mark - degrees) * PX_PER_DEG) + 0.5;
      const major = mark % 45 === 0;
      const medium = mark % 15 === 0;
      context.globalAlpha = major ? 0.9 : medium ? 0.6 : 0.34;
      context.fillRect(x - 0.5, 0, 1, major ? 17 : medium ? 11 : 6);
      if (major) {
        context.globalAlpha = 0.62;
        context.fillText(formatDegrees(((mark % 360) + 360) % 360).slice(0, 3), x, height - 4);
      }
    }
    context.globalAlpha = 1;
  }
}
