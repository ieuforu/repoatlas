export interface LanguageMeta {
  language: string;
  color: string;
}

const EXT_MAP: Record<string, LanguageMeta> = {
  ts: { language: 'TypeScript', color: '#3b82f6' },
  tsx: { language: 'TypeScript', color: '#3b82f6' },
  mts: { language: 'TypeScript', color: '#3b82f6' },
  cts: { language: 'TypeScript', color: '#3b82f6' },

  js: { language: 'JavaScript', color: '#eab308' },
  jsx: { language: 'JavaScript', color: '#eab308' },
  mjs: { language: 'JavaScript', color: '#eab308' },
  cjs: { language: 'JavaScript', color: '#eab308' },

  go: { language: 'Go', color: '#06b6d4' },
  mod: { language: 'Go', color: '#06b6d4' },

  swift: { language: 'Swift', color: '#f97316' },
  rs: { language: 'Rust', color: '#e11d48' },
  py: { language: 'Python', color: '#84cc16' },

  css: { language: 'CSS', color: '#a855f7' },
  scss: { language: 'CSS', color: '#a855f7' },
  less: { language: 'CSS', color: '#a855f7' },

  html: { language: 'HTML', color: '#ec4899' },
  svg: { language: 'HTML', color: '#ec4899' },

  json: { language: 'Config', color: '#64748b' },
  yaml: { language: 'Config', color: '#64748b' },
  yml: { language: 'Config', color: '#64748b' },
  toml: { language: 'Config', color: '#64748b' },
  lock: { language: 'Config', color: '#64748b' },
  plist: { language: 'Config', color: '#64748b' },

  md: { language: 'Markdown', color: '#94a3b8' },
  mdx: { language: 'Markdown', color: '#94a3b8' },
  txt: { language: 'Markdown', color: '#94a3b8' },

  c: { language: 'C / Systems', color: '#10b981' },
  h: { language: 'C / Systems', color: '#10b981' },
  m: { language: 'C / Systems', color: '#10b981' },
  mm: { language: 'C / Systems', color: '#10b981' },
  cpp: { language: 'C / Systems', color: '#10b981' },
  cc: { language: 'C / Systems', color: '#10b981' },
  asm: { language: 'C / Systems', color: '#10b981' },
  s: { language: 'C / Systems', color: '#10b981' },

  sh: { language: 'Shell', color: '#14b8a6' },
  zsh: { language: 'Shell', color: '#14b8a6' },
  bash: { language: 'Shell', color: '#14b8a6' },
};

const SPECIAL_NAMES: Record<string, LanguageMeta> = {
  makefile: { language: 'Shell', color: '#14b8a6' },
  dockerfile: { language: 'Shell', color: '#14b8a6' },
  'go.sum': { language: 'Config', color: '#64748b' },
  '.gitignore': { language: 'Config', color: '#64748b' },
};

const FALLBACK: LanguageMeta = { language: 'Other', color: '#475569' };

export function detectLanguage(filePath: string): LanguageMeta {
  const slash = filePath.lastIndexOf('/');
  const base = (slash >= 0 ? filePath.slice(slash + 1) : filePath).toLowerCase();
  if (SPECIAL_NAMES[base]) {
    return SPECIAL_NAMES[base];
  }
  const dot = base.lastIndexOf('.');
  if (dot > 0 && dot < base.length - 1) {
    const ext = base.slice(dot + 1);
    if (EXT_MAP[ext]) {
      return EXT_MAP[ext];
    }
  }
  return FALLBACK;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
