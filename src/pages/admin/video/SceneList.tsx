import { ReactNode, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { VideoScene } from '@/config/apiConfig';
import { SCENE_LABELS } from './look';
import { SceneFields } from './SceneFields';

/**
 * Sections d'une vidéo : ordre, retrait et textes. `source` identifie chaque section
 * quand elle change de place.
 */
export function SceneList({ scenes, onChange, id, texts, badge }: {
  scenes: VideoScene[];
  onChange: (scenes: VideoScene[]) => void;
  id: string;
  /** Textes toujours visibles (à relire), ouverts par un crayon, ou non modifiables. */
  texts: 'ouverts' | 'crayon' | 'aucun';
  /** Remarque à la place du type de la section. */
  badge?: (scene: VideoScene) => ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    const next = [...scenes];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <ol className="space-y-2">
      {scenes.map((s, i) => {
        const key = s.source ?? i;
        const shown = texts === 'ouverts' || (texts === 'crayon' && open === key);
        return (
          <li key={key} className="rounded-2xl border border-border p-3 sm:p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-7 w-7 shrink-0 rounded-full bg-muted grid place-items-center text-sm font-bold">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{s.titre}</p>
                {!shown && <p className="text-sm text-muted-foreground truncate">{s.voix}</p>}
              </div>
              {badge?.(s) ?? (s.type && <Badge variant="secondary" className="shrink-0 hidden sm:inline-flex">{SCENE_LABELS[s.type] ?? s.type}</Badge>)}
              <div className="flex shrink-0">
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Monter « ${s.titre} »`}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={i === scenes.length - 1} onClick={() => move(i, i + 1)} aria-label={`Descendre « ${s.titre} »`}><ArrowDown className="h-4 w-4" /></Button>
                {texts === 'crayon' && <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-expanded={shown} onClick={() => setOpen(shown ? null : key)} aria-label={`Modifier les textes de « ${s.titre} »`}><Pencil className="h-4 w-4" /></Button>}
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={scenes.length === 1} onClick={() => onChange(scenes.filter((_, j) => j !== i))} aria-label={`Retirer « ${s.titre} »`}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            {shown && <SceneFields scene={s} id={`${id}-${key}`} onChange={next => onChange(scenes.map((x, j) => (j === i ? next : x)))} />}
          </li>
        );
      })}
    </ol>
  );
}
