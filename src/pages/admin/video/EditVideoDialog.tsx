import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Clapperboard, Loader2, Pencil, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DialogError } from '@/components/DialogError';
import { API_CONFIG, GeneratedVideo, getVideoProject, VideoScene } from '@/config/apiConfig';
import { SCENE_LABELS, VideoJob, VideoLook } from './look';
import { LogoFields, LookPreview, StyleFields, TextFields } from './LookFields';
import { SceneFields } from './SceneFields';

type Mode = 'garder' | 'affichage' | 'tout';

const MODES: { value: Mode; title: string; text: string }[] = [
  { value: 'garder', title: 'Garder le texte et la voix', text: 'Seuls vos changements s’appliquent. Une voix n’est refaite que si vous corrigez son texte.' },
  { value: 'affichage', title: 'Refaire l’image avec l’IA, garder l’audio', text: 'Les voix restent. L’IA choisit de nouveaux titres, textes à l’écran, icônes et types de sections.' },
  { value: 'tout', title: 'Tout refaire avec l’IA, audio compris', text: 'Nouveau texte d’après l’explication actuelle, et nouvelles voix. Utilise vos crédits.' },
];

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** Modifier une vidéo, publiée ou à valider : textes, logo, style, sections, ou la refaire avec l'IA. */
export function EditVideoDialog({ video, published, defaultLook, watermarkUrl, ready, onClose, onStart }: {
  video: GeneratedVideo;
  published: boolean;
  /** Pour une vidéo dont le projet n'a pas été gardé : l'apparence des prochaines vidéos. */
  defaultLook: VideoLook;
  watermarkUrl: string | null;
  ready: { text: boolean; voice: boolean; /** Ce qui empêche toute création, ou null. */ blocked: string | null };
  onClose: () => void;
  onStart: (job: Omit<VideoJob, 'id'>) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [look, setLook] = useState<VideoLook>(defaultLook);
  /** Sections d'origine ; null si la vidéo ne peut être que refaite entièrement. */
  const [original, setOriginal] = useState<VideoScene[] | null>(null);
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [mode, setMode] = useState<Mode>('garder');
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    getVideoProject(video.videoUrl)
      .then(({ project }) => {
        if (cancelled) return;
        setMode(project ? 'garder' : 'tout');
        if (!project) return;
        setLook(project.look as unknown as VideoLook);
        setOriginal(project.scenes);
        setScenes(project.scenes);
      })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Chargement impossible'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [video.videoUrl]);

  const set = (fields: Partial<VideoLook>) => setLook(l => ({ ...l, ...fields }));
  const move = (from: number, to: number) => setScenes(list => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  });
  /** Voix corrigée, ou dont le fichier a disparu. */
  const toRead = (s: VideoScene) => {
    const from = original?.find(o => o.source === s.source);
    return !from || from.seconds == null || !sameText(from.voix, s.voix);
  };
  const newVoices = scenes.filter(toRead).length;
  const needsText = mode !== 'garder';
  const needsVoice = mode === 'tout' || newVoices > 0;
  const stop = ready.blocked
    || (needsText && !ready.text && 'Réglez d’abord l’écriture du texte dans « IA et voix ».')
    || (needsVoice && !ready.voice && 'Réglez d’abord la voix dans « IA et voix ».')
    || (mode !== 'tout' && scenes.some(s => !s.voix.trim()) && 'Une section n’a pas de texte pour la voix.')
    || null;
  const summary = mode === 'tout' ? 'Nouveau texte et nouvelles voix.'
    : newVoices ? `${newVoices} voix à refaire, les autres sont gardées.` : 'Toutes les voix sont gardées.';

  const start = () => {
    onStart({
      url: `${API_CONFIG.adminVideosUrl}/remake/${video.documentId}`,
      body: { videoUrl: video.videoUrl, mode, look, ...(mode === 'tout' ? {} : { scenes }) },
      documentId: video.documentId,
      title: video.title,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl w-[calc(100vw-1rem)] max-h-[94dvh] flex flex-col gap-0 p-0 overflow-hidden rounded-2xl">
        <DialogHeader className="p-4 sm:px-6 sm:pt-6 pr-12">
          <DialogTitle>Modifier la vidéo</DialogTitle>
          <DialogDescription>
            « {video.title || 'sans titre'} ». {published
              ? 'Une nouvelle version est créée ; celle en ligne ne change pas tant que vous n’avez pas validé.'
              : 'La nouvelle version remplacera celle qui attend votre validation.'}
          </DialogDescription>
        </DialogHeader>

        {loading ? <div className="py-16 grid place-items-center"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div> : (
          <div className="flex-1 min-h-0 min-w-0 overflow-y-auto space-y-5 px-4 sm:px-6 pb-5">
            <div className="grid md:grid-cols-3 gap-2" role="group" aria-label="Que refaire ?">
              {MODES.map(m => (
                <button key={m.value} type="button" aria-pressed={mode === m.value} disabled={!original && m.value !== 'tout'} onClick={() => setMode(m.value)}
                  className={`text-left rounded-2xl border-2 p-3 transition disabled:opacity-50 disabled:cursor-not-allowed ${mode === m.value ? 'border-primary bg-primary/5' : 'border-border enabled:hover:border-muted-foreground/40'}`}>
                  <span className="font-semibold block leading-snug">{m.title}</span>
                  <span className="text-sm text-muted-foreground">{m.text}</span>
                </button>
              ))}
            </div>
            {!original && <p className="text-sm rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-200 px-3 py-2">ClearDoc n’a pas gardé le texte et l’audio de cette vidéo, car elle date d’avant cette fonction. Refaites-la une fois entièrement : elle sera ensuite modifiable.</p>}

            <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-5 items-start">
              <Tabs defaultValue="texte" className="min-w-0">
                <TabsList className="h-auto flex-wrap justify-start gap-1">
                  <TabsTrigger value="texte" className="min-h-9">Texte et logo</TabsTrigger>
                  <TabsTrigger value="style" className="min-h-9">Style</TabsTrigger>
                  <TabsTrigger value="sections" className="min-h-9">Sections{original && mode !== 'tout' ? ` (${scenes.length})` : ''}</TabsTrigger>
                </TabsList>
                <TabsContent value="texte" className="pt-4 space-y-6">
                  <TextFields look={look} set={set} id="edit" hasLogo={Boolean(watermarkUrl)} />
                  {watermarkUrl ? <LogoFields look={look} set={set} id="edit" /> : <p className="text-sm text-muted-foreground">Aucun logo : ajoutez-en un dans l’onglet « Apparence ».</p>}
                </TabsContent>
                <TabsContent value="style" className="pt-4"><StyleFields look={look} set={set} id="edit" /></TabsContent>
                <TabsContent value="sections" className="pt-4">
                  {mode === 'tout' || !original ? (
                    <p className="text-sm text-muted-foreground">L’IA va écrire de nouvelles sections. Vous pourrez changer leur ordre ensuite, avec ce même bouton « Modifier ».</p>
                  ) : (
                    <>
                      <p className="mb-3 text-sm text-muted-foreground">
                        Changez l’ordre avec les flèches. {mode === 'affichage' ? 'L’IA refait les titres et les textes à l’écran.' : 'Le crayon ouvre les textes.'}
                      </p>
                      <ol className="space-y-2">
                        {scenes.map((s, i) => (
                          <li key={s.source ?? i} className="rounded-2xl border border-border p-3 space-y-3">
                            <div className="flex items-center gap-2">
                              <span className="h-7 w-7 shrink-0 rounded-full bg-muted grid place-items-center text-sm font-bold">{i + 1}</span>
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold truncate">{s.titre}</p>
                                <p className="text-sm text-muted-foreground truncate">{s.voix}</p>
                              </div>
                              {toRead(s) ? <Badge className="shrink-0 hidden sm:inline-flex">voix à refaire</Badge>
                                : s.type && <Badge variant="secondary" className="shrink-0 hidden sm:inline-flex">{SCENE_LABELS[s.type] ?? s.type}</Badge>}
                              <div className="flex shrink-0">
                                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Monter « ${s.titre} »`}><ArrowUp className="h-4 w-4" /></Button>
                                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={i === scenes.length - 1} onClick={() => move(i, i + 1)} aria-label={`Descendre « ${s.titre} »`}><ArrowDown className="h-4 w-4" /></Button>
                                {mode === 'garder' && <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-expanded={open === s.source} onClick={() => setOpen(open === s.source ? null : s.source ?? null)} aria-label={`Modifier les textes de « ${s.titre} »`}><Pencil className="h-4 w-4" /></Button>}
                                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={scenes.length === 1} onClick={() => setScenes(scenes.filter((_, j) => j !== i))} aria-label={`Retirer « ${s.titre} »`}><Trash2 className="h-4 w-4" /></Button>
                              </div>
                            </div>
                            {mode === 'garder' && open === s.source && <SceneFields scene={s} id={`edit-scene-${s.source}`} onChange={next => setScenes(scenes.map((x, j) => (j === i ? next : x)))} />}
                          </li>
                        ))}
                      </ol>
                      {scenes.length < original.length && <Button type="button" variant="link" className="px-0" onClick={() => setScenes([...scenes, ...original.filter(o => !scenes.some(s => s.source === o.source))])}>Remettre les sections retirées</Button>}
                    </>
                  )}
                </TabsContent>
              </Tabs>
              <div className="order-first lg:order-none lg:sticky lg:top-0 space-y-2">
                <LookPreview look={look} watermarkUrl={watermarkUrl} title={video.title || undefined} />
                <p className="text-xs text-muted-foreground text-center">Aperçu de la mise en page, avec un texte d’exemple</p>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:items-center border-t border-border p-4 sm:px-6">
          {error ? <div className="sm:mr-auto"><DialogError message={error} /></div>
            : stop ? <p className="sm:mr-auto text-sm text-amber-800 dark:text-amber-300">{stop}</p>
              : !loading && <p className="sm:mr-auto text-sm text-muted-foreground">{summary} Comptez quelques minutes.</p>}
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="button" onClick={start} disabled={loading || Boolean(error) || Boolean(stop)} className="gap-2"><Clapperboard className="h-4 w-4" />Créer la nouvelle version</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
