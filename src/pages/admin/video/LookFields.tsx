import { useState } from 'react';
import { Coins } from 'lucide-react';
import { Cleary } from '@/components/Cleary';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ACCENT_PRESETS, BgConfig, DEFAULT_THEME, resolveBgPreview, VIDEO_THEMES, VideoTheme } from '@/lib/videoThemes';
import { PALETTES, previewLayout, VideoLook } from './look';
import { NATIVE_SELECT } from './parts';

interface Option { value: string; label: string }
interface FieldsProps { look: VideoLook; set: (fields: Partial<VideoLook>) => void; /** Préfixe des identifiants : ces champs existent aussi dans une fenêtre. */ id: string }

const ENGINES: { value: VideoLook['engine']; title: string; text: string }[] = [
  { value: 'studio', title: 'Studio 2027', text: 'Cleary qui parle, sous-titres mot à mot, transitions, scènes variées, format vertical.' },
  { value: 'classique', title: 'Classique', text: 'Une icône et un texte court par scène, avec des thèmes de couleurs.' },
];
const FORMATS: Option[] = [{ value: 'landscape', label: 'Paysage 16:9 (ordinateur, télévision)' }, { value: 'portrait', label: 'Vertical 9:16 (smartphone)' }];
const TRANSITIONS: Option[] = [{ value: 'doux', label: 'Douces (fondus)' }, { value: 'dynamique', label: 'Dynamiques (glissements, volets)' }, { value: 'creatif', label: 'Créatives (horloge, retournement)' }];
const BG_MODES: Option[] = [{ value: 'theme', label: 'Fond du thème' }, { value: 'solid', label: 'Couleur unie' }, { value: 'gradient', label: 'Dégradé' }];
const CORNERS: Option[] = [{ value: 'top-left', label: 'Haut gauche' }, { value: 'top-right', label: 'Haut droite' }, { value: 'bottom-left', label: 'Bas gauche' }, { value: 'bottom-right', label: 'Bas droite' }];
const LOGO_SIZES: Option[] = [{ value: 'small', label: 'Petit' }, { value: 'medium', label: 'Moyen' }, { value: 'large', label: 'Grand' }];
const QUALITIES: Option[] = [{ value: 'high', label: 'Haute' }, { value: 'standard', label: 'Standard (fichier plus léger)' }, { value: 'light', label: 'Légère (le plus petit fichier)' }];
const TEXT_SIZES: Option[] = [{ value: 'petit', label: 'Petit' }, { value: 'normal', label: 'Normal' }, { value: 'grand', label: 'Grand' }, { value: 'tresgrand', label: 'Très grand' }];
const CAPTION_POSITIONS: Option[] = [{ value: 'bas', label: 'En bas' }, { value: 'haut', label: 'En haut' }];
const CAPTION_LOGO: Option[] = [{ value: 'eviter', label: 'Ils ne se touchent pas' }, { value: 'dessus', label: 'Sous-titres par-dessus le logo' }, { value: 'dessous', label: 'Logo par-dessus les sous-titres' }];
const ROWS: Option[] = [{ value: 'haut', label: 'En haut' }, { value: 'centre', label: 'Au milieu' }, { value: 'bas', label: 'En bas' }];
const COLUMNS: Option[] = [{ value: 'gauche', label: 'à gauche' }, { value: 'centre', label: 'au centre' }, { value: 'droite', label: 'à droite' }];

