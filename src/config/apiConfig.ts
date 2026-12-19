import type { PayslipItem } from '@/types/payslip';

export const API_CONFIG = {
  baseUrl: import.meta.env.VITE_API_URL || '',
  timeout: parseInt(import.meta.env.VITE_API_TIMEOUT || '10000'),

  get documentsUrl() { return `${this.baseUrl}/api/documents`; },
  get categoriesUrl() { return `${this.baseUrl}/api/categories`; },
  get descriptionsUrl() { return `${this.baseUrl}/api/descriptions`; },
  get uploadUrl() { return `${this.baseUrl}/api/upload`; },
  get payslipZonesUrl() { return `${this.baseUrl}/api/payslip-zones`; },
  get payslipSettingsUrl() { return `${this.baseUrl}/api/payslip-settings`; },
  get companiesUrl() { return `${this.baseUrl}/api/companies`; },
  get pdfFilesUrl() { return `${this.baseUrl}/api/pdf-files`; },
  get companyPdfsUrl() { return `${this.baseUrl}/api/company-pdfs`; },
  get adminSettingsUrl() { return `${this.baseUrl}/api/admin/settings`; },
  get remotionStatusUrl() { return `${this.baseUrl}/api/admin/remotion/status`; },
  get remotionInstallUrl() { return `${this.baseUrl}/api/admin/remotion/install`; },
  get remotionUninstallUrl() { return `${this.baseUrl}/api/admin/remotion/uninstall`; },
  get adminVideosUrl() { return `${this.baseUrl}/api/admin/videos`; },
  get watermarkUrl() { return `${this.baseUrl}/api/admin/video-watermark`; },
};

// ============================================
// FONCTION HTTP GÉNÉRIQUE
// ============================================

const requestCache = new Map<string, Promise<any>>();

async function fetchFromAPI(url: string, options: RequestInit = {}): Promise<any> {
  const cacheKey = `${url}-${JSON.stringify(options)}`;

  if (requestCache.has(cacheKey)) {
    return requestCache.get(cacheKey);
  }

  const requestPromise = (async () => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.timeout);

      const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'include',
        ...options,
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        // Le serveur renvoie { error } (et { locked } pour une structure protégée).
        const body: { error?: string; locked?: boolean } | null = await response.json().catch(() => null);
        throw Object.assign(new Error(body?.error || `Erreur HTTP: ${response.status} ${response.statusText}`), {
          status: response.status,
          locked: Boolean(body?.locked),
        });
      }

      return await response.json();
    } catch (error) {
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new Error('La requête a expiré. Veuillez réessayer.');
        }
        throw error;
      }
      throw new Error('Une erreur inconnue est survenue');
    } finally {
      setTimeout(() => requestCache.delete(cacheKey), 100);
    }
  })();

  requestCache.set(cacheKey, requestPromise);
  return requestPromise;
}

// ============================================
// FONCTIONS D'API
// ============================================

/** Explications communes, plus celles de la structure choisie (si elle est ouverte au visiteur). */
export async function getData(structureId?: string | null): Promise<any> {
  const url = structureId
    ? `${API_CONFIG.documentsUrl}?structure=${encodeURIComponent(structureId)}`
    : API_CONFIG.documentsUrl;
  return fetchFromAPI(url);
}

/** Vue admin : tout ce que le compte gère (`editable` sur chaque explication). */
export async function getAdminDocuments(): Promise<{ items: PayslipItem[] }> {
  return fetchForMutation(`${API_CONFIG.documentsUrl}?scope=admin`, { method: 'GET' });
}

export async function getCategories(): Promise<any> {
  return fetchFromAPI(API_CONFIG.categoriesUrl);
}

export async function getDescriptions(): Promise<any> {
  return fetchFromAPI(API_CONFIG.descriptionsUrl);
}

export async function createDocument(doc: any): Promise<any> {
  return fetchForMutation(API_CONFIG.documentsUrl, {
    method: 'POST',
    body: JSON.stringify(doc)
  });
}

export async function updateDocument(id: string, doc: any): Promise<any> {
  return fetchForMutation(`${API_CONFIG.documentsUrl}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(doc)
  });
}

export async function deleteDocument(id: string, _rev?: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.documentsUrl}/${id}`, {
    method: 'DELETE'
  });
}

// ============================================
// MUTATIONS CATÉGORIES (gestion erreurs serveur)
// ============================================

