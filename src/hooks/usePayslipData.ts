import { useState, useEffect, useCallback } from 'react';
import { PayslipItem } from '@/types/payslip';
import { getDataWithFallback, getAdminDocuments } from '@/config/apiConfig';
import { fallbackPayslipItems } from '@/data/fallbackData';
import { requestCache } from '@/services/requestCache';

interface UsePayslipDataOptions {
  /** Structure choisie par le visiteur : ses explications s'ajoutent aux communes. */
  structureId?: string | null;
  /** Vue admin : tout ce que le compte gère, avec `editable` sur chaque explication. */
  adminView?: boolean;
  /** Changer cette valeur recharge les données (structure ouverte avec son code…). */
  version?: number;
  /** Attendre (ex. : session admin en cours de vérification). */
  enabled?: boolean;
}

interface UsePayslipDataReturn {
  data: PayslipItem[];
  loading: boolean;
  error: string | null;
  /** La structure choisie est protégée et pas encore ouverte. */
  locked: boolean;
  refetch: () => Promise<void>;
}

/** Extrait le tableau d'explications de la réponse du serveur (ou des données de secours). */
function itemsOf(result: unknown): PayslipItem[] {
  if (Array.isArray(result)) return result;
  const r = result as { items?: unknown; data?: unknown } | null;
  if (Array.isArray(r?.items)) return r.items as PayslipItem[];
  if (Array.isArray(r?.data)) return r.data as PayslipItem[];
  throw new Error('Format de données non reconnu');
}

export function usePayslipData(options: UsePayslipDataOptions = {}): UsePayslipDataReturn {
  const { structureId = null, adminView = false, version = 0, enabled = true } = options;
  const [data, setData] = useState<PayslipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = adminView
        ? await getAdminDocuments()
        : await requestCache.fetch(
          `payslip-data:${structureId ?? ''}:${version}`,
          () => getDataWithFallback(fallbackPayslipItems, structureId),
        );
      const meta = result as { locked?: boolean; _fromServer?: boolean } | null;
      setData(itemsOf(result));
      setLocked(Boolean(meta?.locked));
      if (!adminView && !meta?._fromServer) setError('Connexion au serveur impossible');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inconnue');
      setData(fallbackPayslipItems);
      setLocked(false);
    } finally {
      setLoading(false);
    }
  }, [structureId, adminView, version]);

  useEffect(() => {
    if (enabled) fetchData();
  }, [enabled, fetchData]);

  return { data, loading, error, locked, refetch: fetchData };
}
