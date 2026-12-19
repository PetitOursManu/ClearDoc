import { useRef, useState } from 'react';
import { Palette, Save, Stamp, Trash2, Type } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogError } from '@/components/DialogError';
import { deleteWatermark, saveAdminSettings, uploadWatermark } from '@/config/apiConfig';
import { lookToSettings, VideoLook } from './look';
import { LogoFields, LookPreview, StyleFields, TextFields } from './LookFields';
import { Saved, Section, Spinner } from './parts';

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
    <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 items-start">
      <div className="space-y-6">
        <Section title="Style" icon={<Palette className="h-5 w-5 text-muted-foreground" />} help="Vos réglages habituels, pour les prochaines vidéos. Vous pouvez les changer pour une seule vidéo : en la créant, ou avec son bouton « Modifier ».">
          <StyleFields look={look} set={set} id="look" />
        </Section>

        <Section title="Textes et sous-titres" icon={<Type className="h-5 w-5 text-muted-foreground" />}>
          <TextFields look={look} set={set} id="look" hasLogo={Boolean(watermarkUrl)} />
        </Section>

        <Section title="Logo sur les vidéos" icon={<Stamp className="h-5 w-5 text-muted-foreground" />} help="Un PNG à fond transparent, incrusté dans un coin de chaque vidéo.">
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
            {watermarkUrl && <LogoFields look={look} set={set} id="look" />}
          </div>
        </Section>

        <DialogError message={error} />
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={saving} className="gap-2">{saving ? <Spinner /> : <Save className="h-4 w-4" />}Enregistrer l’apparence</Button>
          <Saved show={saved} />
        </div>
      </div>
      <div className="order-first lg:order-none lg:sticky lg:top-24 space-y-2">
        <LookPreview look={look} watermarkUrl={watermarkUrl} />
        <p className="text-xs text-muted-foreground text-center">Aperçu de la mise en page</p>
      </div>
    </div>
  );
}
