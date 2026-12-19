import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { getCompanies, unlockCompany, Structure } from '@/config/apiConfig';
import { useRefreshAt } from '@/hooks/useRefreshAt';

const STORAGE_KEY = 'cleardoc.structure';

interface StructureContextValue {
  /** Structures du site (publiques et protégées ; jamais leur code). */
  structures: Structure[];
  loading: boolean;
  /** Structure choisie par le visiteur (mémorisée dans le navigateur), ou null. */
  selectedId: string | null;
  selected: Structure | null;
  select: (id: string | null) => void;
  /** Ouvre une structure protégée avec son code ; lance une erreur si le code est faux. */
  unlock: (id: string, code: string) => Promise<void>;
  refresh: () => Promise<void>;
  /** Change après chaque ouverture de structure : les pages rechargent leur contenu. */
  accessVersion: number;
}

const StructureContext = createContext<StructureContextValue | null>(null);

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function StructureProvider({ children }: { children: ReactNode }) {
  const [structures, setStructures] = useState<Structure[]>([]);
  const [loading, setLoading] = useState(true);
  /** La liste a vraiment été lue au moins une fois. */
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(readStored);
  const [accessVersion, setAccessVersion] = useState(0);
  const [nextChange, setNextChange] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await getCompanies();
      if (!Array.isArray(data?.companies)) throw new Error('Liste des structures illisible');
      setStructures(data.companies);
      setNextChange(data.nextChange ?? null);
      setLoaded(true);
    } catch {
      // Serveur injoignable : on garde la liste déjà lue et le choix du visiteur.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshAt(nextChange, refresh);

  // Structure supprimée depuis : on oublie le choix (jamais à cause d'une simple coupure).
  useEffect(() => {
    if (loaded && selectedId && !structures.some(s => s.id === selectedId)) setSelectedId(null);
  }, [loaded, selectedId, structures]);

  useEffect(() => {
    try {
      if (selectedId) localStorage.setItem(STORAGE_KEY, selectedId);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Stockage indisponible (navigation privée) : le choix vaut pour cette visite.
    }
  }, [selectedId]);

  const unlock = useCallback(async (id: string, code: string) => {
    await unlockCompany(id, code);
    await refresh();
    setAccessVersion(v => v + 1);
  }, [refresh]);

  const value = useMemo<StructureContextValue>(() => ({
    structures,
    loading,
    selectedId,
    selected: structures.find(s => s.id === selectedId) ?? null,
    select: setSelectedId,
    unlock,
    refresh,
    accessVersion,
  }), [structures, loading, selectedId, unlock, refresh, accessVersion]);

  return <StructureContext.Provider value={value}>{children}</StructureContext.Provider>;
}

export function useStructure() {
  const ctx = useContext(StructureContext);
  if (!ctx) throw new Error('useStructure must be used within StructureProvider');
  return ctx;
}
