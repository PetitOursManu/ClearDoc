import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Clapperboard, Download, FileText, PenLine, Search, Sparkles, Trash2, Video, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { DialogError } from '@/components/DialogError';
import {
  API_CONFIG, discardVideo, getPendingVideo, PendingVideo, publishVideo, streamSSE, VideoScene, writeVideoScript,
} from '@/config/apiConfig';
import { PayslipItem } from '@/types/payslip';
import { lookToRequest, VideoLook } from './look';
import { Section, Spinner } from './parts';

const STAGES = [
  { step: 'ai', label: 'Texte' },
  { step: 'audio', label: 'Voix' },
  { step: 'tsx', label: 'Montage' },
  { step: 'render', label: 'Vidéo' },
];
/** Vitesse moyenne de lecture d'une voix-off en français (mots par seconde). */
const WORDS_PER_SECOND = 2.6;

const TYPE_LABELS: Record<string, string> = {
  intro: 'Introduction', idee: 'Idée', chiffre: 'Chiffre', ligne: 'Ligne de la fiche', etapes: 'Étapes', resume: 'Résumé',
};

function SceneEditor({ scene, index, onChange, onRemove }: { scene: VideoScene; index: number; onChange: (s: VideoScene) => void; onRemove?: () => void }) {
  const id = `scene-${index}`;
  const set = (fields: Partial<VideoScene>) => onChange({ ...scene, ...fields });
  return (
    <li className="rounded-2xl border border-border p-4 space-y-3">
      <div className="flex items-center gap-2">
        <span className="h-7 w-7 rounded-full bg-muted grid place-items-center text-sm font-bold">{index + 1}</span>
        {scene.type && <Badge variant="secondary">{TYPE_LABELS[scene.type] ?? scene.type}</Badge>}
        {onRemove && <Button type="button" variant="ghost" size="icon" className="ml-auto h-9 w-9" onClick={onRemove} aria-label={`Retirer la scène ${index + 1}`}><Trash2 className="h-4 w-4" /></Button>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-voix`}>Ce que dit la voix</Label>
        <Textarea id={`${id}-voix`} rows={3} maxLength={600} value={scene.voix} onChange={e => set({ voix: e.target.value })} />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-titre`}>Titre</Label>
          <Input id={`${id}-titre`} maxLength={60} value={scene.titre} onChange={e => set({ titre: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-ecran`}>Texte à l’écran</Label>
          <Input id={`${id}-ecran`} maxLength={80} value={scene.ecran} onChange={e => set({ ecran: e.target.value })} />
        </div>
        {scene.type === 'ligne' && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-libelle`}>Ligne de la fiche de paie</Label>
            <Input id={`${id}-libelle`} maxLength={60} value={scene.libelle ?? ''} onChange={e => set({ libelle: e.target.value })} />
          </div>
        )}
        {typeof scene.chiffre === 'number' && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-chiffre`}>Chiffre d’exemple</Label>
            <div className="flex gap-2">
              <Input id={`${id}-chiffre`} type="number" step="any" value={scene.chiffre} onChange={e => set({ chiffre: Number(e.target.value) })} />
              <Input maxLength={6} value={scene.suffixe ?? ''} onChange={e => set({ suffixe: e.target.value })} aria-label="Unité" className="w-20" />
            </div>
          </div>
        )}
      </div>
      {scene.etapes && scene.etapes.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-etapes`}>Points affichés (un par ligne, 4 au plus)</Label>
          <Textarea id={`${id}-etapes`} rows={Math.min(Math.max(scene.etapes.length, 2), 4)} value={scene.etapes.join('\n')} onChange={e => set({ etapes: e.target.value.split('\n').slice(0, 4) })} />
        </div>
      )}
    </li>
  );
}

