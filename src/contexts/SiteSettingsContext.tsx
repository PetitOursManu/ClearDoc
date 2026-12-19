import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { getSiteSettings, SiteSettings } from '@/config/apiConfig';

/** Valeurs tant que le serveur n'a pas répondu (ou s'il est injoignable). */
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  showLanguageToggle: true,
  showThemeToggle: true,
  showGithubLink: true,
  githubUrl: 'https://github.com/PetitOursManu/ClearDoc',
  showPayslipPage: true,
  showInfoPage: true,
  showAgent: true,
  showVideoDisclaimer: true,
  footerYear: 'auto',
  footerText: 'ClearDoc. Tous droits réservés.',
  siteSubtitle: 'Comprendre ma fiche de paie',
  defaultLanguage: 'fr',
  homeImage: '',
  homeImageAlt: '',
  showHomeMascot: true,
  footerYearShown: String(new Date().getFullYear()),
};

interface SiteSettingsContextValue {
  settings: SiteSettings;
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Après un enregistrement depuis l'admin. */
  replace: (s: SiteSettings) => void;
}

const SiteSettingsContext = createContext<SiteSettingsContextValue | null>(null);

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setSettings({ ...DEFAULT_SITE_SETTINGS, ...(await getSiteSettings()) });
    } catch {
      // Serveur injoignable : valeurs par défaut.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  return (
    <SiteSettingsContext.Provider value={{ settings, loaded, refresh, replace: setSettings }}>
      {children}
    </SiteSettingsContext.Provider>
  );
}

export function useSiteSettings() {
  const ctx = useContext(SiteSettingsContext);
  if (!ctx) throw new Error('useSiteSettings must be used within SiteSettingsProvider');
  return ctx;
}
