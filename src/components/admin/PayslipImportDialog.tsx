import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DialogError } from '@/components/DialogError';
import {
  importPayslipModel, previewPayslipImport, PayslipImportBlock, PayslipModel, Structure,
} from '@/config/apiConfig';

const DEFAULTS = '__defaults__';
const SKIP = '__skip__';

interface Doc { id: string; title: string; structureId?: string | null; }

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Structures où le compte peut créer une fiche. */
  structures: Structure[];
  /** Compte admin : peut créer une fiche par défaut. */
  canDefault: boolean;
  documents: Doc[];
  onImported: (model: PayslipModel, summary: string) => void;
}

/**
 * Importer une fiche (à monter de nouveau, avec une autre `key`, à chaque ouverture) : la page téléchargée depuis ClearDoc (image et blocs), ou une
 * image seule. Les blocs dont l'explication n'est pas retrouvée sont à choisir ici.
 */
export function PayslipImportDialog({ open, onOpenChange, structures, canDefault, documents, onImported }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState<string>(() => (canDefault ? DEFAULTS : structures[0]?.id ?? DEFAULTS));
  const [name, setName] = useState('');
  const [blocks, setBlocks] = useState<PayslipImportBlock[] | null>(null);
  const [links, setLinks] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nameTouched = useRef(false);
  // Choix faits à la main, bloc par bloc : gardés si la structure change et qu'ils restent permis.
  const picked = useRef(new Map<number, string>());

  const structureId = target === DEFAULTS ? null : target;

  // Lecture du fichier, à nouveau si la structure change : les explications permises ne sont pas les mêmes.
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setReading(true);
    setError(null);
    previewPayslipImport(file, structureId)
      .then(p => {
        if (cancelled) return;
        const allowed = new Set(documents.filter(d => !d.structureId || d.structureId === structureId).map(d => d.id));
        setBlocks(p.blocks);
        setLinks(p.blocks.map((b, i) => {
          const mine = picked.current.get(i);
          return mine !== undefined && (mine === '' || allowed.has(mine)) ? mine : b.documentId ?? '';
        }));
        if (!nameTouched.current) setName(p.name);
      })
      .catch(err => { if (!cancelled) { setBlocks(null); setError(err instanceof Error ? err.message : 'Fichier illisible'); } })
      .finally(() => { if (!cancelled) setReading(false); });
    return () => { cancelled = true; };
  }, [file, structureId, documents]);

  /** Explications qu'une fiche de cette structure peut ouvrir. */
  const choices = useMemo(
    () => documents.filter(d => !d.structureId || d.structureId === structureId),
    [documents, structureId],
  );
  const structureName = (id?: string | null) => (id ? structures.find(s => s.id === id)?.name : null);

  const found = blocks ? blocks.filter((b, i) => b.sure && links[i] === b.documentId).length : 0;
  const toCheck = blocks ? blocks.map((b, i) => ({ b, i })).filter(({ b }) => !b.sure) : [];
  const kept = links.filter(Boolean).length;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !blocks || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const r = await importPayslipModel(file, { name: name.trim(), structureId, links });
      const summary = r.zones === 0 && blocks.length === 0
        ? `Fiche « ${r.model.name} » créée avec son image : dessinez maintenant ses blocs.`
        : `Fiche « ${r.model.name} » importée avec ${r.zones} bloc${r.zones > 1 ? 's' : ''}${r.skipped ? ` (${r.skipped} écarté${r.skipped > 1 ? 's' : ''})` : ''}.`;
      onImported(r.model, summary);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import impossible');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Importer une fiche de paie</DialogTitle>
            <DialogDescription>
              Choisissez une fiche téléchargée depuis ClearDoc (fichier .html, avec son image et ses blocs cliquables),
              ou simplement l’image d’une fiche. Une nouvelle fiche est créée ; les autres ne changent pas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="import-file">Fichier</Label>
            <input
              id="import-file"
              ref={inputRef}
              type="file"
              accept=".html,.htm,text/html,image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              onChange={e => { const f = e.target.files?.[0]; if (f) { nameTouched.current = false; picked.current = new Map(); setFile(f); } e.target.value = ''; }}
            />
            <Button type="button" variant="outline" className="w-full justify-start gap-2 min-h-11" onClick={() => inputRef.current?.click()}>
              <FileUp className="h-4 w-4 shrink-0" />
              <span className="truncate">{file ? file.name : 'Choisir le fichier…'}</span>
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="import-structure">Pour</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger id="import-structure"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {canDefault && <SelectItem value={DEFAULTS}>Fiches par défaut</SelectItem>}
                  {structures.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="import-name">Nom de la fiche</Label>
              <Input id="import-name" value={name} maxLength={80} required disabled={!blocks}
                onChange={e => { nameTouched.current = true; setName(e.target.value); }} />
            </div>
          </div>

          {reading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Lecture du fichier…</p>
          )}

          {blocks && !reading && (
            <div className="space-y-3 rounded-xl border border-border p-3">
              {blocks.length === 0 ? (
                <p className="text-sm text-muted-foreground">Image seule : la fiche sera créée sans bloc, vous les dessinerez ensuite.</p>
              ) : (
                <p className="flex items-start gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" />
                  <span>
                    {blocks.length} bloc{blocks.length > 1 ? 's' : ''} dans le fichier : {found} retrouve{found > 1 ? 'nt' : ''} son explication.
                    {toCheck.length > 0 && ` ${toCheck.length} à vérifier ci-dessous.`}
                  </span>
                </p>
              )}
              {toCheck.map(({ b, i }) => (
                <div key={i} className="space-y-1">
                  <Label htmlFor={`import-block-${i}`} className="text-sm font-medium">
                    « {b.title} »
                    <span className="block text-xs font-normal text-muted-foreground">
                      {b.documentId ? `Proposée : « ${b.documentTitle} » (titre différent ou en double)` : 'Explication introuvable ici'}
                    </span>
                  </Label>
                  <Select value={links[i] || SKIP} onValueChange={v => { const id = v === SKIP ? '' : v; picked.current.set(i, id); setLinks(l => l.map((x, j) => (j === i ? id : x))); }}>
                    <SelectTrigger id={`import-block-${i}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SKIP}>Ne pas importer ce bloc</SelectItem>
                      {choices.map(d => (
                        <SelectItem key={d.id} value={d.id}>{d.title}{d.structureId ? ` (${structureName(d.structureId) ?? 'structure'})` : ''}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          )}

          <DialogError message={error} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
            <Button type="submit" disabled={saving || reading || !blocks || !name.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : blocks && blocks.length > 0 ? `Importer (${kept} bloc${kept > 1 ? 's' : ''})` : 'Importer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