/** Création d'une vidéo : choisir l'explication, relire le texte, créer, valider. */
export function CreateTab({ documents, withVideo, look, blocked, selectedId, onSelect, onPublished }: {
  documents: PayslipItem[];
  withVideo: Set<string>;
  look: VideoLook;
  /** Ce qui manque pour créer une vidéo, ou null. */
  blocked: { text: boolean; video: string | null };
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPublished: () => void;
}) {
  const [query, setQuery] = useState('');
  const [scenes, setScenes] = useState<VideoScene[] | null>(null);
  const [writing, setWriting] = useState(false);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<{ documentId: string; title: string; videoUrl: string; at: number } | null>(null);
  const [published, setPublished] = useState(false);
  const [elsewhere, setElsewhere] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const doc = documents.find(d => d.id === selectedId) ?? null;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter(d => !q || d.title.toLowerCase().includes(q) || d.keywords?.some(k => k.toLowerCase().includes(q)));
  }, [documents, query]);
  const seconds = scenes ? Math.round(scenes.reduce((n, s) => n + s.voix.split(/\s+/).filter(Boolean).length, 0) / WORDS_PER_SECOND) : 0;

  const showPending = (p: PendingVideo | null) => {
    if (p) setResult({ documentId: p.documentId, title: p.title, videoUrl: p.videoUrl, at: Date.now() });
  };

  // Vidéo à valider, ou en cours de création (autre onglet, page rechargée) : on la retrouve.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const check = async () => {
      const r = await getPendingVideo().catch(() => null);
      if (stopped || !r) return;
      setElsewhere(Boolean(r.rendering));
      if (r.rendering) timer = setTimeout(check, 8000);
      else showPending(r.pending);
    };
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  // Un autre choix (explication ou style de vidéo) demande un autre texte.
  useEffect(() => { setScenes(null); setError(null); }, [selectedId, look.engine]);
  // Avancement, vidéo prête et erreurs s'affichent en haut : on y ramène, car le bouton est plus bas.
  useEffect(() => { if (running || result || error) topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [running, result, error]);

  const write = async () => {
    if (!doc) return;
    if (scenes && !window.confirm('Réécrire le texte ? Vos corrections seront remplacées.')) return;
    setWriting(true);
    setError(null);
    try { setScenes((await writeVideoScript(doc.id, look.engine)).scenes); } catch (err) { setError(err instanceof Error ? err.message : 'Écriture impossible'); } finally { setWriting(false); }
  };

  const create = async () => {
    if (!doc) return;
    if (result && !published && !window.confirm(`La vidéo de « ${result.title} » n’est pas encore validée. Créer la nouvelle quand même ?`)) return;
    setRunning(true);
    setStage('ai');
    setProgress(0);
    setMessage('Préparation…');
    setResult(null);
    setPublished(false);
    setError(null);
    try {
      await streamSSE(`${API_CONFIG.adminVideosUrl}/generate/${doc.id}`, data => {
        if (data.step) setStage(data.step);
        if (typeof data.progress === 'number') setProgress(data.progress);
        if (data.message) setMessage(data.message);
        if (data.error) setError(data.error);
        if (data.done && data.videoUrl) setResult({ documentId: doc.id, title: doc.title, videoUrl: data.videoUrl, at: Date.now() });
      }, { body: JSON.stringify({ ...lookToRequest(look), ...(scenes ? { script: scenes } : {}) }) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création impossible');
    } finally {
      setRunning(false);
    }
  };

  const publish = async () => {
    if (!result) return;
    setBusy(true);
    setError(null);
    try { await publishVideo(result.documentId, result.videoUrl); setPublished(true); onPublished(); } catch (err) { setError(err instanceof Error ? err.message : 'Publication impossible'); } finally { setBusy(false); }
  };
  const reject = async () => {
    if (!result || !window.confirm('Rejeter cette vidéo ? Elle sera supprimée.')) return;
    setBusy(true);
    try { await discardVideo(result.videoUrl); } catch { /* fichier déjà absent */ }
    setBusy(false);
    setResult(null);
  };

  const stageIndex = STAGES.findIndex(s => s.step === stage);
  const working = running || elsewhere;
  const emptyVoice = scenes?.some(s => !s.voix.trim());

  return (
    <div ref={topRef} className="space-y-6 scroll-mt-24">
      {result && (
          <Section title={published ? 'Vidéo publiée' : 'Vidéo à valider'} icon={<Video className="h-5 w-5 text-muted-foreground" />} help={<>Explication : <strong className="text-foreground">{result.title}</strong></>}>
            <div className="space-y-4">
              <video key={result.at} controls className="w-full max-h-[70vh] rounded-2xl bg-slate-950">
                <source src={`${result.videoUrl}?t=${result.at}`} type="video/mp4" />
              </video>
              <div className="flex flex-wrap items-center gap-3">
                {published ? (
                  <span role="status" className="flex items-center gap-1.5 text-green-700 dark:text-green-400"><CheckCircle2 className="h-5 w-5" />Visible au-dessus du texte de l’explication.</span>
                ) : (
                  <>
                    <Button onClick={publish} disabled={busy} className="gap-2">{busy ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />}Valider et publier</Button>
                    <Button onClick={reject} disabled={busy} variant="outline" className="gap-2"><XCircle className="h-4 w-4" />Rejeter</Button>
                  </>
                )}
                <Button asChild variant="ghost" className="gap-2"><a href={`${result.videoUrl}?t=${result.at}`} download><Download className="h-4 w-4" />Télécharger</a></Button>
              </div>
            </div>
          </Section>
      )}

      {working && (
        <Section title="Création en cours" icon={<Clapperboard className="h-5 w-5 text-muted-foreground" />} help="Comptez quelques minutes. Vous pouvez quitter cette page : la vidéo vous attendra ici.">
          {running ? (
            <div className="space-y-3" aria-live="polite">
              <ol className="flex flex-wrap gap-x-5 gap-y-2">
                {STAGES.map((s, i) => (
                  <li key={s.step} className={`flex items-center gap-1.5 text-sm ${i === stageIndex ? 'font-semibold' : 'text-muted-foreground'}`}>
                    {i < stageIndex ? <CheckCircle2 className="h-4 w-4 text-green-700 dark:text-green-400" /> : i === stageIndex ? <Spinner /> : <Circle className="h-4 w-4" />}{s.label}
                  </li>
                ))}
              </ol>
              <Progress value={progress} aria-label="Avancement" />
              <p className="text-sm text-muted-foreground">{message}</p>
            </div>
          ) : <p className="flex items-center gap-2 text-sm"><Spinner />Une vidéo est en train d’être créée…</p>}
        </Section>
      )}

      <DialogError message={error} />

      <Section title="1. Choisir l’explication" icon={<FileText className="h-5 w-5 text-muted-foreground" />}>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Chercher une explication" aria-label="Chercher une explication" className="pl-9" />
          </div>
          <ul className="max-h-72 overflow-y-auto rounded-2xl border border-border divide-y divide-border">
            {shown.map(d => (
              <li key={d.id}>
                <button type="button" disabled={working || writing} aria-pressed={d.id === selectedId} onClick={() => onSelect(d.id)}
                  className={`w-full min-h-11 px-4 py-2.5 text-left flex items-center gap-3 disabled:opacity-60 ${d.id === selectedId ? 'bg-primary/10 font-semibold' : 'hover:bg-muted'}`}>
                  <span className="flex-1 min-w-0 truncate">{d.title || '(sans titre)'}</span>
                  {withVideo.has(d.id) && <Badge variant="secondary" className="shrink-0">a une vidéo</Badge>}
                  {d.id === selectedId && <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
                </button>
              </li>
            ))}
            {!shown.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">{documents.length ? 'Aucune explication ne correspond.' : 'Ajoutez d’abord une explication.'}</li>}
          </ul>
          {doc && withVideo.has(doc.id) && <p className="text-sm text-muted-foreground">Cette explication a déjà une vidéo : la nouvelle la remplacera une fois validée.</p>}
        </div>
      </Section>

      <Section
        title="2. Relire le texte"
        icon={<PenLine className="h-5 w-5 text-muted-foreground" />}
        help="L’IA propose le texte à partir de l’explication. Corrigez-le avant de créer la vidéo : vos changements sont pris en compte."
        aside={scenes && <Badge variant="secondary">{scenes.length} scène{scenes.length > 1 ? 's' : ''} · environ {seconds} s</Badge>}
      >
        <div className="space-y-4">
          {scenes && (
            <ol className="space-y-3">
              {scenes.map((s, i) => (
                <SceneEditor key={i} scene={s} index={i} onChange={next => setScenes(scenes.map((x, j) => (j === i ? next : x)))}
                  onRemove={scenes.length > 1 ? () => setScenes(scenes.filter((_, j) => j !== i)) : undefined} />
              ))}
            </ol>
          )}
          <Button type="button" variant={scenes ? 'outline' : 'default'} onClick={write} disabled={!doc || writing || working || blocked.text} className="gap-2">
            {writing ? <Spinner /> : <Sparkles className="h-4 w-4" />}{writing ? 'Écriture…' : scenes ? 'Réécrire avec l’IA' : 'Écrire le texte avec l’IA'}
          </Button>
          {!doc && <p className="text-sm text-muted-foreground">Choisissez d’abord une explication.</p>}
        </div>
      </Section>

      <Section title="3. Créer la vidéo" icon={<Clapperboard className="h-5 w-5 text-muted-foreground" />}>
        <div className="space-y-3">
          <Button type="button" onClick={create} disabled={!doc || writing || working || Boolean(blocked.video) || emptyVoice} variant={scenes ? 'default' : 'outline'} className="gap-2">
            {running ? <Spinner /> : <Clapperboard className="h-4 w-4" />}{scenes ? 'Créer la vidéo' : 'Créer sans relire le texte'}
          </Button>
          {blocked.video && <p className="text-sm text-amber-800 dark:text-amber-300">{blocked.video}</p>}
          {emptyVoice && <p className="text-sm text-amber-800 dark:text-amber-300">Une scène n’a pas de texte pour la voix : complétez-la ou retirez-la.</p>}
          <p className="text-sm text-muted-foreground">Rien n’est publié sans votre accord : vous validez la vidéo après l’avoir regardée.</p>
        </div>
      </Section>
    </div>
  );
}