/** Réponse d'un modèle d'IA : le serveur l'attend lui-même jusqu'à 30 secondes. */
const AI_TIMEOUT = 45_000;
/** Import ou sauvegarde : plusieurs gigaoctets peuvent être copiés. */
const ARCHIVE_TIMEOUT = 60 * 60 * 1000;

async function fetchForMutation(url: string, options: RequestInit = {}, timeout = API_CONFIG.timeout): Promise<any> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      ...options,
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    let data: any;
    try {
      data = await response.json();
    } catch {
      throw new Error('Serveur inaccessible. Vérifiez que le serveur est démarré.');
    }

    if (!response.ok) {
      const err = new Error(data.error || `Erreur HTTP: ${response.status}`);
      (err as any).status = response.status;
      throw err;
    }

    return data;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('La requête a expiré. Veuillez réessayer.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function createCategory(title: string): Promise<any> {
  return fetchForMutation(API_CONFIG.categoriesUrl, {
    method: 'POST',
    body: JSON.stringify({ title })
  });
}

export async function deleteCategory(id: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.categoriesUrl}/${id}`, {
    method: 'DELETE'
  });
}

export async function getPayslipZones(): Promise<any> {
  return fetchFromAPI(API_CONFIG.payslipZonesUrl);
}

export async function getPayslipSettings(): Promise<any> {
  return fetchFromAPI(API_CONFIG.payslipSettingsUrl);
}

export async function createPayslipZone(zone: {
  model_id?: string; document_id: string; x: number; y: number; width: number; height: number;
}): Promise<any> {
  return fetchForMutation(API_CONFIG.payslipZonesUrl, {
    method: 'POST',
    body: JSON.stringify(zone),
  });
}

export async function updatePayslipZone(id: string, zone: {
  document_id?: string; x?: number; y?: number; width?: number; height?: number;
}): Promise<any> {
  return fetchForMutation(`${API_CONFIG.payslipZonesUrl}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(zone),
  });
}

export async function deletePayslipZone(id: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.payslipZonesUrl}/${id}`, {
    method: 'DELETE',
  });
}

export async function uploadPayslipImage(file: File): Promise<{ model_image_path: string }> {
  const formData = new FormData();
  formData.append('image', file);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.timeout);
  try {
    const response = await fetch(`${API_CONFIG.payslipSettingsUrl}/image`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Erreur upload: ${response.status}`);
    return data;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('La requête a expiré. Veuillez réessayer.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function renameCategory(id: string, title: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.categoriesUrl}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title })
  });
}

export async function getDocument(id: string): Promise<any> {
  return fetchFromAPI(`${API_CONFIG.documentsUrl}/${id}`);
}

export async function uploadImage(file: File): Promise<{ imageUrl: string }> {
  const formData = new FormData();
  formData.append('image', file);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.timeout);

  const response = await fetch(API_CONFIG.uploadUrl, {
    method: 'POST',
    body: formData,
    credentials: 'include',
    signal: controller.signal
  });

  clearTimeout(timeoutId);

  if (!response.ok) {
    throw new Error(`Erreur upload: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

// ============================================
// FONCTIONS AVEC CACHE ET FALLBACK
// ============================================

export async function getDataWithFallback(fallbackData?: any, structureId?: string | null): Promise<any> {
  try {
    const data = await getData(structureId);

    // Copie de secours locale : le contenu commun seulement (jamais celui d'une structure protégée).
    if (!structureId && typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem('payslip_data_cache', JSON.stringify(data));
        localStorage.setItem('payslip_data_cache_time', Date.now().toString());
      } catch {
        // localStorage indisponible
      }
    }

    return data;
  } catch (error) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const cachedData = localStorage.getItem('payslip_data_cache');
        if (cachedData) return JSON.parse(cachedData);
      } catch {
        // cache illisible
      }
    }

    if (fallbackData) return fallbackData;
    throw error;
  }
}

export async function getCategoriesWithFallback(fallbackCategories?: any): Promise<any> {
  try {
    const data = await getCategories();

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem('categories_cache', JSON.stringify(data));
        localStorage.setItem('categories_cache_time', Date.now().toString());
      } catch {
        // localStorage indisponible
      }
    }

    return data;
  } catch (error) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const cachedData = localStorage.getItem('categories_cache');
        if (cachedData) return JSON.parse(cachedData);
      } catch {
        // cache illisible
      }
    }

    if (fallbackCategories) return fallbackCategories;
    throw error;
  }
}

export async function getDescriptionsWithFallback(fallbackDescriptions?: any): Promise<any> {
  try {
    const data = await getDescriptions();

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem('descriptions_cache', JSON.stringify(data));
        localStorage.setItem('descriptions_cache_time', Date.now().toString());
      } catch {
        // localStorage indisponible
      }
    }

    return data;
  } catch (error) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const cachedData = localStorage.getItem('descriptions_cache');
        if (cachedData) return JSON.parse(cachedData);
      } catch {
        // cache illisible
      }
    }

    if (fallbackDescriptions) return fallbackDescriptions;
    throw error;
  }
}

export async function getCompanies(): Promise<any> {
  return fetchFromAPI(API_CONFIG.companiesUrl);
}

export async function getAllCompanyPdfs(): Promise<any> {
  return fetchForMutation(API_CONFIG.companyPdfsUrl, { method: 'GET' });
}

export async function createCompany(name: string, fields: Record<string, unknown> = {}): Promise<any> {
  return fetchForMutation(API_CONFIG.companiesUrl, {
    method: 'POST',
    body: JSON.stringify({ name, ...fields })
  });
}

export async function renameCompany(id: string, name: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.companiesUrl}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name })
  });
}

export async function deleteCompany(id: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.companiesUrl}/${id}`, {
    method: 'DELETE'
  });
}

