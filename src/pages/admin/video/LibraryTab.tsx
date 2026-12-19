import { useState } from 'react';
import { Download, ExternalLink, Film, RefreshCw, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogError } from '@/components/DialogError';
import { deleteVideo, GeneratedVideo } from '@/config/apiConfig';

/** Vidéos publiées sur les explications. */
export function LibraryTab({ videos, onDeleted, onRemake }: { videos: GeneratedVideo[]; onDeleted: (id: string) => void; onRemake: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const shown = videos.filter(v => v.title.toLowerCase().includes(query.trim().toLowerCase()));

  const remove = async (v: GeneratedVideo) => {
    if (!window.confirm(`Supprimer la vidéo de « ${v.title || 'sans titre'} » ? Cette action est définitive. L’explication reste en place.`)) return;
    setError(null);
    try { await deleteVideo(v.documentId); onDeleted(v.documentId); } catch (err) { setError(err instanceof Error ? err.message : 'Suppression impossible'); }
  };

  if (!videos.length) {
    return (
      <div className="text-center py-16 rounded-3xl border-2 border-dashed">
        <Film className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
        <p className="text-muted-foreground">Aucune vidéo publiée pour le moment.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <DialogError message={error} />
      {videos.length > 6 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Chercher une vidéo" aria-label="Chercher une vidéo" className="pl-9" />
        </div>
      )}
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {shown.map(v => (
          <li key={v.documentId} className="bg-card rounded-2xl border border-border overflow-hidden flex flex-col">
            <video src={`${v.videoUrl}#t=1`} preload="metadata" controls className="w-full aspect-video bg-slate-950 object-contain" aria-label={`Vidéo : ${v.title}`} />
            <div className="p-4 flex flex-col gap-3 flex-1">
              <p className="font-semibold leading-snug">{v.title || '(sans titre)'}</p>
              <div className="mt-auto flex flex-wrap gap-1.5">
                <Button asChild variant="outline" size="sm" className="gap-1.5"><Link to={`/explications#${v.documentId}`}><ExternalLink className="h-4 w-4" />Voir</Link></Button>
                <Button asChild variant="outline" size="sm" className="gap-1.5"><a href={v.videoUrl} download><Download className="h-4 w-4" />Télécharger</a></Button>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => onRemake(v.documentId)}><RefreshCw className="h-4 w-4" />Refaire</Button>
                <Button variant="ghost" size="sm" className="gap-1.5 text-red-700 dark:text-red-400" onClick={() => remove(v)}><Trash2 className="h-4 w-4" />Supprimer</Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="text-muted-foreground">Aucune vidéo ne correspond.</p>}
    </div>
  );
}
