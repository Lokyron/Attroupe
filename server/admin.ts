// Crée un administrateur de la plateforme, ou lui donne un nouveau mot de passe s'il existe déjà.
// Dans le conteneur : docker exec -it attroupe-mobile node server/admin.ts <identifiant>
import { randomInt } from 'node:crypto'
import { hashPassword } from './lib/crypto.ts'
import { db, get, insert, now, run, uid, update } from './lib/db.ts'

const login = process.argv[2]?.trim() ?? ''
if (!/^[\w.-]{3,30}$/.test(login)) { console.error('Usage : node server/admin.ts <identifiant>   (3 à 30 lettres, chiffres, points ou tirets)'); process.exit(1) }
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789' // sans les signes qui se confondent
const password = Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
const known = get('SELECT id FROM admins WHERE login = ?', login), password_hash = await hashPassword(password)
if (known) { update('admins', { password_hash }, 'id = ?', known.id); run('DELETE FROM admin_sessions WHERE admin_id = ?', known.id) }
else insert('admins', { id: uid(), login, password_hash, created_at: now() })
console.log(`${known ? 'Nouveau mot de passe' : 'Administrateur créé'}\n  Identifiant  : ${login}\n  Mot de passe : ${password}\nIl ne sera plus affiché. Tu peux le changer dans l'espace administrateur, à l'adresse /admin.`)
db.close()