export async function getPdfFiles(companyId?: string): Promise<any> {
  const url = companyId
    ? `${API_CONFIG.pdfFilesUrl}?company_id=${encodeURIComponent(companyId)}`
    : API_CONFIG.pdfFilesUrl;
  return fetchFromAPI(url);
}

export async function uploadPdfFile(file: File, name: string, structureId?: string | null): Promise<any> {
  const formData = new FormData();
  formData.append('pdf', file);
  formData.append('name', name);
  if (structureId) formData.append('structureId', structureId);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(`${API_CONFIG.pdfFilesUrl}/upload`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Erreur upload: ${response.status}`);
    return data;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('La requête a expiré.');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function deletePdfFile(id: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.pdfFilesUrl}/${id}`, { method: 'DELETE' });
}

export async function assignPdfToCompany(companyId: string, pdfId: string): Promise<any> {
  return fetchForMutation(API_CONFIG.companyPdfsUrl, {
    method: 'POST',
    body: JSON.stringify({ company_id: companyId, pdf_id: pdfId })
  });
}

export async function unassignPdfFromCompany(companyId: string, pdfId: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.companyPdfsUrl}/${companyId}/${pdfId}`, { method: 'DELETE' });
}

export async function renamePdfFile(id: string, name: string): Promise<{ id: string; name: string; filename: string }> {
  return fetchForMutation(`${API_CONFIG.pdfFilesUrl}/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
}

// ============================================
// STRUCTURES (présentation, code d'accès)
// ============================================

export interface Structure {
  id: string;
  name: string;
  description: string;
  color: string | null;
  logoUrl: string | null;
  /** Photo ou illustration de la structure, montrée sur tout le site quand elle est choisie. */
  imageUrl: string | null;
  visibility: 'public' | 'code';
  sortOrder: number;
  /** Structure protégée que ce visiteur n'a pas encore ouverte. */
  locked?: boolean;
  /** Vue admin seulement. */
  accessCode?: string;
  /** Vue admin seulement : période d'affichage de l'image (instants ISO, null = sans limite). */
  imageFrom?: string | null;
  imageUntil?: string | null;
  content?: { documents: number; models: number; pdfs: number };
}

export type StructureFields = Partial<Pick<Structure, 'name' | 'description' | 'color' | 'logoUrl' | 'imageUrl' | 'imageFrom' | 'imageUntil' | 'visibility' | 'accessCode' | 'sortOrder'>>;

/** Structures que gère le compte connecté (toutes pour un compte admin), avec leur code. */
export async function getAdminCompanies(): Promise<{ companies: Structure[] }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/companies`, { method: 'GET' });
}

export async function updateCompany(id: string, fields: StructureFields): Promise<Structure> {
  return fetchForMutation(`${API_CONFIG.companiesUrl}/${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
}

