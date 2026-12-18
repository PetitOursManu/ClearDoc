# Feuille de route ClearDoc — refonte 2027

Une phase = une branche = une pull request. Chaque phase s'appuie sur la précédente.

Choix validés (18/12/2026) :

- **Infos internes des structures** : publiques par défaut ; l'admin d'une structure peut la protéger par un code d'accès.
- **Explications des lignes de paie** : base commune gérée par l'admin principal, plus des lignes propres à une structure, visibles seulement chez elle.
- **Style visuel** : chaleureux et rassurant (couleurs douces, grandes cartes arrondies, Cleary présent), toujours simple pour tout le monde.
- **Organisation** : phase par phase, une PR chacune.

## Phase 1 — Sécurité et fondations · PR #13

- Connexion : adresse IP réelle derrière le proxy (Coolify), limite par IP **et** par identifiant, temps de réponse identique que le compte existe ou non.
- Sessions révocables (table `admin_sessions`) : la déconnexion coupe vraiment la session ; un changement de mot de passe coupe toutes les sessions.
- Changement de mot de passe depuis l'interface (API).
- Rôles (colonne `role` des comptes) : `admin` (tous les droits) et `structure_admin` (sous-admin, phase 2). En attendant, toute écriture est réservée aux comptes `admin`, comme l'admin et les utilisateurs dans Kosmy Board.
- Compatible avec les comptes gérés par Kosmy Board (PR #11) : un compte désactivé perd aussitôt ses sessions ; un compte sans mot de passe ne se connecte que par le Board.
- En-têtes de sécurité (CSP, anti-iframe, nosniff, HSTS), CORS limité au site lui-même, messages d'erreur 500 génériques.
- HTML des descriptions nettoyé côté serveur (indispensable avant d'ouvrir des sous-comptes).
- Suppression de l'ancienne configuration CouchDB (`vercel.json`, `.env.example`).

## Phase 2 — Structures, sous-admins et fiches de paie multiples · PR #14

Livré : rôle `structure_admin` (ClearDoc et Kosmy Board), droits vérifiés côté serveur sur chaque écriture, code d'accès par structure (cookie 30 jours, PDF protégés aussi), explications/fiches/PDF propres à une structure, plusieurs fiches de paie avec un bouton par type, page « Comptes administrateurs », structure choisie mémorisée (sélecteur provisoire dans les pages, l'en-tête vient en phase 4).

- Une structure : nom, logo, couleur, visibilité (publique / code d'accès).
- Sous-comptes admin rattachés à une ou plusieurs structures ; ils ne voient et ne modifient que les leurs. Ils se créent dans ClearDoc ou depuis les utilisateurs de Kosmy Board (rôle `structure_admin` proposé au Board, avec ses structures).
- Explications : `structure_id` vide = commune ; sinon propre à la structure.
- Plusieurs fiches de paie par structure (« Cadre », « Non-cadre », « Apprenti »…) ; une structure sans fiche utilise les fiches par défaut.
- Contrôle d'accès vérifié côté serveur sur chaque écriture, avec tests.

## Phase 3 — Panneau d'administration unifié · PR #15

Livré : `/admin` avec menu latéral (tiroir sur mobile), tableau de bord, page Explications, Apparence et options (boutons masquables, année et texte du pied de page, lien GitHub dans le pied de page, langue par défaut), journal de connexion, sessions ouvertes dans « Mon compte ».

`/admin` avec un menu latéral : tableau de bord, explications, fiches de paie, structures, informations et documents, comptes, apparence et options, agent IA, vidéos, Kosmy Board, export/import, journal de connexion, mon compte.

Options du site : masquer les boutons de langue, de thème, etc. ; année du copyright du pied de page.

## Phase 4 — Refonte du site public (maquettes Mocky) · PR #16

Livré : maquette d'accueil dans Mocky (projet « ClearDoc — refonte 2027 »), palette et polices appliquées à tout le site, nouvelle page d'accueil, en-tête commun avec « Ma structure » sur toutes les pages, page « Informations et documents » avec blocs mis en page (polices, couleurs, dégradés, animations) et leur éditeur, responsive vérifié de 280 px à l'ordinateur.

- Nouvelle page d'accueil : choix de la structure dès l'arrivée. L'actuelle liste des explications devient la deuxième page.
- Sélecteur de structure dans l'en-tête, sur tout le site (mémorisé dans le navigateur).
- « Informations et documents » : documents + blocs riches (texte, liens, images, polices, couleurs, animations).
- Fiche de paie interactive : un bouton par type de fiche.
- Bouton GitHub déplacé dans le pied de page.
- Responsive revu : smartphones, smartphones pliants, tablettes, ordinateurs.

## Phase 5 — Export et import · PR #17

Archive `.zip` : toutes les données (JSON) + fichiers envoyés + vidéos. Les clés d'API ne sont pas exportées par défaut. Import sur un nouveau ClearDoc avec aperçu avant remplacement.

## Phase 6 — Agent IA « Cleary » · PR #18

- Bulle en bas à droite, mascotte Cleary (sprites fournis plus tard : repos, parle, réfléchit, ne comprend pas).
- **Aucun accès au web, aucun outil** : il ne reçoit que les contenus ClearDoc (explications communes + celles de la structure choisie + infos de la structure). S'il ne trouve pas la réponse, il le dit.
- Fournisseur et modèle choisis dans l'admin : OpenRouter, OpenAI, Anthropic, Mistral, Groq, ou tout service compatible OpenAI (Ollama…). Les modèles qui naviguent sur le web (`:online`, Perplexity Sonar…) sont refusés.
- Dictée vocale optionnelle (speech-to-text compatible Whisper : OpenAI, Groq…).
- Limite de messages par visiteur, clés d'API uniquement côté serveur.

## Phase 7 — Vidéos Remotion nouvelle génération · livrée

Livré : moteur « Studio 2027 » (scènes variées dont la ligne surlignée sur une fiche d'exemple, Cleary dont la bouche suit la voix, sous-titres mot à mot, transitions @remotion/transitions, format vertical, palette et polices de la refonte) ; moteur classique gardé ; rendu réel vérifié en local (paysage et vertical, MP4 complet).

Remotion à jour, transitions et typographie animée récentes, sous-titres synchronisés mot à mot, Cleary dans les vidéos, format vertical pour smartphone.
