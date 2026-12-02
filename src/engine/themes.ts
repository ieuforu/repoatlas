export type VisualStyle = 'die' | 'blueprint' | 'city';

export interface StyleOption {
  id: VisualStyle;
  label: string;
  keyHint: string;
}

export const STYLE_OPTIONS: StyleOption[] = [
  { id: 'die', label: 'Die Shot', keyHint: '1' },
  { id: 'blueprint', label: 'Blueprint', keyHint: '2' },
  { id: 'city', label: '2.5D City', keyHint: '3' },
];

export interface CityShade {
  top: string;
  front: string;
  side: string;
}

export interface StylePalette {
  backdrop: string;
  gridDot: string;
  frameFill: string;
  frameBorder: string;
  districtTopFill: string;
  districtSubFill: string;
  districtTopStroke: string;
  districtSubStroke: string;
  districtTopLabel: string;
  districtSubLabel: string;
  tileStroke: string;
  tileMatchedStroke: string;
  tileLabelInk: string;
  tileSubLabelInk: string;
  hoverStroke: string;
  selectedStroke: string;
  xrayRgb: string;
  minimapBg: string;
  minimapFrame: string;
  minimapViewportStroke: string;
  minimapViewportFill: string;
  hoverChipBg: string;
  hoverChipBorder: string;
  hoverChipText: string;
}

export const STYLE_PALETTES: Record<VisualStyle, StylePalette> = {
  die: {
    backdrop: '#0a0b0e',
    gridDot: 'rgba(212, 163, 89, 0.14)',
    frameFill: '#0e1116',
    frameBorder: 'rgba(212, 163, 89, 0.42)',
    districtTopFill: '#12161e',
    districtSubFill: 'rgba(18, 22, 30, 0.58)',
    districtTopStroke: 'rgba(212, 163, 89, 0.36)',
    districtSubStroke: 'rgba(148, 163, 184, 0.16)',
    districtTopLabel: '#e7d5b0',
    districtSubLabel: '#9ca3af',
    tileStroke: 'rgba(7, 8, 10, 0.75)',
    tileMatchedStroke: 'rgba(248, 250, 252, 0.85)',
    tileLabelInk: '#0b0d11',
    tileSubLabelInk: 'rgba(11, 13, 17, 0.78)',
    hoverStroke: '#f8fafc',
    selectedStroke: '#f5b446',
    xrayRgb: '245, 180, 70',
    minimapBg: 'rgba(10, 11, 14, 0.94)',
    minimapFrame: 'rgba(212, 163, 89, 0.38)',
    minimapViewportStroke: '#f5b446',
    minimapViewportFill: 'rgba(245, 180, 70, 0.16)',
    hoverChipBg: 'rgba(14, 17, 22, 0.95)',
    hoverChipBorder: 'rgba(212, 163, 89, 0.42)',
    hoverChipText: '#f3efe6',
  },
  blueprint: {
    backdrop: '#f3efe6',
    gridDot: 'rgba(23, 22, 20, 0.12)',
    frameFill: '#ede7da',
    frameBorder: '#171614',
    districtTopFill: 'rgba(255, 253, 248, 0.68)',
    districtSubFill: 'rgba(247, 243, 234, 0.48)',
    districtTopStroke: '#171614',
    districtSubStroke: 'rgba(23, 22, 20, 0.42)',
    districtTopLabel: '#171614',
    districtSubLabel: '#4a4640',
    tileStroke: '#171614',
    tileMatchedStroke: '#d9381e',
    tileLabelInk: '#171614',
    tileSubLabelInk: 'rgba(23, 22, 20, 0.76)',
    hoverStroke: '#d9381e',
    selectedStroke: '#d9381e',
    xrayRgb: '217, 56, 30',
    minimapBg: 'rgba(247, 244, 236, 0.95)',
    minimapFrame: '#171614',
    minimapViewportStroke: '#d9381e',
    minimapViewportFill: 'rgba(217, 56, 30, 0.14)',
    hoverChipBg: 'rgba(23, 22, 20, 0.94)',
    hoverChipBorder: 'rgba(23, 22, 20, 0.8)',
    hoverChipText: '#f7f4ec',
  },
  city: {
    backdrop: '#e7e4dd',
    gridDot: 'rgba(28, 27, 24, 0.11)',
    frameFill: '#dedad0',
    frameBorder: 'rgba(28, 27, 24, 0.28)',
    districtTopFill: '#ece9e1',
    districtSubFill: '#e4e0d6',
    districtTopStroke: 'rgba(28, 27, 24, 0.22)',
    districtSubStroke: 'rgba(28, 27, 24, 0.12)',
    districtTopLabel: '#1c1b18',
    districtSubLabel: '#5c584f',
    tileStroke: 'rgba(28, 27, 24, 0.36)',
    tileMatchedStroke: '#ff4d00',
    tileLabelInk: '#1c1b18',
    tileSubLabelInk: 'rgba(28, 27, 24, 0.68)',
    hoverStroke: '#ff4d00',
    selectedStroke: '#ff4d00',
    xrayRgb: '37, 99, 235',
    minimapBg: 'rgba(242, 239, 233, 0.94)',
    minimapFrame: 'rgba(28, 27, 24, 0.28)',
    minimapViewportStroke: '#ff4d00',
    minimapViewportFill: 'rgba(255, 77, 0, 0.14)',
    hoverChipBg: 'rgba(28, 27, 24, 0.94)',
    hoverChipBorder: 'rgba(255, 77, 0, 0.5)',
    hoverChipText: '#f8f6f1',
  },
};