/** Ouvre une structure protégée avec son code (cookie du navigateur, 30 jours). */
export async function unlockCompany(id: string, code: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.companiesUrl}/${id}/unlock`, { method: 'POST', body: JSON.stringify({ code }) });
}

// ============================================
// FICHES DE PAIE INTERACTIVES (plusieurs par structure)
// ============================================

export interface PayslipZone {
  id: string;
  model_id: string;
  document_id: string;
  document_title: string;
  /** Vue admin : l'explication est devenue propre à une autre structure, la zone est cachée aux visiteurs. */
  blocked?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PayslipModel {
  id: string;
  structureId: string | null;
  name: string;
  imageUrl: string | null;
  sortOrder: number;
  zones?: PayslipZone[];
  /** Vue admin : le compte peut la modifier. */
  editable?: boolean;
}

/** Fiches que voit un visiteur de cette structure (les siennes, sinon celles par défaut), avec leurs zones. */
export async function getPayslipModels(structureId?: string | null): Promise<{ own: boolean; locked?: boolean; models: PayslipModel[] }> {
  const url = `${API_CONFIG.baseUrl}/api/payslip-models${structureId ? `?structure=${encodeURIComponent(structureId)}` : ''}`;
  return fetchFromAPI(url);
}

export async function getAdminPayslipModels(): Promise<{ models: PayslipModel[] }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/payslip-models`, { method: 'GET' });
}

export async function createPayslipModel(name: string, structureId: string | null): Promise<PayslipModel> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/payslip-models`, { method: 'POST', body: JSON.stringify({ name, structureId }) });
}

export async function updatePayslipModel(id: string, fields: { name?: string; sortOrder?: number }): Promise<PayslipModel> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/payslip-models/${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
}

export async function deletePayslipModel(id: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/payslip-models/${id}`, { method: 'DELETE' });
}

