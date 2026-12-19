import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Video, Settings, Sparkles, Download, Trash2, Loader2,
  AlertCircle, CheckCircle2, XCircle, Save, PackagePlus, PackageMinus, X, Palette, Stamp, Coins,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import {
  API_CONFIG, getData, getAdminSettings, saveAdminSettings,
  getRemotionStatus, uninstallRemotion, getGeneratedVideos, deleteVideo,
  publishVideo, discardVideo, streamSSE,
  getWatermarkStatus, uploadWatermark, deleteWatermark, getPendingVideo,
  type RemotionStatus, type GeneratedVideo,
} from '@/config/apiConfig';
import { PayslipItem } from '@/types/payslip';
import { VIDEO_THEMES, DEFAULT_THEME, ACCENT_PRESETS, resolveBgPreview, type VideoTheme, type BgConfig } from '@/lib/videoThemes';

const BG_MODES: { value: string; label: string }[] = [
  { value: 'theme', label: 'Fond du thème' },
  { value: 'solid', label: 'Couleur unie' },
  { value: 'gradient', label: 'Dégradé' },
];

const WM_POSITIONS: { value: string; label: string }[] = [
  { value: 'top-left', label: 'Haut gauche' },
  { value: 'top-right', label: 'Haut droite' },
  { value: 'bottom-left', label: 'Bas gauche' },
  { value: 'bottom-right', label: 'Bas droite' },
];
const WM_SIZES: { value: string; label: string }[] = [
  { value: 'small', label: 'Petit' },
  { value: 'medium', label: 'Moyen' },
  { value: 'large', label: 'Grand' },
];

const QUALITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'high', label: 'Haute (1080p, ~CRF 18)' },
  { value: 'standard', label: 'Standard (1080p, plus léger)' },
  { value: 'light', label: 'Légère (1080p, mini-poids)' },
];

const WM_PREVIEW_CORNER: Record<string, string> = {
  'top-left': 'top-2 left-2',
  'top-right': 'top-2 right-2',
  'bottom-left': 'bottom-2 left-2',
  'bottom-right': 'bottom-2 right-2',
};

const SETTINGS_FIELDS: { key: string; label: string; placeholder: string; isKey: boolean }[] = [
  { key: 'AI_API_KEY', label: 'Clé API IA', placeholder: 'sk-...', isKey: true },
  { key: 'AI_API_BASE_URL', label: 'URL API IA', placeholder: 'https://api.deepseek.com/v1', isKey: false },
  { key: 'AI_MODEL', label: 'Modèle IA', placeholder: 'deepseek-chat', isKey: false },
  { key: 'ELEVENLABS_API_KEY', label: 'Clé API ElevenLabs', placeholder: 'xi-...', isKey: true },
  { key: 'ELEVENLABS_VOICE_ID', label: 'ID Voix ElevenLabs', placeholder: 'O31r762Gb3WFygrEOGh0', isKey: false },
];

function ThemeCard({ theme, accent, selected, onClick }: {
  theme: VideoTheme; accent: string; selected: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={theme.description}
      className={`rounded-lg overflow-hidden border-2 transition-all text-left ${
        selected ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50'
      }`}
    >
      <div className="h-16 p-2 flex flex-col justify-end" style={{ background: theme.bgGradient || theme.bg }}>
        <div
          className="text-[8px] font-bold px-1.5 py-0.5 rounded-full w-fit mb-1"
          style={{ background: theme.badgeBg(accent), color: theme.badgeText(accent) }}
        >
          Section
        </div>
        <div className="text-[9px] font-bold" style={{ color: theme.textPrimary }}>Titre exemple</div>
        <div className="h-0.5 w-1/3 rounded mt-1" style={{ background: accent }} />
      </div>
      <div className="px-2 py-1.5 bg-card">
        <p className="text-[11px] font-medium">{theme.emoji} {theme.name}</p>
      </div>
    </button>
  );
}