const DIE_LANG_COLORS: Record<string, string> = {
  TypeScript: '#5b8fb9', // oxidized silicon steel-blue
  JavaScript: '#d4a359', // photolithography gold
  Go: '#4fa39a',         // etched copper-teal
  Swift: '#c8734b',      // warm copper
  Rust: '#a84e58',       // anodized crimson
  Python: '#7a9e66',     // sage solder mask
  CSS: '#8a6fa8',        // photoresist violet
  HTML: '#b8708c',       // rose gold
  Config: '#5c6675',     // brushed slate
  Markdown: '#7c8594',   // silicon silver
  'C / Systems': '#458f78', // emerald trace
  Shell: '#4f8b9c',      // cobalt trace
  Other: '#464d59',      // dark substrate
};

const BLUEPRINT_LANG_COLORS: Record<string, string> = {
  TypeScript: '#a7c4de', // Prussian blue wash
  JavaScript: '#e8cd82', // ochre ink wash
  Go: '#9fd0ca',         // celadon teal wash
  Swift: '#e4a285',      // terracotta wash
  Rust: '#df9a9e',       // vermilion-rose wash
  Python: '#b8d39c',     // pine-sage wash
  CSS: '#c6b3db',        // lavender ink wash
  HTML: '#e2b2c5',       // dusty rose wash
  Config: '#d1ccc0',     // warm lead gray
  Markdown: '#ddd8cd',   // drafting vellum
  'C / Systems': '#9ecbb2', // verdigris wash
  Shell: '#9cc2cf',      // slate blue wash
  Other: '#c8c2b6',      // stone gray
};

const CITY_SHADES: Record<string, CityShade> = {
  TypeScript: { top: '#eef2f6', front: '#cfd7e2', side: '#adb9ca' },
  JavaScript: { top: '#f7f1df', front: '#ddd1b2', side: '#bfb088' },
  Go: { top: '#eaf4f2', front: '#c6dcd8', side: '#a2c0bb' },
  Swift: { top: '#f7ece6', front: '#dfc4b7', side: '#c29f8f' },
  Rust: { top: '#f6e8ea', front: '#dcbfc3', side: '#be989e' },
  Python: { top: '#eef4e7', front: '#cddac0', side: '#aabba0' },
  CSS: { top: '#f2edf7', front: '#d5cbe2', side: '#b5a7c7' },
  HTML: { top: '#f7ebf1', front: '#dfc6d2', side: '#c1a2b1' },
  Config: { top: '#f1efe9', front: '#d5d1c8', side: '#b7b2a7' },
  Markdown: { top: '#f5f3ee', front: '#dbd7ce', side: '#beb9ad' },
  'C / Systems': { top: '#e9f3ee', front: '#c4dbcf', side: '#9fbeb0' },
  Shell: { top: '#ebf2f5', front: '#c8d8df', side: '#a6bac4' },
  Other: { top: '#ece9e2', front: '#cfcbc2', side: '#b0aba0' },
};

export const CITY_HIGHLIGHT_SHADE: CityShade = {
  top: '#ff5e1a',
  front: '#d94100',
  side: '#a83200',
};

export function getLanguageColor(language: string, style: VisualStyle): string {
  if (style === 'die') return DIE_LANG_COLORS[language] ?? DIE_LANG_COLORS.Other;
  if (style === 'blueprint') return BLUEPRINT_LANG_COLORS[language] ?? BLUEPRINT_LANG_COLORS.Other;
  return (CITY_SHADES[language] ?? CITY_SHADES.Other).front;
}

export function getCityShade(language: string): CityShade {
  return CITY_SHADES[language] ?? CITY_SHADES.Other;
}
