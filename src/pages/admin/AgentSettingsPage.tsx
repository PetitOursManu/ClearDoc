import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FlaskConical, Loader2, Save, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { Cleary } from '@/components/Cleary';
import { Markdown } from '@/components/Markdown';
import { useAuth } from '@/contexts/AuthContext';
import {
  getAgentAdmin, saveAgentAdmin, testAgent, uploadImage, AgentAdmin, AgentMood, AgentSettings, AgentReply,
} from '@/config/apiConfig';

const SECTION = 'bg-card rounded-2xl shadow-sm border border-border p-5 space-y-4';
const MOODS: { mood: AgentMood; label: string }[] = [
  { mood: 'smile', label: 'Au repos' }, { mood: 'talk', label: 'Répond' }, { mood: 'think', label: 'Réfléchit' },
  { mood: 'confused', label: 'Ne sait pas' }, { mood: 'happy', label: 'Content' },
];

function Field({ label, htmlFor, help, children }: { label: string; htmlFor: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Réglages de Cleary (comptes admin). */
export function AgentSettingsPage() {
  const { isFullAdmin } = useAuth();
  const [data, setData] = useState<AgentAdmin | null>(null);
  const [draft, setDraft] = useState<AgentSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [sttApiKey, setSttApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [question, setQuestion] = useState('Qu’est-ce que le salaire de base ?');
  const [result, setResult] = useState<(AgentReply & { ms: number; model: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const spriteInput = useRef<HTMLInputElement>(null);
  const [spriteFor, setSpriteFor] = useState<AgentMood | null>(null);

  useEffect(() => {
    if (!isFullAdmin) return;
    getAgentAdmin().then(d => { setData(d); setDraft(d.settings); setApiKey(d.apiKey); setSttApiKey(d.sttApiKey); })
      .catch(err => setError(err instanceof Error ? err.message : 'Chargement impossible'));
  }, [isFullAdmin]);

  if (!isFullAdmin) return <Navigate to="/admin" replace />;
  if (!data || !draft) {
    return <div className="py-24 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  }

  const set = <K extends keyof AgentSettings>(k: K, v: AgentSettings[K]) => setDraft(d => (d ? { ...d, [k]: v } : d));
  const provider = data.providers[draft.provider];
  const sttProvider = data.sttProviders[draft.sttProvider];

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const r = await saveAgentAdmin({ ...draft, apiKey, sttApiKey });
      setDraft(r.settings);
      setApiKey(r.apiKey);
      setSttApiKey(r.sttApiKey);
      setData(d => (d ? { ...d, settings: r.settings, ready: r.ready } : d));
      setNotice(r.ready ? 'Réglages enregistrés. Cleary est prêt.' : 'Réglages enregistrés. Il manque encore quelque chose (activation, modèle ou clé).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setResult(null);
    setError(null);
    try { setResult(await testAgent(question)); } catch (err) { setError(err instanceof Error ? err.message : 'Essai impossible'); } finally { setTesting(false); }
  };

  const onSprite = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !spriteFor) return;
    try {
      const { imageUrl } = await uploadImage(file);
      set('sprites', { ...draft.sprites, [spriteFor]: imageUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible');
    } finally {
      if (spriteInput.current) spriteInput.current.value = '';
    }
  };

  return (
    <form onSubmit={save} className="px-4 py-8 max-w-4xl mx-auto">
      <AdminPageHeader
        title="Agent Cleary"
        description="La bulle d’aide en bas à droite du site. Cleary répond uniquement avec les informations de ClearDoc que le visiteur peut voir ; s’il ne trouve pas, il le dit."
        actions={<Button type="submit" disabled={saving} className="gap-2">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Enregistrer</Button>}
      />
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />{error}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 flex items-start gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />{notice}
        </div>
      )}

      <div className="space-y-6">
        <section className="rounded-2xl border border-sage bg-sage/30 p-4 flex gap-3 text-sm">
          <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p><strong>Garde-fous :</strong> aucun accès à Internet ni outil ; seulement des extraits de ClearDoc (explications communes, et celles de la structure choisie si elle est ouverte au visiteur) ; sans extrait pertinent, le modèle n’est pas appelé.</p>
            <p>Les modèles qui cherchent sur le web (« :online », Perplexity, Sonar, « search »…) sont refusés. Les questions partent chez le fournisseur choisi : préférez un fournisseur dont la politique de données vous convient.</p>
          </div>
        </section>

        <section className={SECTION}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="ag-enabled" className="text-base">Activer Cleary</Label>
              <p className="text-xs text-muted-foreground">{data.ready ? 'Configuration complète.' : 'Il faut un fournisseur, un modèle et une clé.'}</p>
            </div>
            <Switch id="ag-enabled" checked={draft.enabled} onCheckedChange={v => set('enabled', v)} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Fournisseur" htmlFor="ag-provider">
              <Select value={draft.provider} onValueChange={v => set('provider', v)}>
                <SelectTrigger id="ag-provider"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(data.providers).map(([k, p]) => <SelectItem key={k} value={k}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Modèle" htmlFor="ag-model" help={provider?.model ? `Par défaut : ${provider.model}` : 'Nom exact du modèle chez le fournisseur.'}>
              <Input id="ag-model" value={draft.model} onChange={e => set('model', e.target.value)} placeholder={provider?.model} />
            </Field>
            <Field label="Adresse du service" htmlFor="ag-base" help={provider?.baseUrl ? `Par défaut : ${provider.baseUrl}` : 'Adresse https compatible OpenAI (…/v1).'}>
              <Input id="ag-base" value={draft.baseUrl} onChange={e => set('baseUrl', e.target.value)} placeholder={provider?.baseUrl || 'https://…/v1'} />
            </Field>
            <Field label="Clé d’API" htmlFor="ag-key" help={provider?.noKey ? 'Pas de clé nécessaire pour ce fournisseur.' : 'Gardée sur le serveur, jamais affichée en entier. Vide : inchangée.'}>
              <Input id="ag-key" type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} />
            </Field>
            <Field label={`Créativité : ${draft.temperature}`} htmlFor="ag-temp" help="Bas = réponses plus sûres et répétables (conseillé : 0,2).">
              <input id="ag-temp" type="range" min={0} max={1} step={0.1} value={draft.temperature} onChange={e => set('temperature', Number(e.target.value))} className="w-full" />
            </Field>
            <Field label="Longueur maximale des réponses (jetons)" htmlFor="ag-max">
              <Input id="ag-max" type="number" min={100} max={2000} value={draft.maxTokens} onChange={e => set('maxTokens', Number(e.target.value))} />
            </Field>
          </div>
          {draft.provider !== 'anthropic' && (
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="ag-thinking">Réflexion avant de répondre</Label>
                <p id="ag-thinking-help" className="text-xs text-muted-foreground">
                  {draft.provider === 'openrouter'
                    ? 'Coupée : réponses plus rapides et moins chères (conseillé). Activée : le modèle réfléchit d’abord, et ClearDoc lui laisse plus de place.'
                    : 'À activer si le modèle choisi réfléchit avant de répondre : ClearDoc lui laisse plus de place. Avec ce fournisseur, ClearDoc ne peut pas couper la réflexion.'}
                </p>
              </div>
              <Switch id="ag-thinking" aria-describedby="ag-thinking-help" checked={draft.thinking} onCheckedChange={v => set('thinking', v)} />
            </div>
          )}
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Présentation et limites</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Nom" htmlFor="ag-name"><Input id="ag-name" value={draft.name} onChange={e => set('name', e.target.value)} maxLength={40} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Questions / heure / navigateur" htmlFor="ag-hour"><Input id="ag-hour" type="number" min={1} value={draft.perHour} onChange={e => set('perHour', Number(e.target.value))} /></Field>
              <Field label="Questions / jour (total)" htmlFor="ag-day"><Input id="ag-day" type="number" min={1} value={draft.perDay} onChange={e => set('perDay', Number(e.target.value))} /></Field>
            </div>
          </div>
          <Field label="Message d’accueil" htmlFor="ag-welcome"><Textarea id="ag-welcome" rows={2} maxLength={400} value={draft.welcome} onChange={e => set('welcome', e.target.value)} /></Field>
        </section>

        <section className={SECTION}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="ag-stt" className="text-base">Dictée vocale</Label>
              <p className="text-xs text-muted-foreground">Un bouton micro : la question dite est transcrite (modèle Whisper ou compatible).</p>
            </div>
            <Switch id="ag-stt" checked={draft.sttEnabled} onCheckedChange={v => set('sttEnabled', v)} />
          </div>
          {draft.sttEnabled && (
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Service de dictée" htmlFor="ag-sttp">
                <Select value={draft.sttProvider} onValueChange={v => set('sttProvider', v)}>
                  <SelectTrigger id="ag-sttp"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(data.sttProviders).map(([k, p]) => <SelectItem key={k} value={k}>{p.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Modèle de dictée" htmlFor="ag-sttm" help={sttProvider?.model ? `Par défaut : ${sttProvider.model}` : undefined}>
                <Input id="ag-sttm" value={draft.sttModel} onChange={e => set('sttModel', e.target.value)} placeholder={sttProvider?.model} />
              </Field>
              <Field label="Adresse du service" htmlFor="ag-sttb" help={sttProvider?.baseUrl ? `Par défaut : ${sttProvider.baseUrl}` : undefined}>
                <Input id="ag-sttb" value={draft.sttBaseUrl} onChange={e => set('sttBaseUrl', e.target.value)} placeholder={sttProvider?.baseUrl || 'https://…/v1'} />
              </Field>
              <Field label="Clé d’API de la dictée" htmlFor="ag-sttk">
                <Input id="ag-sttk" type="password" autoComplete="off" value={sttApiKey} onChange={e => setSttApiKey(e.target.value)} />
              </Field>
            </div>
          )}
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Apparence de Cleary</h2>
          <p className="text-sm text-muted-foreground">Envoyez une image (PNG transparent conseillé) pour chaque humeur ; sinon, le dessin de ClearDoc est utilisé.</p>
          <input ref={spriteInput} type="file" accept="image/png,image/webp,image/gif,image/jpeg" className="hidden" onChange={onSprite} />
          <ul className="grid grid-cols-2 xs:grid-cols-3 md:grid-cols-5 gap-3">
            {MOODS.map(({ mood, label }) => (
              <li key={mood} className="rounded-2xl border p-3 flex flex-col items-center gap-2 text-center">
                <Cleary className="h-20 w-16" mood={mood} sprite={draft.sprites[mood] || null} />
                <span className="text-sm font-medium">{label}</span>
                <div className="flex gap-1">
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={`Image : ${label}`} onClick={() => { setSpriteFor(mood); spriteInput.current?.click(); }}>
                    <Upload className="h-4 w-4" />
                  </Button>
                  {draft.sprites[mood] && (
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Retirer : ${label}`} onClick={() => set('sprites', { ...draft.sprites, [mood]: null })}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Essayer</h2>
          <p className="text-sm text-muted-foreground">Avec les réglages enregistrés et le contenu commun de ClearDoc.</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input value={question} onChange={e => setQuestion(e.target.value)} aria-label="Question d’essai" />
            <Button type="button" variant="outline" onClick={runTest} disabled={testing} className="gap-2 shrink-0">
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}Essayer
            </Button>
          </div>
          {result && (
            <div className="rounded-2xl bg-muted p-4 flex gap-3">
              <Cleary className="h-16 w-14 shrink-0" mood={result.mood} sprite={draft.sprites[result.mood] || null} />
              <div className="text-sm space-y-1">
                <Markdown>{result.answer}</Markdown>
                <p className="text-xs text-muted-foreground">{result.model} · {result.ms} ms · {result.sources.map(s => s.title).join(', ') || 'aucune source'}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}
