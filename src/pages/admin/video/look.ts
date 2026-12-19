import { DEFAULT_THEME, VIDEO_THEMES } from '@/lib/videoThemes';

/** Apparence des vidéos : gardée dans les réglages, envoyée avec chaque création. */
export interface VideoLook {
  engine: 'studio' | 'classique';
  format: string;
  transitions: string;
  captions: boolean;
  mascot: boolean;
  theme: string;
  accent: string;
  quality: string;
  bgMode: string;
  bgColor1: string;
  bgColor2: string;
  bgAngle: number;
  wmPosition: string;
  wmSize: string;
}

export const DEFAULT_LOOK: VideoLook = {
  engine: 'studio', format: 'landscape', transitions: 'dynamique', captions: true, mascot: true,
  theme: DEFAULT_THEME.id, accent: DEFAULT_THEME.defaultAccent, quality: 'high',
  bgMode: 'theme', bgColor1: '#0f172a', bgColor2: '#1e293b', bgAngle: 135, wmPosition: 'bottom-right', wmSize: 'medium',
};

export function lookFromSettings(s: Record<string, string | boolean>): VideoLook {
  const str = (key: string, fallback: string) => (typeof s[key] === 'string' && s[key] ? s[key] as string : fallback);
  const theme = str('VIDEO_THEME', DEFAULT_LOOK.theme);
  const angle = Number(str('VIDEO_BG_ANGLE', ''));
  return {
    engine: str('VIDEO_ENGINE', 'studio') === 'classique' ? 'classique' : 'studio',
    format: str('VIDEO_FORMAT', DEFAULT_LOOK.format),
    transitions: str('VIDEO_TRANSITIONS', DEFAULT_LOOK.transitions),
    captions: s.VIDEO_CAPTIONS !== '0',
    mascot: s.VIDEO_MASCOT !== '0',
    theme: VIDEO_THEMES[theme] ? theme : DEFAULT_LOOK.theme,
    accent: str('VIDEO_ACCENT_COLOR', DEFAULT_LOOK.accent),
    quality: str('VIDEO_QUALITY', DEFAULT_LOOK.quality),
    bgMode: str('VIDEO_BG_MODE', DEFAULT_LOOK.bgMode),
    bgColor1: str('VIDEO_BG_COLOR1', DEFAULT_LOOK.bgColor1),
    bgColor2: str('VIDEO_BG_COLOR2', DEFAULT_LOOK.bgColor2),
    bgAngle: str('VIDEO_BG_ANGLE', '') && Number.isFinite(angle) ? angle : DEFAULT_LOOK.bgAngle,
    wmPosition: str('VIDEO_WATERMARK_POSITION', DEFAULT_LOOK.wmPosition),
    wmSize: str('VIDEO_WATERMARK_SIZE', DEFAULT_LOOK.wmSize),
  };
}

export const lookToSettings = (l: VideoLook): Record<string, string> => ({
  VIDEO_ENGINE: l.engine, VIDEO_FORMAT: l.format, VIDEO_TRANSITIONS: l.transitions,
  VIDEO_CAPTIONS: l.captions ? '1' : '0', VIDEO_MASCOT: l.mascot ? '1' : '0',
  VIDEO_THEME: l.theme, VIDEO_ACCENT_COLOR: l.accent, VIDEO_QUALITY: l.quality,
  VIDEO_BG_MODE: l.bgMode, VIDEO_BG_COLOR1: l.bgColor1, VIDEO_BG_COLOR2: l.bgColor2, VIDEO_BG_ANGLE: String(l.bgAngle),
  VIDEO_WATERMARK_POSITION: l.wmPosition, VIDEO_WATERMARK_SIZE: l.wmSize,
});

export const lookToRequest = (l: VideoLook) => ({
  engine: l.engine, format: l.format, transitions: l.transitions, captions: l.captions, mascot: l.mascot,
  theme: l.theme, accentColor: l.accent, quality: l.quality,
  bg: { mode: l.bgMode, color1: l.bgColor1, color2: l.bgColor2, angle: l.bgAngle },
});
