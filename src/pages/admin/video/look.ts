import { DEFAULT_THEME, VIDEO_THEMES } from '@/lib/videoThemes';

/**
 * Apparence d'une vidéo : gardée dans les réglages pour les prochaines, et avec chaque
 * vidéo pour la modifier. Miroir de services/videoLook.js (à garder synchronisé).
 */
export interface VideoLook {
  engine: 'studio' | 'classique';
  format: string;
  transitions: string;
  palette: string;
  mascot: boolean;
  theme: string;
  accent: string;
  quality: string;
  bgMode: string;
  bgColor1: string;
  bgColor2: string;
  bgAngle: number;
  textSize: string;
  textV: string;
  /** « auto » : à gauche pour Studio, au centre pour Classique. */
  textH: string;
  captions: boolean;
  captionSize: string;
  captionPosition: string;
  captionLogo: string;
  logo: boolean;
  wmPosition: string;
  wmSize: string;
}

export const DEFAULT_LOOK: VideoLook = {
  engine: 'studio', format: 'landscape', transitions: 'dynamique', palette: 'creme', mascot: true,
  theme: DEFAULT_THEME.id, accent: DEFAULT_THEME.defaultAccent, quality: 'high',
  bgMode: 'theme', bgColor1: '#0f172a', bgColor2: '#1e293b', bgAngle: 135,
  textSize: 'normal', textV: 'centre', textH: 'auto', captions: true, captionSize: 'normal', captionPosition: 'bas', captionLogo: 'eviter',
  logo: true, wmPosition: 'bottom-right', wmSize: 'medium',
};

/** Types de sections d'une vidéo, en clair. */
export const SCENE_LABELS: Record<string, string> = {
  intro: 'Introduction', idee: 'Idée', chiffre: 'Chiffre', ligne: 'Ligne de la fiche', etapes: 'Étapes', resume: 'Résumé',
};

/** Vidéo à fabriquer, nouvelle ou modifiée ; suivie dans l'onglet « Créer ». */
export interface VideoJob { id: number; url: string; body: object; documentId: string; title: string }

const SETTINGS: Record<keyof VideoLook, string> = {
  engine: 'VIDEO_ENGINE', format: 'VIDEO_FORMAT', transitions: 'VIDEO_TRANSITIONS', palette: 'VIDEO_PALETTE', mascot: 'VIDEO_MASCOT',
  theme: 'VIDEO_THEME', accent: 'VIDEO_ACCENT_COLOR', quality: 'VIDEO_QUALITY',
  bgMode: 'VIDEO_BG_MODE', bgColor1: 'VIDEO_BG_COLOR1', bgColor2: 'VIDEO_BG_COLOR2', bgAngle: 'VIDEO_BG_ANGLE',
  textSize: 'VIDEO_TEXT_SIZE', textV: 'VIDEO_TEXT_V', textH: 'VIDEO_TEXT_H',
  captions: 'VIDEO_CAPTIONS', captionSize: 'VIDEO_CAPTION_SIZE', captionPosition: 'VIDEO_CAPTION_POSITION', captionLogo: 'VIDEO_CAPTION_LOGO',
  logo: 'VIDEO_LOGO', wmPosition: 'VIDEO_WATERMARK_POSITION', wmSize: 'VIDEO_WATERMARK_SIZE',
};
const KEYS = Object.keys(SETTINGS) as (keyof VideoLook)[];

export function lookFromSettings(s: Record<string, string | boolean>): VideoLook {
  const look: Record<string, string | number | boolean> = { ...DEFAULT_LOOK };
  for (const key of KEYS) {
    const value = s[SETTINGS[key]];
    if (typeof value !== 'string' || !value) continue;
    const usual = DEFAULT_LOOK[key];
    if (typeof usual === 'boolean') look[key] = value !== '0';
    else if (typeof usual === 'number') look[key] = Number.isFinite(Number(value)) ? Number(value) : usual;
    else look[key] = value;
  }
  const out = look as unknown as VideoLook;
  return { ...out, engine: out.engine === 'classique' ? 'classique' : 'studio', theme: VIDEO_THEMES[out.theme] ? out.theme : DEFAULT_LOOK.theme };
}

