import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';

type Language = 'fr' | 'en';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const translations = {
  fr: {
    'header.title': 'ClearDoc',
    'header.subtitle': 'Comprendre ma fiche de paie',
    'search.title': 'Rechercher une ligne de paie',
    'search.description': 'Trouvez rapidement des explications sur les différentes lignes de votre fiche de paie',
    'search.placeholder': 'Rechercher par mot-clé...',
    'category.all': 'Tous',
    'category.salaire': 'Salaire',
    'category.cotisations': 'Cotisations',
    'category.net': 'Net',
    'category.employeur': 'Employeur',
    'category.primes': 'Primes',
    'category.conges': 'Congés',
    'category.autres': 'Autres',
    'results.count': 'résultat',
    'results.count_plural': 'résultats',
    'results.none.title': 'Aucun résultat trouvé',
    'results.none.description': 'Essayez de modifier vos critères de recherche',
    'card.edit': 'Modifier',
    'card.seeMore': 'Voir plus',
    'card.seeLess': 'Voir moins',
    'edit.title': 'Modifier la description',
    'edit.description': 'Modifiez les informations de cette ligne de paie',
    'edit.field.title': 'Titre',
    'edit.field.description': 'Description (éditeur de texte riche)',
    'edit.field.category': 'Catégorie',
    'edit.field.categoryPlaceholder': 'Sélectionnez une catégorie',
    'edit.field.imageUrl': 'URL de l\'image',
    'edit.field.imageUrlPlaceholder': 'https://example.com/image.jpg',
    'edit.field.imagePreview': 'Aperçu de l\'image',
    'edit.button.cancel': 'Annuler',
    'edit.button.save': 'Enregistrer',
    'add.title': 'Ajouter une nouvelle ligne de paie',
    'add.description': 'Remplissez les informations pour créer une nouvelle entrée. La description supporte le texte riche (gras, italique, couleurs, listes, titres…)',
    'add.button': 'Ajouter',
    'add.button.add': 'Générer le code',
    'add.generatedCode': 'Code généré',
    'add.copyCode': 'Copier le code',
    'add.copied': 'Copié !',
    'add.codeInstruction': 'Copiez ce code dans votre tableau payslipData pour l\'ajouter de manière permanente.',
    'add.close': 'Fermer',
    'nav.payslip': 'Fiche de paie interactive',
    'nav.documents': 'Informations et documents',
    'nav.home': 'Accueil',
    'nav.explanations': 'Explications',
    'footer.copyright': '© 2025 ClearDoc. Tous droits réservés.',
    'login.title': 'Connexion administrateur',
    'login.subtitle': 'Accès réservé aux administrateurs ClearDoc',
    'login.username': 'Identifiant',
    'login.password': 'Mot de passe',
    'login.submit': 'Se connecter',
    'login.loading': 'Connexion en cours...',
    'login.or': 'ou',
    'kosmy.signIn': 'Se connecter avec Kosmy Board',
    'kosmy.error.expired': 'La connexion par Kosmy Board a expiré. Réessayez.',
    'kosmy.error.denied': 'Kosmy Board a refusé l\'accès : cette instance n\'est pas dans votre Board.',
    'kosmy.error.failed': 'La connexion par Kosmy Board a échoué. Réessayez.',
    'kosmy.error.not_configured': 'La connexion par Kosmy Board n\'est pas configurée.',
    'kosmy.error.issuer': 'La réponse ne vient pas du Kosmy Board configuré.',
    'kosmy.error.unreachable': 'Kosmy Board est injoignable pour le moment.',
    'kosmy.error.exchange': 'Kosmy Board a refusé l\'échange : vérifiez l\'identifiant et le secret client.',
    'kosmy.error.token': 'La réponse de Kosmy Board n\'est pas valide.',
    'kosmy.error.unknown_account': 'Ce compte Kosmy Board n\'est relié à aucun compte ClearDoc. Connectez-vous avec votre mot de passe, puis reliez-le dans Admin > Kosmy Board.',
    'kosmy.error.session': 'Votre session a changé pendant la liaison. Reconnectez-vous puis réessayez.',
    'kosmy.error.already_linked': 'Ce compte Kosmy Board est déjà relié à un autre compte ClearDoc.',
    'kosmy.error.disabled': 'Ce compte ClearDoc est désactivé : votre accès a été retiré dans Kosmy Board.',
    'kosmy.error.access': 'ClearDoc n\'a pas pu appliquer l\'accès donné par Kosmy Board. Demandez à un administrateur du Board de resynchroniser vos accès.',
    'kosmy.link.noPassword': 'Ce compte a été créé par Kosmy Board et n\'a pas de mot de passe : il se connecte uniquement par le Board, il ne peut donc pas être délié.',
    'kosmy.settings.title': 'Connexion avec Kosmy Board',
    'kosmy.settings.intro': 'Kosmy Board peut ouvrir l\'administration de ClearDoc sans mot de passe (OpenID Connect). Dans le Board, ajoutez cette instance, ouvrez Modifier > Connexion unique et activez-la, puis collez ici les trois réglages affichés.',
    'kosmy.settings.back': 'Retour',
    'kosmy.settings.board': 'Adresses à copier dans le Board',
    'kosmy.settings.redirectUri': 'Adresse de retour (redirect URI)',
    'kosmy.settings.initiateUri': 'Adresse de lancement (initiate login URI)',
    'kosmy.settings.copy': 'Copier',
    'kosmy.settings.copied': 'Copié',
    'kosmy.settings.app': 'Réglages donnés par le Board',
    'kosmy.settings.issuer': 'Émetteur (issuer)',
    'kosmy.settings.clientId': 'Identifiant client',
    'kosmy.settings.clientSecret': 'Secret client',
    'kosmy.settings.secretSaved': 'Enregistré — laisser vide pour le garder',
    'kosmy.settings.secretHint': 'Le secret n\'est jamais réaffiché. Saisissez-en un nouveau pour le remplacer.',
    'kosmy.settings.fromEnv': 'Défini par une variable d\'environnement',
    'kosmy.settings.save': 'Enregistrer',
    'kosmy.settings.saved': 'Réglages enregistrés.',
    'kosmy.settings.disable': 'Désactiver',
    'kosmy.settings.disableConfirm': 'Désactiver la connexion par Kosmy Board ? Les trois réglages seront effacés.',
    'kosmy.settings.invalidIssuer': 'L\'émetteur doit être une adresse http(s), par exemple https://board.mondomaine.fr/oidc.',
    'kosmy.settings.error': 'Impossible d\'enregistrer les réglages.',
    'kosmy.settings.status.on': 'Activée',
    'kosmy.settings.status.off': 'Désactivée',
    'kosmy.link.title': 'Votre compte',
    'kosmy.link.intro': 'Seul un compte Kosmy Board relié ici ouvre l\'administration. La liaison passe par l\'identifiant du compte Board, jamais par l\'e-mail.',
    'kosmy.link.linked': 'Votre compte admin est relié à un compte Kosmy Board.',
    'kosmy.link.linkedOtherIssuer': 'Votre compte est relié à un autre Kosmy Board que celui configuré : reliez-le à nouveau.',
    'kosmy.link.notLinked': 'Votre compte admin n\'est relié à aucun compte Kosmy Board.',
    'kosmy.link.link': 'Relier mon compte Kosmy Board',
    'kosmy.link.relink': 'Relier à nouveau',
    'kosmy.link.unlink': 'Délier',
    'kosmy.link.unlinkConfirm': 'Délier votre compte Kosmy Board ? Vous devrez vous connecter avec votre mot de passe.',
    'kosmy.link.done': 'Compte Kosmy Board relié. « Ouvrir » depuis le Board vous connecte désormais directement.',
    'kosmy.link.needSettings': 'Enregistrez d\'abord les réglages ci-dessus.',
    'kosmy.nav': 'Connexion avec Kosmy Board',
  },
  en: {
    'header.title': 'ClearDoc',
    'header.subtitle': 'Understanding my payslip',
    'search.title': 'Search a payslip line',
    'search.description': 'Quickly find explanations for the different lines on your payslip',
    'search.placeholder': 'Search by keyword...',
    'category.all': 'All',
    'category.salaire': 'Salary',
    'category.cotisations': 'Contributions',
    'category.net': 'Net',
    'category.employeur': 'Employer',
    'category.primes': 'Bonuses',
    'category.conges': 'Leave',
    'category.autres': 'Other',
    'results.count': 'result',
    'results.count_plural': 'results',
    'results.none.title': 'No results found',
    'results.none.description': 'Try adjusting your search criteria',
    'card.edit': 'Edit',
    'card.seeMore': 'See more',
    'card.seeLess': 'See less',
    'edit.title': 'Edit entry',
    'edit.description': 'Update the information for this payslip line',
    'edit.field.title': 'Title',
    'edit.field.description': 'Description (rich text editor)',
    'edit.field.category': 'Category',
    'edit.field.categoryPlaceholder': 'Select a category',
    'edit.field.imageUrl': 'Image URL',
    'edit.field.imageUrlPlaceholder': 'https://example.com/image.jpg',
    'edit.field.imagePreview': 'Image preview',
    'edit.button.cancel': 'Cancel',
    'edit.button.save': 'Save',
    'add.title': 'Add a new entry',
    'add.description': 'Fill in the details to create a new entry. The description supports rich text (bold, italic, colors, lists, headings…)',
    'add.button': 'Add',
    'add.button.add': 'Add',
    'add.generatedCode': 'Generated code',
    'add.copyCode': 'Copy code',
    'add.copied': 'Copied!',
    'add.codeInstruction': 'Copy this code into your payslipData array to add it permanently.',
    'add.close': 'Close',
    'nav.payslip': 'Interactive payslip',
    'nav.documents': 'Information & documents',
    'nav.home': 'Home',
    'nav.explanations': 'Explanations',
    'footer.copyright': '© 2025 ClearDoc. All rights reserved.',
    'login.title': 'Administrator sign-in',
    'login.subtitle': 'Restricted to ClearDoc administrators',
    'login.username': 'Username',
    'login.password': 'Password',
    'login.submit': 'Sign in',
    'login.loading': 'Signing in...',
    'login.or': 'or',
    'kosmy.signIn': 'Sign in with Kosmy Board',
    'kosmy.error.expired': 'The Kosmy Board sign-in expired. Please try again.',
    'kosmy.error.denied': 'Kosmy Board denied access: this instance is not in your Board.',
    'kosmy.error.failed': 'The Kosmy Board sign-in failed. Please try again.',
    'kosmy.error.not_configured': 'Sign-in with Kosmy Board is not configured.',
    'kosmy.error.issuer': 'The response does not come from the configured Kosmy Board.',
    'kosmy.error.unreachable': 'Kosmy Board cannot be reached right now.',
    'kosmy.error.exchange': 'Kosmy Board refused the exchange: check the client ID and secret.',
    'kosmy.error.token': 'The Kosmy Board response is not valid.',
    'kosmy.error.unknown_account': 'This Kosmy Board account is not linked to any ClearDoc account. Sign in with your password, then link it in Admin > Kosmy Board.',
    'kosmy.error.session': 'Your session changed during linking. Sign in again and retry.',
    'kosmy.error.already_linked': 'This Kosmy Board account is already linked to another ClearDoc account.',
    'kosmy.error.disabled': 'This ClearDoc account is disabled: your access was removed in Kosmy Board.',
    'kosmy.error.access': 'ClearDoc could not apply the access given by Kosmy Board. Ask a Board administrator to resync your access.',
    'kosmy.link.noPassword': 'This account was created by Kosmy Board and has no password: it signs in through the Board only, so it cannot be unlinked.',
    'kosmy.settings.title': 'Sign in with Kosmy Board',
    'kosmy.settings.intro': 'Kosmy Board can open the ClearDoc administration without a password (OpenID Connect). In the Board, add this instance, open Edit > Single sign-on and enable it, then paste the three values it shows here.',
    'kosmy.settings.back': 'Back',
    'kosmy.settings.board': 'Addresses to copy into the Board',
    'kosmy.settings.redirectUri': 'Redirect URI',
    'kosmy.settings.initiateUri': 'Initiate login URI',
    'kosmy.settings.copy': 'Copy',
    'kosmy.settings.copied': 'Copied',
    'kosmy.settings.app': 'Values given by the Board',
    'kosmy.settings.issuer': 'Issuer',
    'kosmy.settings.clientId': 'Client ID',
    'kosmy.settings.clientSecret': 'Client secret',
    'kosmy.settings.secretSaved': 'Saved — leave empty to keep it',
    'kosmy.settings.secretHint': 'The secret is never shown again. Type a new one to replace it.',
    'kosmy.settings.fromEnv': 'Set by an environment variable',
    'kosmy.settings.save': 'Save',
    'kosmy.settings.saved': 'Settings saved.',
    'kosmy.settings.disable': 'Disable',
    'kosmy.settings.disableConfirm': 'Disable sign-in with Kosmy Board? The three values will be erased.',
    'kosmy.settings.invalidIssuer': 'The issuer must be an http(s) address, for example https://board.example.com/oidc.',
    'kosmy.settings.error': 'Could not save the settings.',
    'kosmy.settings.status.on': 'Enabled',
    'kosmy.settings.status.off': 'Disabled',
    'kosmy.link.title': 'Your account',
    'kosmy.link.intro': 'Only a Kosmy Board account linked here opens the administration. Linking uses the Board account identifier, never the email address.',
    'kosmy.link.linked': 'Your admin account is linked to a Kosmy Board account.',
    'kosmy.link.linkedOtherIssuer': 'Your account is linked to a different Kosmy Board than the configured one: link it again.',
    'kosmy.link.notLinked': 'Your admin account is not linked to any Kosmy Board account.',
    'kosmy.link.link': 'Link my Kosmy Board account',
    'kosmy.link.relink': 'Link again',
    'kosmy.link.unlink': 'Unlink',
    'kosmy.link.unlinkConfirm': 'Unlink your Kosmy Board account? You will have to sign in with your password.',
    'kosmy.link.done': 'Kosmy Board account linked. "Open" in the Board now signs you in directly.',
    'kosmy.link.needSettings': 'Save the settings above first.',
    'kosmy.nav': 'Sign in with Kosmy Board',
  },
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

const LANG_KEY = 'cleardoc.lang';

function storedLanguage(): Language | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'fr' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { settings, loaded } = useSiteSettings();
  const [chosen, setChosen] = useState<Language | null>(storedLanguage);

  // Langue choisie par le visiteur ; sinon (ou si le bouton des langues est masqué)
  // la langue par défaut réglée dans l'admin.
  const language: Language = settings.showLanguageToggle && chosen ? chosen : (loaded ? settings.defaultLanguage : chosen ?? 'fr');

  const setLanguage = (lang: Language) => {
    setChosen(lang);
    try { localStorage.setItem(LANG_KEY, lang); } catch { /* stockage indisponible */ }
  };

  useEffect(() => { document.documentElement.lang = language; }, [language]);

  const t = (key: string): string => {
    return translations[language][key as keyof typeof translations.fr] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