function ThemePreview({ theme, accent, watermarkUrl, watermarkPosition, bg }: {
  theme: VideoTheme; accent: string; watermarkUrl?: string | null; watermarkPosition?: string; bg: BgConfig;
}) {
  const preview = resolveBgPreview(theme, bg);
  return (
    <div className="rounded-lg overflow-hidden border border-border">
      <div className="text-xs text-muted-foreground px-3 py-1.5 border-b border-border bg-muted">
        Aperçu — thème {theme.name}
      </div>
      <div className="relative p-6 flex flex-col items-center justify-center text-center" style={{ background: preview.background, minHeight: 170 }}>
        {watermarkUrl && (
          <img
            src={watermarkUrl}
            alt="Watermark"
            className={`absolute ${WM_PREVIEW_CORNER[watermarkPosition || 'bottom-right']} h-6 w-auto object-contain pointer-events-none`}
          />
        )}
        {theme.variant === 'minimal' ? (
          <div className="mb-3"><Coins className="h-9 w-9" style={{ color: accent }} /></div>
        ) : (
          <div
            className="flex items-center justify-center mb-3"
            style={{
              width: 56,
              height: 56,
              borderRadius: theme.variant === 'cyber' ? 10 : theme.variant === 'curvy' ? '42% 58% 56% 44% / 48% 42% 58% 52%' : '50%',
              background: theme.variant === 'curvy' ? accent : `${accent}14`,
              border: theme.variant === 'curvy' ? 'none' : `2px solid ${accent}33`,
              boxShadow: theme.variant === 'cyber' ? `0 0 18px ${accent}66` : 'none',
            }}
          >
            <Coins className="h-7 w-7" style={{ color: theme.variant === 'curvy' ? '#ffffff' : accent }} />
          </div>
        )}
        <div className="flex items-center gap-1.5 mb-2">
          <div className="w-1 h-4 rounded" style={{ background: accent }} />
          <span
            className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border"
            style={{ background: theme.badgeBg(accent), color: theme.badgeText(accent), borderColor: `${accent}40` }}
          >
            TITRE DE LA SCÈNE
          </span>
        </div>
        <p className="text-sm font-extrabold" style={{ color: preview.textPrimary }}>
          Une idée clé courte
        </p>
        <div className="absolute bottom-0 left-0 h-0.5 rounded" style={{ width: '33%', background: accent }} />
      </div>
    </div>
  );
}

