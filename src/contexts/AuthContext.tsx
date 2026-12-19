import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

/** admin : tous les droits ; structure_admin : ses structures seulement (phase 2). */
export type AdminRole = 'admin' | 'structure_admin';

interface AuthState {
  isAdmin: boolean;
  username: string | null;
  role: AdminRole | null;
  /** Restriction du compte (réglée depuis les utilisateurs de Kosmy Board). */
  canGenerateVideos: boolean;
  /** Un compte créé par Kosmy Board n'a pas de mot de passe. */
  hasPassword: boolean;
  /** Structures gérées par un admin de structure (vide pour un compte admin : il gère tout). */
  structureIds: string[];
  loading: boolean;
}

interface AuthContextType extends AuthState {
  /** Compte `admin` : tous les droits. */
  isFullAdmin: boolean;
  /** Le compte peut-il modifier le contenu de cette structure (vide = commun) ? */
  canManage: (structureId: string | null | undefined) => boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

interface MeResponse {
  ok?: boolean;
  username?: string;
  role?: AdminRole;
  canGenerateVideos?: boolean;
  hasPassword?: boolean;
  structureIds?: string[];
}

const AuthContext = createContext<AuthContextType | null>(null);

const SIGNED_OUT: AuthState = {
  isAdmin: false, username: null, role: null, canGenerateVideos: false, hasPassword: false, structureIds: [], loading: false,
};

const signedIn = (me: MeResponse): AuthState => ({
  isAdmin: true,
  username: me.username ?? null,
  role: me.role ?? 'admin',
  canGenerateVideos: me.canGenerateVideos !== false,
  hasPassword: me.hasPassword !== false,
  structureIds: Array.isArray(me.structureIds) ? me.structureIds : [],
  loading: false,
});

const fetchMe = (): Promise<MeResponse | null> =>
  fetch('/api/auth/me', { credentials: 'include' })
    .then(res => (res.ok ? res.json() : null))
    .catch(() => null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [state, setState] = useState<AuthState>({ ...SIGNED_OUT, loading: true });

  // Vérification initiale de la session au démarrage
  useEffect(() => {
    fetchMe().then(me => setState(me?.ok ? signedIn(me) : SIGNED_OUT));
  }, []);

  // Vérification périodique de l'expiration de la session (toutes les minutes)
  useEffect(() => {
    if (!state.isAdmin) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'include' });
        if (!res.ok) {
          setState(SIGNED_OUT);
          navigate('/admin/login');
        }
      } catch {
        // Réseau indisponible — ne pas déconnecter
      }
    }, 60 * 1000);

    return () => clearInterval(interval);
  }, [state.isAdmin, navigate]);

  const login = async (username: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ username, password }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erreur de connexion');

    // Le rôle et les droits du compte viennent de /api/auth/me.
    const me = await fetchMe();
    setState(signedIn({ username: data.username, ...(me || {}) }));
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setState(SIGNED_OUT);
  };

  const isFullAdmin = state.isAdmin && state.role === 'admin';
  const canManage = (structureId: string | null | undefined) =>
    isFullAdmin || (state.isAdmin && Boolean(structureId) && state.structureIds.includes(structureId as string));

  return (
    <AuthContext.Provider value={{ ...state, isFullAdmin, canManage, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