export async function uploadPayslipModelImage(id: string, file: File): Promise<PayslipModel> {
  const formData = new FormData();
  formData.append('image', file);
  const response = await fetch(`${API_CONFIG.baseUrl}/api/payslip-models/${id}/image`, {
    method: 'POST', body: formData, credentials: 'include',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Erreur upload: ${response.status}`);
  return data;
}

/**
 * Télécharge une fiche : la page HTML (image, blocs et liens vers les explications),
 * ou l'image seule. Le nom du fichier vient du serveur.
 */
export async function downloadPayslipModel(id: string, only?: 'image'): Promise<void> {
  const res = await fetch(`${API_CONFIG.baseUrl}/api/payslip-models/${encodeURIComponent(id)}/export${only ? '?only=image' : ''}`, { credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Téléchargement impossible (${res.status})`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || (only ? 'fiche-de-paie' : 'fiche-de-paie.html');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export interface PayslipImportBlock {
  title: string;
  /** Explication retrouvée pour ce bloc, ou null. */
  documentId: string | null;
  documentTitle: string | null;
  /** Faux : à vérifier (titre différent, ou plusieurs explications du même titre). */
  sure: boolean;
}

async function postPayslipFile<T>(form: FormData): Promise<T> {
  const res = await fetch(`${API_CONFIG.baseUrl}/api/payslip-models/import`, { method: 'POST', body: form, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Import impossible (${res.status})`);
  return data;
}

/** Lit une fiche à importer, sans rien créer : son nom et l'explication retrouvée pour chaque bloc. */
export async function previewPayslipImport(file: File, structureId: string | null): Promise<{ name: string; blocks: PayslipImportBlock[] }> {
  const form = new FormData();
  form.append('file', file);
  form.append('dryRun', '1');
  if (structureId) form.append('structureId', structureId);
  return postPayslipFile<{ name: string; blocks: PayslipImportBlock[] }>(form);
}

/** Crée la fiche. `links[i]` : explication du bloc i ('' : bloc écarté). */
export async function importPayslipModel(file: File, o: { name: string; structureId: string | null; links: string[] }): Promise<{ model: PayslipModel; zones: number; skipped: number }> {
  const form = new FormData();
  form.append('file', file);
  form.append('name', o.name);
  if (o.structureId) form.append('structureId', o.structureId);
  form.append('links', JSON.stringify(o.links));
  return postPayslipFile<{ model: PayslipModel; zones: number; skipped: number }>(form);
}

export async function getModelZones(modelId: string): Promise<{ zones: PayslipZone[] }> {
  return fetchForMutation(`${API_CONFIG.payslipZonesUrl}?model=${encodeURIComponent(modelId)}`, { method: 'GET' });
}

// ============================================
// COMPTES (comptes admin seulement)
// ============================================

export type AdminRole = 'admin' | 'structure_admin';

export interface AdminAccount {
  id: string;
  username: string;
  displayName: string | null;
  email: string | null;
  role: AdminRole;
  active: boolean;
  hasPassword: boolean;
  kosmyLinked: boolean;
  canGenerateVideos: boolean;
  structureIds: string[];
  createdAt: string;
  lastLoginAt: string | null;
}

const ACCOUNTS_URL = () => `${API_CONFIG.baseUrl}/api/admin/accounts`;

export async function getAccounts(): Promise<{ accounts: AdminAccount[] }> {
  return fetchForMutation(ACCOUNTS_URL(), { method: 'GET' });
}

export async function createAccount(body: {
  username: string; password: string; role: AdminRole; structureIds: string[]; displayName?: string;
}): Promise<{ account: AdminAccount }> {
  return fetchForMutation(ACCOUNTS_URL(), { method: 'POST', body: JSON.stringify(body) });
}

export async function updateAccount(id: string, body: Partial<{
  role: AdminRole; structureIds: string[]; active: boolean; displayName: string; canGenerateVideos: boolean;
}>): Promise<{ account: AdminAccount }> {
  return fetchForMutation(`${ACCOUNTS_URL()}/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export async function resetAccountPassword(id: string, password: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${ACCOUNTS_URL()}/${id}/password`, { method: 'POST', body: JSON.stringify({ password }) });
}

export async function deleteAccount(id: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${ACCOUNTS_URL()}/${id}`, { method: 'DELETE' });
}

// ============================================
// VIDEO GENERATOR (admin)
// ============================================

export interface RemotionStatus { installed: boolean; version: string | null; missing?: string[]; /** Installation ou mise à jour en cours sur le serveur. */ installing?: boolean; }
/** `next` : version majeure suivante, que ClearDoc n'utilise pas encore. */
export interface RemotionLatest { version: string; next: string | null; }
export interface GeneratedVideo { documentId: string; title: string; videoUrl: string; }

export async function getAdminSettings(): Promise<Record<string, string | boolean>> {
  return fetchForMutation(API_CONFIG.adminSettingsUrl, { method: 'GET' });
}

export async function saveAdminSettings(settings: Record<string, string>): Promise<any> {
  return fetchForMutation(API_CONFIG.adminSettingsUrl, {
    method: 'POST',
    body: JSON.stringify(settings),
  });
}

export async function getRemotionStatus(): Promise<RemotionStatus> {
  return fetchForMutation(API_CONFIG.remotionStatusUrl, { method: 'GET' });
}

export async function getRemotionLatest(): Promise<RemotionLatest> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/remotion/latest`, { method: 'GET' }, 30000);
}

export async function uninstallRemotion(): Promise<any> {
  return fetchForMutation(API_CONFIG.remotionUninstallUrl, { method: 'POST' });
}

export async function getGeneratedVideos(): Promise<{ videos: GeneratedVideo[] }> {
  return fetchForMutation(API_CONFIG.adminVideosUrl, { method: 'GET' });
}

export interface PendingVideo { documentId: string; title: string; videoUrl: string; createdAt: number | null; }

export type VideoAiKind = 'text' | 'voice';

export interface VideoAiProvider {
  label: string;
  /** Masquée : « ***1234 ». */
  key: string;
  keyFromEnv: boolean;
  noKey: boolean;
  ready: boolean;
  model: string;
  defaultModel: string;
  ownAddress: boolean;
  baseUrl: string;
  voice?: string;
  defaultVoice?: string;
  timed?: boolean;
}

/** Services d'IA des vidéos : celui choisi et les réglages de chacun. */
export type VideoAi = Record<VideoAiKind, { provider: string; ready: boolean; providers: Record<string, VideoAiProvider> }>;

export interface VoiceModel { id: string; label: string; voices: { id: string; label: string; french: boolean }[] }

/** Une scène du texte d'une vidéo (champs selon le moteur). */
export interface VideoScene {
  /** Modification : place dans la vidéo d'origine, et durée de sa voix (null : à refaire). */
  source?: number;
  seconds?: number | null;
  type?: string;
  titre: string;
  voix: string;
  ecran: string;
  icone?: string;
  chiffre?: number | null;
  suffixe?: string;
  libelle?: string;
  etapes?: string[];
}

const VIDEO_AI_URL = `${API_CONFIG.baseUrl}/api/admin/video-ai`;
/** L'IA et la voix peuvent prendre du temps. */
const VIDEO_AI_TIMEOUT = 130000;

export async function getVideoAi(): Promise<VideoAi> {
  return fetchForMutation(VIDEO_AI_URL, { method: 'GET' });
}

export async function saveVideoAi(values: Partial<Record<VideoAiKind, { provider: string; model?: string; baseUrl?: string; voice?: string; key?: string }>>): Promise<VideoAi> {
  return fetchForMutation(VIDEO_AI_URL, { method: 'PUT', body: JSON.stringify(values) });
}

export async function getVoiceModels(provider: string): Promise<{ models: VoiceModel[] }> {
  return fetchForMutation(`${VIDEO_AI_URL}/voices?provider=${encodeURIComponent(provider)}`, { method: 'GET' }, 30000);
}

export async function testVideoText(): Promise<{ text: string; ms: number }> {
  return fetchForMutation(`${VIDEO_AI_URL}/test-text`, { method: 'POST' }, VIDEO_AI_TIMEOUT);
}

export async function testVideoVoice(): Promise<Blob> {
  const res = await fetch(`${VIDEO_AI_URL}/test-voice`, { method: 'POST', credentials: 'include', signal: AbortSignal.timeout(VIDEO_AI_TIMEOUT) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Essai impossible');
  return res.blob();
}

export async function writeVideoScript(documentId: string, engine: string): Promise<{ scenes: VideoScene[] }> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/script/${documentId}`, { method: 'POST', body: JSON.stringify({ engine }) }, VIDEO_AI_TIMEOUT);
}

/** Texte et apparence d'une vidéo, pour la modifier ; `project` null si ClearDoc ne les a pas gardés. */
export async function getVideoProject(videoUrl: string): Promise<{ project: { look: Record<string, string | number | boolean>; scenes: VideoScene[] } | null }> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/project?video=${encodeURIComponent(videoUrl)}`, { method: 'GET' });
}

export async function getPendingVideo(): Promise<{ pending: PendingVideo | null; rendering?: boolean }> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/pending`, { method: 'GET' });
}

export async function deleteVideo(documentId: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/${documentId}`, { method: 'DELETE' });
}

export async function publishVideo(documentId: string, videoUrl: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/publish/${documentId}`, {
    method: 'POST',
    body: JSON.stringify({ videoUrl }),
  });
}

