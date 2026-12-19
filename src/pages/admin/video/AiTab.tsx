import { useEffect, useRef, useState } from 'react';
import { AudioLines, FlaskConical, PenLine, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DialogError } from '@/components/DialogError';
import {
  getVoiceModels, saveVideoAi, testVideoText, testVideoVoice, VideoAi, VideoAiKind, VideoAiProvider, VoiceModel,
} from '@/config/apiConfig';
import { NATIVE_SELECT, Saved, Section, Spinner } from './parts';

const OTHER = '__other__';

/** Liste de choix avec une entrée « Autre… » pour écrire soi-même l'identifiant. */
function ChoiceOrText({ id, value, onChange, groups, placeholder, otherLabel }: {
  id: string; value: string; onChange: (v: string) => void; placeholder?: string; otherLabel: string;
  groups: { label: string; options: { id: string; label: string }[] }[];
}) {
  const known = groups.some(g => g.options.some(o => o.id === value));
  const [typing, setTyping] = useState(false);
  const filled = groups.filter(g => g.options.length > 0);
  if (!filled.length) return <Input id={id} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />;
  const other = typing || !known;
  return (
    <div className="space-y-2">
      <select id={id} className={NATIVE_SELECT} value={other ? OTHER : value}
        onChange={e => { if (e.target.value === OTHER) setTyping(true); else { setTyping(false); onChange(e.target.value); } }}>
        {filled.map(g => (
          <optgroup key={g.label} label={g.label}>{g.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>
        ))}
        <option value={OTHER}>{otherLabel}</option>
      </select>
      {other && <Input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={otherLabel} />}
    </div>
  );
}

function ProviderForm({ kind, data, onSaved, canTest }: { kind: VideoAiKind; data: VideoAi; onSaved: (d: VideoAi) => void; canTest: boolean }) {
  const view = data[kind];
  const [provider, setProvider] = useState(view.provider);
  const saved = view.providers[provider];
  const [draft, setDraft] = useState<VideoAiProvider>(saved);
  const [models, setModels] = useState<VoiceModel[]>([]);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ text?: string; audio?: string } | null>(null);
  const audioUrl = useRef<string | null>(null);

  useEffect(() => () => { if (audioUrl.current) URL.revokeObjectURL(audioUrl.current); }, []);

  // Voix proposées : relues quand le service change, reçoit sa clé ou un autre modèle.
  useEffect(() => {
    if (kind !== 'voice') return;
    let cancelled = false;
    getVoiceModels(provider).then(r => { if (!cancelled) setModels(r.models); }).catch(() => { /* on peut écrire l'identifiant */ });
    return () => { cancelled = true; };
  }, [kind, provider, saved.key, saved.model]);

  const set = (fields: Partial<VideoAiProvider>) => { setDone(false); setDraft(d => ({ ...d, ...fields })); };
  const p = `ai-${kind}`;
  const voices = models.find(m => m.id === draft.model)?.voices ?? [];

  const save = async () => {
    const next = await saveVideoAi({ [kind]: {
      provider, model: draft.model === saved.defaultModel ? '' : draft.model, key: draft.key,
      ...(saved.ownAddress ? { baseUrl: draft.baseUrl } : {}),
      ...(kind === 'voice' ? { voice: draft.voice === saved.defaultVoice && draft.model === saved.defaultModel ? '' : draft.voice } : {}),
    } });
    // Seulement ce formulaire : les saisies en cours dans l'autre restent.
    setDraft(next[kind].providers[provider]);
    onSaved(next);
  };
  const choose = (id: string) => {
    setProvider(id);
    setModels([]);
    setDraft(view.providers[id]);
    setResult(null);
    setError(null);
    setDone(false);
  };
  const run = async (what: 'save' | 'test') => {
    setBusy(what);
    setError(null);
    setResult(null);
    setDone(false);
    try {
      await save();
      if (what === 'save') setDone(true);
      else if (kind === 'text') setResult({ text: (await testVideoText()).text });
      else {
        if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
        audioUrl.current = URL.createObjectURL(await testVideoVoice());
        setResult({ audio: audioUrl.current });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title={kind === 'text' ? 'Écriture du texte' : 'Voix-off'}
      icon={kind === 'text' ? <PenLine className="h-5 w-5 text-muted-foreground" /> : <AudioLines className="h-5 w-5 text-muted-foreground" />}
      help={kind === 'text'
        ? 'L’IA qui transforme une explication en texte de vidéo. Vous pouvez en régler plusieurs et changer quand vous voulez : chacune garde sa clé.'
        : 'La voix qui lit le texte. ElevenLabs donne l’instant exact de chaque mot ; avec les autres, les sous-titres sont calés à l’estime.'}
      aside={<Badge variant={view.ready ? 'default' : 'secondary'}>{view.ready ? `Prêt : ${view.providers[view.provider].label}` : 'À régler'}</Badge>}
    >
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`${p}-provider`}>Service</Label>
          <select id={`${p}-provider`} className={NATIVE_SELECT} value={provider} onChange={e => choose(e.target.value)}>
            {Object.entries(view.providers).map(([id, x]) => <option key={id} value={id}>{x.label}{x.ready && !x.noKey ? ' ✓' : ''}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${p}-key`}>Clé d’API{draft.noKey ? ' (si le service en demande une)' : ''}</Label>
          <Input id={`${p}-key`} type="password" autoComplete="off" value={draft.key} disabled={saved.keyFromEnv} placeholder="Collez la clé" onChange={e => set({ key: e.target.value })} />
          <p className="text-xs text-muted-foreground">{saved.keyFromEnv ? 'Fixée par les variables d’environnement du serveur.' : 'Gardée sur le serveur, jamais affichée en entier.'}</p>
        </div>
        {saved.ownAddress && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${p}-url`}>Adresse du service</Label>
            <Input id={`${p}-url`} value={draft.baseUrl} onChange={e => set({ baseUrl: e.target.value })} placeholder="https://…/v1" />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`${p}-model`}>Modèle</Label>
          {kind === 'voice'
            ? <ChoiceOrText key={provider} id={`${p}-model`} value={draft.model} onChange={model => set({ model, voice: models.find(m => m.id === model)?.voices[0]?.id ?? '' })}
                groups={[{ label: 'Modèles', options: models }]} placeholder={saved.defaultModel} otherLabel="Autre modèle…" />
            : <Input id={`${p}-model`} value={draft.model} onChange={e => set({ model: e.target.value })} placeholder={saved.defaultModel} />}
          {saved.defaultModel && <p className="text-xs text-muted-foreground">Par défaut : {saved.defaultModel}</p>}
        </div>
        {kind === 'voice' && (
          <div className="space-y-1.5">
            <Label htmlFor={`${p}-voice`}>Voix</Label>
            <ChoiceOrText key={`${provider}-${draft.model}`} id={`${p}-voice`} value={draft.voice ?? ''} onChange={voice => set({ voice })}
              groups={[{ label: 'Voix françaises', options: voices.filter(v => v.french) }, { label: 'Autres voix', options: voices.filter(v => !v.french) }]}
              placeholder="Identifiant de la voix" otherLabel="Autre identifiant…" />
            <p className="text-xs text-muted-foreground">Une voix d’une autre langue peut lire le français avec un accent : écoutez un essai.</p>
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => run('save')} disabled={busy !== null} className="gap-2">{busy === 'save' ? <Spinner /> : <Save className="h-4 w-4" />}Utiliser ce service</Button>
        <Button variant="outline" onClick={() => run('test')} disabled={busy !== null || !canTest} className="gap-2">
          {busy === 'test' ? <Spinner /> : <FlaskConical className="h-4 w-4" />}{kind === 'text' ? 'Enregistrer et essayer' : 'Enregistrer et écouter'}
        </Button>
        <Saved show={done} />
      </div>
      <div className="mt-3 space-y-3 empty:hidden">
        <DialogError message={error} />
        {result?.text && <p className="rounded-2xl bg-muted px-4 py-3 text-sm">{result.text}</p>}
        {result?.audio && <audio controls autoPlay src={result.audio} className="w-full max-w-md" aria-label="Essai de la voix" />}
      </div>
    </Section>
  );
}

/** Services d'IA des vidéos : un pour écrire le texte, un pour la voix. */
export function AiTab({ data, onSaved, canTest }: { data: VideoAi; onSaved: (d: VideoAi) => void; canTest: boolean }) {
  return (
    <div className="space-y-6">
      <ProviderForm kind="text" data={data} onSaved={onSaved} canTest={canTest} />
      <ProviderForm kind="voice" data={data} onSaved={onSaved} canTest={canTest} />
      <p className="text-sm text-muted-foreground">
        Ces réglages sont à part de ceux de Cleary. Avec OpenRouter, une seule clé suffit pour le texte, la voix et Cleary : collez-la à chaque endroit. Chaque essai consomme un peu de vos crédits.
      </p>
    </div>
  );
}
