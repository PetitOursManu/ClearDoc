import 'dotenv/config';
import { createInterface } from 'readline';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { passwordProblem, hashPassword } from './server/auth.js';
import { migrateAccounts, ACCOUNT_ROLES } from './server/accounts.js';
import { migrateKosmyBoard } from './server/kosmyBoard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Dossier des données (base, fichiers envoyés, vidéos) : data/ par défaut, DATA_DIR pour un autre.
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'cleardoc.db');

if (!fs.existsSync(DATA_DIR)) {
  console.error('Le dossier data/ n\'existe pas. Lancez d\'abord le serveur une fois: npm run server');
  process.exit(1);
}

const db = new Database(DB_PATH);
db.exec(`CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`);
migrateKosmyBoard(db);
migrateAccounts(db);

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const question = (prompt) => new Promise(resolve => rl.question(prompt, resolve));

/** Saisie masquée : le mot de passe ne s'affiche pas dans le terminal. */
function questionHidden(prompt) {
  return new Promise((resolve) => {
    const write = rl._writeToOutput;
    rl._writeToOutput = (s) => {
      // Le texte de la question s'affiche, la saisie est remplacée par des étoiles.
      if (s.startsWith(prompt)) write.call(rl, prompt + '*'.repeat(s.length - prompt.length));
      else if (s === '\r\n' || s === '\n') write.call(rl, s);
      else write.call(rl, '*'.repeat(s.length));
    };
    rl.question(prompt, (answer) => {
      rl._writeToOutput = write;
      resolve(answer);
    });
  });
}

function fail(message) {
  console.error(message);
  rl.close();
  process.exit(1);
}

async function main() {
  console.log('=== Compte administrateur principal de ClearDoc ===\n');

  // Le compte principal : le plus ancien compte à mot de passe qui a tous les droits.
  // Les autres comptes (créés par Kosmy Board, sans mot de passe, ou admins de
  // structure) ne sont jamais touchés par ce script.
  const owner = db.prepare(`SELECT * FROM admin_users WHERE role = ? AND password_hash != ''
                            ORDER BY created_at LIMIT 1`).get(ACCOUNT_ROLES.ADMIN);
  if (owner) {
    const answer = await question(`Le compte principal « ${owner.username} » existe déjà. Le remplacer ? (oui/non) : `);
    if (answer.trim().toLowerCase() !== 'oui') {
      console.log('Annulé.');
      rl.close();
      return;
    }
  }

  const username = (await question('Identifiant admin : ')).trim();
  if (!username) fail('L\'identifiant ne peut pas être vide.');
  if (username.length > 100) fail('L\'identifiant ne doit pas dépasser 100 caractères.');
  const taken = db.prepare('SELECT id FROM admin_users WHERE username = ? AND id IS NOT ?').get(username, owner?.id ?? null);
  if (taken) fail('Cet identifiant est déjà utilisé par un autre compte.');

  const password = await questionHidden(`Mot de passe (min. 10 caractères) : `);
  const problem = passwordProblem(password, username);
  if (problem) fail(problem);
  const confirm = await questionHidden('Confirmez le mot de passe : ');
  if (confirm !== password) fail('Les deux mots de passe ne correspondent pas.');

  try {
    const hash = await hashPassword(password);
    if (owner) {
      db.transaction(() => {
        // Nouveau mot de passe : toutes les sessions ouvertes sont coupées, la liaison
        // Kosmy Board retirée, le compte réactivé s'il était désactivé.
        db.prepare(`UPDATE admin_users SET username = ?, password_hash = ?, password_changed_at = CURRENT_TIMESTAMP,
                    kosmy_board_sub = NULL, kosmy_board_issuer = NULL, disabled = 0,
                    session_version = session_version + 1 WHERE id = ?`)
          .run(username, hash, owner.id);
        db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(owner.id);
      })();
    } else {
      db.prepare('INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(uuidv4(), username, hash, ACCOUNT_ROLES.ADMIN);
    }

    console.log(`\nCompte admin principal « ${username} » ${owner ? 'remplacé' : 'créé'} avec succès.`);
    console.log('Lancez le serveur avec: npm run server');
  } catch (err) {
    fail(`Erreur: ${err.message}`);
  }

  rl.close();
}

main();
