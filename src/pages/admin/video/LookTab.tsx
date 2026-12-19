import { useRef, useState } from 'react';
import { Coins, Palette, Save, Stamp, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { DialogError } from '@/components/DialogError';
import { deleteWatermark, saveAdminSettings, uploadWatermark } from '@/config/apiConfig';
import { ACCENT_PRESETS, BgConfig, DEFAULT_THEME, resolveBgPreview, VIDEO_THEMES, VideoTheme } from '@/lib/videoThemes';
import { lookToSettings, VideoLook } from './look';
import { NATIVE_SELECT, Saved, Section, Spinner } from './parts';

interface Option { value: string; label: string }

const ENGINES: { value: VideoLook['engine']; title: string; text: string }[] = [
  { value: 'studio', title: 'Studio 2027', text: 'Cleary qui parle, sous-titres mot à mot, transitions, scènes variées, format vertical.' },
  { value: 'classique', title: 'Classique', text: 'Une icône et un texte court par scène, avec des thèmes de couleurs.' },
];
const FORMATS: Option[] = [{ value: 'landscape', label: 'Paysage 16:9 (ordinateur, télévision)' }, { value: 'portrait', label: 'Vertical 9:16 (smartphone)' }];
const TRANSITIONS: Option[] = [{ value: 'doux', label: 'Douces (fondus)' }, { value: 'dynamique', label: 'Dynamiques (glissements, volets)' }, { value: 'creatif', label: 'Créatives (horloge, retournement)' }];
const BG_MODES: Option[] = [{ value: 'theme', label: 'Fond du thème' }, { value: 'solid', label: 'Couleur unie' }, { value: 'gradient', label: 'Dégradé' }];
const CORNERS: Option[] = [{ value: 'top-left', label: 'Haut gauche' }, { value: 'top-right', label: 'Haut droite' }, { value: 'bottom-left', label: 'Bas gauche' }, { value: 'bottom-right', label: 'Bas droite' }];
const SIZES: Option[] = [{ value: 'small', label: 'Petit' }, { value: 'medium', label: 'Moyen' }, { value: 'large', label: 'Grand' }];
const QUALITIES: Option[] = [{ value: 'high', label: 'Haute' }, { value: 'standard', label: 'Standard (fichier plus léger)' }, { value: 'light', label: 'Légère (le plus petit fichier)' }];

const PREVIEW_CORNER: Record<string, string> = {
  'top-left': 'top-2 left-2', 'top-right': 'top-2 right-2', 'bottom-left': 'bottom-2 left-2', 'bottom-right': 'bottom-2 right-2',
};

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

function ThemePreview({ theme, accent, watermarkUrl, corner, bg }: { theme: VideoTheme; accent: string; watermarkUrl: string | null; corner: string; bg: BgConfig }) {
  const preview = resolveBgPreview(theme, bg);
  const curvy = theme.variant === 'curvy';
  return (
    <div className="rounded-xl overflow-hidden border border-border">
      <p className="text-xs text-muted-foreground px-3 py-1.5 border-b border-border bg-muted">Aperçu du thème {theme.name}</p>
      <div className="relative p-6 flex flex-col items-center justify-center text-center" style={{ background: preview.background, minHeight: 170 }}>
        {watermarkUrl && <img src={watermarkUrl} alt="" className={`absolute ${PREVIEW_CORNER[corner] || PREVIEW_CORNER['bottom-right']} h-6 w-auto object-contain pointer-events-none`} />}
        {theme.variant === 'minimal' ? (
          <div className="mb-3"><Coins className="h-9 w-9" style={{ color: accent }} /></div>
        ) : (
          <div
            className="flex items-center justify-center mb-3"
            style={{
              width: 56, height: 56,
              borderRadius: theme.variant === 'cyber' ? 10 : curvy ? '42% 58% 56% 44% / 48% 42% 58% 52%' : '50%',
              background: curvy ? accent : `${accent}14`,
              border: curvy ? 'none' : `2px solid ${accent}33`,
              boxShadow: theme.variant === 'cyber' ? `0 0 18px ${accent}66` : 'none',
            }}
          >
            <Coins className="h-7 w-7" style={{ color: curvy ? '#ffffff' : accent }} />
          </div>
        )}
        <div className="flex items-center gap-1.5 mb-2">
          <div className="w-1 h-4 rounded" style={{ background: accent }} />
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border" style={{ background: theme.badgeBg(accent), color: theme.badgeText(accent), borderColor: `${accent}40` }}>TITRE DE LA SCÈNE</span>
        </div>
        <p className="text-sm font-extrabold" style={{ color: preview.textPrimary }}>Une idée clé courte</p>
        <div className="absolute bottom-0 left-0 h-0.5 rounded" style={{ width: '33%', background: accent }} />
      </div>
    </div>
  );
}

/** Apparence de toutes les vidéos créées ensuite. */
export function LookTab({ look, onChange, watermarkUrl, onWatermark }: {
  look: VideoLook; onChange: (l: VideoLook) => void; watermarkUrl: string | null; onWatermark: (url: string | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (fields: Partial<VideoLook>) => { setSaved(false); onChange({ ...look, ...fields }); };
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'Erreur');

  const save = async () => {
    setSaving(true);
    setError(null);
    try { await saveAdminSettings(lookToSettings(look)); setSaved(true); } catch (err) { fail(err); } finally { setSaving(false); }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try { onWatermark((await uploadWatermark(file)).url); } catch (err) { fail(err); } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const removeWatermark = async () => {
    if (!window.confirm('Supprimer ce logo ? Les vidéos déjà créées ne changent pas.')) return;
    setError(null);
    try { await deleteWatermark(); onWatermark(null); } catch (err) { fail(err); }
  };

  return (
    <div className="space-y-6">
      <Section title="Style" icon={<Palette className="h-5 w-5 text-muted-foreground" />} help="Ces choix s’appliquent aux prochaines vidéos. Celles qui existent déjà ne changent pas.">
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
              <div className="grid sm:grid-cols-2 gap-4">
                <Choice id="look-format" label="Format" value={look.format} onChange={format => set({ format })} options={FORMATS} />
                <Choice id="look-transitions" label="Transitions" value={look.transitions} onChange={transitions => set({ transitions })} options={TRANSITIONS} />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="look-captions">Sous-titres mot à mot</Label>
                <Switch id="look-captions" checked={look.captions} onCheckedChange={captions => set({ captions })} />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="look-mascot">Cleary à l’écran, la bouche calée sur la voix</Label>
                <Switch id="look-mascot" checked={look.mascot} onCheckedChange={mascot => set({ mascot })} />
              </div>
            </>
          )}

          <div className="space-y-2">
            <Label>Couleur principale</Label>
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
                <Label>Thème</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                  {Object.values(VIDEO_THEMES).map(t => <ThemeCard key={t.id} theme={t} accent={look.accent} selected={look.theme === t.id} onClick={() => set({ theme: t.id })} />)}
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 items-end">
                <Choice id="look-bg" label="Fond" value={look.bgMode} onChange={bgMode => set({ bgMode })} options={BG_MODES} />
                {look.bgMode !== 'theme' && (
                  <div className="flex flex-wrap gap-3">
                    <ColorField label={look.bgMode === 'gradient' ? 'Début du dégradé' : 'Couleur du fond'} value={look.bgColor1} onChange={bgColor1 => set({ bgColor1 })} />
                    {look.bgMode === 'gradient' && <ColorField label="Fin du dégradé" value={look.bgColor2} onChange={bgColor2 => set({ bgColor2 })} />}
                  </div>
                )}
              </div>
              {look.bgMode === 'gradient' && (
                <div className="space-y-1.5 max-w-xs">
                  <Label htmlFor="look-angle">Angle du dégradé : {look.bgAngle}°</Label>
                  <input id="look-angle" type="range" min={0} max={360} value={look.bgAngle} onChange={e => set({ bgAngle: Number(e.target.value) })} className="w-full accent-primary" />
                </div>
              )}
              <ThemePreview theme={VIDEO_THEMES[look.theme] ?? DEFAULT_THEME} accent={look.accent} watermarkUrl={watermarkUrl} corner={look.wmPosition}
                bg={{ mode: look.bgMode as BgConfig['mode'], color1: look.bgColor1, color2: look.bgColor2, angle: look.bgAngle }} />
            </>
          )}

          <div className="sm:max-w-sm"><Choice id="look-quality" label="Qualité" value={look.quality} onChange={quality => set({ quality })} options={QUALITIES} /></div>
        </div>
      </Section>

      <Section title="Logo sur les vidéos" icon={<Stamp className="h-5 w-5 text-muted-foreground" />} help="Un PNG à fond transparent, incrusté dans un coin de chaque vidéo. Il ne peut plus être retiré d’une vidéo déjà créée.">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {watermarkUrl && (
              <div className="rounded-xl border border-border bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-2">
                <img src={watermarkUrl} alt="Logo actuel" className="h-12 w-auto object-contain" />
              </div>
            )}
            <input ref={fileRef} type="file" accept=".png,image/png" className="hidden" onChange={e => upload(e.target.files?.[0])} tabIndex={-1} aria-hidden="true" />
            <Button type="button" variant="outline" className="gap-2" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading && <Spinner />}{watermarkUrl ? 'Changer le logo' : 'Choisir un logo'}</Button>
            {watermarkUrl && <Button type="button" variant="ghost" className="gap-2" onClick={removeWatermark}><Trash2 className="h-4 w-4" />Retirer</Button>}
          </div>
          {watermarkUrl && (
            <div className="grid sm:grid-cols-2 gap-4">
              <Choice id="look-corner" label="Coin" value={look.wmPosition} onChange={wmPosition => set({ wmPosition })} options={CORNERS} />
              <Choice id="look-wmsize" label="Taille" value={look.wmSize} onChange={wmSize => set({ wmSize })} options={SIZES} />
            </div>
          )}
        </div>
      </Section>

      <DialogError message={error} />
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving} className="gap-2">{saving ? <Spinner /> : <Save className="h-4 w-4" />}Enregistrer l’apparence</Button>
        <Saved show={saved} />
      </div>
    </div>
  );
}
