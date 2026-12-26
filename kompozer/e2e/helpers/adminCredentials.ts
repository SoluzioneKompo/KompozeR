/**
 * Credenziali dell'utente ADMIN usato dagli e2e.
 *
 * Lette dallo stesso DEVUSER.json che il seed di authenticationService usa per
 * creare l'utente (globalSetup), così test e seed restano sempre allineati.
 */
import fs   from 'fs';
import path from 'path';

const DEVUSER_PATH = path.resolve(__dirname, '..', '..', 'backend', 'authenticationService', 'DEVUSER.json');

function readDevUser(): { username: string; password: string } {
  const raw = fs.readFileSync(DEVUSER_PATH, 'utf-8');
  // Stesso trattamento del seed: rimuove eventuali commenti // prima del parse.
  const parsed = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;
  const { username, password } = parsed;
  if (typeof username !== 'string' || typeof password !== 'string') {
    throw new Error(`[e2e] ${DEVUSER_PATH}: username e password devono essere stringhe`);
  }
  return { username, password };
}

export const ADMIN_CREDENTIALS = readDevUser();
