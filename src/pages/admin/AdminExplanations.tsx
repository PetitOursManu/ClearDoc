import { useCallback, useEffect, useMemo, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { AlertCircle, Building2, Loader2, Lock, Pencil, Plus, Search, Trash2, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { EditDialog } from '@/components/EditDialog';
import { CategoryFilter } from '@/components/CategoryFilter';
import { useAuth } from '@/contexts/AuthContext';
import { useCategories } from '@/hooks/useCategories';
import { PayslipItem } from '@/types/payslip';
import {
  createDocument, deleteDocument, getAdminCompanies, getAdminDocuments, updateDocument, Structure,
} from '@/config/apiConfig';

const ALL = '__all__';
const COMMON = '__common__';

const EMPTY_ITEM: PayslipItem = { id: '', title: '', description: '', imageUrl: '', category: 'autres', keywords: [] };

/** Les explications que gère le compte, en liste, avec recherche et filtres. */
export function AdminExplanations() {
  const { isFullAdmin, structureIds } = useAuth();
  const { categories } = useCategories();
  const [items, setItems] = useState<PayslipItem[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<string>(ALL);
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<PayslipItem | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, c] = await Promise.all([getAdminDocuments(), getAdminCompanies()]);
      setItems(d.items);
      setStructures(c.companies);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const structureName = (id?: string | null) => (id ? structures.find(s => s.id === id)?.name ?? 'Structure' : null);
  const categoryTitle = (id: string) => categories.find(c => c.id === id)?.title ?? id;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(i => {
      if (scope === COMMON && i.structureId) return false;
      if (scope !== ALL && scope !== COMMON && i.structureId !== scope) return false;
      if (category && i.category !== category) return false;
      if (!q) return true;
      return i.title.toLowerCase().includes(q) || i.keywords.some(k => k.toLowerCase().includes(q));
    });
  }, [items, query, scope, category]);

  const openNew = () => {
    const structureId = scope !== ALL && scope !== COMMON ? scope : isFullAdmin ? null : structureIds[0] ?? null;
    setEditing({ ...EMPTY_ITEM, structureId });
    setDialogOpen(true);
  };

  const save = async (item: PayslipItem) => {
    setError(null);
    try {
      if (!editing?.id) {
        const created = await createDocument({ ...item, id: uuidv4() });
        setItems(prev => [{ ...item, ...created, editable: true }, ...prev]);
      } else {
        const saved = await updateDocument(editing.id, item);
        setItems(prev => prev.map(i => (i.id === editing.id ? { ...item, ...saved, editable: true } : i)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible');
    }
  };

  const remove = async (item: PayslipItem) => {
    if (!window.confirm(`Supprimer « ${item.title} » ? Ses zones sur les fiches de paie seront supprimées aussi.`)) return;
    try {
      await deleteDocument(item.id);
      setItems(prev => prev.filter(i => i.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible');
    }
  };

  return (
    <div className="px-4 py-8 max-w-6xl mx-auto">
      <AdminPageHeader
        title="Explications"
        description="Les explications des lignes de paie. Une explication commune est vue par toutes les structures ; une explication propre, seulement par la sienne."
        actions={<Button onClick={openNew} className="gap-2"><Plus className="h-4 w-4" />Nouvelle explication</Button>}
      />

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />{error}
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Rechercher un titre ou un mot-clé" className="pl-9 h-11" aria-label="Rechercher" />
        </div>
        <Select value={scope} onValueChange={setScope}>
          <SelectTrigger className="h-11 md:w-64" aria-label="Filtrer par structure"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Toutes les explications</SelectItem>
            <SelectItem value={COMMON}>Communes</SelectItem>
            {structures.map(s => <SelectItem key={s.id} value={s.id}>Propres à {s.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="mb-6">
        <CategoryFilter selectedCategory={category} onSelectCategory={setCategory} isAdmin={isFullAdmin} />
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <p className="text-center text-muted-foreground py-16">Aucune explication.</p>
      ) : (
        <ul className="space-y-2">
          {filtered.map(item => {
            const editable = item.editable !== false;
            return (
              <li key={item.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{item.title || <span className="text-muted-foreground">Sans titre</span>}</p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <Badge variant="secondary">{categoryTitle(item.category)}</Badge>
                    {item.structureId
                      ? <Badge variant="outline" className="gap-1"><Building2 className="h-3 w-3" />{structureName(item.structureId)}</Badge>
                      : <Badge variant="outline">Commune</Badge>}
                    {item.videoUrl && <Badge variant="outline" className="gap-1"><Video className="h-3 w-3" />Vidéo</Badge>}
                    {!editable && <Badge variant="outline" className="gap-1 text-muted-foreground"><Lock className="h-3 w-3" />Lecture seule</Badge>}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button variant="outline" size="sm" asChild>
                    <a href={`/explications#${item.id}`} target="_blank" rel="noopener noreferrer">Voir</a>
                  </Button>
                  {editable && (
                    <>
                      <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { setEditing(item); setDialogOpen(true); }}>
                        <Pencil className="h-3.5 w-3.5" />Modifier
                      </Button>
                      <Button variant="outline" size="sm" className="gap-1.5 text-red-600 dark:text-red-400" onClick={() => remove(item)}>
                        <Trash2 className="h-3.5 w-3.5" />Supprimer
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <EditDialog
        item={editing}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSave={save}
        onVideoDeleted={id => setItems(prev => prev.map(i => (i.id === id ? { ...i, videoUrl: '' } : i)))}
      />
    </div>
  );
}
