import { Github } from 'lucide-react';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';

/** Pied de page : année et texte réglés dans l'admin, lien GitHub (s'il est affiché). */
export function SiteFooter() {
  const { settings } = useSiteSettings();
  return (
    <footer className="bg-white/80 dark:bg-slate-900/80 border-t dark:border-slate-800 mt-16">
      <div className="px-4 py-6 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-3 text-muted-foreground">
        <p className="text-sm text-center">© {settings.footerYearShown} {settings.footerText}</p>
        {settings.showGithubLink && settings.githubUrl && (
          <a
            href={settings.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm hover:text-primary transition-colors min-h-10 px-2"
          >
            <Github className="h-5 w-5" />
            <span>Code source sur GitHub</span>
          </a>
        )}
      </div>
    </footer>
  );
}
