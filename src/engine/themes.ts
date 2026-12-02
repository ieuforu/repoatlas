export const DIE_PALETTE = {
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
} as const;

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

export function getDieLanguageColor(language: string): string {
  return DIE_LANG_COLORS[language] ?? DIE_LANG_COLORS.Other;
}
