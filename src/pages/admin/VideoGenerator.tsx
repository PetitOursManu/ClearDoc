import { ReactNode, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { DialogError } from '@/components/DialogError';
import { useAuth } from '@/contexts/AuthContext';
import {
  getAdminDocuments, getAdminSettings, getGeneratedVideos, getRemotionStatus, getVideoAi, getWatermarkStatus,
  GeneratedVideo, RemotionStatus, VideoAi,
} from '@/config/apiConfig';
import { PayslipItem } from '@/types/payslip';
import { AiTab } from './video/AiTab';
import { CreateTab } from './video/CreateTab';
import { EditVideoDialog } from './video/EditVideoDialog';
import { EngineTab } from './video/EngineTab';
import { LibraryTab } from './video/LibraryTab';
import { LookTab } from './video/LookTab';
import { DEFAULT_LOOK, lookFromSettings, VideoJob, VideoLook } from './video/look';

type TabId = 'creer' | 'videos' | 'apparence' | 'ia' | 'moteur';

/** Étape de préparation : faite, ou à faire avec un accès direct à son réglage. */
function Step({ done, label, todo, onFix }: { done: boolean; label: string; todo: string; onFix: () => void }) {
  const look = 'inline-flex items-center gap-1.5 rounded-full border px-3 min-h-9 text-sm';
  if (done) return <li className={`${look} border-border`}><CheckCircle2 className="h-4 w-4 text-green-700 dark:text-green-400" aria-hidden="true" />{label}</li>;
  return (
    <li>
      <button type="button" onClick={onFix} className={`${look} border-amber-400 bg-amber-50 dark:bg-amber-900/20 font-semibold hover:underline underline-offset-4`}>
        <CircleAlert className="h-4 w-4 text-amber-700 dark:text-amber-300" aria-hidden="true" />{todo}
      </button>
    </li>
  );
}

/** Vidéos explicatives : création, vidéos publiées, apparence, services d'IA, moteur. */
export function VideoGenerator() {
  const { canGenerateVideos } = useAuth();
  const [tab, setTab] = useState<TabId>('creer');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<PayslipItem[]>([]);
  const [videos, setVideos] = useState<GeneratedVideo[]>([]);
  const [ai, setAi] = useState<VideoAi | null>(null);
  const [remotion, setRemotion] = useState<RemotionStatus>({ installed: false, version: null });
  const [look, setLook] = useState<VideoLook>(DEFAULT_LOOK);
  const [watermarkUrl, setWatermarkUrl] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ video: GeneratedVideo; published: boolean } | null>(null);
  const [job, setJob] = useState<VideoJob | null>(null);

  const refreshVideos = useCallback(() => getGeneratedVideos().then(r => setVideos(r.videos ?? [])).catch(() => {}), []);

  useEffect(() => {
    Promise.all([getAdminDocuments(), getVideoAi(), getAdminSettings(), getRemotionStatus(), getWatermarkStatus(), refreshVideos()])
      .then(([docs, aiData, settings, remotionData, watermark]) => {
        setDocuments([...(docs.items ?? [])].sort((a, b) => a.title.localeCompare(b.title, 'fr')));
        setAi(aiData);
        setLook(lookFromSettings(settings));
        setRemotion(remotionData);
        setWatermarkUrl(watermark.exists ? watermark.url : null);
      })
      .catch(err => setError(err instanceof Error ? err.message : 'Chargement impossible'))
      .finally(() => setLoading(false));
  }, [refreshVideos]);

  if (loading) return <div className="py-24 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  if (!ai) return <div className="px-4 py-8 max-w-5xl mx-auto"><AdminPageHeader title="Vidéos" /><DialogError message={error} /></div>;

  const engineReady = remotion.installed && !remotion.missing?.length && !remotion.installing;
  const missing = [
    !ai.text.ready && 'régler l’écriture du texte',
    !ai.voice.ready && 'régler la voix',
    !engineReady && (remotion.installing ? 'attendre la fin de l’installation du moteur' : remotion.installed ? 'mettre à jour le moteur' : 'installer le moteur'),
  ].filter(Boolean);
  /** Ce qui empêche toute création, même en gardant le texte et la voix. */
  const noRender = !canGenerateVideos ? 'Votre compte n’est pas autorisé à créer des vidéos.'
    : engineReady ? null : 'Le moteur vidéo n’est pas prêt : voyez l’onglet « Moteur ».';
  const blocked = {
    text: !canGenerateVideos || !ai.text.ready,
    video: !canGenerateVideos
      ? 'Votre compte n’est pas autorisé à créer des vidéos.'
      : missing.length ? `Avant de créer une vidéo, il reste à ${missing.join(', ')}.` : null,
  };
  const tabs: { id: TabId; label: string; content: ReactNode }[] = [
    {
      id: 'creer', label: 'Créer',
      content: <CreateTab documents={documents} withVideo={new Set(videos.map(v => v.documentId))} look={look} watermarkUrl={watermarkUrl} blocked={blocked} selectedId={selectedId} job={job}
        onSelect={setSelectedId} onUsualLook={setLook} onPublished={refreshVideos} onEdit={video => setEditing({ video, published: false })} />,
    },
    {
      id: 'videos', label: `Vidéos publiées (${videos.length})`,
      content: <LibraryTab videos={videos} onDeleted={id => setVideos(v => v.filter(x => x.documentId !== id))} onEdit={video => setEditing({ video, published: true })} />,
    },
    { id: 'apparence', label: 'Apparence', content: <LookTab look={look} onChange={setLook} watermarkUrl={watermarkUrl} onWatermark={setWatermarkUrl} /> },
    { id: 'ia', label: 'IA et voix', content: <AiTab data={ai} onSaved={setAi} canTest={canGenerateVideos} /> },
    { id: 'moteur', label: 'Moteur', content: <EngineTab status={remotion} onStatus={setRemotion} /> },
  ];

  return (
    <div className="px-4 py-8 max-w-5xl mx-auto">
      <AdminPageHeader title="Vidéos" description="Transformez une explication en courte vidéo : l’IA écrit le texte, une voix le lit, et vous validez avant de publier." />
      <ul className="flex flex-wrap gap-2 mb-6" aria-label="Préparation">
        <Step done={ai.text.ready} label={`Texte : ${ai.text.providers[ai.text.provider].label}`} todo="Régler l’écriture du texte" onFix={() => setTab('ia')} />
        <Step done={ai.voice.ready} label={`Voix : ${ai.voice.providers[ai.voice.provider].label}`} todo="Régler la voix" onFix={() => setTab('ia')} />
        <Step done={engineReady} label="Moteur installé" todo={remotion.installing ? 'Moteur en cours d’installation' : remotion.installed ? 'Mettre à jour le moteur' : 'Installer le moteur'} onFix={() => setTab('moteur')} />
      </ul>
      <Tabs value={tab} onValueChange={v => setTab(v as TabId)}>
        <TabsList className="h-auto flex-wrap justify-start gap-1 mb-6">
          {tabs.map(t => <TabsTrigger key={t.id} value={t.id} className="min-h-9">{t.label}</TabsTrigger>)}
        </TabsList>
        {/* « Créer » reste en place : changer d'onglet ne perd ni le texte relu, ni l'avancement. */}
        {tabs.map(t => (
          <TabsContent key={t.id} value={t.id} forceMount={t.id === 'creer' ? true : undefined} className="data-[state=inactive]:hidden">{t.content}</TabsContent>
        ))}
      </Tabs>
      {editing && (
        <EditVideoDialog key={editing.video.videoUrl} video={editing.video} published={editing.published} defaultLook={look} watermarkUrl={watermarkUrl}
          ready={{ text: ai.text.ready, voice: ai.voice.ready, blocked: noRender }} onClose={() => setEditing(null)}
          onStart={next => { setJob(j => ({ ...next, id: (j?.id ?? 0) + 1 })); setTab('creer'); }} />
      )}
    </div>
  );
}
