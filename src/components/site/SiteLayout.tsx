import { useState, ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Building2, Check, ChevronDown, LayoutDashboard, Lock, Menu, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LanguageToggle } from '@/components/LanguageToggle';
import { SiteFooter } from '@/components/SiteFooter';
import { UnlockDialog } from '@/components/StructurePicker';
import { ClearDocLogo } from '@/components/ClearDocLogo';
import { AgentWidget } from '@/components/AgentWidget';
import { StructureThumb } from '@/components/site/StructureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useStructure } from '@/contexts/StructureContext';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { Structure } from '@/config/apiConfig';

/** Couleur d'une structure, ou une couleur douce de la palette selon sa place. */
export const structureTint = (s: Structure, i = 0) => s.color || ['#FFD9BF', '#B9CDB4', '#BFD8EC', '#EADBC6'][i % 4];

/** Liste des structures à choisir (cartes), avec le code pour une structure réservée. */
export function StructureCards({ onChosen, compact = false }: { onChosen?: (s: Structure | null) => void; compact?: boolean }) {
  const { structures, selectedId, select } = useStructure();
  const [unlocking, setUnlocking] = useState<string | null>(null);

  const choose = (s: Structure) => {
    select(s.id);
    if (s.locked) setUnlocking(s.id);
    else onChosen?.(s);
  };

  if (structures.length === 0) {
    return <p className="text-muted-foreground">Aucune structure n'est encore configurée : tout le contenu est commun.</p>;
  }

  return (
    <>
      <ul className={`grid gap-3 sm:gap-4 ${compact ? 'grid-cols-1 xs:grid-cols-2' : 'grid-cols-1 xs:grid-cols-2 lg:grid-cols-4'}`}>
        {structures.map((s, i) => {
          const selected = s.id === selectedId;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => choose(s)}
                aria-pressed={selected}
                className={`w-full h-full overflow-hidden text-left rounded-3xl border-[3px] p-4 sm:p-5 flex flex-col gap-2 transition text-ink focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40 ${
                  compact ? 'min-h-[96px]' : 'min-h-[150px] sm:min-h-[176px]'
                } ${selected ? 'border-forest ring-4 ring-forest/20' : 'border-transparent hover:border-sand'}`}
                style={{ backgroundColor: structureTint(s, i) }}
              >
                {s.imageUrl && (
                  <img src={s.imageUrl} alt="" loading="lazy"
                    className={`block max-w-none w-[calc(100%+2rem)] sm:w-[calc(100%+2.5rem)] -mx-4 -mt-4 sm:-mx-5 sm:-mt-5 object-cover ${compact ? 'h-24' : 'h-32 sm:h-36'}`} />
                )}
                {(s.logoUrl || !s.imageUrl || selected) && (
                  <span className={`flex items-start justify-between gap-2 ${s.imageUrl ? '-mt-8' : ''}`}>
                    {s.logoUrl
                      ? <img src={s.logoUrl} alt="" className="h-12 w-12 rounded-2xl bg-white object-contain p-1" />
                      : s.imageUrl
                        ? <span />
                        : <span className="h-12 w-12 rounded-2xl bg-white/80 grid place-items-center"><Building2 className="h-6 w-6" /></span>}
                    {selected && <span className="h-8 w-8 rounded-2xl bg-forest text-white grid place-items-center" aria-hidden="true"><Check className="h-5 w-5" /></span>}
                  </span>
                )}
                <span className="mt-auto font-display text-lg sm:text-xl font-semibold leading-tight">{s.name}</span>
                {s.description && !compact && <span className="text-sm opacity-80 line-clamp-2">{s.description}</span>}
                {s.visibility === 'code' && (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    {s.locked ? 'Réservée aux salariés — code demandé' : 'Ouverte avec votre code'}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <UnlockDialog
        structureId={unlocking}
        onClose={() => {
          const id = unlocking;
          setUnlocking(null);
          const s = structures.find(x => x.id === id);
          if (s) onChosen?.(s);
        }}
      />
    </>
  );
}

/** Bouton « Ma structure » de l'en-tête et sa fenêtre de choix. */
function StructureSwitcher({ className = '' }: { className?: string }) {
  const { structures, selected, select } = useStructure();
  const [open, setOpen] = useState(false);
  if (structures.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex items-center gap-2 min-h-11 px-3 sm:px-4 rounded-2xl border-2 border-sand bg-card text-sm font-semibold hover:border-coral transition focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40 ${className}`}
      >
        <StructureThumb structure={selected} tint={selected ? structureTint(selected) : 'transparent'} />
        <span className="truncate max-w-[6.5rem] xs:max-w-[9rem] sm:max-w-[14rem]">
          <span className="hidden md:inline text-muted-foreground font-normal">Ma structure : </span>
          {selected?.name ?? 'Choisir ma structure'}
        </span>
        {selected?.locked && <Lock className="h-4 w-4 shrink-0" aria-label="code demandé" />}
        <ChevronDown className="h-4 w-4 shrink-0" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Quelle est votre structure ?</DialogTitle>
            <DialogDescription>Vous verrez les explications, les fiches de paie et les informations qui vous concernent.</DialogDescription>
          </DialogHeader>
          <StructureCards compact onChosen={() => setOpen(false)} />
          {selected && (
            <button type="button" onClick={() => { select(null); setOpen(false); }} className="text-sm text-muted-foreground underline underline-offset-4 self-start">
              Ne pas choisir de structure (contenu commun seulement)
            </button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Cadre des pages publiques : en-tête, menu, pied de page. */
export function SiteLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { settings } = useSiteSettings();
  const { t } = useLanguage();
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const links = [
    { to: '/', label: t('nav.home'), end: true, show: true },
    { to: '/explications', label: t('nav.explanations'), show: true },
    { to: '/fiche-de-paie', label: t('nav.payslip'), show: settings.showPayslipPage },
    { to: '/informations', label: t('nav.documents'), show: settings.showInfoPage },
  ].filter(l => l.show);

  const linkClass = ({ isActive }: { isActive: boolean }) => `px-3 2xl:px-4 py-2.5 rounded-2xl text-[15px] font-semibold whitespace-nowrap transition-colors min-h-11 inline-flex items-center ${
    isActive ? 'bg-peach text-ink' : 'hover:bg-muted'
  }`;

  return (
    <div className="min-h-screen w-full bg-background text-foreground flex flex-col">
      {/* Sans changer l'adresse : son ancre désigne l'explication ouverte. */}
      <a href="#contenu" onClick={e => { e.preventDefault(); document.getElementById('contenu')?.focus(); }} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-card focus:px-4 focus:py-2 focus:rounded-xl">
        Aller au contenu
      </a>
      <header className="sticky top-0 z-30 bg-background/95 backdrop-blur border-b-2 border-sand/70 dark:border-border">
        <div className="max-w-7xl mx-auto px-2 xs:px-3 sm:px-6 py-2.5 sm:py-3 flex items-center gap-1.5 xs:gap-2 sm:gap-4">
          <button
            type="button"
            className="xl:hidden h-11 w-11 shrink-0 grid place-items-center rounded-2xl hover:bg-muted"
            onClick={() => setMenuOpen(true)}
            aria-label="Ouvrir le menu"
          >
            <Menu className="h-6 w-6" />
          </button>
          <NavLink to="/" aria-label="ClearDoc, accueil" className="flex items-center gap-2 sm:gap-3 min-w-0 rounded-2xl focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40">
            <ClearDocLogo className="h-10 w-10 sm:h-12 sm:w-12" />
            <span className="min-w-0 hidden xs:block">
              <span className="block font-display text-xl sm:text-2xl font-semibold leading-none">ClearDoc</span>
              <span className="hidden sm:block text-sm text-muted-foreground truncate">{settings.siteSubtitle || t('header.subtitle')}</span>
            </span>
          </NavLink>
          <nav aria-label="Menu principal" className="hidden xl:flex items-center gap-1 ml-2">
            {links.map(l => <NavLink key={l.to} to={l.to} end={l.end} className={linkClass}>{l.label}</NavLink>)}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 min-w-0">
            <StructureSwitcher />
            {settings.showThemeToggle && <div className="hidden xs:block"><ThemeToggle /></div>}
            {settings.showLanguageToggle && <div className="hidden md:block"><LanguageToggle /></div>}
            {isAdmin ? (
              <Button size="sm" className="hidden lg:inline-flex gap-1.5 min-h-11 rounded-2xl" onClick={() => navigate('/admin')}>
                <LayoutDashboard className="h-4 w-4" />Administration
              </Button>
            ) : (
              <NavLink to="/admin/login" className="hidden lg:grid h-11 w-11 place-items-center rounded-2xl text-muted-foreground hover:bg-muted" title="Accès administrateur" aria-label="Accès administrateur">
                <Shield className="h-4 w-4" />
              </NavLink>
            )}
          </div>
        </div>
      </header>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-xs flex flex-col gap-6 bg-background">
          <SheetTitle className="font-display text-2xl flex items-center gap-3"><ClearDocLogo className="h-10 w-10" />ClearDoc</SheetTitle>
          <nav aria-label="Menu principal" className="flex flex-col gap-1">
            {links.map(l => (
              <NavLink key={l.to} to={l.to} end={l.end} className={linkClass} onClick={() => setMenuOpen(false)}>{l.label}</NavLink>
            ))}
          </nav>
          <div className="mt-auto flex flex-wrap items-center gap-2">
            {settings.showThemeToggle && <ThemeToggle />}
            {settings.showLanguageToggle && <LanguageToggle />}
            {isAdmin ? (
              <Button className="gap-1.5 min-h-11 rounded-2xl" onClick={() => { setMenuOpen(false); navigate('/admin'); }}>
                <LayoutDashboard className="h-4 w-4" />Administration
              </Button>
            ) : (
              <NavLink to="/admin/login" className="inline-flex items-center gap-2 min-h-11 px-3 rounded-2xl text-sm text-muted-foreground hover:bg-muted" onClick={() => setMenuOpen(false)}>
                <Shield className="h-4 w-4" />Accès administrateur
              </NavLink>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <main id="contenu" tabIndex={-1} className={`outline-none flex-1 w-full mx-auto ${wide ? 'max-w-7xl' : 'max-w-6xl'}`}>
        {children}
      </main>
      <SiteFooter />
      <AgentWidget />
    </div>
  );
}