export async function discardVideo(videoUrl: string): Promise<any> {
  return fetchForMutation(`${API_CONFIG.adminVideosUrl}/discard`, {
    method: 'POST',
    body: JSON.stringify({ videoUrl }),
  });
}

export interface WatermarkStatus { exists: boolean; url: string | null; position: string; size: string; }

export async function getWatermarkStatus(): Promise<WatermarkStatus> {
  return fetchForMutation(API_CONFIG.watermarkUrl, { method: 'GET' });
}

export async function uploadWatermark(file: File): Promise<{ ok: boolean; url: string }> {
  const formData = new FormData();
  formData.append('watermark', file);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(API_CONFIG.watermarkUrl, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Erreur upload: ${response.status}`);
    return data;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('La requête a expiré.');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function deleteWatermark(): Promise<any> {
  return fetchForMutation(API_CONFIG.watermarkUrl, { method: 'DELETE' });
}

/**
 * Consomme un flux SSE servi via une requête POST (EventSource ne supporte que GET).
 * `onMessage` est appelé pour chaque évènement `data:` reçu.
 */
export async function streamSSE(
  url: string,
  onMessage: (data: any) => void,
  options: RequestInit = {}
): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (!response.ok || !response.body) {
    throw new Error(`Erreur HTTP: ${response.status} ${response.statusText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const emit = (chunk: string) => {
    const line = chunk.split('\n').find(l => l.startsWith('data:'));
    if (!line) return;
    const json = line.slice(5).trim();
    if (!json) return;
    try { onMessage(JSON.parse(json)); } catch { /* évènement non-JSON ignoré */ }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) emit(part);
  }
  if (buffer.trim()) emit(buffer);
}

// ============================================
// PANNEAU D'ADMINISTRATION : options du site, tableau de bord, journal, sessions
// ============================================

export interface SiteSettings {
  showLanguageToggle: boolean;
  showThemeToggle: boolean;
  showGithubLink: boolean;
  githubUrl: string;
  showPayslipPage: boolean;
  showInfoPage: boolean;
  showAgent: boolean;
  showVideoDisclaimer: boolean;
  footerYear: string;
  footerText: string;
  siteSubtitle: string;
  defaultLanguage: 'fr' | 'en';
  /** Image de la page d'accueil (/uploads/…) ; vide : l'exemple de fiche de paie. */
  homeImage: string;
  homeImageAlt: string;
  showHomeMascot: boolean;
  /** Année réellement affichée (« auto » résolu). */
  footerYearShown: string;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/site-settings`, { method: 'GET' });
}

export async function saveSiteSettings(values: Partial<SiteSettings>): Promise<SiteSettings> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/site-settings`, { method: 'PUT', body: JSON.stringify(values) });
}