function Choice({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: Option[] }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={NATIVE_SELECT} value={value} onChange={e => onChange(e.target.value)}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Quelques choix courts, tous visibles. */
function Segments({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Option[] }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium leading-none">{label}</p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-muted p-1 w-fit max-w-full">
        {options.map(o => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`min-h-9 px-3 rounded-lg text-sm transition ${value === o.value ? 'bg-background shadow-sm font-semibold' : 'text-muted-foreground hover:text-foreground'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <input type="color" value={value} onChange={e => onChange(e.target.value)} aria-label={label} className="w-10 h-10 rounded cursor-pointer border border-border bg-transparent" />
      <Input value={value} onChange={e => onChange(e.target.value)} aria-label={`${label} : code`} className="w-28 font-mono text-sm" />
    </div>
  );
}

function ThemeCard({ theme, accent, selected, onClick }: { theme: VideoTheme; accent: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={theme.description}
      aria-pressed={selected}
      className={`rounded-xl overflow-hidden border-2 transition-all text-left ${selected ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50'}`}
    >
      <div className="h-16 p-2 flex flex-col justify-end" style={{ background: theme.bgGradient || theme.bg }}>
        <div className="text-[8px] font-bold px-1.5 py-0.5 rounded-full w-fit mb-1" style={{ background: theme.badgeBg(accent), color: theme.badgeText(accent) }}>Section</div>
        <div className="text-[9px] font-bold" style={{ color: theme.textPrimary }}>Titre exemple</div>
        <div className="h-0.5 w-1/3 rounded mt-1" style={{ background: accent }} />
      </div>
      <p className="px-2 py-1.5 bg-card text-[11px] font-medium">{theme.emoji} {theme.name}</p>
    </button>
  );
}

/** Style, couleurs, format et qualité. */
export function StyleFields({ look, set, id }: FieldsProps) {
  return (
    <div className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-3" role="group" aria-label="Style de vidéo">
        {ENGINES.map(o => (
          <button key={o.value} type="button" onClick={() => set({ engine: o.value })} aria-pressed={look.engine === o.value}
            className={`text-left rounded-2xl border-2 p-4 transition ${look.engine === o.value ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'}`}>
            <span className="font-semibold block">{o.title}</span>
            <span className="text-sm text-muted-foreground">{o.text}</span>
          </button>
        ))}
      </div>

      {look.engine === 'studio' && (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium leading-none">Ambiance</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ambiance">
              {Object.entries(PALETTES).map(([key, p]) => (
                <button key={key} type="button" aria-pressed={look.palette === key} onClick={() => set({ palette: key })}
                  className={`flex items-center gap-2 min-h-11 rounded-xl border-2 px-3 text-sm ${look.palette === key ? 'border-primary font-semibold' : 'border-border hover:border-muted-foreground/40'}`}>
                  <span className="flex -space-x-1.5" aria-hidden="true">
                    {[p.cream, p.peach, p.sky, p.sage].map(c => <span key={c} className="h-5 w-5 rounded-full border border-black/10" style={{ background: c }} />)}
                  </span>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Choice id={`${id}-format`} label="Format" value={look.format} onChange={format => set({ format })} options={FORMATS} />
            <Choice id={`${id}-transitions`} label="Transitions" value={look.transitions} onChange={transitions => set({ transitions })} options={TRANSITIONS} />
          </div>
          <Toggle id={`${id}-mascot`} label="Cleary à l’écran, la bouche calée sur la voix" checked={look.mascot} onChange={mascot => set({ mascot })} />
        </>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium leading-none">Couleur principale</p>
        <div className="flex gap-2 flex-wrap items-center">
          {ACCENT_PRESETS.map(c => (
            <button key={c.value} type="button" title={c.name} aria-label={c.name} aria-pressed={look.accent === c.value} onClick={() => set({ accent: c.value })}
              className={`w-9 h-9 rounded-full border-2 transition-all ${look.accent === c.value ? 'border-foreground scale-110' : 'border-transparent hover:scale-105'}`}
              style={{ backgroundColor: c.value }} />
          ))}
          <ColorField label="Autre couleur" value={look.accent} onChange={accent => set({ accent })} />
        </div>
      </div>

      {look.engine === 'classique' && (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium leading-none">Thème</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.values(VIDEO_THEMES).map(t => <ThemeCard key={t.id} theme={t} accent={look.accent} selected={look.theme === t.id} onClick={() => set({ theme: t.id })} />)}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 items-end">
            <Choice id={`${id}-bg`} label="Fond" value={look.bgMode} onChange={bgMode => set({ bgMode })} options={BG_MODES} />
            {look.bgMode !== 'theme' && (
              <div className="flex flex-wrap gap-3">
                <ColorField label={look.bgMode === 'gradient' ? 'Début du dégradé' : 'Couleur du fond'} value={look.bgColor1} onChange={bgColor1 => set({ bgColor1 })} />
                {look.bgMode === 'gradient' && <ColorField label="Fin du dégradé" value={look.bgColor2} onChange={bgColor2 => set({ bgColor2 })} />}
              </div>
            )}
          </div>
          {look.bgMode === 'gradient' && (
            <div className="space-y-1.5 max-w-xs">
              <Label htmlFor={`${id}-angle`}>Angle du dégradé : {look.bgAngle}°</Label>
              <input id={`${id}-angle`} type="range" min={0} max={360} value={look.bgAngle} onChange={e => set({ bgAngle: Number(e.target.value) })} className="w-full accent-primary" />
            </div>
          )}
        </>
      )}

      <div className="sm:max-w-sm"><Choice id={`${id}-quality`} label="Qualité" value={look.quality} onChange={quality => set({ quality })} options={QUALITIES} /></div>
    </div>
  );
}

/** Taille et place des textes et des sous-titres. */
export function TextFields({ look, set, id, hasLogo }: FieldsProps & { hasLogo: boolean }) {
  const h = look.textH !== 'auto' ? look.textH : look.engine === 'studio' ? 'gauche' : 'centre';
  return (
    <div className="space-y-5">
      <Segments label="Taille du texte" value={look.textSize} onChange={textSize => set({ textSize })} options={TEXT_SIZES} />
      <div className="space-y-1.5">
        <p className="text-sm font-medium leading-none">Place du texte</p>
        <div className="flex items-center gap-4">
          <div role="group" aria-label="Place du texte" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 shrink-0">
            {ROWS.flatMap(row => COLUMNS.map(col => {
              const here = look.textV === row.value && h === col.value;
              return (
                <button key={`${row.value}-${col.value}`} type="button" aria-label={`${row.label}, ${col.label}`} aria-pressed={here} onClick={() => set({ textV: row.value, textH: col.value })}
                  className={`h-9 w-12 rounded-lg grid place-items-center ${here ? 'bg-primary' : 'bg-background hover:bg-background/60'}`}>
                  <span className={`h-1.5 w-5 rounded-full ${here ? 'bg-primary-foreground' : 'bg-muted-foreground/40'}`} />
                </button>
              );
            }))}
          </div>
          <p className="text-sm text-muted-foreground">{ROWS.find(r => r.value === look.textV)?.label}, {COLUMNS.find(c => c.value === h)?.label}</p>
        </div>
      </div>
      {look.engine === 'studio' && (
        <>
          <Toggle id={`${id}-captions`} label="Sous-titres mot à mot" checked={look.captions} onChange={captions => set({ captions })} />
          {look.captions && (
            <>
              <Segments label="Taille des sous-titres" value={look.captionSize} onChange={captionSize => set({ captionSize })} options={TEXT_SIZES} />
              <Segments label="Place des sous-titres" value={look.captionPosition} onChange={captionPosition => set({ captionPosition })} options={CAPTION_POSITIONS} />
              {hasLogo && look.logo && <Choice id={`${id}-caption-logo`} label="Sous-titres et logo" value={look.captionLogo} onChange={captionLogo => set({ captionLogo })} options={CAPTION_LOGO} />}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function LogoFields({ look, set, id }: FieldsProps) {
  return (
    <div className="space-y-4">
      <Toggle id={`${id}-logo`} label="Logo sur la vidéo" checked={look.logo} onChange={logo => set({ logo })} />
      {look.logo && (
        <div className="grid sm:grid-cols-2 gap-4">
          <Choice id={`${id}-corner`} label="Coin du logo" value={look.wmPosition} onChange={wmPosition => set({ wmPosition })} options={CORNERS} />
          <Choice id={`${id}-wmsize`} label="Taille du logo" value={look.wmSize} onChange={wmSize => set({ wmSize })} options={LOGO_SIZES} />
        </div>
      )}
    </div>
  );
}

const ALIGN: Record<string, string> = { gauche: 'flex-start', centre: 'center', droite: 'flex-end', haut: 'flex-start', bas: 'flex-end' };

/** Aperçu de la mise en page : mêmes proportions que la vidéo, avec un texte d'exemple. */
export function LookPreview({ look, watermarkUrl, title = 'Le net à payer' }: { look: VideoLook; watermarkUrl: string | null; title?: string }) {
  const [ratio, setRatio] = useState(2);
  const logo = look.logo && watermarkUrl ? watermarkUrl : null;
  const l = previewLayout(look, logo ? ratio : 0);
  /** Pixels de la vidéo, à l'échelle de l'aperçu. */
  const px = (n: number) => `${(n / l.width) * 100}cqw`;
  const palette = PALETTES[look.palette] ?? PALETTES.creme;
  const theme = VIDEO_THEMES[look.theme] ?? DEFAULT_THEME;
  const classic = resolveBgPreview(theme, { mode: look.bgMode as BgConfig['mode'], color1: look.bgColor1, color2: look.bgColor2, angle: look.bgAngle });
  const ink = l.studio ? '#2B3446' : classic.textPrimary;
  const behind = l.studio && look.captionLogo === 'dessus';

  return (
    <div className={`rounded-2xl overflow-hidden border border-border mx-auto ${l.portrait ? 'max-w-[15rem]' : 'w-full'}`} style={{ containerType: 'inline-size' }} role="img"
      aria-label="Aperçu de la place des textes, des sous-titres et du logo">
      <div className="relative overflow-hidden select-none" aria-hidden="true" style={{ aspectRatio: `${l.width} / ${l.height}`, background: l.studio ? palette.cream : classic.background, color: ink }}>
        {l.studio && [[palette.peach, 12, 20], [palette.sky, 86, 18], [palette.sage, 78, 88]].map(([c, x, y]) => (
          <span key={c} className="absolute rounded-full opacity-50 -translate-x-1/2 -translate-y-1/2" style={{ background: String(c), left: `${x}%`, top: `${y}%`, width: '40cqw', height: '40cqw' }} />
        ))}
        <div className="absolute inset-0 flex" style={{ padding: `${px(l.top)} ${px(l.side)} ${px(l.bottom)}`, alignItems: ALIGN[l.v], justifyContent: ALIGN[l.h] }}>
          <div className="flex flex-col" style={{ gap: px(26 * l.text), alignItems: ALIGN[l.h], textAlign: l.h === 'gauche' ? 'left' : l.h === 'droite' ? 'right' : 'center' }}>
            {!l.studio && <Coins style={{ width: px(200 * l.text), height: px(200 * l.text), color: look.accent }} strokeWidth={1.5} />}
            <span className="font-bold" style={{ color: look.accent, fontSize: px(30 * l.text) }}>{l.studio ? '1 / 3' : title}</span>
            {l.studio && <span className="font-display font-semibold leading-tight" style={{ fontSize: px((l.portrait ? 92 : 100) * l.text) }}>{title}</span>}
            <span className="font-bold leading-tight" style={{ fontSize: px((l.studio ? 48 : 60) * l.text) }}>Ce que vous recevez</span>
          </div>
        </div>
        {l.studio && look.mascot && (
          <div className="absolute" style={{ width: px(l.portrait ? 230 : 250), bottom: px(l.mascotBottom), ...(l.portrait ? { left: '50%', transform: 'translateX(-50%)' } : l.mascotLeft ? { left: px(110) } : { right: px(110) }) }}>
            <Cleary className="w-full h-auto" title="" />
          </div>
        )}
        {l.studio && look.captions && (
          <div className="absolute inset-x-0 flex justify-center" style={{ [l.captionsTop ? 'top' : 'bottom']: px(l.captionEdge), zIndex: behind ? 2 : 1 }}>
            <span className="font-bold text-center text-white" style={{ background: 'rgba(43,52,70,0.88)', borderRadius: px(28), padding: `${px(16)} ${px(32)}`, fontSize: px((l.portrait ? 52 : 46) * l.caption), maxWidth: px(l.captionWidth), lineHeight: 1.3 }}>
              {l.portrait ? 'c’est la somme versée' : 'Le net à payer, c’est la somme versée sur votre compte'}
            </span>
          </div>
        )}
        {logo && (
          <img src={logo} alt="" onLoad={e => { const i = e.currentTarget; if (i.naturalHeight) setRatio(i.naturalWidth / i.naturalHeight); }} className="absolute object-contain opacity-90"
            style={{ height: px(l.logoHeight), zIndex: behind ? 1 : 2, [look.wmPosition.startsWith('top') ? 'top' : 'bottom']: px(48), [look.wmPosition.endsWith('left') ? 'left' : 'right']: px(48) }} />
        )}
      </div>
    </div>
  );
}
