// services/videoLook.js
// Apparence d'une vidéo : style, couleurs, taille et place des textes, logo.
//
// Les mêmes champs servent aux réglages (Admin → Vidéos → Apparence, pour les prochaines
// vidéos), à chaque création, et au projet gardé avec une vidéo pour la modifier ensuite.
// Miroir de src/pages/admin/video/look.ts (à garder synchronisé).

import fs from 'fs';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Identifiants des thèmes du style classique (couleurs dans videoGenerator.js). */
export const VIDEO_THEME_IDS = ['cleardoc', 'moderne', 'arctic', 'noir', 'doux', 'foret', 'cyber', 'courbe', 'sobre'];

/** Ambiances du style Studio : fond, formes et surlignage. Toutes claires, le texte reste foncé. */
export const PALETTES = {
  creme: { cream: '#FFF8EE', peach: '#FFD9BF', sage: '#B9CDB4', sky: '#BFD8EC', sand: '#EADBC6' },
  ciel: { cream: '#F2F8FE', peach: '#C9E1F7', sage: '#BFE3DC', sky: '#CFD5F5', sand: '#D6E2EE' },
  menthe: { cream: '#F3FAF4', peach: '#CDEBCF', sage: '#B7DCC6', sky: '#DCEBB8', sand: '#DAE6D6' },
  lavande: { cream: '#FAF6FE', peach: '#E6D5F7', sage: '#D3DAF6', sky: '#F6D5E6', sand: '#E4DCEE' },
};

/** Agrandissement des textes et des sous-titres. */
export const SCALES = { petit: 0.85, normal: 1, grand: 1.15, tresgrand: 1.3 };

const choice = (setting, values, fallback) => ({ setting, fallback, read: (v) => (values.includes(v) ? v : null) });
const color = (setting, fallback) => ({ setting, fallback, read: (v) => (HEX.test(String(v)) ? String(v) : null) });
/** Oui ou non : « 1 » ou « 0 » dans les réglages. */
const toggle = (setting) => ({ setting, fallback: true, read: (v) => (v === true || v === '1' ? true : v === false || v === '0' ? false : null) });

const FIELDS = {
  engine: choice('VIDEO_ENGINE', ['studio', 'classique'], 'studio'),
  format: choice('VIDEO_FORMAT', ['landscape', 'portrait'], 'landscape'),
  transitions: choice('VIDEO_TRANSITIONS', ['doux', 'dynamique', 'creatif'], 'dynamique'),
  palette: choice('VIDEO_PALETTE', Object.keys(PALETTES), 'creme'),
  mascot: toggle('VIDEO_MASCOT'),
  theme: choice('VIDEO_THEME', VIDEO_THEME_IDS, 'cleardoc'),
  accent: color('VIDEO_ACCENT_COLOR', '#dc2626'),
  quality: choice('VIDEO_QUALITY', ['high', 'standard', 'light'], 'high'),
  bgMode: choice('VIDEO_BG_MODE', ['theme', 'solid', 'gradient'], 'theme'),
  bgColor1: color('VIDEO_BG_COLOR1', '#0f172a'),
  bgColor2: color('VIDEO_BG_COLOR2', '#1e293b'),
  bgAngle: { setting: 'VIDEO_BG_ANGLE', fallback: 135, read: (v) => (v !== null && v !== '' && v !== undefined && Number.isFinite(+v) ? Math.min(Math.max(+v, 0), 360) : null) },
  textSize: choice('VIDEO_TEXT_SIZE', Object.keys(SCALES), 'normal'),
  textV: choice('VIDEO_TEXT_V', ['haut', 'centre', 'bas'], 'centre'),
  // « auto » : à gauche pour Studio, au centre pour Classique.
  textH: choice('VIDEO_TEXT_H', ['auto', 'gauche', 'centre', 'droite'], 'auto'),
  captions: toggle('VIDEO_CAPTIONS'),
  captionSize: choice('VIDEO_CAPTION_SIZE', Object.keys(SCALES), 'normal'),
  captionPosition: choice('VIDEO_CAPTION_POSITION', ['bas', 'haut'], 'bas'),
  // Sous-titres et logo au même endroit : s'écarter, passer devant, ou passer derrière.
  captionLogo: choice('VIDEO_CAPTION_LOGO', ['eviter', 'dessus', 'dessous'], 'eviter'),
  logo: toggle('VIDEO_LOGO'),
  wmPosition: choice('VIDEO_WATERMARK_POSITION', ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'bottom-right'),
  wmSize: choice('VIDEO_WATERMARK_SIZE', ['small', 'medium', 'large'], 'medium'),
};

/** Réglages (table settings) de l'apparence. */
export const LOOK_SETTINGS = Object.values(FIELDS).map((f) => f.setting);

/** Apparence complète : valeur demandée si elle est valable, sinon le réglage, sinon la valeur par défaut. */
export function resolveLook(input, getSetting = () => null) {
  const asked = input && typeof input === 'object' ? input : {};
  return Object.fromEntries(Object.entries(FIELDS).map(([name, f]) => [name, f.read(asked[name]) ?? f.read(getSetting(f.setting)) ?? f.fallback]));
}