export interface AdminOverview {
  full: boolean;
  structures: number;
  sharedDocuments: number;
  ownDocuments: number;
  defaultPayslips: number;
  ownPayslips: number;
  pdfs: number;
  videos: number;
  accounts: number | null;
  warnings: { code: string; text: string }[];
}

export async function getAdminOverview(): Promise<AdminOverview> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/overview`, { method: 'GET' });
}

export interface LoginLog { id: number; username: string; success: boolean; ip: string | null; logged_at: string; }

export async function getLoginLogs(offset = 0, failures = false): Promise<{ logs: LoginLog[]; total: number; failuresLastDay: number }> {
  const q = `?limit=50&offset=${offset}${failures ? '&failures=1' : ''}`;
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/login-logs${q}`, { method: 'GET' });
}

export interface MySession { current: boolean; createdAt: number; lastSeenAt: number; ip: string | null; userAgent: string | null; }

export async function getMySessions(): Promise<{ sessions: MySession[] }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/auth/sessions`, { method: 'GET' });
}

export async function closeOtherSessions(): Promise<{ ok: boolean; closed: number }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/auth/sessions/close-others`, { method: 'POST' });
}

// ============================================
// INFORMATIONS DES STRUCTURES (blocs)
// ============================================

export type InfoBlockType = 'text' | 'links' | 'image' | 'callout' | 'contact' | 'button' | 'divider';
export type InfoFont = 'nunito' | 'fredoka' | 'merriweather' | 'playfair' | 'caveat' | 'lexend';
export type InfoAnimation = 'none' | 'fade-up' | 'fade-in' | 'zoom-in' | 'slide-left' | 'slide-right' | 'bounce-in' | 'float' | 'pulse';

export interface InfoBlockStyle {
  background: 'none' | 'card' | 'cream' | 'peach' | 'sage' | 'sky' | 'sand' | 'ink' | 'custom' | 'gradient';
  color?: string;
  color2?: string;
  angle?: number;
  textColor: string | null;
  font: InfoFont;
  titleFont: InfoFont;
  size: 'sm' | 'md' | 'lg' | 'xl';
  align: 'left' | 'center' | 'right';
  width: 'full' | 'half' | 'third' | 'two-thirds';
  radius: 'none' | 'md' | 'xl' | 'full';
  shadow: 'none' | 'soft' | 'strong';
  animation: InfoAnimation;
  delay: number;
  emoji: string;
}

export interface InfoBlock {
  id: string;
  structureId: string | null;
  type: InfoBlockType;
  title: string;
  /** Petite description sous le titre. */
  subtitle: string;
  // Contenu propre à chaque type (voir server/infoBlocks.js).
  content: Record<string, unknown>;
  style: InfoBlockStyle;
  visible: boolean;
  /** Période d'affichage (vue admin seulement) : instants ISO, null = sans limite. */
  showFrom?: string | null;
  showUntil?: string | null;
  sortOrder: number;
  editable?: boolean;
}

export async function getInfoBlocks(structureId?: string | null): Promise<{ common: InfoBlock[]; own: InfoBlock[]; locked?: boolean; nextChange?: string | null }> {
  const q = structureId ? `?structure=${encodeURIComponent(structureId)}` : '';
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/info-blocks${q}`, { method: 'GET' });
}

export async function getAdminInfoBlocks(): Promise<{ blocks: InfoBlock[] }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/info-blocks`, { method: 'GET' });
}

export async function createInfoBlock(block: Partial<InfoBlock>): Promise<InfoBlock> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/info-blocks`, { method: 'POST', body: JSON.stringify(block) });
}

export async function updateInfoBlock(id: string, fields: Partial<InfoBlock>): Promise<InfoBlock> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/info-blocks/${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
}

export async function deleteInfoBlock(id: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/info-blocks/${id}`, { method: 'DELETE' });
}

