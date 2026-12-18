import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BookOpen, Building2, FileText, Loader2, Map, Users, Video } from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { useAuth } from '@/contexts/AuthContext';
import { getAdminOverview, AdminOverview } from '@/config/apiConfig';

const CARD = 'bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800';

function Stat({ to, icon: Icon, label, value, hint }: {
  to: string; icon: React.ComponentType<{ className?: string }>; label: string; value: number | string; hint?: string;
}) {
  return (
    <Link to={to} className={`${CARD} p-5 flex items-start gap-4 hover:shadow-md hover:-translate-y-0.5 transition-all`}>
      <span className="rounded-xl bg-primary/10 text-primary p-3"><Icon className="h-5 w-5" /></span>
      <span className="min-w-0">
        <span className="block text-2xl font-bold">{value}</span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground mt-0.5">{hint}</span>}
      </span>
    </Link>
  );
}

export function AdminDashboard() {
  const { username, isFullAdmin } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminOverview().then(setData).catch(err => setError(err instanceof Error ? err.message : 'Erreur'));
  }, []);

  return (
    <div className="px-4 py-8 max-w-6xl mx-auto">
      <AdminPageHeader
        title={`Bonjour ${username ?? ''}`}
        description={isFullAdmin
          ? 'Tout ClearDoc se gère d’ici : explications, fiches de paie, structures, comptes et options du site.'
          : 'Vous gérez le contenu de vos structures : leurs explications, fiches de paie, documents et code d’accès.'}
      />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}
      {!data ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-6">
          {data.warnings.length > 0 && (
            <ul className="space-y-2">
              {data.warnings.map(w => (
                <li key={w.code} className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  {w.text}
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 gap-4">
            <Stat to="/admin/explications" icon={BookOpen} label="Explications"
              value={isFullAdmin ? data.sharedDocuments + data.ownDocuments : data.ownDocuments}
              hint={isFullAdmin ? `${data.sharedDocuments} communes, ${data.ownDocuments} propres à une structure` : `+ ${data.sharedDocuments} communes (lecture seule)`} />
            <Stat to="/admin/payslip-map" icon={Map} label="Fiches de paie"
              value={isFullAdmin ? data.defaultPayslips + data.ownPayslips : data.ownPayslips}
              hint={isFullAdmin ? `${data.defaultPayslips} par défaut, ${data.ownPayslips} par structure` : 'Sans fiche propre : fiches par défaut'} />
            <Stat to="/admin/pdf-manager" icon={Building2} label={isFullAdmin ? 'Structures' : 'Mes structures'} value={data.structures} />
            <Stat to="/admin/pdf-manager" icon={FileText} label="Documents PDF" value={data.pdfs} />
            {isFullAdmin && <Stat to="/admin/video-generator" icon={Video} label="Vidéos publiées" value={data.videos} />}
            {isFullAdmin && data.accounts !== null && <Stat to="/admin/comptes" icon={Users} label="Comptes actifs" value={data.accounts} />}
          </div>
        </div>
      )}
    </div>
  );
}
