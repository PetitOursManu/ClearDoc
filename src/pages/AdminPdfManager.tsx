import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Plus, Trash2, Pencil, X, Upload, FileText, Building2, Loader2, AlertCircle, ChevronDown, ChevronUp,
  Lock, Settings2, Wand2, CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useStructure } from '@/contexts/StructureContext';
import {
  getAdminCompanies, createCompany, deleteCompany, updateCompany, getPdfFiles, uploadPdfFile, deletePdfFile,
  renamePdfFile, assignPdfToCompany, unassignPdfFromCompany, getAllCompanyPdfs, uploadImage, Structure,
} from '@/config/apiConfig';

interface PdfFile { id: string; name: string; filename: string; structure_id: string | null; editable?: boolean; }

const COMMON = '__common__';
const SECTION = 'bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800 p-5';

/** Code d'accès facile à dicter : deux mots et un nombre. */
function generateCode() {
  const words = ['soleil', 'jardin', 'riviere', 'colline', 'etoile', 'orange', 'nuage', 'foret', 'plume', 'violette'];
  const n = new Uint32Array(3);
  crypto.getRandomValues(n);
  return `${words[n[0] % words.length]}-${words[n[1] % words.length]}-${(n[2] % 90) + 10}`;
}

/** Réglages d'une structure : présentation et code d'accès. */
function StructureDialog({ structure, onClose, onSaved }: {
  structure: Structure | null; onClose: () => void; onSaved: (s: Structure) => void;
}) {
  const { isFullAdmin } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#3b82f6');
  const [hasColor, setHasColor] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [protectedOn, setProtectedOn] = useState(false);
  const [code, setCode] = useState('');
  const [sortOrder, setSortOrder] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!structure) return;
    setName(structure.name);
    setDescription(structure.description || '');
    setHasColor(Boolean(structure.color));
    setColor(structure.color || '#3b82f6');
    setLogoUrl(structure.logoUrl);
    setProtectedOn(structure.visibility === 'code');
    setCode(structure.accessCode || '');
    setSortOrder(structure.sortOrder || 0);
    setError(null);
  }, [structure]);

  const uploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { imageUrl } = await uploadImage(file);
      setLogoUrl(imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi du logo impossible');
    } finally {
      if (logoInput.current) logoInput.current.value = '';
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!structure) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateCompany(structure.id, {
        name: name.trim(),
        description,
        color: hasColor ? color : null,
        logoUrl,
        accessCode: protectedOn ? code.trim() : '',
        visibility: protectedOn ? 'code' : 'public',
        ...(isFullAdmin ? { sortOrder } : {}),
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(structure)} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Réglages de la structure</DialogTitle>
            <DialogDescription>Ce que voient les salariés quand ils choisissent cette structure.</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="st-name">Nom</Label>
            <Input id="st-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="st-desc">Présentation courte (facultatif)</Label>
            <Textarea id="st-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={2} />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch id="st-has-color" checked={hasColor} onCheckedChange={setHasColor} />
              <Label htmlFor="st-has-color">Couleur</Label>
              {hasColor && (
                <input type="color" value={color} onChange={e => setColor(e.target.value)} aria-label="Couleur de la structure"
                  className="h-9 w-12 rounded border border-input bg-background cursor-pointer" />
              )}
            </div>
            <div className="flex items-center gap-2">
              {logoUrl && <img src={logoUrl} alt="Logo" className="h-9 w-9 rounded object-contain border bg-white" />}
              <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={uploadLogo} />
              <Button type="button" variant="outline" size="sm" onClick={() => logoInput.current?.click()}>
                {logoUrl ? 'Changer le logo' : 'Ajouter un logo'}
              </Button>
              {logoUrl && <Button type="button" variant="ghost" size="sm" onClick={() => setLogoUrl(null)}>Retirer</Button>}
            </div>
          </div>
          <div className="rounded-lg border p-3 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="st-protected" className="flex items-center gap-1.5"><Lock className="h-4 w-4" />Réservée aux salariés</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Ses explications, fiches et documents propres ne s'ouvrent qu'avec un code d'accès. Le contenu commun reste visible.
                </p>
              </div>
              <Switch id="st-protected" checked={protectedOn} onCheckedChange={v => { setProtectedOn(v); if (v && !code) setCode(generateCode()); }} />
            </div>
            {protectedOn && (
              <div className="space-y-1.5">
                <Label htmlFor="st-code">Code d'accès à donner aux salariés</Label>
                <div className="flex gap-2">
                  <Input id="st-code" value={code} onChange={e => setCode(e.target.value)} minLength={4} maxLength={64} required className="font-mono" />
                  <Button type="button" variant="outline" size="icon" onClick={() => setCode(generateCode())} title="Générer">
                    <Wand2 className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Changer le code referme l'accès de ceux qui avaient l'ancien.</p>
              </div>
            )}
          </div>
          {isFullAdmin && (
            <div className="space-y-1.5">
              <Label htmlFor="st-order">Ordre d'affichage</Label>
              <Input id="st-order" type="number" value={sortOrder} onChange={e => setSortOrder(Number(e.target.value) || 0)} className="w-28" />
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Enregistrer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AdminPdfManager() {
  const navigate = useNavigate();
  const { isAdmin, isFullAdmin, canManage, loading: authLoading } = useAuth();
  const { refresh: refreshPublicStructures } = useStructure();

  const [companies, setCompanies] = useState<Structure[]>([]);
  const [allPdfs, setAllPdfs] = useState<PdfFile[]>([]);
  // Map<pdf_id, Set<company_id>>
  const [allAssignments, setAllAssignments] = useState<Map<string, Set<string>>>(new Map());
  const [expandedPdfId, setExpandedPdfId] = useState<string | null>(null);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [editingStructure, setEditingStructure] = useState<Structure | null>(null);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadFor, setUploadFor] = useState<string>(COMMON);
  const [uploading, setUploading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const buildAssignmentMap = (assignments: { company_id: string; pdf_id: string }[]) => {
    const map = new Map<string, Set<string>>();
    for (const { company_id, pdf_id } of assignments) {
      if (!map.has(pdf_id)) map.set(pdf_id, new Set());
      map.get(pdf_id)!.add(company_id);
    }
    return map;
  };

  const load = useCallback(async () => {
    try {
      const [c, p, a] = await Promise.all([getAdminCompanies(), getPdfFiles(), getAllCompanyPdfs()]);
      setCompanies(c.companies);
      setAllPdfs(Array.isArray(p?.pdfs) ? p.pdfs : []);
      setAllAssignments(buildAssignmentMap(Array.isArray(a?.assignments) ? a.assignments : []));
      setUploadFor(prev => (prev === COMMON && !isFullAdmin ? c.companies[0]?.id ?? COMMON : prev));
    } catch {
      setError('Impossible de charger les données.');
    } finally {
      setLoading(false);
    }
  }, [isFullAdmin]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAdmin) { navigate('/admin/login'); return; }
    load();
  }, [authLoading, isAdmin, navigate, load]);

  const companyName = (id: string | null) => (id ? companies.find(c => c.id === id)?.name ?? 'Autre structure' : null);
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'Erreur');

  const handleAddCompany = async () => {
    if (!newCompanyName.trim()) return;
    try {
      await createCompany(newCompanyName.trim());
      setNewCompanyName('');
      await load();
      refreshPublicStructures();
    } catch (err) { fail(err); }
  };

  const handleDeleteCompany = async (c: Structure) => {
    if (!window.confirm(`Supprimer la structure « ${c.name} » ? Les assignations de PDF seront retirées.`)) return;
    try {
      await deleteCompany(c.id);
      await load();
      refreshPublicStructures();
    } catch (err) { fail(err); }
  };

  const handleUpload = async () => {
    if (!uploadFile) return;
    setUploading(true);
    setError(null);
    try {
      await uploadPdfFile(uploadFile, uploadName || uploadFile.name.replace(/\.pdf$/i, ''), uploadFor === COMMON ? null : uploadFor);
      setUploadFile(null);
      setUploadName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setUploading(false);
    }
  };

  const handleRenamePdf = async (pdf: PdfFile) => {
    const name = window.prompt('Nouveau nom du document', pdf.name);
    if (!name?.trim() || name.trim() === pdf.name) return;
    try {
      const saved = await renamePdfFile(pdf.id, name.trim());
      setAllPdfs(prev => prev.map(p => (p.id === pdf.id ? { ...p, ...saved } : p)));
    } catch (err) { fail(err); }
  };

  const handleDeletePdf = async (id: string) => {
    if (!window.confirm('Supprimer ce fichier PDF ? Cette action est irréversible.')) return;
    try {
      await deletePdfFile(id);
      setAllPdfs(prev => prev.filter(p => p.id !== id));
      setAllAssignments(prev => { const next = new Map(prev); next.delete(id); return next; });
      if (expandedPdfId === id) setExpandedPdfId(null);
    } catch (err) { fail(err); }
  };

  const handleToggleAssignment = async (pdfId: string, companyId: string) => {
    const assigned = allAssignments.get(pdfId)?.has(companyId) ?? false;
    const flip = (on: boolean) => setAllAssignments(prev => {
      const next = new Map(prev);
      const current = new Set(next.get(pdfId) ?? []);
      if (on) current.add(companyId); else current.delete(companyId);
      next.set(pdfId, current);
      return next;
    });
    flip(!assigned);
    try {
      if (assigned) await unassignPdfFromCompany(companyId, pdfId);
      else await assignPdfToCompany(companyId, pdfId);
    } catch (err) {
      flip(assigned);
      fail(err);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const manageable = companies.filter(c => canManage(c.id));

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <header className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border-b dark:border-slate-800 sticky top-0 z-10 shadow-sm">
        <div className="px-4 py-4 max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} title="Retour">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <button onClick={() => navigate('/')} className="flex items-center gap-2 hover:opacity-80 transition-opacity">
              <div className="bg-white rounded-lg p-2 shadow-sm">
                <img src="https://i.postimg.cc/YCNJPVd6/Clear-Doc.png" alt="ClearDoc Logo" className="h-6 w-6 object-contain" />
              </div>
              <span className="text-xl font-bold text-gray-900 dark:text-gray-100">ClearDoc</span>
            </button>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-4 py-8 max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-1">Structures et documents</h1>
          <p className="text-muted-foreground">
            {isFullAdmin
              ? 'Créez les structures, réglez leur accès, envoyez des PDF et choisissez qui les voit.'
              : 'Réglez vos structures (présentation, code d’accès) et gérez leurs documents PDF.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-6 flex items-center justify-between gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
            <div className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>
            <button onClick={() => setError(null)} className="shrink-0" aria-label="Fermer"><X className="h-4 w-4" /></button>
          </div>
        )}
        {notice && (
          <div role="status" className="mb-6 flex items-center gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />{notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Structures */}
          <div className="lg:col-span-1">
            <div className={SECTION}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
                <Building2 className="h-5 w-5 text-muted-foreground" />
                {isFullAdmin ? 'Structures' : 'Mes structures'}
              </h2>
              <div className="space-y-2 mb-4">
                {companies.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">Aucune structure</p>}
                {companies.map(company => (
                  <div key={company.id} className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                    <span className="h-3 w-3 rounded-full shrink-0 border" style={{ backgroundColor: company.color ?? 'transparent' }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate flex items-center gap-1.5">
                        {company.name}
                        {company.visibility === 'code' && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="protégée" />}
                      </p>
                      {company.visibility === 'code' && company.accessCode && (
                        <p className="text-xs text-muted-foreground font-mono truncate">Code : {company.accessCode}</p>
                      )}
                    </div>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditingStructure(company)} title="Réglages">
                      <Settings2 className="h-4 w-4" />
                    </Button>
                    {isFullAdmin && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-500"
                        onClick={() => handleDeleteCompany(company)} title="Supprimer">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {isFullAdmin && (
                <div className="flex gap-2">
                  <Input
                    placeholder="Nouvelle structure..."
                    value={newCompanyName}
                    onChange={e => setNewCompanyName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleAddCompany(); }}
                    className="h-9 text-sm"
                  />
                  <Button size="sm" onClick={handleAddCompany} disabled={!newCompanyName.trim()} className="shrink-0 h-9" title="Ajouter">
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Documents */}
          <div className="lg:col-span-2 space-y-6">
            <div className={SECTION}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
                <Upload className="h-5 w-5 text-muted-foreground" />
                Envoyer un PDF
              </h2>
              <div className="flex flex-col gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={e => {
                    const file = e.target.files?.[0] || null;
                    setUploadFile(file);
                    if (file && !uploadName) setUploadName(file.name.replace(/\.pdf$/i, ''));
                  }}
                  className="block w-full text-sm text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-muted file:text-foreground hover:file:bg-muted/80 cursor-pointer"
                />
                <div className="flex flex-col sm:flex-row gap-3">
                  <Input placeholder="Nom du document (optionnel)" value={uploadName} onChange={e => setUploadName(e.target.value)} className="h-9 text-sm flex-1" />
                  <Select value={uploadFor} onValueChange={setUploadFor}>
                    <SelectTrigger className="h-9 sm:w-64" aria-label="Document pour"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {isFullAdmin && <SelectItem value={COMMON}>Bibliothèque commune</SelectItem>}
                      {manageable.map(c => <SelectItem key={c.id} value={c.id}>Seulement {c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button onClick={handleUpload} disabled={!uploadFile || uploading || (!isFullAdmin && uploadFor === COMMON)} className="shrink-0 gap-2 h-9">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {uploading ? 'Envoi...' : 'Envoyer'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Un document « seulement » une structure suit son accès : protégé par son code si elle l'est.
                  {isFullAdmin && ' Un document de la bibliothèque commune s’assigne aux structures de votre choix.'}
                </p>
              </div>
            </div>

            <div className={SECTION}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1 flex items-center gap-2">
                <FileText className="h-5 w-5 text-muted-foreground" />
                Documents PDF
              </h2>
              <p className="text-sm text-muted-foreground mb-4">Dépliez un document pour choisir les structures qui le voient.</p>

              {allPdfs.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Aucun PDF.</p>
              ) : (
                <div className="space-y-2">
                  {allPdfs.map(pdf => {
                    const assigned = allAssignments.get(pdf.id) ?? new Set<string>();
                    const visibleCount = [...assigned].length;
                    const isExpanded = expandedPdfId === pdf.id;
                    const owner = companyName(pdf.structure_id);
                    const targets = pdf.structure_id ? manageable.filter(c => c.id === pdf.structure_id) : manageable;
                    return (
                      <div key={pdf.id} className="rounded-lg border border-slate-100 dark:border-slate-800 overflow-hidden">
                        <div className="flex items-center gap-3 p-3 hover:bg-muted/30 transition-colors">
                          <FileText className="h-4 w-4 text-blue-500 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{pdf.name}</p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <Badge variant="outline" className="text-[11px] py-0">{owner ? `Seulement ${owner}` : 'Commun'}</Badge>
                              <a href={pdf.filename} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground hover:text-blue-500">Ouvrir ↗</a>
                              <span className={`text-xs ${visibleCount > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}`}>
                                {visibleCount === 0 ? 'Visible nulle part' : `${visibleCount} structure${visibleCount > 1 ? 's' : ''}`}
                              </span>
                            </div>
                          </div>
                          {targets.length > 0 && (
                            <button
                              onClick={() => setExpandedPdfId(isExpanded ? null : pdf.id)}
                              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted shrink-0"
                              aria-expanded={isExpanded}
                            >
                              {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              Structures
                            </button>
                          )}
                          {pdf.editable && (
                            <>
                              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => handleRenamePdf(pdf)} title="Renommer">
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-500" onClick={() => handleDeletePdf(pdf.id)} title="Supprimer">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </div>
                        {isExpanded && (
                          <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 p-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {targets.map(company => (
                                <label key={company.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-muted cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={assigned.has(company.id)}
                                    onChange={() => handleToggleAssignment(pdf.id, company.id)}
                                    className="h-4 w-4 rounded border-gray-300 accent-blue-600 cursor-pointer shrink-0"
                                  />
                                  <span className="text-sm truncate">{company.name}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <StructureDialog
        structure={editingStructure}
        onClose={() => setEditingStructure(null)}
        onSaved={saved => {
          setCompanies(prev => prev.map(c => (c.id === saved.id ? { ...c, ...saved } : c)));
          setNotice(`Structure « ${saved.name} » enregistrée.`);
          refreshPublicStructures();
        }}
      />
    </div>
  );
}
