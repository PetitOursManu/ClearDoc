import { useState } from 'react';
import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BookOpen, Map, Building2, Users, Palette, Video, KeyRound, History, LogOut, Menu, ExternalLink,
  Loader2, Shield, Newspaper, DatabaseBackup, Bot,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ThemeToggle } from '@/components/ThemeToggle';
import { KosmyBoardMark } from '@/components/KosmyBoardMark';
import { useAuth } from '@/contexts/AuthContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Comptes `admin` seulement. */
  full?: boolean;
  end?: boolean;
}

/** Menu du panneau, dans l'ordre d'usage. */
export const ADMIN_NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'Contenu',
    items: [
      { to: '/admin', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
      { to: '/admin/explications', label: 'Explications', icon: BookOpen },
      { to: '/admin/payslip-map', label: 'Fiches de paie', icon: Map },
      { to: '/admin/pdf-manager', label: 'Structures et documents', icon: Building2 },
      { to: '/admin/informations', label: 'Informations', icon: Newspaper },
    ],
  },
  {
    title: 'Site',
    items: [
      { to: '/admin/site', label: 'Apparence et options', icon: Palette, full: true },
      { to: '/admin/agent', label: 'Agent Cleary', icon: Bot, full: true },
      { to: '/admin/video-generator', label: 'Vidéos', icon: Video, full: true },
    ],
  },
  {
    title: 'Accès',
    items: [
      { to: '/admin/comptes', label: 'Comptes', icon: Users, full: true },
      { to: '/admin/kosmy-board', label: 'Kosmy Board', icon: KosmyBoardMark },
      { to: '/admin/journal', label: 'Journal de connexion', icon: History, full: true },
      { to: '/admin/sauvegarde', label: 'Export et import', icon: DatabaseBackup, full: true },
      { to: '/admin/compte', label: 'Mon compte', icon: KeyRound },
    ],
  },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { isFullAdmin } = useAuth();
  return (
    <nav className="space-y-6" aria-label="Administration">
      {ADMIN_NAV.map(group => {
        const items = group.items.filter(i => !i.full || isFullAdmin);
        if (!items.length) return null;
        return (
          <div key={group.title}>
            <p className="px-3 mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</p>
            <ul className="space-y-1">
              {items.map(item => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors min-h-11 ${
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-foreground/80 hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** Cadre du panneau d'administration : menu latéral (tiroir sur mobile) et contenu. */
export function AdminLayout() {
  const { isAdmin, loading, username, role, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!isAdmin) return <Navigate to="/admin/login" replace />;

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const identity = (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 text-sm">
      <Shield className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="font-medium truncate">{username}</p>
        <p className="text-xs text-muted-foreground">{role === 'structure_admin' ? 'Admin de structure' : 'Administrateur'}</p>
      </div>
    </div>
  );

  const sidebarFooter = (
    <div className="space-y-2 pt-4 border-t">
      {identity}
      <a href="/" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground/80 hover:bg-muted min-h-11">
        <ExternalLink className="h-4 w-4" />
        Voir le site
      </a>
      <button onClick={handleLogout} className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground/80 hover:bg-muted min-h-11">
        <LogOut className="h-4 w-4" />
        Déconnexion
      </button>
    </div>
  );

  const brand = (
    <a href="/admin" className="flex items-center gap-2" onClick={e => { e.preventDefault(); navigate('/admin'); setMenuOpen(false); }}>
      <span className="bg-white rounded-lg p-1.5 shadow-sm">
        <img src="https://i.postimg.cc/YCNJPVd6/Clear-Doc.png" alt="" className="h-6 w-6 object-contain" />
      </span>
      <span className="font-bold">ClearDoc <span className="font-normal text-muted-foreground">Admin</span></span>
    </a>
  );

  return (
    <div className="min-h-screen w-full bg-background lg:flex">
      {/* Menu latéral (grand écran) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-card/90 border-r p-4 gap-6 overflow-y-auto">
        <div className="flex items-center justify-between">{brand}<ThemeToggle /></div>
        <div className="flex-1"><NavList /></div>
        {sidebarFooter}
      </aside>

      {/* Barre du haut (mobile, tablette) */}
      <header className="lg:hidden sticky top-0 z-20 bg-card/90 backdrop-blur border-b">
        <div className="px-3 py-2 flex items-center justify-between gap-2">
          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu">
            <Menu className="h-5 w-5" />
          </Button>
          {brand}
          <ThemeToggle />
        </div>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-xs flex flex-col gap-6 overflow-y-auto">
          <SheetTitle className="sr-only">Menu de l'administration</SheetTitle>
          {brand}
          <div className="flex-1"><NavList onNavigate={() => setMenuOpen(false)} /></div>
          {sidebarFooter}
        </SheetContent>
      </Sheet>

      <main className="flex-1 min-w-0">
        <Outlet />
      </main>
    </div>
  );
}

/** En-tête d'une page du panneau. */
export function AdminPageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-3xl font-bold text-foreground">{title}</h1>
        {description && <p className="text-muted-foreground mt-1 max-w-3xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
