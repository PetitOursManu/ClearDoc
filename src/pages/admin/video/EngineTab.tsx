import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clapperboard, PackageMinus, PackagePlus, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogError } from '@/components/DialogError';
import { API_CONFIG, getRemotionStatus, RemotionStatus, streamSSE, uninstallRemotion } from '@/config/apiConfig';
import { Section, Spinner } from './parts';

/** Codes de couleur des programmes en ligne de commande, illisibles ici. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Remotion : le programme qui fabrique la vidéo sur le serveur. */
export function EngineTab({ status, onStatus }: { status: RemotionStatus; onStatus: (s: RemotionStatus) => void }) {
  const [installing, setInstalling] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const incomplete = Boolean(status.missing?.length);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [logs]);

  const install = async () => {
    setInstalling(true);
    setLogs([]);
    setError(null);
    try {
      await streamSSE(API_CONFIG.remotionInstallUrl, data => {
        if (data.log) setLogs(prev => [...prev, String(data.log).replace(ANSI, '').replace(/\n+$/, '')]);
        if (data.error) setError(data.error);
        if (data.done) setLogs(prev => [...prev, '✓ Installation terminée.']);
      });
      onStatus(await getRemotionStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Installation impossible');
    } finally {
      setInstalling(false);
    }
  };

  const uninstall = async () => {
    if (!window.confirm('Désinstaller Remotion ? Les vidéos déjà créées restent disponibles.')) return;
    setError(null);
    try {
      await uninstallRemotion();
      onStatus({ installed: false, version: null });
      setLogs([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Désinstallation impossible');
    }
  };

  return (
    <Section
      title="Moteur vidéo (Remotion)"
      icon={<Clapperboard className="h-5 w-5 text-muted-foreground" />}
      help="Le programme qui fabrique les vidéos sur votre serveur (environ 150 Mo). Il faut le réinstaller après chaque déploiement de ClearDoc."
      aside={status.installed
        ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />{incomplete ? 'À mettre à jour' : 'Installé'}{status.version ? ` (v${status.version})` : ''}</Badge>
        : <Badge variant="secondary" className="gap-1"><XCircle className="h-3.5 w-3.5" />Non installé</Badge>}
    >
      {incomplete && <p className="mb-3 text-sm text-amber-800 dark:text-amber-300">Il manque {status.missing?.join(', ')}.</p>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={install} disabled={installing || (status.installed && !incomplete)} className="gap-2">
          {installing ? <Spinner /> : <PackagePlus className="h-4 w-4" />}
          {installing ? 'Installation…' : status.installed && incomplete ? 'Mettre à jour Remotion' : 'Installer Remotion'}
        </Button>
        <Button onClick={uninstall} disabled={installing || !status.installed} variant="outline" className="gap-2"><PackageMinus className="h-4 w-4" />Désinstaller</Button>
      </div>
      <div className="mt-3 empty:hidden"><DialogError message={error} /></div>
      {(installing || logs.length > 0) && (
        <div ref={logRef} className="mt-4 h-48 overflow-y-auto rounded-xl bg-slate-950 text-slate-200 font-mono text-xs p-3 whitespace-pre-wrap" aria-label="Journal d’installation">
          {logs.map((line, i) => <div key={i}>{line}</div>)}
          {installing && <div className="animate-pulse">…</div>}
        </div>
      )}
    </Section>
  );
}
