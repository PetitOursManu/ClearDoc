import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Clapperboard, Download, FileText, Palette, PenLine, Search, SlidersHorizontal, Sparkles, Video, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { DialogError } from '@/components/DialogError';
import {
  API_CONFIG, discardVideo, GeneratedVideo, getPendingVideo, PendingVideo, publishVideo, saveAdminSettings, streamSSE, VideoScene, writeVideoScript,
} from '@/config/apiConfig';
import { PayslipItem } from '@/types/payslip';
import { lookToSettings, VideoJob, VideoLook } from './look';
import { LookEditor } from './LookEditor';
import { Saved, Section, Spinner } from './parts';
import { SceneList } from './SceneList';

const STAGES = [
  { step: 'ai', label: 'Texte' },
  { step: 'audio', label: 'Voix' },
  { step: 'tsx', label: 'Montage' },
  { step: 'render', label: 'Vidéo' },
];
/** Vitesse moyenne de lecture d'une voix-off en français (mots par seconde). */
const WORDS_PER_SECOND = 2.6;

/** Création d'une vidéo : choisir l'explication, relire le texte, choisir l'apparence, créer, valider. */
export function CreateTab({ documents, withVideo, look: usual, watermarkUrl, blocked, selectedId, job, onSelect, onUsualLook, onPublished, onEdit }: {
  documents: PayslipItem[];
  withVideo: Set<string>;
  /** Apparence habituelle (onglet « Apparence »), modifiable ici pour cette vidéo. */
  look: VideoLook;
  watermarkUrl: string | null;
  /** Ce qui manque pour créer une vidéo, ou null. */
  blocked: { text: boolean; video: string | null };
  selectedId: string | null;
  /** Vidéo modifiée à fabriquer, demandée depuis la fenêtre « Modifier ». */
  job: VideoJob | null;
  onSelect: (id: string | null) => void;
  onUsualLook: (look: VideoLook) => void;
  onPublished: () => void;
  onEdit: (video: GeneratedVideo) => void;
}) {
  const [query, setQuery] = useState('');
  const [scenes, setScenes] = useState<VideoScene[] | null>(null);
  /** Choix d'apparence faits pour cette vidéo seulement. */
  const [own, setOwn] = useState<Partial<VideoLook>>({});
  const [savingLook, setSavingLook] = useState(false);
  const [savedLook, setSavedLook] = useState(false);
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
  const lastJob = useRef(0);

  const doc = documents.find(d => d.id === selectedId) ?? null;
  const look: VideoLook = { ...usual, ...own };
  const changed = (Object.keys(own) as (keyof VideoLook)[]).some(k => look[k] !== usual[k]);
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

  // Une autre explication demande un autre texte. Un autre style garde celui qui est relu.
  useEffect(() => { setScenes(null); setError(null); }, [selectedId]);
  // Avancement, vidéo prête et erreurs s'affichent en haut : on y ramène, car le bouton est plus bas.
  useEffect(() => { if (running || result || error) topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [running, result, error]);

  const write = async () => {
    if (!doc) return;
    if (scenes && !window.confirm('Réécrire le texte ? Vos corrections seront remplacées.')) return;
    setWriting(true);
    setError(null);
    try { setScenes((await writeVideoScript(doc.id, look.engine)).scenes.map((s, source) => ({ ...s, source }))); } catch (err) { setError(err instanceof Error ? err.message : 'Écriture impossible'); } finally { setWriting(false); }
  };

  const run = async (j: Omit<VideoJob, 'id'>) => {
    let ready = false;
    setRunning(true);
    setStage('ai');
    setProgress(0);
    setMessage('Préparation…');
    setResult(null);
    setPublished(false);
    setError(null);
    try {
      await streamSSE(j.url, data => {
        if (data.step) setStage(data.step);
        if (typeof data.progress === 'number') setProgress(data.progress);
        if (data.message) setMessage(data.message);
        if (data.error) setError(data.error);
        if (data.done && data.videoUrl) {
          ready = true;
          setResult({ documentId: j.documentId, title: j.title, videoUrl: data.videoUrl, at: Date.now() });
        }
      }, { body: JSON.stringify(j.body) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création impossible');
    } finally {
      setRunning(false);
      // Échec : la vidéo qui attendait sa validation est toujours là.
      if (!ready) getPendingVideo().then(r => showPending(r.pending)).catch(() => {});
    }
  };

  const create = () => {
    if (!doc) return;
    if (result && !published && !window.confirm(`La vidéo de « ${result.title} » n’est pas encore validée : la nouvelle la remplacera. Continuer ?`)) return;
    run({ url: `${API_CONFIG.adminVideosUrl}/generate/${doc.id}`, body: { look, ...(scenes ? { script: scenes } : {}) }, documentId: doc.id, title: doc.title });
  };

  const keepLook = async () => {
    setSavingLook(true);
    setError(null);
    try {
      await saveAdminSettings(lookToSettings(look));
      onUsualLook(look);
      setOwn({});
      setSavedLook(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Enregistrement impossible'); } finally { setSavingLook(false); }
  };

  const runNow = useRef(run);
  runNow.current = run;
  useEffect(() => {
    if (!job || job.id === lastJob.current) return;
    lastJob.current = job.id;
    runNow.current(job);
  }, [job]);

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
          <Section title={published ? 'Vidéo publiée' : 'Vidéo à valider'} icon={<Video className="h-5 w-5 text-muted-foreground" />} help={<>Explication : <strong className="text-foreground">{result.title}</strong>{!published && withVideo.has(result.documentId) && '. La vidéo en ligne reste visible jusqu’à votre validation.'}</>}>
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
                    <Button onClick={() => onEdit(result)} disabled={busy} variant="outline" className="gap-2"><SlidersHorizontal className="h-4 w-4" />Modifier</Button>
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
                <button type="button" disabled={working || writing} aria-pressed={d.id === selectedId} onClick={() => { if (selectedId && d.id !== selectedId) setOwn({}); setSavedLook(false); onSelect(d.id); }}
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
        help="L’IA propose le texte à partir de l’explication. Corrigez-le, et changez l’ordre des sections avec les flèches."
        aside={scenes && <Badge variant="secondary">{scenes.length} section{scenes.length > 1 ? 's' : ''} · environ {seconds} s</Badge>}
      >
        <div className="space-y-4">
          {scenes && <SceneList scenes={scenes} onChange={setScenes} id="scene" texts="ouverts" />}
          <Button type="button" variant={scenes ? 'outline' : 'default'} onClick={write} disabled={!doc || writing || working || blocked.text} className="gap-2">
            {writing ? <Spinner /> : <Sparkles className="h-4 w-4" />}{writing ? 'Écriture…' : scenes ? 'Réécrire avec l’IA' : 'Écrire le texte avec l’IA'}
          </Button>
          {!doc && <p className="text-sm text-muted-foreground">Choisissez d’abord une explication.</p>}
        </div>
      </Section>

      <Section
        title="3. Choisir l’apparence"
        icon={<Palette className="h-5 w-5 text-muted-foreground" />}
        help="Pour cette vidéo seulement. Elle part de vos réglages habituels, dans l’onglet « Apparence »."
      >
        <LookEditor look={look} set={fields => { setSavedLook(false); setOwn(o => ({ ...o, ...fields })); }} id="create" watermarkUrl={watermarkUrl} title={doc?.title || undefined} />
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 empty:hidden">
          {changed && <Button type="button" variant="link" className="px-0 gap-2" onClick={keepLook} disabled={savingLook}>{savingLook && <Spinner />}Utiliser aussi pour les prochaines vidéos</Button>}
          {changed && <Button type="button" variant="link" className="px-0 text-muted-foreground" onClick={() => setOwn({})} disabled={savingLook}>Revenir à mes réglages habituels</Button>}
          <Saved show={savedLook}>Enregistré pour les prochaines vidéos</Saved>
        </div>
      </Section>

      <Section title="4. Créer la vidéo" icon={<Clapperboard className="h-5 w-5 text-muted-foreground" />}>
        <div className="space-y-3">
          <Button type="button" onClick={create} disabled={!doc || writing || working || Boolean(blocked.video) || emptyVoice} variant={scenes ? 'default' : 'outline'} className="gap-2">
            {running ? <Spinner /> : <Clapperboard className="h-4 w-4" />}{scenes ? 'Créer la vidéo' : 'Créer sans relire le texte'}
          </Button>
          {blocked.video && <p className="text-sm text-amber-800 dark:text-amber-300">{blocked.video}</p>}
          {emptyVoice && <p className="text-sm text-amber-800 dark:text-amber-300">Une section n’a pas de texte pour la voix : complétez-la ou retirez-la.</p>}
          <p className="text-sm text-muted-foreground">Rien n’est publié sans votre accord : vous validez la vidéo après l’avoir regardée.</p>
        </div>
      </Section>
    </div>
  );
}
