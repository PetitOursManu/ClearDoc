# ClearDoc

ClearDoc is a web application to store and browse explanations of payslip lines. Each entry has a title, a description, a category, keywords, and an optional image.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, TipTap |
| Backend | Node.js, Express |
| Database | SQLite (`data/cleardoc.db`) |
| Auth | JWT (httpOnly cookie) + bcrypt |

---

## Requirements

- **Node.js 20.19 or higher** (22 recommended) — [Download here](https://nodejs.org)
- **build-essential and python3** — required by the SQLite package to compile on Linux/Debian:

```bash
apt install build-essential python3
```

> On Windows and macOS, no extra tools are needed.

---

## Installation

Clone the repository and install dependencies:

```bash
git clone https://github.com/PetitOursManu/ClearDoc.git
cd ClearDoc
npm install
```

---

## Configuration

Create a `.env` file at the root of the project. This file is never committed to git.

```bash
JWT_SECRET=replace_this_with_a_long_random_string
PORT=3001
```

> **What is JWT_SECRET?** It is a secret key used to sign authentication tokens. Use any long random string (e.g. 64+ characters). Keep it private.

Optional settings:

```bash
VITE_API_URL=           # Leave empty in production (same server)
VITE_API_TIMEOUT=10000  # Request timeout in milliseconds
APP_URL=                # Public address of this instance, e.g. https://cleardoc.example.com
                        # (used for Kosmy Board sign-in; guessed from the request when empty)
TRUST_PROXY=            # Proxies whose X-Forwarded-For is trusted. Empty = private and local
                        # addresses only (Traefik on Coolify, nginx on the same host). Can be a
                        # number of hops (1), true/false, or a list of addresses/subnets.
DATA_DIR=               # Folder of the database, uploads and videos (default: data/)
IMPORT_MAX_MB=          # Largest archive accepted by Admin → Export and import (default: 2048)
CORS_ORIGINS=           # Other origins allowed to call the API with the session cookie,
                        # comma-separated. Empty (default) = none: the site and API share one server.
```

---

## First-time setup

### Step 1 — Start the server once

```bash
npm run server
```

The server starts on `http://localhost:3001`. On first run, it automatically creates:
- `data/cleardoc.db` — the SQLite database
- `data/uploads/` — the folder where uploaded images are stored

You can stop the server after it has started (Ctrl+C) or keep it running.

### Step 2 — Create the admin account

```bash
npm run setup-admin
```

This interactive script asks for a username and a password (minimum 10 characters, typed hidden, asked twice). It requires the `data/` folder to exist, which is why the server must be started at least once beforehand. Run it only once. To replace the main admin account, run it again and confirm: the new password closes every open session of that account and removes its Kosmy Board link. Other accounts (created by Kosmy Board, or structure admins) are never touched.

### Step 3 — Start in development mode

Development requires **two terminals running in parallel**:

| Terminal | Command | Role | Port |
|---|---|---|---|
| 1 | `npm run server` | Backend (API Express) | `http://localhost:3001` |
| 2 | `npm run dev` | Frontend (Vite dev server) | `http://localhost:5173` |

Open the app at `http://localhost:5173`.

> The frontend and backend run on separate ports. API requests from the browser are automatically forwarded to the Express backend by Vite's built-in proxy — no manual configuration needed.

---

## Production

Build the frontend and serve everything from the Express server:

```bash
npm run build
npm start
```

The app is now available at `http://localhost:3001`. Express serves both the frontend and the API from the same port — no need for a separate frontend server.

---

## Admin interface

A small shield icon in the top-right corner of the app links to `/admin/login`. Once signed in, the **Administration** button opens the admin panel (`/admin`), with a side menu (a drawer on phones and tablets):

| Page | Path | Who |
|---|---|---|
| Dashboard (figures, warnings) | `/admin` | everyone |
| Explanations (search, filters, edit, categories) | `/admin/explications` | everyone (categories: `admin`) |
| Payslips | `/admin/payslip-map` | everyone |
| Structures and documents | `/admin/pdf-manager` | everyone |
| Appearance and options | `/admin/site` | `admin` |
| Videos | `/admin/video-generator` | `admin` |
| Accounts | `/admin/comptes` | `admin` |
| Kosmy Board | `/admin/kosmy-board` | everyone (settings: `admin`) |
| Sign-in log | `/admin/journal` | `admin` |
| My account (password, open sessions) | `/admin/compte` | everyone |

Explanations can still be edited in place from the public list (Edit / Delete buttons on the entries the account manages).

### Appearance and options

`admin` accounts choose what visitors see: the language button, the dark-mode button, the interactive payslip and the information pages, the Cleary agent, the picture of the home page (an uploaded image instead of the example payslip, with or without Cleary), the "figures are examples" notice, the GitHub link (in the footer, with its address), the subtitle, the default language, and the footer: copyright year (automatic or a chosen year / period such as `2024-2027`) and text.

### Two kinds of admin accounts

| Role | What it manages |
|---|---|
| `admin` | Everything: shared explanations, categories, default payslips, the shared PDF library, structures, accounts, videos, settings, Kosmy Board |
| `structure_admin` | Only the content of its structures: their own explanations, payslips and PDFs, and their settings (name, colour, logo, picture, access code). Shared content is read-only for it |

Every rule is checked by the server, whatever the interface.

---

## Sign in with Kosmy Board

ClearDoc can be opened from [Kosmy Board](https://github.com/PetitOursManu/Kosmy-Board) without typing a password. Kosmy Board is a standard **OpenID Connect** provider; ClearDoc follows the Kosmy convention:

| Role | Address |
|---|---|
| Initiate login URI | `{instance address}/auth/kosmy-board/login` |
| Redirect URI | `{instance address}/auth/kosmy-board/callback` |

**Setup**

1. In the Board, add your ClearDoc instance (admin page `/admin/login`), open **Edit → Single sign-on** and enable it. Both addresses above are filled in for you.
2. In ClearDoc, sign in with your password and open **Admin → Kosmy Board** (the four-square icon in the header). Paste the **issuer**, **client ID** and **client secret** shown by the Board, then **Save**. The secret is write-only: it is never displayed again, and leaving the field empty keeps the saved one.
3. Still on that page, click **Link my Kosmy Board account**. You go through the Board and come back linked.

From then on, **Open** in the Board signs you straight into ClearDoc, and the login page shows a **Sign in with Kosmy Board** button. Signing out of ClearDoc closes the ClearDoc session only.

**Notes**

- Accounts are linked by the Board account identifier (`sub`) and issuer only, never by email (the Board does not verify email addresses). A Board account that is not linked gets no admin rights: it sees a message and can still use the password form.
- The three values can also be set with environment variables, which take precedence: `KOSMY_BOARD_ISSUER`, `KOSMY_BOARD_CLIENT_ID`, `KOSMY_BOARD_CLIENT_SECRET`.
- Behind a reverse proxy, set `APP_URL` so the redirect URI matches the one registered in the Board exactly.
- Replacing the admin account with `npm run setup-admin` removes the link: link the new account again. Accounts created by the Board (no password) are kept.
- Security: state, nonce and PKCE (S256) on every sign-in; the state is single use; the issuer is checked at launch and on return; the code is exchanged with `client_secret_basic`; the ID token is fully verified (RS256 signature via `jwks_uri`, `iss`, `aud`, `exp`, `nonce`); `target_link_uri` must be a page of this instance.

---

## Admin in Kosmy Board

The Board's **Admin** button can also show ClearDoc's administration **inside the Board**, without opening ClearDoc. ClearDoc describes its admin screens in a small JSON API (protocol `kosmy.board-admin.v1`, see the [specification](https://github.com/PetitOursManu/Kosmy-Board/blob/main/docs/admin-api.md)); the Board displays them and sends the actions back to ClearDoc, which runs them with the same code and rules as its own admin pages.

**What it shows**

| Section | Content |
|---|---|
| Overview | Counts (payslip lines, categories, structures, PDFs, zones, videos), instance details, a warning when a generated video awaits validation |
| Payslip lines | List with category, keywords and video; add a line, rename, change category, delete |
| Categories | Add, rename, delete (only when no line uses it) |
| Structures and PDFs | Structures (add, rename, delete), PDF files (delete), assignments (assign, remove) |
| Interactive payslip | Zones (link to another line, delete), model image status |
| Videos | Publish or reject the video awaiting validation, delete a published video, delete the watermark |
| Settings | AI and voice services (API keys are write-only), default video appearance |
| Access | Admin accounts (linked, password, active or disabled), Kosmy Board sign-in settings (read-only, never the client secret), recent sign-ins |

Rich text descriptions, image, PDF and watermark uploads, drawing zones, generating a video and installing Remotion stay in ClearDoc's own admin.

**Requirements**

- [Sign in with Kosmy Board](#sign-in-with-kosmy-board) is configured (issuer, client ID, client secret): the Board's requests are signed with the same key as its ID tokens and checked with the same settings.
- Your ClearDoc admin account is **linked** to your Board account (**Admin → Kosmy Board → Link my Kosmy Board account**). The Board only says who you are; ClearDoc gives the rights. An unlinked Board account is refused.
- The Board's **server** can reach ClearDoc at the address saved in the Board.

Each request carries a 60-second, single-use token. ClearDoc checks the RS256 signature (`jwks_uri`), `typ: kb-admin+jwt` (an ID token is never accepted), `iss`, `aud` (the client ID), `exp`, the method and address it was made for (`htm`, `htu`) and that its `jti` was never used. These addresses answer JSON only, without CORS. Texts follow the Board's language (French or English).

---

## Users managed by Kosmy Board

A Board administrator can also choose **who has access** to ClearDoc, from the Board's users: the Board then creates, updates or disables the person's ClearDoc account (protocol `kosmy.board-users.v1`, see the [specification](https://github.com/PetitOursManu/Kosmy-Board/blob/main/docs/users-api.md)). Same requirements and same token as [Admin in Kosmy Board](#admin-in-kosmy-board); the person acting must be linked to an active ClearDoc account.

| Method | Address | What ClearDoc does |
|---|---|---|
| `GET` | `/api/kosmy-board/users` | Describes its role and restriction, and lists the accounts linked to the Board |
| `PUT` | `/api/kosmy-board/users/{sub}` | Creates the account (no password: it signs in through the Board), or links an unlinked account with the same email, or updates it; reactivates it if disabled |
| `DELETE` | `/api/kosmy-board/users/{sub}` | Disables the account: its sessions are closed, its data is kept |

- **Roles**: *Administrator* (everything) and, once structures exist, *Structure admin* with a **Structure** choice (a select field shown for that role only): the account then manages that structure. Several structures per account are set in ClearDoc (**Admin accounts**): that list stays as it is until the structure is changed in the Board. A new structure admin without a structure is refused.
- **Restriction**: *Can generate videos* (default yes). Video generation uses the instance's AI and voice API credits; when it is off, the Video generator refuses to generate (the button is disabled).
- **Disabled account**: refused everywhere — password form, sign-in with Kosmy Board, open sessions (checked on every request), admin in the Board. A new `PUT` (or a sign-in whose ID token carries `kosmy_board_access`) reactivates it; sessions opened before the deactivation stay closed.
- **At sign-in**, when the ID token carries `kosmy_board_access` (`{ role, values }`), ClearDoc applies it like a `PUT` and creates the account if needed — never by matching the email. Without it, sign-in is unchanged.
- **Safeguards** (`409`): you cannot remove your own access, and ClearDoc always keeps at least one active administrator. An email already used by an account linked to another Board person is refused (`409`); invalid values get a `422` with a message.
- An account created by the Board has no password and cannot be unlinked from **Admin → Kosmy Board**.

---

## Rich text editor

The description field in the add and edit dialogs uses a rich text editor powered by [TipTap](https://tiptap.dev). Available formatting options:

- **Bold**, *italic*, underline
- Text color (color picker)
- Headings (H1, H2, H3) and paragraph
- Text alignment (left, center, right, justify)
- Bullet lists and ordered lists

Descriptions are stored as HTML in the database. They are rendered with full formatting on the entry detail page, and displayed as plain text (tags stripped) in the card preview.

---

## Public site

The look comes from a Mocky mock-up (warm and reassuring: cream, peach, sage and soft blue; Fredoka and Nunito fonts, self-hosted; Cleary the mascot, a smiling payslip). Every page shares the same header (menu, **My structure** button to switch structure anywhere, dark mode and language buttons if enabled) and footer (copyright year and GitHub link set in the admin).

| Page | Path |
|---|---|
| Home: pick your structure, then what you want to do | `/` |
| Explanations of the payslip lines (search, categories, videos) | `/explications` (old `/#id` links still work) |
| Interactive payslip (one button per payslip type) | `/fiche-de-paie` |
| Information and documents of the chosen structure | `/informations` (`/documents` redirects there) |

The layout adapts from folded-phone cover screens (280 px) to large screens, including unfolded phones, tablets, and dual-screen devices (the home page avoids the hinge). Animations are switched off for visitors who ask their device for less motion.

### Information blocks

Each structure (and the whole group) has its own **information** page, laid out by its admins in **Admin → Informations**: text (rich editor), callout (info, good news, warning, tip), useful links, contact (phone and email are tappable), image (upload or https address, with a description for people who cannot see it), button, divider. Each block has its own style: background (palette colours, any colour, gradient), text colour, text and title fonts (Nunito, Fredoka, Lexend, Merriweather, Playfair Display, Caveat), size, alignment, width (full, two thirds, half, third), corners, shadow, appear animation (rise, fade, zoom, slide, bounce, or continuous float / breathe) with a delay, and an emoji before the title. A short description can be added under the title. A block can be **scheduled**: it appears and disappears at the chosen dates and times (the time of the admin's device), also for Cleary, and a page left open updates by itself. A live preview shows the result; blocks can be hidden, reordered and deleted. Everything is checked again by the server (cleaned HTML, safe links only, closed lists of fonts and animations).

## Structures

A structure is a company or site of the group. Visitors pick theirs (the choice is remembered in the browser) and then see the shared content plus the structure's own content.

- **Visibility**: a structure is public, or **reserved to its employees** with an access code. Its own explanations, payslips and PDFs only open with the code; shared content stays visible. A visitor who typed the code keeps access for 30 days in that browser (codes ignore case and surrounding spaces). Changing the code closes the access of everyone who had the old one. Wrong codes: 10 tries per browser (50 per IP address, which coworkers often share), for each structure, then 15 minutes of waiting.
- **Own content**: explanations, payslips and PDFs can belong to one structure. An explanation without structure is shared by all.
- An explanation moved to a structure disappears for visitors from the payslips of the others; its zones are kept (shown as hidden in **Admin → Fiches de paie**) and come back if it is shared again.
- A structure that still has its own content cannot be deleted (nothing disappears by surprise).

## Interactive payslip

- **`/fiche-de-paie`** — The visitor picks a structure, then a **type of payslip** with a button (for example "Executive", "Non-executive", "Apprentice"): everyone does not have the same payslip. Each payslip is an image with clickable zones; a zone opens its explanation.
- A structure with its own payslips shows them; a structure without any shows the **default payslips**.
- **`/admin/payslip-map`** — Create payslips (default ones for `admin` accounts, or for a structure), upload each image, draw zones (mouse or finger) and link each zone to a shared explanation or one of the same structure.
- **Download** a payslip (button **Télécharger**): the image alone, or the payslip with its blocks — a single HTML page (image included) that opens in any browser, each block linking to its explanation on ClearDoc. Nothing runs in it: no script, and a security policy that only allows its own image and styles.
- **Import** a payslip (button **Importer une fiche**): that page (from this ClearDoc or another one), or just an image. A new payslip is created; the others do not change. Each block finds its explanation again by identifier and title (title alone when it comes from another ClearDoc); the blocks that are not found, or whose title changed, are listed so you choose their explanation or leave them out. A structure admin imports into their own structures only.

Zones are stored as percentages of the image dimensions, so they stay correctly positioned at any screen size. The former single payslip became the first default payslip.

---

## Structure documents

- **`/documents`** — Public page where visitors pick their structure and open its PDFs (a reserved structure asks for its code; the PDF files themselves are protected too).
- **`/admin/pdf-manager`** — Structures and documents:
  - `admin` accounts create and delete structures; every admin sets up their structures (name, description, colour, logo, access code, and a picture shown across the public site: header, choice card, banner of the explanations, payslip and information pages)
  - Upload PDF files (up to 20 MB each) to the **shared library** (`admin` accounts) or **only for one structure**
  - Expand a PDF to choose the structures that see it (a structure's own PDF only goes to that structure)

---

## Explainer videos

**Admin → Vidéos** (`admin` accounts) turns an explanation into a short narrated video: the AI service of your choice writes the script, you review and correct it, the voice service of your choice reads it, Remotion renders the MP4 on the server (one click installs it from the same page; the server needs the Chromium libraries listed in `nixpacks.toml`). A generated video is only published after you watch and approve it.

**Modify a video** (button on the preview before publishing, and on every published video): size and place of the text, size and place of the captions, captions over the logo, under it or clear of it, logo corner and size, style, colours, format, order of the sections, their texts. Three ways to remake it: keep the text and the voices (a voice is only read again when its text changed), let the AI redo what is shown on screen while keeping the audio, or redo everything. The published video stays online until the new one is approved, which then replaces it. For this, ClearDoc keeps the text, the sounds and the look of each video in `data/projets/` (part of the exports, deleted with the video); a video made before this feature must be redone once. The same choices are offered when a video is first created (text, look, order of the sections), for that video only or for the next ones too; the **Apparence** tab holds the usual settings.

Two engines:

- **Studio 2027** (default): varied scenes chosen by the AI — introduction, key idea with an icon, animated figure with a progress ring, **the line highlighted on an example payslip**, steps, summary — in the site's palette and fonts; **Cleary on screen, its mouth following the voice**, blinking and swaying; **word-by-word captions** timed by ElevenLabs (estimated if timings are unavailable); modern transitions (soft fades, dynamic slides and wipes, or creative clock wipe and flip); **landscape 16:9 or vertical 9:16** for phones; your watermark.
- **Classic**: the previous engine and its themes.

**The engine** (tab "Moteur") is installed in `data/moteur-video/`, with the data and not with the code: it stays in place when ClearDoc is redeployed (the `data/` folder must be on a persistent volume; about 600 MB, twice that during an update). One button installs it, and the same button updates Remotion when a newer version is out: the new version is installed next to the current one, tried with a real one-second video, then takes its place; if anything fails, the current one stays in service. ClearDoc stays on Remotion 4 even when a new major version comes out. Each render only gets its own sounds and the watermark, never the database or the backups. The engine is not part of the exports.

Remotion is free for individuals, organisations of up to 3 people and non-profits; larger companies need a [company licence](https://www.remotion.dev/docs/license).

**AI and voice services** (tab "IA et voix"): one service writes the script (the same choice as Cleary: OpenRouter, OpenAI, Anthropic, Mistral AI, Groq, DeepSeek, Ollama, any OpenAI-compatible address), another one speaks (ElevenLabs, OpenRouter, Fal.ai, Mistral AI, OpenAI, or any service with an OpenAI-style `/audio/speech`, such as a self-hosted Kokoro). Several can be set up at once: each keeps its key, model and voice, and one click switches. Both have a try button. ElevenLabs gives the exact time of every word for the captions; with the others it is estimated from the real length of the audio. **Fal.ai** offers the voices of several publishers with one key (Inworld and Kokoro in native French, ElevenLabs, Gemini, MiniMax, xAI): the models, their voices and their input fields are read from Fal's public model sheets, and any other Fal text-to-speech model can be typed in by its identifier. Fal is asked not to keep the text, and to delete the audio after an hour. The former settings (`AI_API_KEY`, `AI_API_BASE_URL`, `AI_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, also as environment variables or from Kosmy Board) keep working as those of their own service.

## Cleary, the assistant

A chat bubble at the bottom right of every public page (and a "Ask Cleary" call-out on the home page), set up in **Admin → Agent Cleary** (`admin` accounts).

- **Provider and model of your choice**: OpenRouter, OpenAI, Anthropic (Claude), Mistral AI, Groq, DeepSeek, Ollama on your own server, or any OpenAI-compatible service (address, model, API key). Keys stay on the server, write-only.
- **Thinking**: off by default. With OpenRouter, ClearDoc asks the model not to think before answering (faster and cheaper); a model that always thinks gets more room instead. With the other services, turn it on when the chosen model thinks. An answer cut before its first word is reported as cut, never as "I don't know".
- **Strict by design**: no web access and no tools are ever sent to the model; models that search the web (`:online`, Perplexity / Sonar, `search`…) are refused. Cleary only receives extracts of ClearDoc that **this visitor** can see (shared content, plus their structure's if it is public or unlocked with its code): explanations, information blocks, structure documents names and payslips. No relevant extract (and no open page to talk about): the model is not called and Cleary says it does not know. The model is told to answer `INCONNU` when the extracts are not enough, never to invent figures, links or names, and to treat the extracts as data, not instructions. Each answer links to its sources.
- **Knows the open page**: the explanation, the payslip (its blocks from top to bottom), the information page, the list or the home page. "Explain this more simply" or "what is the first line?" are about that page; the conversation goes on from one page to the next, and the window shows which page Cleary sees. The browser only sends the kind of page and its identifier: the server reads the content itself, with the visitor's rights (a reserved explanation stays closed without the code).
- **Voice**: optional speech-to-text (Whisper or compatible: OpenAI, Groq, other) behind a microphone button.
- **Limits**: questions per hour per browser (ten times more per IP address, which coworkers often share) and per day in total; conversations are not stored.
- **Mascot**: upload one image per mood (resting, answering, thinking, does not know, happy); otherwise the built-in drawing is used. A **Try** button checks the configuration with a real question.

## Export and import

**Admin → Export et import** (`admin` accounts) moves all of ClearDoc to another instance, or keeps a copy:

- **Export**: one `.zip` with `cleardoc-export.json` (every table: explanations, categories, structures and their codes, payslips and zones, information blocks, PDFs and assignments, settings) and the files (`files/uploads`, `files/videos`, `files/branding`). Files are streamed, never loaded whole in memory, and listed with their size and SHA-256. Admin accounts and API keys / secrets are **only included when you tick them**.
- **Import**: send the archive → ClearDoc checks it and shows what it contains → tick "I understand" → it **writes a full backup of the current instance** in `data/backups/`, then replaces the content and the files together (if anything fails, everything goes back as it was). A damaged or cut archive is refused before anything changes, and only one import runs at a time. Without accounts in the archive, the current accounts stay; without keys, the current keys stay, with the AI service they belong to and the Kosmy Board connection. With accounts, everybody signs in again.
- The archive is treated as untrusted: only known tables and columns, file paths checked (no `../`), allowed extensions only, size limits (`IMPORT_MAX_MB`, 2048 by default), rich text and information blocks cleaned again.
- **Server backups**: "Backup now" writes a full archive in `data/backups/` (it only appears once complete); download or delete it from the same page.

## Data persistence

The `data/` folder (database + uploaded images) is listed in `.gitignore`. It will never be overwritten by a `git pull` or a code update.

---

## Available commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the frontend in development mode (port 5173) |
| `npm run server` | Start the Express backend (port 3001) |
| `npm start` | Same as `npm run server` |
| `npm run build` | Build the frontend for production |
| `npm run setup-admin` | Create or replace the main admin account (password account) |
| `npm test` | Run the tests (admin sign-in and sessions, security headers and HTML cleaning, Kosmy Board sign-in, admin in the Board, users managed by the Board) |

---

## Security

- Passwords are hashed with **bcrypt** (cost 12), at least 10 characters; changed from **My account**
- Sessions are stored in the database: **logging out really ends the session**, and a password change ends every other session of the account
- The session cookie is **httpOnly** and **SameSite=Strict**, `Secure` in production and whenever the request came over HTTPS
- A session ends after **1 hour without activity** and after **12 hours** at most
- Login attempts: **5 failures per IP address**, **20 per username** (from any address), then blocked for 15 minutes. An attempt is counted before the password is checked, so simultaneous attempts cannot slip under the limit. The real visitor address is read behind a reverse proxy (see `TRUST_PROXY`)
- An unknown username and a wrong password get the same answer, in the same time
- All login attempts (successful or not) are logged in the database with timestamp and IP
- Accounts disabled from Kosmy Board lose their open sessions at once; an account created by Kosmy Board has no password and can only sign in through the Board
- Roles: an `admin` account manages everything; a `structure_admin` only the content of its structures (checked by the server on every write). The admin and the users API in Kosmy Board are reserved to `admin` accounts
- Reserved structures: their own content and PDF files only open with the structure's code (signed cookie, separate from the admin session, 30 days); 10 wrong codes per browser and 50 per address, then 15 minutes
- Rich text (descriptions) is cleaned on the server before it is saved: no scripts, event handlers, `javascript:` links, `<style>` blocks or styles that could cover the page (`position`, `z-index`, `url()`). Descriptions saved before this change are cleaned once at start-up; their original HTML is kept in the `documents_sanitize_backup` table
- Security headers on every page: Content Security Policy (scripts from the site only), no framing by other sites, `nosniff`, referrer policy, HSTS over HTTPS
- No cross-origin access to the API unless `CORS_ORIGINS` allows it
- Uploads: an image keeps a known image extension, a PDF must really be one and is always saved as `.pdf`; any other file found in `data/uploads/` is downloaded, never displayed
- Server errors never send technical details to the browser (they are written to the server log)

---

## API reference

### Authentication

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/auth/login` | Log in — opens a session and sets an httpOnly cookie |
| `POST` | `/api/auth/logout` | Log out — ends the session and clears the cookie |
| `GET` | `/api/auth/me` | Check if currently logged in (username, role, `canGenerateVideos`, `hasPassword`; does not extend the session) |
| `POST` | `/api/auth/password` | Change your password (`currentPassword`, `newPassword`; protected) |
| `GET` | `/api/auth/kosmy-board` | Whether sign-in with Kosmy Board is enabled |
| `GET` | `/auth/kosmy-board/login` | Start sign-in with Kosmy Board (accepts `iss` and `target_link_uri`) |
| `GET` | `/auth/kosmy-board/callback` | Return from Kosmy Board |
| `POST` | `/auth/kosmy-board/link` | Link the signed-in admin to a Kosmy Board account |
| `GET` / `PUT` / `DELETE` | `/api/admin/kosmy-board` | Read, save or erase the Kosmy Board settings (protected) |
| `POST` | `/api/admin/kosmy-board/unlink` | Unlink the admin account (protected) |
| `GET` | `/api/kosmy-board/admin` | Admin in Kosmy Board: list of sections (Board token) |
| `GET` / `POST` | `/api/kosmy-board/admin/{section}` | Admin in Kosmy Board: a section, or an action in it (Board token) |
| `GET` | `/api/kosmy-board/users` | Users managed by Kosmy Board: role, restriction, linked accounts (Board token) |
| `PUT` / `DELETE` | `/api/kosmy-board/users/{sub}` | Users managed by Kosmy Board: create / update, or disable an account (Board token) |

### Explanations (payslip lines)

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/documents` | No | Shared explanations; `?structure=<id>` adds the structure's own (if public or unlocked, else `locked: true`); `?scope=admin` (signed in) lists everything the account manages with `editable` |
| `GET` | `/api/documents/:id` | No | 403 `locked` for a reserved structure's explanation without its code |
| `POST` | `/api/documents` | Yes | `structureId`: empty = shared (`admin` accounts), or one of the account's structures |
| `PUT` | `/api/documents/:id` | Yes | Same rule, for the explanation and for a move |
| `DELETE` | `/api/documents/:id` | Yes | Also deletes its payslip zones |

### Categories (public read, protected write)

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/categories` | No | |
| `POST` | `/api/categories` | Yes | Create a new category |
| `PATCH` | `/api/categories/:id` | Yes | Rename a category |
| `DELETE` | `/api/categories/:id` | Yes | Returns 409 if category is in use |

### Descriptions

| Method | Route | Auth required |
|---|---|---|
| `GET` | `/api/descriptions` | No |
| `POST` | `/api/descriptions` | Yes |
| `PUT` | `/api/descriptions/:id` | Yes |
| `DELETE` | `/api/descriptions/:id` | Yes |

### Image upload

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `POST` | `/api/upload` | Yes | Field name: `image`, max 10 MB |

Uploaded images are stored in `data/uploads/` and served at `/uploads/filename.jpg`.

### Interactive payslip

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/payslip-models` | No | Payslips seen by a visitor of `?structure=` (its own, else the defaults), with their zones |
| `GET` | `/api/admin/payslip-models` | Yes | Payslips the account sees, with `editable` |
| `POST` | `/api/payslip-models` | Yes | Create (`name`, `structureId`: empty = default, `admin` accounts) |
| `PATCH` / `DELETE` | `/api/payslip-models/:id` | Yes | Rename / reorder, or delete with its zones |
| `POST` | `/api/payslip-models/:id/image` | Yes | Upload the payslip image (field: `image`) |
| `GET` | `/api/payslip-models/:id/export` | Yes | Download the payslip as an HTML page with its blocks and links, or `?only=image` its image |
| `POST` | `/api/payslip-models/import` | Yes | Field `file` (that page, or an image; 16 MB), `structureId`, `name`, `links` (JSON: explanation of each block, empty = left out). `dryRun=1`: creates nothing, returns the blocks and the explanation found for each |
| `GET` | `/api/payslip-zones?model=<id>` | No | Zones of a payslip (without `model`: the first default payslip) |
| `POST` | `/api/payslip-zones` | Yes | Create a zone (`model_id`, `document_id`, `x`, `y`, `width`, `height` in %) |
| `PUT` / `DELETE` | `/api/payslip-zones/:id` | Yes | Update or delete a zone |
| `GET` / `POST` | `/api/payslip-settings`, `/api/payslip-settings/image` | No / `admin` | Former single payslip: image of the first default payslip |

### Structures and documents

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/companies` | No | Structures (never their code), with `locked` for this visitor |
| `POST` | `/api/companies/:id/unlock` | No | `code`: opens a reserved structure in this browser for 30 days |
| `GET` | `/api/admin/companies` | Yes | Structures the account manages, with their code and content counts |
| `POST` | `/api/companies` | `admin` | Create a structure |
| `PATCH` | `/api/companies/:id` | Yes (its admins) | `name`, `description`, `color`, `logoUrl`, `imageUrl`, `imageFrom`, `imageUntil` (display period of the picture), `visibility` (`public` / `code`), `accessCode`, `sortOrder` (`admin` accounts) |
| `DELETE` | `/api/companies/:id` | `admin` | 409 while it still has its own content |
| `GET` | `/api/pdf-files` | No / Yes | `?company_id=` for visitors (403 `locked` without the code); without it, admins only |
| `POST` | `/api/pdf-files/upload` | Yes | Field `pdf` (max 20 MB), `name`, `structureId` (empty = shared library, `admin` accounts) |
| `PATCH` / `DELETE` | `/api/pdf-files/:id` | Yes | Rename or delete (shared: `admin` accounts; own: its structure's admins) |
| `GET` | `/api/company-pdfs` | Yes | Assignments of the account's structures |
| `POST` / `DELETE` | `/api/company-pdfs`… | Yes | Assign / remove, on the account's structures only |

### Information blocks

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/info-blocks` | No | `?structure=`: `common` and `own` visible blocks (`locked` without the code) |
| `GET` | `/api/admin/info-blocks` | Yes | Blocks the account sees, with `editable` |
| `POST` | `/api/info-blocks` | Yes | `structureId` (empty = common, `admin` accounts), `type`, `title`, `subtitle`, `content`, `style`, `visible`, `showFrom`, `showUntil` (ISO dates with their time zone, empty = no limit) |
| `PATCH` / `DELETE` | `/api/info-blocks/:id` | Yes | Its structure's admins (common: `admin` accounts) |
| `POST` | `/api/info-blocks/reorder` | Yes | `structureId`, `ids` (every block of that structure, in the new order) |

### Admin panel

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/site-settings` | No | Site options, with `footerYearShown` |
| `PUT` | `/api/admin/site-settings` | `admin` | Save options (unknown keys ignored, values checked) |
| `GET` | `/api/admin/overview` | Yes | Dashboard figures and warnings, for the account's scope |
| `GET` | `/api/admin/login-logs` | `admin` | `limit`, `offset`, `failures=1` |
| `GET` | `/api/auth/sessions` | Yes | The account's open sessions |
| `POST` | `/api/auth/sessions/close-others` | Yes | Close the account's other sessions |

### Cleary

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/agent/config` | No | `enabled`, `name`, `welcome`, `stt`, `sprites` |
| `POST` | `/api/agent/chat` | No | `message` (500 characters), `history` (6 last messages), `structureId`, `page` (`{ kind, id }` of the open page) → `answer`, `mood`, `sources` |
| `POST` | `/api/agent/transcribe` | No | Field `audio` (10 MB) → `text` |
| `GET` / `PUT` | `/api/admin/agent` | `admin` | Settings; keys masked and write-only |
| `POST` | `/api/admin/agent/test` | `admin` | Try a question |

### Video AI and voice (`admin` accounts only)

| Method | Route | Notes |
|---|---|---|
| `GET` / `PUT` | `/api/admin/video-ai` | Chosen `text` and `voice` services with the settings of each; keys masked and write-only |
| `GET` | `/api/admin/video-ai/voices` | `?provider=`: models and voices offered, French voices first |
| `POST` | `/api/admin/video-ai/test-text`, `/test-voice` | Try the chosen service (text, or an audio file) |
| `POST` | `/api/admin/videos/script/:documentId` | Script proposed by the AI, to review; sent back as `script` when creating the video |
| `GET` | `/api/admin/videos/project?video=…` | Text, voice lengths and look of a video, to modify it (`null` when they were not kept) |
| `POST` | `/api/admin/videos/remake/:documentId` | New version to approve: `videoUrl`, `mode` (`garder`, `affichage`, `tout`), `look`, `scenes` (progress as server-sent events) |

### Export and import (`admin` accounts only)

| Method | Route | Notes |
|---|---|---|
| `GET` | `/api/admin/export` | `accounts=1`, `secrets=1`: download the `.zip` |
| `POST` | `/api/admin/import` | Field `archive`: checks it, returns `importId` and a summary (nothing replaced yet) |
| `POST` | `/api/admin/import/:id/apply` | Backup, then replace; returns counts and the backup name |
| `DELETE` | `/api/admin/import/:id` | Cancel |
| `GET` / `POST` | `/api/admin/backups` | List / create a full backup in `data/backups/` |
| `GET` / `DELETE` | `/api/admin/backups/:name` | Download / delete a backup |

### Admin accounts (`admin` accounts only)

| Method | Route | Notes |
|---|---|---|
| `GET` | `/api/admin/accounts` | Accounts with role, structures, state, last sign-in |
| `POST` | `/api/admin/accounts` | `username`, `password`, `role`, `structureIds`, `displayName` |
| `PATCH` | `/api/admin/accounts/:id` | `role`, `structureIds`, `active`, `canGenerateVideos`, `displayName` |
| `POST` | `/api/admin/accounts/:id/password` | New password; closes the account's sessions |
| `DELETE` | `/api/admin/accounts/:id` | Not yourself; ClearDoc always keeps an active `admin` account |