export function VideoGenerator() {
  const navigate = useNavigate();
  const { isAdmin, canGenerateVideos } = useAuth();

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // --- Section paramètres ---
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [fromEnv, setFromEnv] = useState<Record<string, boolean>>({});
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  // --- Section Remotion ---
  const [remotion, setRemotion] = useState<RemotionStatus>({ installed: false, version: null });
  const [installing, setInstalling] = useState(false);
  const [installLogs, setInstallLogs] = useState<string[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  // --- Section apparence ---
  const [selectedTheme, setSelectedTheme] = useState<string>(DEFAULT_THEME.id);
  const [accentColor, setAccentColor] = useState<string>(DEFAULT_THEME.defaultAccent);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [appearanceSaved, setAppearanceSaved] = useState(false);
  // Watermark
  const [watermark, setWatermark] = useState<{ exists: boolean; url: string | null }>({ exists: false, url: null });
  const [wmPosition, setWmPosition] = useState<string>('bottom-right');
  const [wmSize, setWmSize] = useState<string>('medium');
  const [uploadingWatermark, setUploadingWatermark] = useState(false);
  const wmFileRef = useRef<HTMLInputElement>(null);
  const [quality, setQuality] = useState<string>('high');
  // Moteur Studio 2027
  const [engine, setEngine] = useState<string>('studio');
  const [videoFormat, setVideoFormat] = useState<string>('landscape');
  const [captions, setCaptions] = useState(true);
  const [mascot, setMascot] = useState(true);
  const [transitions, setTransitions] = useState<string>('dynamique');
  // Fond personnalisé
  const [bgMode, setBgMode] = useState<string>('theme');
  const [bgColor1, setBgColor1] = useState<string>('#0f172a');
  const [bgColor2, setBgColor2] = useState<string>('#1e293b');
  const [bgAngle, setBgAngle] = useState<number>(135);

  // --- Section génération ---
  const [documents, setDocuments] = useState<PayslipItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [resultVideoUrl, setResultVideoUrl] = useState<string | null>(null);
  const [videoBust, setVideoBust] = useState(0);
  const [isPending, setIsPending] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [videos, setVideos] = useState<GeneratedVideo[]>([]);

  useEffect(() => {
    if (!isAdmin) { navigate('/admin/login'); return; }
    Promise.all([
      getAdminSettings().catch(() => ({} as Record<string, string | boolean>)),
      getRemotionStatus().catch((): RemotionStatus => ({ installed: false, version: null })),
      getData().catch(() => ({ items: [] as PayslipItem[] })),
      getGeneratedVideos().catch(() => ({ videos: [] as GeneratedVideo[] })),
      getWatermarkStatus().catch(() => ({ exists: false, url: null, position: 'bottom-right', size: 'medium' })),
      getPendingVideo().catch(() => ({ pending: null })),
    ])
      .then(([settingsData, remotionData, docsData, videosData, watermarkData, pendingData]) => {
        const vals: Record<string, string> = {};
        const env: Record<string, boolean> = {};
        for (const f of SETTINGS_FIELDS) {
          const raw = settingsData[f.key];
          vals[f.key] = typeof raw === 'string' ? raw : '';
          env[f.key] = Boolean(settingsData[`${f.key}__fromEnv`]);
        }
        setSettings(vals);
        setFromEnv(env);
        // Apparence persistée
        const themeVal = settingsData['VIDEO_THEME'];
        const accentVal = settingsData['VIDEO_ACCENT_COLOR'];
        if (typeof themeVal === 'string' && VIDEO_THEMES[themeVal]) setSelectedTheme(themeVal);
        if (typeof accentVal === 'string' && accentVal) setAccentColor(accentVal);
        const qualityVal = settingsData['VIDEO_QUALITY'];
        if (typeof qualityVal === 'string' && qualityVal) setQuality(qualityVal);
        const str = (k: string) => (typeof settingsData[k] === 'string' ? settingsData[k] as string : '');
        if (str('VIDEO_ENGINE')) setEngine(str('VIDEO_ENGINE'));
        if (str('VIDEO_FORMAT')) setVideoFormat(str('VIDEO_FORMAT'));
        if (str('VIDEO_TRANSITIONS')) setTransitions(str('VIDEO_TRANSITIONS'));
        if (str('VIDEO_CAPTIONS')) setCaptions(str('VIDEO_CAPTIONS') !== '0');
        if (str('VIDEO_MASCOT')) setMascot(str('VIDEO_MASCOT') !== '0');
        // Fond personnalisé
        const bgModeVal = settingsData['VIDEO_BG_MODE'];
        const bgC1 = settingsData['VIDEO_BG_COLOR1'];
        const bgC2 = settingsData['VIDEO_BG_COLOR2'];
        const bgAng = settingsData['VIDEO_BG_ANGLE'];
        if (typeof bgModeVal === 'string' && bgModeVal) setBgMode(bgModeVal);
        if (typeof bgC1 === 'string' && bgC1) setBgColor1(bgC1);
        if (typeof bgC2 === 'string' && bgC2) setBgColor2(bgC2);
        if (typeof bgAng === 'string' && bgAng && Number.isFinite(+bgAng)) setBgAngle(+bgAng);
        // Watermark
        setWatermark({ exists: watermarkData.exists, url: watermarkData.url });
        if (watermarkData.position) setWmPosition(watermarkData.position);
        if (watermarkData.size) setWmSize(watermarkData.size);
        setRemotion(remotionData);
        setDocuments((docsData.items ?? []) as PayslipItem[]);
        setVideos((videosData.videos ?? []) as GeneratedVideo[]);
        // Dernière vidéo non validée : on la repropose pour validation
        const pending = pendingData.pending;
        if (pending) {
          setSelectedDoc(pending.documentId);
          setResultVideoUrl(pending.videoUrl);
          setVideoBust(Date.now());
          setIsPending(true);
        }
      })
      .finally(() => setLoading(false));
  }, [isAdmin, navigate]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [installLogs]);

  const handleSettingChange = (key: string, value: string) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    setSettingsSaved(false);
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setError(null);
    try {
      // N'envoyer que les champs modifiés (non masqués, non vides)
      const payload: Record<string, string> = {};
      for (const f of SETTINGS_FIELDS) {
        const val = settings[f.key];
        if (val && !val.startsWith('***')) payload[f.key] = val;
      }
      await saveAdminSettings(payload);
      setSettingsSaved(true);
      // Recharger les valeurs masquées
      const refreshed = await getAdminSettings();
      const vals: Record<string, string> = {};
      for (const f of SETTINGS_FIELDS) {
        const raw = refreshed[f.key];
        vals[f.key] = typeof raw === 'string' ? raw : '';
      }
      setSettings(vals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleInstall = async () => {
    setInstalling(true);
    setInstallLogs([]);
    setError(null);
    try {
      await streamSSE(API_CONFIG.remotionInstallUrl, (data) => {
        if (data.log) setInstallLogs(prev => [...prev, String(data.log).replace(/\n+$/, '')]);
        if (data.error) setError(data.error);
        if (data.done) setInstallLogs(prev => [...prev, '✓ Installation terminée.']);
      });
      const status = await getRemotionStatus();
      setRemotion(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'installation');
    } finally {
      setInstalling(false);
    }
  };

  const handleUninstall = async () => {
    if (!window.confirm('Désinstaller Remotion ? Les vidéos déjà générées restent disponibles.')) return;
    setError(null);
    try {
      await uninstallRemotion();
      setRemotion({ installed: false, version: null });
      setInstallLogs([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la désinstallation');
    }
  };

  const handleSaveAppearance = async () => {
    setSavingAppearance(true);
    setError(null);
    try {
      await saveAdminSettings({
        VIDEO_THEME: selectedTheme,
        VIDEO_ACCENT_COLOR: accentColor,
        VIDEO_WATERMARK_POSITION: wmPosition,
        VIDEO_WATERMARK_SIZE: wmSize,
        VIDEO_QUALITY: quality,
        VIDEO_BG_MODE: bgMode,
        VIDEO_BG_COLOR1: bgColor1,
        VIDEO_BG_COLOR2: bgColor2,
        VIDEO_BG_ANGLE: String(bgAngle),
        VIDEO_ENGINE: engine,
        VIDEO_FORMAT: videoFormat,
        VIDEO_TRANSITIONS: transitions,
        VIDEO_CAPTIONS: captions ? '1' : '0',
        VIDEO_MASCOT: mascot ? '1' : '0',
      });
      setAppearanceSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleUploadWatermark = async (file: File) => {
    setUploadingWatermark(true);
    setError(null);
    try {
      const res = await uploadWatermark(file);
      setWatermark({ exists: true, url: res.url });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'upload du watermark');
    } finally {
      setUploadingWatermark(false);
      if (wmFileRef.current) wmFileRef.current.value = '';
    }
  };

  const handleDeleteWatermark = async () => {
    if (!window.confirm('Supprimer le watermark ? Les vidéos déjà générées ne sont pas modifiées.')) return;
    setError(null);
    try {
      await deleteWatermark();
      setWatermark({ exists: false, url: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    }
  };

  const handleGenerate = async () => {
    if (!selectedDoc) return;
    setGenerating(true);
    setProgress(0);
    setProgressMsg('Initialisation...');
    setResultVideoUrl(null);
    setPublished(false);
    setIsPending(false);
    setError(null);
    try {
      await streamSSE(`${API_CONFIG.adminVideosUrl}/generate/${selectedDoc}`, (data) => {
        if (typeof data.progress === 'number') setProgress(data.progress);
        if (data.message) setProgressMsg(data.message);
        if (data.error) setError(data.error);
        if (data.done && data.videoUrl) {
          setResultVideoUrl(data.videoUrl);
          setVideoBust(Date.now());
          setProgress(100);
        }
      }, { body: JSON.stringify({
        theme: selectedTheme, accentColor, quality, bg: { mode: bgMode, color1: bgColor1, color2: bgColor2, angle: bgAngle },
        engine, format: videoFormat, captions, mascot, transitions,
      }) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération');
    } finally {
      setGenerating(false);
    }
  };

  const handlePublish = async () => {
    if (!resultVideoUrl || !selectedDoc) return;
    setPublishing(true);
    setError(null);
    try {
      await publishVideo(selectedDoc, resultVideoUrl);
      setPublished(true);
      setIsPending(false);
      const refreshed = await getGeneratedVideos();
      setVideos(refreshed.videos ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la publication');
    } finally {
      setPublishing(false);
    }
  };

  const handleReject = async () => {
    if (!resultVideoUrl) return;
    try {
      await discardVideo(resultVideoUrl);
    } catch {
      // Fichier déjà absent : on ignore
    }
    setResultVideoUrl(null);
    setPublished(false);
    setIsPending(false);
    setProgress(0);
    setProgressMsg('');
  };

  const handleDeleteVideo = async (documentId: string) => {
    if (!window.confirm('Supprimer cette vidéo ? Cette action est irréversible.')) return;
    try {
      await deleteVideo(documentId);
      setVideos(prev => prev.filter(v => v.documentId !== documentId));
      if (videos.find(v => v.documentId === documentId)?.videoUrl === resultVideoUrl) {
        setResultVideoUrl(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const canGenerate = canGenerateVideos && remotion.installed && selectedDoc && !generating;

  return (
    <div className="w-full">

      <main className="px-4 py-8 max-w-4xl mx-auto">
        <div className="mb-8 flex items-center gap-3">
          <div className="bg-blue-100 dark:bg-blue-900/30 rounded-lg p-2.5">
            <Video className="h-6 w-6 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground">Génération vidéo</h1>
            <p className="text-muted-foreground">Créez automatiquement des vidéos explicatives pour vos documents.</p>
          </div>
        </div>

        {error && (
          <div className="mb-6 flex items-center justify-between gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
            <button onClick={() => setError(null)} className="shrink-0"><X className="h-4 w-4" /></button>
          </div>
        )}

        <div className="space-y-6">
          {/* Section 1 — Paramètres API */}
          <section className="bg-card rounded-xl shadow-sm border border-border p-5">
            <h2 className="text-lg font-semibold text-foreground mb-1 flex items-center gap-2">
              <Settings className="h-5 w-5 text-muted-foreground" />
              Paramètres API
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Les clés sont stockées en base de données. Pour une sécurité maximale, configurez-les dans les
              variables d'environnement Coolify.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SETTINGS_FIELDS.map(field => (
                <div key={field.key} className="space-y-1.5">
                  <Label htmlFor={field.key} className="text-sm flex items-center gap-2">
                    {field.label}
                    {fromEnv[field.key] && (
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">env</Badge>
                    )}
                  </Label>
                  <Input
                    id={field.key}
                    type={field.isKey ? 'text' : 'text'}
                    value={settings[field.key] ?? ''}
                    placeholder={field.placeholder}
                    disabled={fromEnv[field.key]}
                    onChange={e => handleSettingChange(field.key, e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3 mt-4">
              <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-2">
                {savingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Sauvegarder
              </Button>
              {settingsSaved && (
                <span className="text-sm text-green-600 dark:text-green-400 flex items-center gap-1">
                  <CheckCircle2 className="h-4 w-4" /> Enregistré
                </span>
              )}
            </div>
          </section>

          {/* Section 2 — Remotion */}
          <section className="bg-card rounded-xl shadow-sm border border-border p-5">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                <Video className="h-5 w-5 text-muted-foreground" />
                Remotion
              </h2>
              {remotion.installed ? (
                <Badge className="bg-green-100 text-green-700 hover:bg-green-100 dark:bg-green-900/30 dark:text-green-400 gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Installé{remotion.version ? ` (v${remotion.version})` : ''}
                </Badge>
              ) : (
                <Badge variant="secondary" className="gap-1 text-muted-foreground">
                  <XCircle className="h-3.5 w-3.5" /> Non installé
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Remotion et Chromium (~150 Mo) sont installés dans <code className="text-xs px-1 py-0.5 bg-muted rounded">node_modules/</code>.
              Ils devront être réinstallés après un redémarrage du conteneur.
            </p>

            <div className="flex gap-3">
              <Button onClick={handleInstall} disabled={installing || (remotion.installed && !remotion.missing?.length)} className="gap-2">
                {installing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
                {installing ? 'Installation...' : remotion.installed && remotion.missing?.length ? 'Mettre à jour Remotion' : 'Installer Remotion'}
              </Button>
              <Button onClick={handleUninstall} disabled={installing || !remotion.installed} variant="outline" className="gap-2">
                <PackageMinus className="h-4 w-4" />
                Désinstaller
              </Button>
            </div>

            {(installing || installLogs.length > 0) && (
              <div
                ref={logRef}
                className="mt-4 h-48 overflow-y-auto rounded-lg bg-slate-950 text-slate-200 font-mono text-xs p-3 whitespace-pre-wrap"
              >
                {installLogs.map((line, i) => <div key={i}>{line}</div>)}
                {installing && <div className="animate-pulse">…</div>}
              </div>
            )}
          </section>

          {/* Section — Apparence des vidéos */}
          <section className="bg-card rounded-xl shadow-sm border border-border p-5">
            <h2 className="text-lg font-semibold text-foreground mb-1 flex items-center gap-2">
              <Palette className="h-5 w-5 text-muted-foreground" />
              Apparence des vidéos
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Choisissez un thème et une couleur d'accentuation pour toutes vos vidéos générées.
            </p>

            {/* Grille des thèmes */}
            <div className="mb-6">
              <Label className="text-sm mb-3 block">Thème</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {Object.values(VIDEO_THEMES).map((theme) => (
                  <ThemeCard
                    key={theme.id}
                    theme={theme}
                    accent={accentColor}
                    selected={selectedTheme === theme.id}
                    onClick={() => { setSelectedTheme(theme.id); setAppearanceSaved(false); }}
                  />
                ))}
              </div>
            </div>

            {/* Couleur d'accentuation */}
            <div className="mb-6">
              <Label className="text-sm mb-3 block">Couleur d'accentuation</Label>
              <div className="flex gap-2 flex-wrap mb-3">
                {ACCENT_PRESETS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    title={color.name}
                    onClick={() => { setAccentColor(color.value); setAppearanceSaved(false); }}
                    className={`w-8 h-8 rounded-full border-2 transition-all ${
                      accentColor === color.value ? 'border-foreground scale-110' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: color.value }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => { setAccentColor(e.target.value); setAppearanceSaved(false); }}
                  className="w-10 h-10 rounded cursor-pointer border border-border bg-transparent"
                />
                <Input
                  value={accentColor}
                  onChange={(e) => { setAccentColor(e.target.value); setAppearanceSaved(false); }}
                  placeholder="#dc2626"
                  className="w-32 font-mono text-sm"
                />
                <span className="text-sm text-muted-foreground hidden sm:inline">
                  ou choisissez n'importe quelle couleur
                </span>
              </div>
            </div>

            {/* Fond personnalisé */}
            <div className="mb-6">
              <Label className="text-sm mb-3 block">Fond</Label>
              <Select value={bgMode} onValueChange={(v) => { setBgMode(v); setAppearanceSaved(false); }}>
                <SelectTrigger className="sm:w-72"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BG_MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>

              {bgMode === 'solid' && (
                <div className="flex items-center gap-3 mt-3">
                  <input
                    type="color"
                    value={bgColor1}
                    onChange={(e) => { setBgColor1(e.target.value); setAppearanceSaved(false); }}
                    className="w-10 h-10 rounded cursor-pointer border border-border bg-transparent"
                  />
                  <Input
                    value={bgColor1}
                    onChange={(e) => { setBgColor1(e.target.value); setAppearanceSaved(false); }}
                    placeholder="#0f172a"
                    className="w-32 font-mono text-sm"
                  />
                </div>
              )}

              {bgMode === 'gradient' && (
                <div className="mt-3 space-y-3">
                  <div className="flex items-center gap-5 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-10">Début</span>
                      <input
                        type="color"
                        value={bgColor1}
                        onChange={(e) => { setBgColor1(e.target.value); setAppearanceSaved(false); }}
                        className="w-10 h-10 rounded cursor-pointer border border-border bg-transparent"
                      />
                      <Input
                        value={bgColor1}
                        onChange={(e) => { setBgColor1(e.target.value); setAppearanceSaved(false); }}
                        className="w-28 font-mono text-sm"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-10">Fin</span>
                      <input
                        type="color"
                        value={bgColor2}
                        onChange={(e) => { setBgColor2(e.target.value); setAppearanceSaved(false); }}
                        className="w-10 h-10 rounded cursor-pointer border border-border bg-transparent"
                      />
                      <Input
                        value={bgColor2}
                        onChange={(e) => { setBgColor2(e.target.value); setAppearanceSaved(false); }}
                        className="w-28 font-mono text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground w-20">Angle {bgAngle}°</span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      value={bgAngle}
                      onChange={(e) => { setBgAngle(+e.target.value); setAppearanceSaved(false); }}
                      className="flex-1 max-w-xs accent-primary"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Watermark / Logo */}
            <div className="mb-6">
              <Label className="text-sm mb-3 flex items-center gap-2">
                <Stamp className="h-4 w-4" />
                Watermark (logo PNG)
              </Label>
              <p className="text-xs text-muted-foreground mb-3">
                Le logo est incrusté dans un coin de toutes les vidéos générées (impossible à retirer après téléchargement).
                Utilisez un PNG avec fond transparent.
              </p>

              <div className="flex items-center gap-3 mb-3">
                <input
                  ref={wmFileRef}
                  type="file"
                  accept=".png,image/png"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadWatermark(f); }}
                  className="block text-sm text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-muted file:text-foreground hover:file:bg-muted/80 cursor-pointer"
                />
                {uploadingWatermark && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              </div>

              {watermark.exists && watermark.url && (
                <div className="flex items-center gap-3 mb-3">
                  <div className="rounded-md border border-border bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-2">
                    <img src={watermark.url} alt="Watermark" className="h-12 w-auto object-contain" />
                  </div>
                  <Button variant="outline" size="sm" onClick={handleDeleteWatermark} className="gap-2 text-red-600 hover:text-red-700 dark:text-red-400">
                    <Trash2 className="h-4 w-4" /> Supprimer le logo
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Coin</Label>
                  <Select value={wmPosition} onValueChange={(v) => { setWmPosition(v); setAppearanceSaved(false); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WM_POSITIONS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Taille</Label>
                  <Select value={wmSize} onValueChange={(v) => { setWmSize(v); setAppearanceSaved(false); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WM_SIZES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            {/* Moteur Studio 2027 */}
            <div className="mb-6 rounded-xl border border-border p-4 space-y-4">
              <div>
                <Label className="text-sm mb-2 block">Moteur vidéo</Label>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[
                    { value: 'studio', title: 'Studio 2027', text: 'Cleary qui parle, sous-titres mot à mot, transitions, scènes variées (chiffre, ligne de fiche, étapes), format vertical.' },
                    { value: 'classique', title: 'Classique', text: 'Le moteur d’avant : icône, texte court et thèmes ci-dessus.' },
                  ].map(o => (
                    <button key={o.value} type="button" onClick={() => { setEngine(o.value); setAppearanceSaved(false); }} aria-pressed={engine === o.value}
                      className={`text-left rounded-xl border-2 p-3 transition ${engine === o.value ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'}`}>
                      <span className="font-semibold block">{o.title}</span>
                      <span className="text-xs text-muted-foreground">{o.text}</span>
                    </button>
                  ))}
                </div>
              </div>
              {engine === 'studio' && (
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-sm mb-1.5 block">Format</Label>
                    <Select value={videoFormat} onValueChange={(v) => { setVideoFormat(v); setAppearanceSaved(false); }}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="landscape">Paysage 16:9 (ordinateur, télévision)</SelectItem>
                        <SelectItem value="portrait">Vertical 9:16 (smartphone)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-sm mb-1.5 block">Transitions</Label>
                    <Select value={transitions} onValueChange={(v) => { setTransitions(v); setAppearanceSaved(false); }}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="doux">Douces (fondus)</SelectItem>
                        <SelectItem value="dynamique">Dynamiques (glissements, volets)</SelectItem>
                        <SelectItem value="creatif">Créatives (horloge, retournement)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <label className="flex items-center justify-between gap-3 text-sm">
                    Sous-titres mot à mot
                    <input type="checkbox" checked={captions} onChange={e => { setCaptions(e.target.checked); setAppearanceSaved(false); }} className="h-5 w-5 accent-[#B94E33]" />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-sm">
                    Cleary à l’écran (bouche synchronisée sur la voix)
                    <input type="checkbox" checked={mascot} onChange={e => { setMascot(e.target.checked); setAppearanceSaved(false); }} className="h-5 w-5 accent-[#B94E33]" />
                  </label>
                </div>
              )}
              {engine === 'studio' && remotion.installed && remotion.missing && remotion.missing.length > 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Il manque {remotion.missing.join(', ')} : utilisez « Installer » dans la section Remotion pour mettre à jour.
                </p>
              )}
            </div>

            {/* Qualité / poids de la vidéo */}
            <div className="mb-6">
              <Label className="text-sm mb-2 block">Qualité vidéo (poids du fichier)</Label>
              <Select value={quality} onValueChange={(v) => { setQuality(v); setAppearanceSaved(false); }}>
                <SelectTrigger className="sm:w-80"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {QUALITY_OPTIONS.map(q => <SelectItem key={q.value} value={q.value}>{q.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1.5">
                Rendu en 1080p natif (au lieu de 2880×1620) → fichiers bien plus légers à qualité équivalente.
              </p>
            </div>

            {/* Aperçu */}
            <div className="mb-4">
              <ThemePreview
                theme={VIDEO_THEMES[selectedTheme] ?? DEFAULT_THEME}
                accent={accentColor}
                watermarkUrl={watermark.exists ? watermark.url : null}
                watermarkPosition={wmPosition}
                bg={{ mode: bgMode as BgConfig['mode'], color1: bgColor1, color2: bgColor2, angle: bgAngle }}
              />
            </div>

            <div className="flex items-center gap-3">
              <Button onClick={handleSaveAppearance} disabled={savingAppearance} variant="outline" size="sm" className="gap-2">
                {savingAppearance ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Sauvegarder l'apparence
              </Button>
              {appearanceSaved && (
                <span className="text-sm text-green-600 dark:text-green-400 flex items-center gap-1">
                  <CheckCircle2 className="h-4 w-4" /> Enregistré
                </span>
              )}
            </div>
          </section>

          {/* Section 3 — Générer une vidéo */}
          <section className="bg-card rounded-xl shadow-sm border border-border p-5">
            <h2 className="text-lg font-semibold text-foreground mb-1 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-muted-foreground" />
              Générer une vidéo
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Sélectionnez un document. La vidéo est générée à partir de son titre et de sa description.
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <Select value={selectedDoc} onValueChange={setSelectedDoc} disabled={generating}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choisir un document..." />
                  </SelectTrigger>
                  <SelectContent>
                    {documents.map(doc => (
                      <SelectItem key={doc.id} value={doc.id}>{doc.title || '(sans titre)'}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={handleGenerate} disabled={!canGenerate} className="gap-2 shrink-0">
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Générer la vidéo
              </Button>
            </div>

            {!canGenerateVideos && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                Votre compte n'est pas autorisé à générer des vidéos (réglage de vos accès dans Kosmy Board).
              </p>
            )}

            {canGenerateVideos && !remotion.installed && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                Installez Remotion (section ci-dessus) avant de générer une vidéo.
              </p>
            )}

            {generating && (
              <div className="mt-4 space-y-2">
                <Progress value={progress} />
                <p className="text-sm text-muted-foreground">{progress}% — {progressMsg}</p>
              </div>
            )}

            {resultVideoUrl && (
              <div className="mt-5 space-y-3">
                {isPending && !published && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-sm text-amber-700 dark:text-amber-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    Dernière vidéo générée mais non validée — vous pouvez la valider ou la rejeter.
                  </div>
                )}
                <p className="text-sm font-medium text-foreground">
                  Aperçu — validez pour publier la vidéo sur la fiche (sous le titre, au-dessus de la description).
                </p>
                <video key={videoBust} controls className="w-full rounded-xl border border-slate-200">
                  <source src={`${resultVideoUrl}?t=${videoBust}`} type="video/mp4" />
                </video>

                <div className="flex flex-wrap items-center gap-3">
                  {published ? (
                    <span className="text-sm text-green-600 dark:text-green-400 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" /> Vidéo publiée sur la fiche
                    </span>
                  ) : (
                    <>
                      <Button onClick={handlePublish} disabled={publishing} className="gap-2">
                        {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        Valider et publier
                      </Button>
                      <Button onClick={handleReject} disabled={publishing} variant="outline" className="gap-2">
                        <XCircle className="h-4 w-4" /> Rejeter
                      </Button>
                    </>
                  )}
                  <a
                    href={`${resultVideoUrl}?t=${videoBust}`}
                    download
                    className="inline-flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Download className="h-4 w-4" /> Télécharger
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* Vidéos existantes */}
          {videos.length > 0 && (
            <section className="bg-card rounded-xl shadow-sm border border-border p-5">
              <h2 className="text-lg font-semibold text-foreground mb-4">Vidéos générées</h2>
              <div className="space-y-2">
                {videos.map(v => (
                  <div key={v.documentId} className="flex items-center gap-3 p-3 rounded-lg border border-border group">
                    <Video className="h-4 w-4 text-blue-500 shrink-0" />
                    <span className="flex-1 text-sm font-medium truncate">{v.title || '(sans titre)'}</span>
                    <a href={v.videoUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground hover:text-blue-500">
                      Ouvrir ↗
                    </a>
                    <button
                      onClick={() => handleDeleteVideo(v.documentId)}
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-500 transition-all shrink-0"
                      title="Supprimer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
