import { useState, useMemo, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Plus, Lock } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { SearchBar } from '@/components/SearchBar';
import { CategoryFilter } from '@/components/CategoryFilter';
import { PayslipCard } from '@/components/PayslipCard';
import { PayslipDetail } from '@/components/PayslipDetail';
import { EditDialog } from '@/components/EditDialog';
import { Button } from '@/components/ui/button';
import { UnlockDialog } from '@/components/StructurePicker';
import { SiteLayout } from '@/components/site/SiteLayout';
import { Cleary } from '@/components/Cleary';
import { StructureBanner } from '@/components/site/StructureImage';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useStructure } from '@/contexts/StructureContext';
import { usePayslipData } from '@/hooks/usePayslipData';
import { useCategories } from '@/hooks/useCategories';
import { useDeclarePage } from '@/lib/openPage';
import { PayslipItem } from '@/types/payslip';
import { createDocument, updateDocument, deleteDocument } from '@/config/apiConfig';

const EMPTY_ITEM: PayslipItem = {
  id: '',
  title: '',
  description: '',
  imageUrl: '',
  category: 'autres',
  keywords: [],
};

function App() {
  const { t } = useLanguage();
  const { isAdmin, isFullAdmin, canManage, structureIds, loading: authLoading } = useAuth();
  const { selectedId, selected, structures, accessVersion } = useStructure();
  const navigate = useNavigate();
  // Explication ouverte (/explications#id) : suit les liens du menu et de Cleary comme l'historique.
  const selectedItemId = useLocation().hash.slice(1) || null;
  const {
    data: initialPayslipItems, loading: dataLoading, error: dataError, locked,
  } = usePayslipData({
    structureId: selectedId,
    // Vue admin (tout ce que le compte gère) ; une structure qu'il ne gère pas se voit comme un visiteur.
    adminView: isAdmin && (!selectedId || canManage(selectedId)),
    version: accessVersion,
    enabled: !authLoading,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);

  const structureName = (id?: string | null) => (id ? structures.find(s => s.id === id)?.name : undefined);
  const canEdit = (item: PayslipItem) => isAdmin && (item.editable ?? canManage(item.structureId));
  const { error: categoriesError } = useCategories();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [payslipItems, setPayslipItems] = useState<PayslipItem[]>([]);
  const [editingItem, setEditingItem] = useState<PayslipItem | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const hasError = dataError || categoriesError;
  const errorMessage = () => {
    if (dataError && categoriesError) return 'Impossible de récupérer les données et les catégories - Utilisation des données de secours';
    if (dataError) return 'Impossible de récupérer les données - Utilisation des données de secours';
    if (categoriesError) return 'Impossible de récupérer les catégories - Utilisation des catégories par défaut';
    return '';
  };

  // Synchronisation des données chargées
  useEffect(() => {
    setPayslipItems(initialPayslipItems);
  }, [initialPayslipItems]);

  const selectedItem = useMemo(
    () => payslipItems.find(item => item.id === selectedItemId) ?? null,
    [selectedItemId, payslipItems]
  );
  useDeclarePage(selectedItem ? 'explication' : 'explications', selectedItem?.title ?? 'Liste des explications', selectedItem?.id);

  const filteredItems = useMemo(() => {
    return payslipItems.filter(item => {
      // Vue admin avec une structure choisie : le commun et cette structure seulement.
      if (isAdmin && selectedId && item.structureId && item.structureId !== selectedId) return false;
      const matchesSearch =
        searchQuery === '' ||
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.keywords.some(k => k.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesCategory = selectedCategory === null || item.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [payslipItems, searchQuery, selectedCategory, isAdmin, selectedId]);

  // ============ Handlers admin ============

  const handleEdit = (item: PayslipItem) => {
    setEditingItem(item);
    setDialogOpen(true);
  };

  const handleAdd = () => {
    // Structure proposée : celle choisie si le compte la gère ; sinon commune (compte admin)
    // ou la première structure de l'admin de structure.
    const structureId = selectedId && canManage(selectedId)
      ? selectedId
      : isFullAdmin ? null : structureIds[0] ?? null;
    setEditingItem({ ...EMPTY_ITEM, structureId });
    setDialogOpen(true);
  };

  const handleActionError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : 'Erreur inconnue';
    if ((err as { status?: number })?.status === 401 || msg.includes('authentifi') || msg.includes('expiré')) {
      navigate('/admin/login');
      return;
    }
    setActionError(msg);
  };

  /** Une erreur est rendue à la fenêtre d'édition, qui reste ouverte avec le texte saisi. */
  const handleSave = async (updatedItem: PayslipItem) => {
    if (isAdmin) {
      setActionError(null);
      if (!editingItem?.id) {
        // Création
        const created = await createDocument({ ...updatedItem, id: uuidv4() });
        setPayslipItems(items => [{ ...updatedItem, ...created, editable: true }, ...items]);
      } else {
        // Mise à jour
        const saved = await updateDocument(editingItem.id, updatedItem);
        setPayslipItems(items => items.map(i => i.id === editingItem.id ? { ...updatedItem, ...saved, editable: true } : i));
      }
    } else {
      setPayslipItems(items => items.map(i => i.id === updatedItem.id ? updatedItem : i));
    }
  };

  const handleDelete = async (item: PayslipItem) => {
    if (!isAdmin) return;
    if (!window.confirm(`Supprimer "${item.title}" ? Cette action est irréversible.`)) return;

    setActionError(null);
    try {
      await deleteDocument(item.id);
      setPayslipItems(items => items.filter(i => i.id !== item.id));
      if (selectedItemId === item.id) navigate('/explications', { replace: true });
    } catch (err) {
      handleActionError(err);
    }
  };

  const handleBack = () => {
    navigate('/explications');
  };

  const resultsCount = filteredItems.length;
  const resultsText = resultsCount > 1 ? t('results.count_plural') : t('results.count');

  const dataBanner = hasError && (
    <div role="status" className="mx-4 sm:mx-6 mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
      <AlertCircle className="h-4 w-4 shrink-0" />{errorMessage()}
    </div>
  );

  const editDialog = (
    <EditDialog
      item={editingItem}
      open={dialogOpen}
      onOpenChange={setDialogOpen}
      onSave={handleSave}
      onVideoDeleted={(id) =>
        setPayslipItems(items => items.map(i => (i.id === id ? { ...i, videoUrl: '' } : i)))
      }
    />
  );

  if (dataLoading && payslipItems.length === 0) {
    return (
      <SiteLayout>
        <div className="py-24 flex flex-col items-center gap-4 text-muted-foreground">
          <Cleary className="h-20 w-16 cd-loop-pulse" mood="think" />
          <p>Chargement des explications…</p>
        </div>
      </SiteLayout>
    );
  }

  // ============ Vue détaillée ============

  if (selectedItem) {
    return (
      <SiteLayout>
        {dataBanner}
        <PayslipDetail item={selectedItem} onBack={handleBack} isAdmin={canEdit(selectedItem)} onEdit={handleEdit} />
        {editDialog}
      </SiteLayout>
    );
  }

  // ============ Vue liste ============

  return (
    <SiteLayout>
      {dataBanner}
      <div className="px-4 sm:px-6 py-8 sm:py-12">
        <div className="mb-10 space-y-6">
          <StructureBanner />
          <div className="space-y-3">
            <h1 className="font-display text-3xl xs:text-4xl sm:text-5xl font-semibold">{t('search.title')}</h1>
            <p className="text-lg text-muted-foreground max-w-2xl">{t('search.description')}</p>
          </div>
          {locked && selected && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-4 text-sm text-amber-800 dark:text-amber-300">
              <Lock className="h-5 w-5 shrink-0" />
              <p className="flex-1">{selected.name} a aussi ses propres explications, réservées à ses salariés.</p>
              <Button variant="outline" size="sm" onClick={() => setUnlocking(selected.id)}>Entrer le code</Button>
            </div>
          )}
          <SearchBar value={searchQuery} onChange={setSearchQuery} />
          <CategoryFilter selectedCategory={selectedCategory} onSelectCategory={setSelectedCategory} isAdmin={isFullAdmin} />
        </div>

        <div className="space-y-6">
          {actionError && (
            <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl text-sm text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="flex-1">{actionError}</span>
              <button onClick={() => setActionError(null)} className="font-medium underline">OK</button>
            </div>
          )}
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <h2 className="text-2xl font-semibold">{resultsCount} {resultsText}</h2>
            {isAdmin && (
              <Button onClick={handleAdd} className="gap-2 rounded-2xl min-h-11">
                <Plus className="h-4 w-4" />
                Ajouter une explication
              </Button>
            )}
          </div>

          {filteredItems.length === 0 ? (
            <div className="text-center py-12">
              <div className="bg-card rounded-3xl p-8 max-w-md mx-auto border border-border">
                <Cleary className="h-24 w-20 mx-auto mb-4" mood="confused" />
                <h3 className="text-xl font-semibold mb-2">{t('results.none.title')}</h3>
                <p className="text-muted-foreground">{t('results.none.description')}</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {filteredItems.map(item => (
                <PayslipCard
                  key={item.id}
                  item={item}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  isAdmin={canEdit(item)}
                  structureName={structureName(item.structureId)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {editDialog}
      <UnlockDialog structureId={unlocking} onClose={() => setUnlocking(null)} />
    </SiteLayout>
  );
}

export default App;
