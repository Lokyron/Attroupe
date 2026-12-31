// Crée un administrateur de la plateforme, ou lui donne un nouveau mot de passe s'il existe déjà.
// Dans le conteneur : docker exec -it attroupe-mobile node server/admin.ts <e-mail>
import { randomInt } from 'node:crypto'
import { hashPassword } from './lib/crypto.ts'
import { db, get, insert, now, run, uid, update } from './lib/db.ts'

const [login = '', option, value = ''] = process.argv.slice(2).map((x) => x.trim())
const stop = (text: string): never => { console.error(text); process.exit(1) }
const email = (x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)
if (!login || (option && !['--email', '--sans-2fa'].includes(option))) stop('Usage :\n  node server/admin.ts <e-mail>                        crée un administrateur, ou lui donne un nouveau mot de passe\n  node server/admin.ts <e-mail> --email <nouvel e-mail>  change son adresse, garde son mot de passe\n  node server/admin.ts <e-mail> --sans-2fa             arrête la double authentification (téléphone perdu)')
const known = get('SELECT id FROM admins WHERE login = ?', login)
if (option) {
  if (!known) stop(`Aucun administrateur ${login}.`)
  if (option === '--email') { if (!email(value)) stop('Cette adresse e-mail est incorrecte.'); update('admins', { login: value.toLowerCase() }, 'id = ?', known!.id); console.log(`Adresse changée : ${value.toLowerCase()}. Le mot de passe reste le même.`) }
  else { update('admins', { totp_enc: null, totp_pending_enc: null, totp_step: null, recovery_json: null }, 'id = ?', known!.id); console.log('Double authentification arrêtée. Le mot de passe reste le même.') }
  db.close(); process.exit(0)
}
if (!known && !email(login)) stop('Donne une adresse e-mail.')
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789' // sans les signes qui se confondent
const password = Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
const password_hash = await hashPassword(password)
if (known) { update('admins', { password_hash, invite_hash: null, invite_until: null }, 'id = ?', known.id); run('DELETE FROM admin_sessions WHERE admin_id = ?', known.id) }
else insert('admins', { id: uid(), login: login.toLowerCase(), password_hash, created_at: now() })
console.log(`${known ? 'Nouveau mot de passe' : 'Administrateur créé'}\n  E-mail       : ${login}\n  Mot de passe : ${password}\nIl ne sera plus affiché. Tu peux le changer dans l'espace administrateur, à l'adresse /admin.`)
db.close()
