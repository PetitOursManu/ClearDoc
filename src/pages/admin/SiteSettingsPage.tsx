import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { ImageField } from '@/components/admin/ImageField';
import { useAuth } from '@/contexts/AuthContext';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { saveSiteSettings, SiteSettings } from '@/config/apiConfig';

const SECTION = 'bg-card rounded-2xl shadow-sm border border-border p-5 space-y-4';

type BoolKey = { [K in keyof SiteSettings]: SiteSettings[K] extends boolean ? K : never }[keyof SiteSettings];

const TOGGLES: { key: BoolKey; label: string; help: string }[] = [
  { key: 'showLanguageToggle', label: 'Bouton des langues', help: 'Le bouton pour passer le site en anglais.' },
  { key: 'showThemeToggle', label: 'Bouton du mode sombre', help: 'Le bouton soleil / lune de l’en-tête.' },
  { key: 'showPayslipPage', label: 'Fiche de paie interactive', help: 'La page et son lien dans le menu.' },
  { key: 'showInfoPage', label: 'Informations et documents', help: 'La page et son lien dans le menu.' },
  { key: 'showAgent', label: 'Agent Cleary', help: 'La bulle d’aide en bas à droite (s’il est configuré).' },
  { key: 'showVideoDisclaimer', label: 'Mention « chiffres donnés à titre d’exemple »', help: 'Au-dessus de la vidéo de chaque explication.' },
  { key: 'showGithubLink', label: 'Lien GitHub', help: 'Dans le pied de page.' },
];

/** Apparence et options du site (comptes admin). */
export function SiteSettingsPage() {
  const { isFullAdmin } = useAuth();
  const { settings, replace } = useSiteSettings();
  const [draft, setDraft] = useState<SiteSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setDraft(settings); }, [settings]);

  if (!isFullAdmin) return <Navigate to="/admin" replace />;

  const set = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setDraft(d => ({ ...d, [key]: value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { footerYearShown: _shown, ...values } = draft;
      void _shown;
      replace(await saveSiteSettings(values));
      setNotice('Options enregistrées. Elles s’appliquent tout de suite sur le site.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  const yearMode = draft.footerYear === 'auto' ? 'auto' : 'fixed';

  return (
    <form onSubmit={save} className="px-4 py-8 max-w-3xl mx-auto">
      <AdminPageHeader
        title="Apparence et options"
        description="Ce que les visiteurs voient sur le site : fonctionnalités affichées ou masquées, image d’accueil, pied de page."
        actions={
          <Button type="submit" disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Enregistrer
          </Button>
        }
      />
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />{error}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 flex items-start gap-2 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg text-sm text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />{notice}
        </div>
      )}

      <div className="space-y-6">
        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Fonctionnalités affichées</h2>
          <ul className="divide-y dark:divide-slate-800">
            {TOGGLES.map(t => (
              <li key={t.key} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <Label htmlFor={`opt-${t.key}`} className="text-sm font-medium">{t.label}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t.help}</p>
                </div>
                <Switch id={`opt-${t.key}`} checked={draft[t.key]} onCheckedChange={v => set(t.key, v)} />
              </li>
            ))}
          </ul>
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Image de la page d’accueil</h2>
          <ImageField
            id="opt-home-image"
            label="Image à droite du titre"
            help="Elle remplace l’exemple de bulletin de salaire. JPG, PNG, GIF ou WebP, 10 Mo au plus. Pensez à enregistrer."
            value={draft.homeImage || null}
            onChange={url => set('homeImage', url ?? '')}
            removeLabel="Remettre l’exemple de bulletin"
          />
          {draft.homeImage && (
            <div className="space-y-1.5">
              <Label htmlFor="opt-home-alt">Description de l’image (facultatif)</Label>
              <Input id="opt-home-alt" value={draft.homeImageAlt} onChange={e => set('homeImageAlt', e.target.value)} maxLength={200} placeholder="Ex. : deux collègues qui lisent une fiche de paie" />
              <p className="text-xs text-muted-foreground">Lue aux personnes malvoyantes. Laissez vide si l’image est seulement décorative.</p>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="opt-home-mascot" className="text-sm font-medium">Cleary sur l’image</Label>
              <p className="text-xs text-muted-foreground mt-0.5">La mascotte, en bas à droite de l’image.</p>
            </div>
            <Switch id="opt-home-mascot" checked={draft.showHomeMascot} onCheckedChange={v => set('showHomeMascot', v)} />
          </div>
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">En-tête et langue</h2>
          <div className="space-y-1.5">
            <Label htmlFor="opt-subtitle">Sous-titre sous « ClearDoc »</Label>
            <Input id="opt-subtitle" value={draft.siteSubtitle} onChange={e => set('siteSubtitle', e.target.value)} maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-lang">Langue par défaut</Label>
            <Select value={draft.defaultLanguage} onValueChange={v => set('defaultLanguage', v as 'fr' | 'en')}>
              <SelectTrigger id="opt-lang" className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="fr">Français</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </section>

        <section className={SECTION}>
          <h2 className="font-semibold text-lg">Pied de page</h2>
          <div className="space-y-1.5">
            <Label htmlFor="opt-year-mode">Année des droits (©)</Label>
            <div className="flex flex-wrap gap-2">
              <Select value={yearMode} onValueChange={v => set('footerYear', v === 'auto' ? 'auto' : String(new Date().getFullYear()))}>
                <SelectTrigger id="opt-year-mode" className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Année en cours (automatique)</SelectItem>
                  <SelectItem value="fixed">Année ou période choisie</SelectItem>
                </SelectContent>
              </Select>
              {yearMode === 'fixed' && (
                <Input value={draft.footerYear} onChange={e => set('footerYear', e.target.value)} placeholder="2024-2027" className="w-40" aria-label="Année ou période" />
              )}
            </div>
            <p className="text-xs text-muted-foreground">Exemples : « 2027 » ou « 2024-2027 ».</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-footer">Texte après l’année</Label>
            <Input id="opt-footer" value={draft.footerText} onChange={e => set('footerText', e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-github">Adresse du lien GitHub</Label>
            <Input id="opt-github" type="url" value={draft.githubUrl} onChange={e => set('githubUrl', e.target.value)} />
          </div>
          <p className="text-sm rounded-lg bg-muted/60 px-3 py-2">
            Aperçu : © {draft.footerYear === 'auto' ? new Date().getFullYear() : draft.footerYear} {draft.footerText}
          </p>
        </section>
      </div>
    </form>
  );
}
