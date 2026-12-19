import { useEffect, useSyncExternalStore } from 'react';

/**
 * La page ouverte devant le visiteur, déclarée par chaque page publique et lue par
 * Cleary. Seuls `kind` et `id` partent au serveur, qui relit lui-même le contenu.
 */
export interface OpenPage {
  kind: 'accueil' | 'explications' | 'explication' | 'fiche' | 'informations';
  id?: string;
  /** Nom montré au visiteur dans la fenêtre de Cleary. */
  title: string;
}

let current: OpenPage | null = null;
const listeners = new Set<() => void>();

const change = (page: OpenPage | null) => {
  current = page;
  listeners.forEach(l => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** La page ouverte à cet instant. */
export const getOpenPage = () => current;

export const useOpenPage = () => useSyncExternalStore(subscribe, getOpenPage);

/** À appeler par une page : « voici ce que le visiteur regarde ». */
export function useDeclarePage(kind: OpenPage['kind'], title: string, id?: string) {
  useEffect(() => {
    const page: OpenPage = { kind, title, id };
    change(page);
    return () => { if (current === page) change(null); };
  }, [kind, title, id]);
}
