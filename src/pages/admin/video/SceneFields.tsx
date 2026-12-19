import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { VideoScene } from '@/config/apiConfig';

/** Champs d'une section de vidéo : ce que dit la voix, et ce qui s'affiche. */
export function SceneFields({ scene, id, onChange }: { scene: VideoScene; id: string; onChange: (s: VideoScene) => void }) {
  const set = (fields: Partial<VideoScene>) => onChange({ ...scene, ...fields });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-voix`}>Ce que dit la voix</Label>
        <Textarea id={`${id}-voix`} rows={3} maxLength={Math.max(600, scene.voix.length)} value={scene.voix} onChange={e => set({ voix: e.target.value })} />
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
    </div>
  );
}
