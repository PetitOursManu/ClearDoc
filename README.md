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

- **Node.js 18 or higher** — [Download here](https://nodejs.org)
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

A small shield icon in the top-right corner of the app links to `/admin/login`.

Once logged in:
- Your username appears in the header
- A **Logout** button is visible
- Each entry shows **Edit** and **Delete** buttons
- An **Add entry** button appears in the list
- Category badges show **rename** (pencil) and **delete** (×) icons
- A **New** button lets you create additional categories
- The key icon opens **My account** (`/admin/compte`), where you change your password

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

- **Role**: one, *Administrator* — every ClearDoc account administers ClearDoc.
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

## Interactive payslip

ClearDoc includes an interactive payslip feature:

- **`/fiche-de-paie`** — A payslip image with clickable zones. Hovering a zone shows the document title; clicking navigates directly to its explanation.
- **`/admin/payslip-map`** — Admin page to set up the interactive payslip:
  1. Upload a payslip image
  2. Draw clickable zones by dragging over the image
  3. Link each zone to a document from your library
  4. Delete or edit zones at any time

Zones are stored as percentages of the image dimensions, so they stay correctly positioned at any screen size.

---

## Structure documents

ClearDoc supports sharing PDF documents organized by structure (e.g. companies within a group):

- **`/documents`** — Public page where users select their structure from a dropdown and access the PDFs assigned to it.
- **`/admin/pdf-manager`** — Admin page to manage everything:
  - Create, rename and delete structures
  - Upload PDF files (up to 20 MB each)
  - Expand any PDF to assign or unassign it from one or more structures using checkboxes
  - Use **Check all** / **Uncheck all** to assign a PDF to all structures at once
  - The same PDF can be assigned to multiple structures

---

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
- Login attempts: **5 failures per IP address**, **20 per username** (from any address), then blocked for 15 minutes. The real visitor address is read behind a reverse proxy (see `TRUST_PROXY`)
- An unknown username and a wrong password get the same answer, in the same time
- All login attempts (successful or not) are logged in the database with timestamp and IP
- Accounts disabled from Kosmy Board lose their open sessions at once; an account created by Kosmy Board has no password and can only sign in through the Board
- Roles: an `admin` account manages everything. Structure admins (coming next) will only manage their own structures; until then every write is reserved to `admin` accounts, and so are the admin and the users API in Kosmy Board
- Rich text (descriptions) is cleaned on the server before it is saved: no scripts, event handlers, `javascript:` links, `<style>` blocks or styles that could cover the page (`position`, `z-index`, `url()`). Descriptions saved before this change are cleaned once at start-up; their original HTML is kept in the `documents_sanitize_backup` table
- Security headers on every page: Content Security Policy (scripts from the site only), no framing by other sites, `nosniff`, referrer policy, HSTS over HTTPS
- No cross-origin access to the API unless `CORS_ORIGINS` allows it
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

### Documents (public read, protected write)

| Method | Route | Auth required |
|---|---|---|
| `GET` | `/api/documents` | No |
| `GET` | `/api/documents/:id` | No |
| `POST` | `/api/documents` | Yes |
| `PUT` | `/api/documents/:id` | Yes |
| `DELETE` | `/api/documents/:id` | Yes |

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
| `GET` | `/api/payslip-settings` | No | Returns the current payslip image path |
| `POST` | `/api/payslip-settings/image` | Yes | Upload payslip image (field: `image`) |
| `GET` | `/api/payslip-zones` | No | Returns all zones with linked document title |
| `POST` | `/api/payslip-zones` | Yes | Create a zone (`document_id`, `x`, `y`, `width`, `height` in %) |
| `PUT` | `/api/payslip-zones/:id` | Yes | Update a zone |
| `DELETE` | `/api/payslip-zones/:id` | Yes | Delete a zone |

### Structure documents

| Method | Route | Auth required | Notes |
|---|---|---|---|
| `GET` | `/api/companies` | No | List all structures |
| `POST` | `/api/companies` | Yes | Create a structure |
| `PATCH` | `/api/companies/:id` | Yes | Rename a structure |
| `DELETE` | `/api/companies/:id` | Yes | Delete a structure and its assignments |
| `GET` | `/api/pdf-files` | No | List all PDFs (or filter by `?company_id=`) |
| `POST` | `/api/pdf-files/upload` | Yes | Upload a PDF (field: `pdf`, max 20 MB) |
| `DELETE` | `/api/pdf-files/:id` | Yes | Delete a PDF and its assignments |
| `GET` | `/api/company-pdfs` | Yes | List all structure–PDF assignments |
| `POST` | `/api/company-pdfs` | Yes | Assign a PDF to a structure |
| `DELETE` | `/api/company-pdfs/:company_id/:pdf_id` | Yes | Remove an assignment |
