import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import {
  Loader2, Upload, Trash2, Pencil, X, ArrowLeft, AlertCircle, Image, Plus, Building2, Lock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import {
  createPayslipZone, updatePayslipZone, deletePayslipZone, getAdminDocuments, getAdminPayslipModels,
  getAdminCompanies, getModelZones, createPayslipModel, updatePayslipModel, deletePayslipModel,
  uploadPayslipModelImage, PayslipModel, PayslipZone, Structure,
} from '@/config/apiConfig';

interface DrawRect { x: number; y: number; w: number; h: number; }
interface Doc { id: string; title: string; structureId?: string | null; }

const DEFAULTS = '__defaults__';

export function PayslipMap() {
  const { isAdmin, isFullAdmin, canManage, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [models, setModels] = useState<PayslipModel[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [documents, setDocuments] = useState<Doc[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [zones, setZones] = useState<PayslipZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Dessin
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [currentRect, setCurrentRect] = useState<DrawRect | null>(null);
  const [pendingRect, setPendingRect] = useState<DrawRect | null>(null);

  // Zone
  const [showZoneDialog, setShowZoneDialog] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [editingZone, setEditingZone] = useState<PayslipZone | null>(null);
  const [deletingZoneId, setDeletingZoneId] = useState<string | null>(null);

  // Fiche
  const [modelDialog, setModelDialog] = useState<'create' | 'rename' | null>(null);
  const [modelName, setModelName] = useState('');
  const [modelStructure, setModelStructure] = useState<string>(DEFAULTS);

  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    try {
      const [m, d, c] = await Promise.all([getAdminPayslipModels(), getAdminDocuments(), getAdminCompanies()]);
      setModels(m.models);
      setDocuments(Array.isArray(d?.items) ? d.items : []);
      setStructures(c.companies);
      setActiveId(prev => (m.models.some(x => x.id === prev) ? prev : m.models.find(x => x.editable)?.id ?? m.models[0]?.id ?? null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des données');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !isAdmin) return;
    loadAll();
  }, [authLoading, isAdmin, loadAll]);

  useEffect(() => {
    if (!activeId) { setZones([]); return; }
    getModelZones(activeId).then(d => setZones(d.zones)).catch(() => setZones([]));
  }, [activeId]);

  const active = models.find(m => m.id === activeId) ?? null;
  const editable = Boolean(active?.editable);
  const structureName = (id: string | null) => (id ? structures.find(s => s.id === id)?.name ?? 'Structure' : null);

  /** Explications qu'une zone de cette fiche peut ouvrir : communes ou de la même structure. */
  const zoneDocuments = useMemo(
    () => documents.filter(d => !d.structureId || d.structureId === active?.structureId),
    [documents, active],
  );

  /** Fiches groupées : par défaut, puis par structure. */
  const groups = useMemo(() => {
    const out: { key: string; label: string; models: PayslipModel[] }[] = [];
    const defaults = models.filter(m => !m.structureId);
    out.push({ key: DEFAULTS, label: 'Fiches par défaut (structures sans fiche propre)', models: defaults });
    for (const s of structures) {
      const own = models.filter(m => m.structureId === s.id);
      if (own.length || canManage(s.id)) out.push({ key: s.id, label: s.name, models: own });
    }
    return out;
  }, [models, structures, canManage]);

  // ---- Dessin ----

  const getPercentCoords = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active?.imageUrl || !editable) return;
    if ((e.target as HTMLElement).closest('[data-zone]')) return;
    e.preventDefault();
    const coords = getPercentCoords(e);
    setDrawStart(coords);
    setCurrentRect({ x: coords.x, y: coords.y, w: 0, h: 0 });
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawStart) return;
    e.preventDefault();
    const coords = getPercentCoords(e);
    setCurrentRect({
      x: Math.min(drawStart.x, coords.x),
      y: Math.min(drawStart.y, coords.y),
      w: Math.abs(coords.x - drawStart.x),
      h: Math.abs(coords.y - drawStart.y),
    });
  };

  const handlePointerUp = () => {
    if (currentRect && currentRect.w > 0.5 && currentRect.h > 0.3) {
      setPendingRect(currentRect);
      setSelectedDocId(zoneDocuments[0]?.id || '');
      setEditingZone(null);
      setShowZoneDialog(true);
    }
    setDrawStart(null);
    setCurrentRect(null);
  };

  // ---- Fiches ----

  const openCreateModel = () => {
    setModelName('');
    const firstOwn = structures.find(s => canManage(s.id));
    setModelStructure(isFullAdmin ? DEFAULTS : firstOwn?.id ?? DEFAULTS);
    setModelDialog('create');
  };

  const submitModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (modelDialog === 'create') {
        const created = await createPayslipModel(modelName.trim(), modelStructure === DEFAULTS ? null : modelStructure);
        setModels(prev => [...prev, { ...created, editable: true }]);
        setActiveId(created.id);
      } else if (active) {
        const updated = await updatePayslipModel(active.id, { name: modelName.trim() });
        setModels(prev => prev.map(m => (m.id === active.id ? { ...m, ...updated } : m)));
      }
      setModelDialog(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const removeModel = async () => {
    if (!active) return;
    if (!window.confirm(`Supprimer la fiche « ${active.name} » et ses ${zones.length} zone(s) ? Cette action est irréversible.`)) return;
    setError(null);
    try {
      await deletePayslipModel(active.id);
      const rest = models.filter(m => m.id !== active.id);
      setModels(rest);
      setActiveId(rest.find(m => m.editable)?.id ?? rest[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !active) return;
    setUploading(true);
    setError(null);
    try {
      const updated = await uploadPayslipModelImage(active.id, file);
      setModels(prev => prev.map(m => (m.id === active.id ? { ...m, ...updated } : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'upload");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ---- Zones ----

  const handleSaveZone = async () => {
    if (!selectedDocId || !active) return;
    setSaving(true);
    setError(null);
    try {
      if (editingZone) {
        const updated = await updatePayslipZone(editingZone.id, { document_id: selectedDocId });
        setZones(prev => prev.map(z => (z.id === editingZone.id ? { ...z, ...updated } : z)));
      } else if (pendingRect) {
        const created = await createPayslipZone({
          model_id: active.id,
          document_id: selectedDocId,
          x: pendingRect.x,
          y: pendingRect.y,
          width: pendingRect.w,
          height: pendingRect.h,
        });
        setZones(prev => [...prev, created]);
      }
      closeZoneDialog();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteZone = async () => {
    if (!deletingZoneId) return;
    setSaving(true);
    try {
      await deletePayslipZone(deletingZoneId);
      setZones(prev => prev.filter(z => z.id !== deletingZoneId));
      setDeletingZoneId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    } finally {
      setSaving(false);
    }
  };

  const startEditZone = (zone: PayslipZone) => {
    setEditingZone(zone);
    setSelectedDocId(zone.document_id);
    setPendingRect(null);
    setShowZoneDialog(true);
  };

  const closeZoneDialog = () => {
    setShowZoneDialog(false);
    setPendingRect(null);
    setEditingZone(null);
  };

  // ---- Garde ----

  if (authLoading || (isAdmin && loading)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!isAdmin) return <Navigate to="/admin/login" replace />;

  const canCreate = isFullAdmin || structures.some(s => canManage(s.id));

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <header className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border-b dark:border-slate-800 sticky top-0 z-10 shadow-sm">
        <div className="px-4 py-4 max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} title="Retour">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-2">
              <div className="bg-white rounded-lg p-2 shadow-sm">
                <img src="https://i.postimg.cc/YCNJPVd6/Clear-Doc.png" alt="ClearDoc" className="h-6 w-6 object-contain" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Fiches de paie interactives</h1>
                <p className="text-xs text-muted-foreground">Une fiche par type de poste, par défaut ou par structure</p>
              </div>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-4 py-8 max-w-7xl mx-auto">
        {error && (
          <div role="alert" className="mb-6 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-4 py-3">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{error}</span>
            <button onClick={() => setError(null)} aria-label="Fermer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* Fiches */}
        <section className="mb-6 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">Fiches</h2>
            {canCreate && (
              <Button size="sm" onClick={openCreateModel} className="gap-2">
                <Plus className="h-4 w-4" />
                Nouvelle fiche
              </Button>
            )}
          </div>
          {groups.map(g => (
            <div key={g.key} className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                {g.key !== DEFAULTS && <Building2 className="h-3.5 w-3.5" />}
                {g.label}
              </p>
              {g.models.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {g.key === DEFAULTS ? 'Aucune fiche par défaut.' : 'Aucune fiche propre : cette structure voit les fiches par défaut.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {g.models.map(m => (
                    <button
                      key={m.id}
                      onClick={() => setActiveId(m.id)}
                      className={`min-h-10 px-4 py-1.5 rounded-full text-sm font-medium border-2 transition-colors flex items-center gap-1.5 ${
                        m.id === activeId
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-primary/60'
                      }`}
                    >
                      {!m.editable && <Lock className="h-3.5 w-3.5 opacity-70" aria-label="lecture seule" />}
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>

        {!active ? (
          <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-xl shadow-sm border-2 border-dashed border-slate-300 dark:border-slate-700">
            <Image className="h-16 w-16 mx-auto mb-4 text-muted-foreground opacity-40" />
            <p className="text-muted-foreground">Créez une fiche pour commencer.</p>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold mr-auto">
                {active.name}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {structureName(active.structureId) ?? 'Fiche par défaut'}
                </span>
              </h2>
              {editable ? (
                <>
                  <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                  <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading} className="gap-2">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {active.imageUrl ? "Changer l'image" : 'Envoyer l’image de la fiche'}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => { setModelName(active.name); setModelDialog('rename'); }} className="gap-2">
                    <Pencil className="h-4 w-4" />
                    Renommer
                  </Button>
                  <Button variant="outline" size="sm" onClick={removeModel} className="gap-2 text-red-600 hover:text-red-700 dark:text-red-400">
                    <Trash2 className="h-4 w-4" />
                    Supprimer
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                  <Lock className="h-4 w-4" />
                  Lecture seule : gérée par l'administrateur principal
                </p>
              )}
            </div>

            {!active.imageUrl ? (
              <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-xl shadow-sm border-2 border-dashed border-slate-300 dark:border-slate-700">
                <Image className="h-16 w-16 mx-auto mb-4 text-muted-foreground opacity-40" />
                <h3 className="text-xl font-semibold mb-2 dark:text-gray-100">Aucune image</h3>
                <p className="text-muted-foreground">
                  {editable ? "Envoyez l'image de cette fiche de paie pour y dessiner des zones cliquables." : 'Cette fiche n’a pas encore d’image.'}
                </p>
              </div>
            ) : (
              <div className="flex flex-col lg:flex-row gap-6">
                <div className="flex-1 min-w-0">
                  {editable && (
                    <p className="text-sm text-muted-foreground mb-2">Glissez sur l'image (souris ou doigt) pour dessiner une zone cliquable.</p>
                  )}
                  <div className="bg-white dark:bg-slate-900 rounded-xl shadow-lg overflow-hidden">
                    <div
                      ref={containerRef}
                      className="relative"
                      style={{ cursor: editable ? 'crosshair' : 'default', userSelect: 'none', touchAction: editable ? 'none' : 'auto' }}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                    >
                      <img src={active.imageUrl} alt={`Fiche de paie : ${active.name}`} className="w-full h-auto block pointer-events-none" draggable={false} />
                      {zones.map(zone => (
                        <div
                          key={zone.id}
                          data-zone="true"
                          style={{ position: 'absolute', left: `${zone.x}%`, top: `${zone.y}%`, width: `${zone.width}%`, height: `${zone.height}%` }}
                          className="border-2 border-blue-500 bg-blue-500/20 group hover:bg-blue-500/30 transition-colors"
                        >
                          <div className="absolute top-0 left-0 right-0 bg-blue-500/80 text-white text-xs px-1 py-0.5 truncate leading-tight pointer-events-none">
                            {zone.document_title}
                          </div>
                          {editable && (
                            <div className="absolute top-0 right-0 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity p-0.5">
                              <button data-zone="true" className="bg-white/90 dark:bg-slate-800/90 rounded p-0.5 text-slate-700 dark:text-slate-200"
                                onClick={e => { e.stopPropagation(); startEditZone(zone); }} title="Modifier">
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button data-zone="true" className="bg-white/90 dark:bg-slate-800/90 rounded p-0.5 text-red-500"
                                onClick={e => { e.stopPropagation(); setDeletingZoneId(zone.id); }} title="Supprimer">
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                      {currentRect && currentRect.w > 0 && currentRect.h > 0 && (
                        <div
                          style={{ position: 'absolute', left: `${currentRect.x}%`, top: `${currentRect.y}%`, width: `${currentRect.w}%`, height: `${currentRect.h}%`, pointerEvents: 'none' }}
                          className="border-2 border-dashed border-blue-500 bg-blue-500/10"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div className="w-full lg:w-72 shrink-0">
                  <div className="bg-white dark:bg-slate-900 rounded-xl shadow-lg p-4">
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-4">Zones ({zones.length})</h3>
                    {zones.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-8">Aucune zone.</p>
                    ) : (
                      <ul className="space-y-2">
                        {zones.map(zone => (
                          <li key={zone.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800">
                            <span className="text-sm truncate flex-1 dark:text-gray-200">{zone.document_title}</span>
                            {editable && (
                              <div className="flex gap-1 shrink-0">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEditZone(zone)} title="Modifier">
                                  <Pencil className="h-3 w-3" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => setDeletingZoneId(zone.id)} title="Supprimer">
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Fiche : création / renommage */}
      <Dialog open={modelDialog !== null} onOpenChange={open => { if (!open) setModelDialog(null); }}>
        <DialogContent>
          <form onSubmit={submitModel} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{modelDialog === 'create' ? 'Nouvelle fiche de paie' : 'Renommer la fiche'}</DialogTitle>
              <DialogDescription>Le nom est celui du bouton que voient les salariés (ex. « Cadre », « Non-cadre », « Apprenti »).</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="model-name">Nom</Label>
              <Input id="model-name" value={modelName} onChange={e => setModelName(e.target.value)} maxLength={80} required autoFocus />
            </div>
            {modelDialog === 'create' && (
              <div className="space-y-1.5">
                <Label htmlFor="model-structure">Pour</Label>
                <Select value={modelStructure} onValueChange={setModelStructure}>
                  <SelectTrigger id="model-structure"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {isFullAdmin && <SelectItem value={DEFAULTS}>Toutes les structures sans fiche propre (par défaut)</SelectItem>}
                    {structures.filter(s => canManage(s.id)).map(s => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setModelDialog(null)}>Annuler</Button>
              <Button type="submit" disabled={saving || !modelName.trim()}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : modelDialog === 'create' ? 'Créer' : 'Renommer'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Zone */}
      <Dialog open={showZoneDialog} onOpenChange={open => { if (!open) closeZoneDialog(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingZone ? 'Modifier la zone' : 'Nouvelle zone cliquable'}</DialogTitle>
            <DialogDescription>
              Explication ouverte par cette zone : une explication commune, ou de la même structure que la fiche.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Select value={selectedDocId} onValueChange={setSelectedDocId}>
              <SelectTrigger><SelectValue placeholder="Sélectionnez une explication" /></SelectTrigger>
              <SelectContent>
                {zoneDocuments.map(doc => (
                  <SelectItem key={doc.id} value={doc.id}>
                    {doc.title}{doc.structureId ? ` (${structureName(doc.structureId)})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeZoneDialog} disabled={saving}>Annuler</Button>
            <Button onClick={handleSaveZone} disabled={saving || !selectedDocId}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editingZone ? 'Mettre à jour' : 'Créer la zone'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suppression d'une zone */}
      <Dialog open={!!deletingZoneId} onOpenChange={open => { if (!open) setDeletingZoneId(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer la zone</DialogTitle>
            <DialogDescription>Êtes-vous sûr de vouloir supprimer cette zone ? Cette action est irréversible.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingZoneId(null)} disabled={saving}>Annuler</Button>
            <Button variant="destructive" onClick={handleDeleteZone} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Supprimer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
