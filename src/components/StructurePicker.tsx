import { useState } from 'react';
import { Building2, KeyRound, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStructure } from '@/contexts/StructureContext';

const NONE = '__none__';

interface UnlockDialogProps {
  structureId: string | null;
  onClose: () => void;
}

/** Saisie du code d'accès d'une structure protégée. */
export function UnlockDialog({ structureId, onClose }: UnlockDialogProps) {
  const { structures, unlock } = useStructure();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const structure = structures.find(s => s.id === structureId);

  const close = () => {
    setCode('');
    setError(null);
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!structureId || !code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(structureId, code);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code incorrect');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(structureId)} onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5" />
              {structure?.name ?? 'Structure protégée'}
            </DialogTitle>
            <DialogDescription>
              Les informations de cette structure sont réservées à ses salariés.
              Entrez le code d'accès que votre structure vous a donné.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-2">
            <Label htmlFor="structure-code">Code d'accès</Label>
            <Input
              id="structure-code"
              value={code}
              onChange={e => setCode(e.target.value)}
              autoComplete="off"
              autoFocus
              className="h-11 text-base"
            />
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close}>Annuler</Button>
            <Button type="submit" disabled={busy || !code.trim()} className="gap-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              Ouvrir
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface StructurePickerProps {
  className?: string;
  /** Libellé visible au-dessus du choix. */
  label?: string;
}

/** Choix de la structure du visiteur ; une structure protégée demande son code. */
export function StructurePicker({ className = '', label = 'Votre structure' }: StructurePickerProps) {
  const { structures, selectedId, selected, select } = useStructure();
  const [unlocking, setUnlocking] = useState<string | null>(null);

  if (structures.length === 0) return null;

  const onChange = (value: string) => {
    const id = value === NONE ? null : value;
    select(id);
    if (id && structures.find(s => s.id === id)?.locked) setUnlocking(id);
  };

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <Label htmlFor="structure-picker" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Building2 className="h-4 w-4" />
        {label}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={selectedId ?? NONE} onValueChange={onChange}>
          <SelectTrigger id="structure-picker" className="h-11 min-w-[14rem] flex-1 sm:flex-none bg-white dark:bg-slate-900">
            <SelectValue placeholder="Choisir ma structure" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Aucune (contenu commun)</SelectItem>
            {structures.map(s => (
              <SelectItem key={s.id} value={s.id}>
                <span className="flex items-center gap-2">
                  {s.color && <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />}
                  {s.name}
                  {s.locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="protégée" />}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected?.locked && (
          <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => setUnlocking(selected.id)}>
            <KeyRound className="h-4 w-4" />
            Entrer le code
          </Button>
        )}
      </div>
      <UnlockDialog structureId={unlocking} onClose={() => setUnlocking(null)} />
    </div>
  );
}
