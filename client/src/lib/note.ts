// Note collée → articles. Des règles, pas de devinette : dans le doute, la ligne reste entière.
export interface NoteLine { /** La ligne sans sa puce, avant de séparer la quantité. */ raw: string; label: string; quantity: string | null; /** Déjà cochée dans la note. */ checked: boolean; /** « Courses : » ou « # Courses ». */ heading: boolean }

const NUM = String.raw`(?:\d{1,3}(?:[.,]\d{1,3})?(?:\s*(?:[/-]|à|ou)\s*\d{1,3})?\s?[½¼¾]?|[½¼¾])`
/** Mesures : « 500 g farine » suffit. */
const MEASURE = 'kg|kilos?|g|gr|grammes?|mg|l|litres?|dl|cl|ml'
/** Contenants : au début, il faut « de » (« 3 paquets de chips »), sinon « 3 sacs poubelle » perdrait ses sacs. */
const BOX = 'paquets?|packs?|bo[iî]tes?|bouteilles?|sachets?|sacs?|bocal|bocaux|pots?|tubes?|barquettes?|tranches?|bottes?|bouquets?|briques?|canettes?|cartons?|caisses?|rouleaux?|plaquettes?|tablettes?|filets?|têtes?|gousses?|parts?|portions?|morceaux?|douzaines?|dizaines?|lots?|bidons?|flacons?|pièces?|cubis?|fûts?|verres?|bâtons?'
const END = String.raw`(?![\p{L}\p{N}])\.?`
const OF = String.raw`(?:de\s+la\s+|de\s+l['’]\s*|de\s+|d['’]\s*|du\s+|des\s+)`
const re = (s: string) => new RegExp(s, 'iu')
/** Le nombre fait partie du nom. */
const NAMES = /^(?:7\s?up|3 suisses|8\.6|5 épices|5 parfums|4 épices|4[- ]quarts?|3 fromages|4 fromages)(?![\p{L}\p{N}])/iu
/** « 3 en 1 », « 14 h dentiste », « 20 % de remise » : pas un compte d'articles. */
const NOT_COUNT = /^\d+\s*(?:en|h|heures?|ans?|€|euros?|%|°|v|w|mm|cm|m)(?![\p{L}])/iu

const FRONT = [
  re(`^(${NUM}\\s*(?:${MEASURE})${END})\\s+${OF}?(\\S.*)$`),
  re(`^(${NUM}\\s*(?:${BOX})${END})\\s+${OF}(\\S.*)$`),
  re(String.raw`^(${NUM})\s*[x×]\s*(?=[^\d\s])(\S.*)$`), re(String.raw`^[x×]\s?(${NUM})\s+(\p{L}.*)$`),
  re(String.raw`^(${NUM})\s+(\p{L}.*)$`),
]
const BACK = [
  re(String.raw`^(.*\S)\s+[x×]\s?(${NUM})$`),
  re(String.raw`^(.*\S)\s*\(\s*[x×]?\s*(${NUM}(?:\s*(?:${MEASURE}|${BOX})${END})?)\s*\)$`),
  re(String.raw`^(.*\S)\s*[:=]\s*[x×]?\s*(${NUM}(?:\s*(?:${MEASURE}|${BOX})${END})?)$`),
  re(String.raw`^(.*[^\s,–-])\s*[,–-]?\s+(${NUM}\s*(?:${MEASURE}|${BOX})${END})$`),
]
/** « 50 cl » tout seul : rien à séparer. */
const ONLY_SIZE = re(`^${NUM}\\s*(?:${MEASURE})$`)
const capital = (s: string) => (/^\p{Ll}\p{Lu}/u.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1))

export function splitQuantity(text: string): { label: string; quantity: string | null } {
  const whole = { label: capital(text), quantity: null }
  const made = (label: string, quantity: string) => (/\p{L}/u.test(label) && label.length <= 200 && quantity.trim().length <= 60 ? { label: capital(label.trim()), quantity: quantity.replace(/\s+/g, ' ').trim() } : whole)
  if (!NAMES.test(text) && !ONLY_SIZE.test(text)) {
    // Le « x » final prime : « 2 L de lait x3 » est rare, « Coca 33 cl x6 » courant.
    for (const r of BACK) { const m = r.exec(text); if (m) return made(m[1]!, m[2]!) }
    if (!NOT_COUNT.test(text)) for (const r of FRONT) { const m = r.exec(text); if (m) return made(m[2]!, m[1]!) }
  }
  return whole
}
const MARK = /^(?:[-–—•*·◦▪▫‣○●►➢]+\s+|[•◦▪‣●►➢]|(\[[xX✓✔]\]|[☑✓✔✅])\s*|\[\s?\]\s*|[☐⬜□]\s*|\d{1,3}[.)]\s+)/u
export function parseNote(text: string): NoteLine[] {
  return text.split(/\r\n|[\r\n\u2028\u2029]/).flatMap((line) => {
    let s = line.replace(/\u200B|\u200C|\u200D|\uFEFF|\uFE0F/g, '').replace(/[\s\u00A0]+/g, ' ').trim(); let checked = false
    const title = /^#{1,6}\s+/.exec(s); if (title) s = s.slice(title[0].length)
    for (let m = MARK.exec(s); m; m = MARK.exec(s)) { if (m[1]) checked = true; s = s.slice(m[0].length) }
    s = s.replace(/^~~(.*)~~$/, (_, x: string) => { checked = true; return x }).replace(/^\*\*(.*)\*\*$/, '$1').trim()
    if (!/[\p{L}\p{N}]/u.test(s)) return []
    const heading = !!title || s.endsWith(':')
    return [{ raw: s, ...(heading ? { label: capital(s.replace(/\s*:$/, '')).slice(0, 200), quantity: null } : (({ label, quantity }) => ({ label: label.slice(0, 200), quantity }))(splitQuantity(s))), checked, heading }]
  })
}
/** Même article, sans tenir compte des majuscules, des accents ni du pluriel simple. Le « é » final compte : pâté et pâtes sont deux choses. */
export const sameKey = (label: string) => label.normalize('NFC').toLowerCase().replace(/é(?=s?(?!\p{L}))/gu, 'e1').normalize('NFD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w)).join(' ')
