import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveAtlasShortcut } from '../App';
import { PRESET_DATASETS } from '../data/presets';
import { AtlasRenderer } from './renderer';
import { buildAtlasLayout } from './treemap';

interface RecordedCanvas {
  width: number;
  height: number;
  style: Record<string, string>;
  points: Array<{ x: number; y: number }>;
  drawImages: Array<{ source: unknown; dx: number; dy: number; dw: number; dh: number }>;
  getContext: () => CanvasRenderingContext2D;
  getBoundingClientRect: () => DOMRect;
  toBlob: (cb: (blob: Blob | null) => void, type?: string) => void;
}

function createMockCanvas(initialW = 1280, initialH = 800): RecordedCanvas {
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  const stack: Array<{ tx: number; ty: number; sx: number; sy: number }> = [];

  const canvas: RecordedCanvas = {
    width: initialW,
    height: initialH,
    style: {},
    points: [],
    drawImages: [],
    getBoundingClientRect: () =>
      ({
        left: 0,
        top: 0,
        right: initialW,
        bottom: initialH,
        width: initialW,
        height: initialH,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
    toBlob: (cb, type = 'image/png') => {
      cb(new Blob(['png'], { type }));
    },
    getContext: () =>
      ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        font: '',
        textBaseline: 'alphabetic',
        save() {
          stack.push({ tx, ty, sx, sy });
        },
        restore() {
          const prev = stack.pop();
          if (prev) {
            tx = prev.tx;
            ty = prev.ty;
            sx = prev.sx;
            sy = prev.sy;
          }
        },
        setTransform(a: number, _b: number, _c: number, d: number, e: number, f: number) {
          sx = a;
          sy = d;
          tx = e;
          ty = f;
        },
        translate(dx: number, dy: number) {
          tx += dx * sx;
          ty += dy * sy;
        },
        scale( kx: number, ky: number) {
          sx *= kx;
          sy *= ky;
        },
        clearRect() {},
        fillRect() {},
        strokeRect() {},
        beginPath() {},
        moveTo(x: number, y: number) {
          canvas.points.push({ x: x * sx + tx, y: y * sy + ty });
        },
        lineTo(x: number, y: number) {
          canvas.points.push({ x: x * sx + tx, y: y * sy + ty });
        },
        stroke() {},
        fill() {},
        rect() {},
        roundRect() {},
        clip() {},
        fillText() {},
        measureText(text: string) {
          return { width: text.length * 7 } as TextMetrics;
        },
        drawImage(source: unknown, dx: number, dy: number, dw: number, dh: number) {
          canvas.drawImages.push({ source, dx, dy, dw, dh });
        },
      }) as unknown as CanvasRenderingContext2D,
  };

  return canvas;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AtlasRenderer offscreen atlasCache & PNG export', () => {
  it('pads atlasCache so perimeter pin-ticks are never clipped and adapts to non-16:10 bounds', async () => {
    const createdCanvases: RecordedCanvas[] = [];
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 2,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('document', {
      hidden: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: (tag: string) => {
        if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
        const c = createMockCanvas(300, 150);
        createdCanvases.push(c);
        return c;
      },
    });

    const screenCanvas = createMockCanvas(1280, 800);
    const renderer = new AtlasRenderer(screenCanvas as unknown as HTMLCanvasElement);

    const sim = PRESET_DATASETS.find((d) => d.repo === 'simulator-re')!;
    const layout = buildAtlasLayout(sim, 4800, 3000);
    renderer.setLayout(layout);

    // createdCanvases[0] = minimapCache (336x210), createdCanvases[1] = atlasCache (3232x2032)
    const atlasCache = createdCanvases[1];
    expect(atlasCache.width).toBe(3232);
    expect(atlasCache.height).toBe(2032);
    expect(atlasCache.points.length).toBeGreaterThan(20);

    // Every perimeter pin-tick point must lie strictly within [0, width] x [0, height]
    for (const pt of atlasCache.points) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(atlasCache.width);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(atlasCache.height);
    }

    // Export high-res PNG and verify padded cache maps die body onto centered target rect
    const blob = await renderer.exportDieShotPng({
      repoSlug: 'ieuforu/simulator-re',
      fileCount: layout.files.length,
      languages: layout.languages,
    });
    expect(blob).not.toBeNull();
    const exportCanvas = createdCanvases[2];
    expect(exportCanvas.width).toBe(2400);
    expect(exportCanvas.height).toBe(1560);
    expect(exportCanvas.drawImages).toHaveLength(1);
    const blit = exportCanvas.drawImages[0];
    expect(blit.source).toBe(atlasCache);
    // Expected unpadded die target rect for 4800x3000 inside 2400x1560 export frame:
    // fitScale = 1392 / 3000 = 0.464 -> drawW = 2227, drawH = 1392, drawX = 87, drawY = 56
    expect(blit.dx).toBeLessThan(87);
    expect(blit.dy).toBeLessThan(56);
    expect(blit.dw).toBeGreaterThan(2227);
    expect(blit.dh).toBeGreaterThan(1392);
    expect(blit.dx + blit.dw * 0.5).toBeCloseTo(87 + 2227 * 0.5, 5);
    expect(blit.dy + blit.dh * 0.5).toBeCloseTo(56 + 1392 * 0.5, 5);

    // Switching to a square 4000x4000 layout dynamically resizes atlasCache height instead of cropping at 2000px
    const squareLayout = buildAtlasLayout(sim, 4000, 4000);
    renderer.setLayout(squareLayout);
    expect(atlasCache.width).toBe(3232);
    expect(atlasCache.height).toBe(3232);

    renderer.destroy();
  });
});

describe('resolveAtlasShortcut', () => {
  const baseEvent = {
    key: '0',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
  };

  it('maps unmodified single-key shortcuts when focus is outside editable controls', () => {
    const body = { tagName: 'BODY', isContentEditable: false };
    expect(resolveAtlasShortcut({ ...baseEvent, key: '/' }, body, false)).toBe('search');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'q' }, body, false)).toBe('xray');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'Q' }, body, false)).toBe('xray');
    expect(resolveAtlasShortcut({ ...baseEvent, key: '0' }, body, false)).toBe('fit');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'h' }, body, false)).toBe('zen');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 's' }, body, false)).toBe('save');
  });

  it('ignores Cmd/Ctrl/Alt browser shortcuts (e.g. Cmd+0 zoom reset, Cmd+H hide, Ctrl+/)', () => {
    const body = { tagName: 'BODY', isContentEditable: false };
    expect(resolveAtlasShortcut({ ...baseEvent, key: '0', metaKey: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: '0', ctrlKey: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'h', metaKey: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'h', ctrlKey: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'q', altKey: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: '/', ctrlKey: true }, body, false)).toBeNull();
  });

  it('suppresses shortcuts in inputs, contenteditable, IME composition, and open dialogs', () => {
    const input = { tagName: 'INPUT', isContentEditable: false };
    const editable = { tagName: 'DIV', isContentEditable: true };
    const body = { tagName: 'BODY', isContentEditable: false };

    expect(resolveAtlasShortcut({ ...baseEvent, key: 'q' }, input, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'Escape' }, input, false)).toBe('blur');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 's' }, editable, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'Escape' }, editable, false)).toBe('blur');
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'q', isComposing: true }, body, false)).toBeNull();
    expect(resolveAtlasShortcut({ ...baseEvent, key: 'q' }, body, true)).toBeNull();
  });
});