export const lookToSettings = (l: VideoLook): Record<string, string> => Object.fromEntries(
  KEYS.map(key => [SETTINGS[key], typeof l[key] === 'boolean' ? (l[key] ? '1' : '0') : String(l[key])]),
);

/** Ambiances du style Studio. */
export const PALETTES: Record<string, { name: string; cream: string; peach: string; sage: string; sky: string }> = {
  creme: { name: 'Chaleur', cream: '#FFF8EE', peach: '#FFD9BF', sage: '#B9CDB4', sky: '#BFD8EC' },
  ciel: { name: 'Ciel', cream: '#F2F8FE', peach: '#C9E1F7', sage: '#BFE3DC', sky: '#CFD5F5' },
  menthe: { name: 'Menthe', cream: '#F3FAF4', peach: '#CDEBCF', sage: '#B7DCC6', sky: '#DCEBB8' },
  lavande: { name: 'Lavande', cream: '#FAF6FE', peach: '#E6D5F7', sage: '#D3DAF6', sky: '#F6D5E6' },
};

const SCALES: Record<string, number> = { petit: 0.85, normal: 1, grand: 1.15, tresgrand: 1.3 };
const STUDIO_LOGO: Record<string, number> = { small: 80, medium: 120, large: 170 };
const CLASSIC_LOGO: Record<string, number> = { small: 90, medium: 140, large: 200 };

/** Place des éléments pour l'aperçu, en pixels de la vidéo (`logoRatio` : largeur / hauteur, 0 sans logo). */
export function previewLayout(look: VideoLook, logoRatio: number) {
  const studio = look.engine === 'studio';
  const portrait = studio && look.format === 'portrait';
  const [width, height] = portrait ? [1080, 1920] : [1920, 1080];
  const h = look.textH !== 'auto' ? look.textH : studio ? 'gauche' : 'centre';
  const text = SCALES[look.textSize] ?? 1;
  const caption = SCALES[look.captionSize] ?? 1;
  const logoHeight = (studio ? STUDIO_LOGO : CLASSIC_LOGO)[look.wmSize] ?? 120;
  const captionsTop = look.captionPosition === 'haut';
  let captionEdge = portrait ? 150 : 64;
  let captionWidth = portrait ? 940 : 1500;
  if (logoRatio && look.captionLogo === 'eviter' && look.wmPosition.startsWith('top') === captionsTop) {
    const free = width - 2 * (48 + logoRatio * logoHeight + 24);
    if (!portrait && free >= 1000) captionWidth = Math.min(captionWidth, free);
    else captionEdge = Math.max(captionEdge, 48 + logoHeight + 24);
  }
  const mascotLeft = !portrait && h === 'droite';
  let mascotBottom = portrait ? 300 : 150;
  if (portrait && look.captions && !captionsTop) mascotBottom = Math.max(mascotBottom, captionEdge + 175 * caption);
  if (!portrait && logoRatio && look.wmPosition === (mascotLeft ? 'bottom-left' : 'bottom-right')) mascotBottom = Math.max(mascotBottom, 48 + logoHeight + 24);
  const room = studio && look.captions ? captionEdge + 120 * caption + 20 : 0;
  const top = captionsTop ? Math.max(portrait ? 160 : 110, room) : portrait ? 160 : 110;
  const bottom = !studio ? 110 : portrait ? mascotBottom + 220 : captionsTop ? 110 : Math.max(200, room);
  return { studio, portrait, width, height, h, v: look.textV, text, caption, captionsTop, captionEdge, captionWidth, logoHeight, mascotLeft, mascotBottom, top, bottom, side: portrait ? 80 : studio ? 150 : 120 };
}
