import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { uploadImage } from '@/config/apiConfig';
import { shrinkImage } from '@/lib/shrinkImage';

/** Image envoyée sur ClearDoc : aperçu, choix, retrait. La page qui l'utilise enregistre. */
export function ImageField({ id, label, help, value, onChange, removeLabel = 'Retirer' }: {
  id: string; label: string; help?: string; value: string | null; onChange: (url: string | null) => void; removeLabel?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange((await uploadImage(await shrinkImage(file))).imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      {value && <img src={value} alt="Aperçu" className="max-h-44 w-auto max-w-full rounded-2xl border border-border object-contain" />}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={pick} tabIndex={-1} aria-hidden="true" />
      <div className="flex flex-wrap gap-2">
        <Button id={id} type="button" variant="outline" size="sm" className="gap-2" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          {value ? 'Changer l’image' : 'Choisir une image'}
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" className="gap-2" disabled={busy} onClick={() => onChange(null)}>
            <Trash2 className="h-4 w-4" />{removeLabel}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
