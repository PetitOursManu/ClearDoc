import { useEffect, useRef } from 'react';

const LONGEST = 24 * 60 * 60 * 1000;

/** Appelle `refresh` à l'instant donné (contenu programmé), si la page est encore ouverte. */
export function useRefreshAt(instant: string | null | undefined, refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!instant) return;
    const wait = Date.parse(instant) - Date.now();
    if (Number.isNaN(wait)) return;
    // Une seconde de marge : l'heure de l'appareil et celle du serveur diffèrent un peu.
    const timer = setTimeout(() => latest.current(), Math.min(Math.max(wait, 0) + 1000, LONGEST));
    return () => clearTimeout(timer);
  }, [instant]);
}
