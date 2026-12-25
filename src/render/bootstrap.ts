export const LOGICAL_WIDTH = 1280;
export const LOGICAL_HEIGHT = 720;
export const ALABASTER_FLOOR = '#EFECE6';

export interface CanvasHandle {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  resize: () => void;
  clear: () => void;
  destroy: () => void;
}

export function watchDevicePixelRatio(onChange: () => void): () => void {
  let media: MediaQueryList;
  let stopped = false;

  const arm = (): void => {
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    media.addEventListener('change', handleChange);
  };
  const handleChange = (): void => {
    media.removeEventListener('change', handleChange);
    if (stopped) return;
    arm();
    onChange();
  };

  arm();
  return () => {
    stopped = true;
    media.removeEventListener('change', handleChange);
  };
}

export function createCanvasBootstrap(canvas: HTMLCanvasElement): CanvasHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D rendering context');
  }

  const clear = (): void => {
    ctx.fillStyle = ALABASTER_FLOOR;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  };

  const resize = (): void => {
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const scale = Math.min(
      window.innerWidth / LOGICAL_WIDTH,
      window.innerHeight / LOGICAL_HEIGHT,
    );
    const cssWidth = Math.max(1, Math.floor(LOGICAL_WIDTH * scale));
    const cssHeight = Math.max(1, Math.floor(LOGICAL_HEIGHT * scale));

    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    canvas.height = Math.max(1, Math.round(cssHeight * dpr));

    ctx.setTransform(
      canvas.width / LOGICAL_WIDTH,
      0,
      0,
      canvas.height / LOGICAL_HEIGHT,
      0,
      0,
    );
    clear();
  };

  window.addEventListener('resize', resize);
  const stopWatchingDpr = watchDevicePixelRatio(resize);
  resize();

  return {
    canvas,
    ctx,
    resize,
    clear,
    destroy: () => {
      window.removeEventListener('resize', resize);
      stopWatchingDpr();
    },
  };
}