/** Largeur et hauteur d'un PNG, lues dans son en-tête ; null si ce n'en est pas un. */
export function pngSize(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(24);
    if (fs.readSync(fd, head, 0, 24, 0) < 24 || head.toString('latin1', 1, 4) !== 'PNG') return null;
    const [width, height] = [head.readUInt32BE(16), head.readUInt32BE(20)];
    return width && height ? { width, height } : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const LOGO_HEIGHTS = { small: 80, medium: 120, large: 170 };
const LOGO_MARGIN = 48;
const GAP = 24;

/**
 * Mise en page du style Studio, en pixels de la vidéo. `logo` : taille du fichier
 * (pngSize), ou null sans logo. Calculée ici, et non dans la scène, pour être vérifiable.
 */
export function studioLayout(look, { width, height }, logo = null) {
  const portrait = height > width;
  const text = SCALES[look.textSize];
  const caption = SCALES[look.captionSize];
  const h = look.textH === 'auto' ? 'gauche' : look.textH;
  const logoHeight = LOGO_HEIGHTS[look.wmSize];
  const logoWidth = logo ? Math.round((logo.width / logo.height) * logoHeight) : 0;

  let captionEdge = portrait ? 150 : 64;
  let captionWidth = portrait ? 940 : 1500;
  const sameEdge = Boolean(logo) && look.wmPosition.startsWith('top') === (look.captionPosition === 'haut');
  if (look.captions && look.captionLogo === 'eviter' && sameEdge) {
    // En paysage, des sous-titres moins larges suffisent souvent ; sinon ils s'écartent en hauteur.
    const free = width - 2 * (LOGO_MARGIN + logoWidth + GAP);
    if (!portrait && free >= 1000) captionWidth = Math.min(captionWidth, free);
    else captionEdge = Math.max(captionEdge, LOGO_MARGIN + logoHeight + GAP);
  }

  // Cleary : à gauche quand le texte est à droite ; au-dessus du logo, et des sous-titres en vertical.
  const mascotLeft = !portrait && h === 'droite';
  let mascotBottom = portrait ? 300 : 150;
  if (portrait && look.captions && look.captionPosition === 'bas') mascotBottom = Math.max(mascotBottom, Math.round(captionEdge + 175 * caption));
  if (!portrait && logo && look.wmPosition === (mascotLeft ? 'bottom-left' : 'bottom-right')) mascotBottom = Math.max(mascotBottom, LOGO_MARGIN + logoHeight + GAP);

  // Place des textes : à l'écart des sous-titres, et de Cleary en vertical.
  const captionRoom = look.captions ? Math.round(captionEdge + 120 * caption + 20) : 0;
  const top = look.captionPosition === 'haut' ? Math.max(portrait ? 160 : 110, captionRoom) : (portrait ? 160 : 110);
  const bottom = portrait ? mascotBottom + 220 : look.captionPosition === 'bas' ? Math.max(200, captionRoom) : 110;
  const side = portrait ? 80 : 150;
  const room = width - 2 * side - (!portrait && look.mascot ? (h === 'centre' ? 480 : 240) : 0);
  return {
    text, h, v: look.textV, top, bottom, side, room, height: height - top - bottom, mascot: { left: mascotLeft, bottom: mascotBottom },
    caption: { scale: caption, top: look.captionPosition === 'haut', edge: captionEdge, width: captionWidth, words: Math.max(3, Math.round((portrait ? 5 : 8) / caption)) },
    logo: logo ? { height: logoHeight, margin: LOGO_MARGIN, corner: look.wmPosition, behind: look.captionLogo === 'dessus' } : null,
  };
}

/**
 * Bloc de texte agrandi et placé (code des scènes, commun aux deux styles). Il rétrécit
 * de lui-même s'il dépasse la hauteur libre : un texte agrandi n'est jamais coupé.
 */
export const FIT_TSX = `
const ALIGN: Record<string, string> = { gauche: 'flex-start', centre: 'center', droite: 'flex-end', haut: 'flex-start', bas: 'flex-end' };
const ORIGIN: Record<string, string> = { gauche: 'left', centre: 'center', droite: 'right', haut: 'top', bas: 'bottom' };
const Fit: React.FC<{ scale: number; h: string; v: string; height: number; width: number; gap: number; children: React.ReactNode }> = ({ scale, h, v, height, width, gap, children }) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [shrink, setShrink] = React.useState(1);
  // À chaque image : la taille naturelle ne dépend ni de l'agrandissement ni des animations.
  React.useLayoutEffect(() => {
    const natural = ref.current ? ref.current.offsetHeight * scale : 0;
    const next = natural > height ? height / natural : 1;
    if (Math.abs(next - shrink) > 0.005) setShrink(next);
  });
  return (
    <div ref={ref} style={{ maxWidth: width / scale, display: 'flex', flexDirection: 'column', alignItems: ALIGN[h], gap, textAlign: h === 'gauche' ? 'left' : h === 'droite' ? 'right' : 'center', transform: \`scale(\${scale * shrink})\`, transformOrigin: ORIGIN[v] + ' ' + ORIGIN[h], flexShrink: 0 }}>
      {children}
    </div>
  );
};
`;