export async function reorderInfoBlocks(structureId: string | null, ids: string[]): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/info-blocks/reorder`, { method: 'POST', body: JSON.stringify({ structureId, ids }) });
}

// ============================================
// EXPORT / IMPORT (comptes admin)
// ============================================

export interface ImportPreview {
  importId: string;
  exportedAt: string | null;
  accounts: boolean;
  secrets: boolean;
  counts: Record<string, number>;
  files: number;
}

export interface BackupFile { name: string; size: number; createdAt: string; }

/** Adresse de téléchargement de l'export (lien direct : le navigateur garde le fichier). */
export const exportUrl = (o: { accounts: boolean; secrets: boolean }) =>
  `${API_CONFIG.baseUrl}/api/admin/export?accounts=${o.accounts ? 1 : 0}&secrets=${o.secrets ? 1 : 0}`;

/** Envoie une archive et renvoie son résumé ; `onProgress` de 0 à 1. */
export function uploadImportArchive(file: File, onProgress?: (p: number) => void): Promise<ImportPreview> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_CONFIG.baseUrl}/api/admin/import`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      let data: { error?: string } & Partial<ImportPreview> = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* réponse vide */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as ImportPreview);
      else reject(new Error(data.error || `Envoi refusé (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Envoi interrompu'));
    const form = new FormData();
    form.append('archive', file);
    xhr.send(form);
  });
}

export async function applyImport(id: string): Promise<{ ok: boolean; imported: Record<string, number>; files: number; accountsReplaced: boolean; backup: string }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/import/${id}/apply`, { method: 'POST' }, ARCHIVE_TIMEOUT);
}

export async function cancelImport(id: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/import/${id}`, { method: 'DELETE' });
}

export async function getBackups(): Promise<{ backups: BackupFile[] }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/backups`, { method: 'GET' });
}

export async function createBackup(): Promise<{ ok: boolean; name: string }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/backups`, { method: 'POST' }, ARCHIVE_TIMEOUT);
}

export async function deleteBackup(name: string): Promise<{ ok: boolean }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/backups/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

// ============================================
// CLEARY, L'AGENT
// ============================================

export type AgentMood = 'smile' | 'talk' | 'think' | 'confused' | 'happy';

export interface AgentConfig {
  enabled: boolean;
  name: string;
  welcome: string;
  stt: boolean;
  sprites: Partial<Record<AgentMood, string | null>>;
}

export interface AgentReply {
  answer: string;
  mood: AgentMood;
  sources: { title: string; url: string; kind: string }[];
}

export async function getAgentConfig(): Promise<AgentConfig> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/agent/config`, { method: 'GET' });
}

export async function askAgent(body: { message: string; history: { role: 'user' | 'assistant'; content: string }[]; structureId: string | null; page: { kind: string; id?: string } | null }): Promise<AgentReply> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/agent/chat`, { method: 'POST', body: JSON.stringify(body) }, Math.max(AI_TIMEOUT, API_CONFIG.timeout));
}

export async function transcribeAudio(blob: Blob): Promise<{ text: string }> {
  const form = new FormData();
  form.append('audio', blob, `question.${blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'}`);
  const res = await fetch(`${API_CONFIG.baseUrl}/api/agent/transcribe`, { method: 'POST', body: form, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Dictée impossible');
  return data;
}

export interface AgentSettings {
  enabled: boolean;
  name: string;
  provider: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  /** Le modèle réfléchit avant de répondre (coupé par défaut). */
  thinking: boolean;
  welcome: string;
  perHour: number;
  perDay: number;
  sttEnabled: boolean;
  sttProvider: string;
  sttBaseUrl: string;
  sttModel: string;
  sttLanguage: string;
  sprites: Partial<Record<AgentMood, string | null>>;
}

export interface AgentAdmin {
  settings: AgentSettings;
  apiKey: string;
  sttApiKey: string;
  ready: boolean;
  providers: Record<string, { label: string; baseUrl: string; model: string; noKey: boolean }>;
  sttProviders: Record<string, { label: string; baseUrl: string; model: string }>;
}

export async function getAgentAdmin(): Promise<AgentAdmin> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/agent`, { method: 'GET' });
}

export async function saveAgentAdmin(values: Partial<AgentSettings> & { apiKey?: string; sttApiKey?: string }): Promise<{ settings: AgentSettings; ready: boolean; apiKey: string; sttApiKey: string }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/agent`, { method: 'PUT', body: JSON.stringify(values) });
}

export async function testAgent(question?: string): Promise<AgentReply & { question: string; ms: number; model: string }> {
  return fetchForMutation(`${API_CONFIG.baseUrl}/api/admin/agent/test`, { method: 'POST', body: JSON.stringify({ question }) }, Math.max(AI_TIMEOUT, API_CONFIG.timeout));
}
