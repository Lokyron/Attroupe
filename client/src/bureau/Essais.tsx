import { CaretLeft, Check, Plus, Tilde, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { money } from '../lib/format.ts'
import '../screens/plan/plan.css'
import { Avatar, Crowd, sirop, type Person } from '../ui/people.tsx'
import { INES, JADE, MALO, NOA, REMI, SAM, TOI, ZOE } from './bande.ts'

// Trois téléphones à essayer dans la page de présentation. Mêmes styles que les vrais écrans, mais tout reste dans la page : rien n'est envoyé ni gardé.

export function Frame({ children }: { children: ReactNode }) {
  return <div className="vt-tel">{children}<span className="vt-etat" aria-hidden="true"><b>19:30</b><i /></span></div>
}
function Mini({ label, title, sub, footer, said, children }: { label: string; title: string; sub: string; footer: ReactNode; said: string; children: ReactNode }) {
  return <Frame><div className="vt-mini" role="group" aria-label={`${label}, à essayer`} style={sirop('pastis')}>
    <div className="tete sirop"><span className="rond" aria-hidden="true"><CaretLeft size={26} weight="bold" /></span><div><strong>{title}</strong><span>{sub}</span></div></div>
    {children}<div className="pied">{footer}</div><span className="sr" role="status">{said}</span>
  </div></Frame>
}

// ---------- La date : une voix suffit à faire basculer le résultat
type Vote = 'yes' | 'maybe' | 'no'
const VOTES = [['yes', 'Oui', Check], ['maybe', 'Peut-être', Tilde], ['no', 'Non', X]] as const
const DATES = [
  { id: 'v8', short: 'Ven. 8 janv., 19 h 30', long: 'Vendredi 8 janvier', yes: [MALO, NOA, ZOE, JADE], maybe: 1 },
  { id: 's9', short: 'Sam. 9 janv., 19 h 30', long: 'Samedi 9 janvier', yes: [MALO, SAM, NOA, REMI], maybe: 2 },
  { id: 'v15', short: 'Ven. 15 janv., 19 h 30', long: 'Vendredi 15 janvier', yes: [REMI, INES], maybe: 1 },
]
export function TryDate() {
  const [mine, setMine] = useState<Record<string, Vote | undefined>>({}); const [fixed, setFixed] = useState(false)
  const rows = DATES.map((d) => ({ ...d, yes: mine[d.id] === 'yes' ? [...d.yes, TOI] : d.yes, maybe: d.maybe + Number(mine[d.id] === 'maybe') }))
  // Même règle que l'appli : oui compte 2, peut-être 1, puis le nombre de oui.
  const best = [...rows].sort((a, b) => b.yes.length * 2 + b.maybe - a.yes.length * 2 - a.maybe || b.yes.length - a.yes.length)[0]!
  const voters = 7 + Number(Object.values(mine).some(Boolean))
  if (fixed) return <Mini label="La soirée" title="Raclette chez Malo" sub="Les Tabourets" said={`Soirée créée, ${best.long}, ${best.yes.length} personnes attendues.`} footer={<button type="button" className="vt-large-btn creux" onClick={() => setFixed(false)}>Revenir au sondage</button>}>
    <div className="vt-fixe sirop"><h4>Raclette chez Malo</h4><p>{best.long}, 19 h 30</p><Crowd people={best.yes} size={58} avoid="pastis" /></div>
    <div className="vt-corps"><h5>{best.yes.length} personnes attendues</h5><p>{best.yes.includes(TOI) ? 'Tu avais dit oui, tu y es déjà.' : 'Ceux qui avaient dit oui y sont déjà.'} Le reste de la bande est prévenu.</p></div>
  </Mini>
  return <Mini label="Le sondage" title="La raclette, on la fait quand ?" sub="Les Tabourets" said={`En tête : ${best.long}, ${best.yes.length} oui.`} footer={<button type="button" className="vt-large-btn" onClick={() => setFixed(true)}>En faire une soirée</button>}>
    <div className="vt-corps"><h5>La raclette, on la fait quand&nbsp;?</h5><p className="doux">Un clic vote, un deuxième retire ton vote. Proposé par Malo, {voters} votants.</p>
      <ul className="bloc">{rows.map((d) => { const top = d.id === best.id; return <li key={d.id} className={`plan-option${top ? ' sirop' : ''}`}>
        <div className="pousse"><h5>{d.short}</h5><span className="bilan">{top && <strong>En tête, </strong>}{d.yes.length} oui{d.maybe ? `, ${d.maybe} peut-être` : ''}</span>
          <span className="plan-faces" aria-hidden="true">{d.yes.map((p) => <Avatar key={p.displayName} person={p} size={26} avoid={top ? 'pastis' : undefined} />)}</span></div>
        <div className="plan-vote" role="group" aria-label={`Ton vote pour ${d.long}`}>{VOTES.map(([v, label, Icon]) => <button key={v} type="button" aria-label={label} aria-pressed={mine[d.id] === v} onClick={() => setMine({ ...mine, [d.id]: mine[d.id] === v ? undefined : v })}><Icon size={22} weight="bold" /></button>)}</div>
      </li> })}</ul></div>
  </Mini>
}

// ---------- Les courses
interface Item { id: number; label: string; quantity?: string; by?: Person; done?: boolean }
const ITEMS: Item[] = [
  { id: 1, label: 'Pommes de terre', quantity: '3 kg', by: SAM }, { id: 2, label: 'Vin blanc de Savoie', quantity: '4 bouteilles' }, { id: 3, label: 'Cornichons', quantity: '2 bocaux' }, { id: 4, label: 'Salade verte' },
  { id: 5, label: 'Option sans porc pour Inès', by: INES }, { id: 6, label: 'Fromage à raclette', quantity: '1,6 kg', by: MALO, done: true }, { id: 7, label: 'Charcuterie', quantity: 'pour 8', by: NOA, done: true },
]
export function TryList() {
  const [items, setItems] = useState(ITEMS); const [text, setText] = useState(''); const body = useRef<HTMLDivElement>(null)
  const set = (id: number, x: Partial<Item>) => setItems(items.map((i) => (i.id === id ? { ...i, ...x } : i)))
  const done = items.filter((i) => i.done).length, free = items.filter((i) => !i.by && !i.done).length, todo = items.filter((i) => !i.done)
  const add = (e: FormEvent) => { e.preventDefault(); const label = text.trim(); if (!label) return; setItems([...items, { id: Math.max(...items.map((i) => i.id)) + 1, label }]); setText('') }
  const count = items.length
  // L'article ajouté se place après ceux qui restent à prendre : on le montre, sans bouger la page autour.
  useEffect(() => { if (count > ITEMS.length) { const b = body.current!, row = b.querySelectorAll<HTMLElement>('li:not(.plan-fait)'); b.scrollTop = Math.max(0, row[row.length - 1]!.offsetTop - b.clientHeight + 90) } }, [count])
  return <Mini label="La liste des courses" title="Courses raclette" sub="Raclette chez Malo" said={`${done} sur ${count} prêts, ${free} à prendre.`} footer={
    <form className="plan-rafale" onSubmit={add}><input className="saisie" aria-label="Ajouter un article" placeholder="Ajouter un article" value={text} maxLength={40} autoComplete="off" onChange={(e) => setText(e.target.value)} /><button type="submit" className="rond" aria-label="Ajouter" disabled={!text.trim() || count > 14}><Plus size={24} weight="bold" /></button></form>}>
    <div className="vt-corps" ref={body}><div><strong>{done === count ? 'Tout est prêt' : `${done} sur ${count} prêts`}</strong>{free > 0 && <span className="doux">, {free} à prendre</span>}<span className="plan-avance vt-avance"><i style={{ width: `${(done / count) * 100}%` }} /></span></div>
      <ul className="bloc">{[...todo, ...items.filter((i) => i.done)].map((i) => { const mine = i.by === TOI; return <li key={i.id} className={`vt-article${i.done ? ' plan-fait' : ''}`}>
        <button type="button" className="plan-coche" role="checkbox" aria-checked={!!i.done} aria-label={`${i.label}, prêt`} onClick={() => set(i.id, { done: !i.done })}><i>{i.done && <Check size={18} weight="bold" />}</i></button>
        <span className="plan-nom"><strong>{i.label}</strong>{i.quantity && <span>{i.quantity}</span>}</span>
        {i.by && !mine ? <span className="plan-pris"><Avatar person={i.by} size={30} /><span className="sr">Pris par </span>{i.by.displayName}</span>
          : (!i.done || mine) && <button type="button" className="plan-prends" aria-pressed={mine} aria-label={mine ? `${i.label}, pour moi` : `Je prends ${i.label}`} onClick={() => set(i.id, { by: mine ? undefined : TOI })}>{mine ? <><Check size={16} weight="bold" />Pour moi</> : 'Je prends'}</button>}
      </li> })}</ul></div>
  </Mini>
}

// ---------- Les comptes
interface Debt { from: Person; to: Person; amount: number }
const DEBTS: Debt[] = [{ from: ZOE, to: TOI, amount: 3090 }, { from: INES, to: SAM, amount: 3090 }, { from: REMI, to: MALO, amount: 1304 }, { from: NOA, to: TOI, amount: 826 }, { from: REMI, to: JADE, amount: 237 }, { from: NOA, to: SAM, amount: 167 }]
const ALL = [TOI, ZOE, INES, REMI, NOA, SAM, MALO, JADE], SPENT = 29010, PRICES = [1600, 2400, 4800]
const euros = (n: number) => money(n, 'EUR')
/** Une dépense payée par le visiteur, partagée entre les huit : on refait les virements depuis les soldes, comme le serveur. */
function withExpense(debts: Debt[], amount: number): Debt[] {
  const left = ALL.map((who) => ({ who, net: debts.reduce((n, d) => n + (d.to === who ? d.amount : 0) - (d.from === who ? d.amount : 0), who === TOI ? amount : 0) - amount / ALL.length })), out: Debt[] = []
  for (;;) {
    left.sort((a, b) => b.net - a.net); const to = left[0]!, from = left.at(-1)!
    if (to.net <= 0 || from.net >= 0) return out
    const paid = Math.min(to.net, -from.net); out.push({ from: from.who, to: to.who, amount: paid }); to.net -= paid; from.net += paid
  }
}
export function TryAccounts() {
  const [now, setNow] = useState({ debts: DEBTS, spent: SPENT }); const [before, setBefore] = useState<{ state: typeof now; text: string } | null>(null); const [adding, setAdding] = useState(false); const [price, setPrice] = useState(2400)
  const sheet = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null)
  const owed = now.debts.reduce((n, d) => n + (d.to === TOI ? d.amount : 0) - (d.from === TOI ? d.amount : 0), 0)
  const change = (next: typeof now, text: string) => { setBefore({ state: now, text }); setNow(next); setAdding(false); body.current?.focus({ preventScroll: true }) }
  const settle = (d: Debt) => change({ ...now, debts: now.debts.filter((x) => x !== d) }, `${euros(d.amount)} réglés`)
  useEffect(() => { if (adding) sheet.current?.focus({ preventScroll: true }) }, [adding])
  const net = owed > 0 ? `On te doit ${euros(owed)}` : owed < 0 ? `Tu dois ${euros(-owed)}` : 'Tu es quitte'
  return <Mini label="Les comptes" title="Comptes" sub="Les Tabourets" said={`${before ? `${before.text}. ` : ''}${net}.`} footer={<button type="button" className="vt-large-btn" onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Ajouter une dépense</button>}>
    <div className="vt-corps" ref={body} tabIndex={-1}><div><strong className={`vt-solde num${owed > 0 ? ' ok' : owed < 0 ? ' alerte' : ''}`}>{net}</strong><span className="doux petit num">{euros(now.spent)} dépensés au total</span></div>
      <h5>Pour être quittes</h5>
      {now.debts.length ? <ul className="bloc">{now.debts.map((d) => { const mine = d.to === TOI || d.from === TOI; return <li key={d.from.displayName + d.to.displayName} className="rang"><Avatar person={d.from} size={36} /><span className="pousse"><strong className="num">{euros(d.amount)}</strong><span className="detail">{d.from === TOI ? 'Tu dois' : `${d.from.displayName} doit`} à {d.to === TOI ? 'toi' : d.to.displayName}</span></span>
        <button type="button" className={`vt-regle${mine ? ' moi' : ''}`} aria-label={`C’est réglé, ${d.from.displayName} à ${d.to.displayName}`} onClick={() => settle(d)}>C’est réglé</button></li> })}</ul>
        : <div className="bloc vt-quittes"><Crowd people={ALL} size={36} /><strong>Plus personne ne doit rien.</strong><button type="button" className="vt-regle" onClick={() => { setNow({ debts: DEBTS, spent: SPENT }); setBefore(null); body.current?.focus({ preventScroll: true }) }}>Recommencer</button></div>}
    </div>
    {before && !adding && now.debts.length > 0 && <div className="vt-eclair"><span>{before.text}</span><button type="button" onClick={() => { setNow(before.state); setBefore(null); body.current?.focus({ preventScroll: true }) }}>Annuler</button></div>}
    {adding && <><button type="button" className="voile" aria-label="Fermer" tabIndex={-1} onClick={() => setAdding(false)} /><div className="feuille vt-feuille" ref={sheet} tabIndex={-1} role="group" aria-label="Nouvelle dépense" onKeyDown={(e) => { if (e.key === 'Escape') { setAdding(false); body.current?.focus({ preventScroll: true }) } }}>
      <h4>Tu as payé le dessert</h4><div className="segments" role="group" aria-label="Montant">{PRICES.map((p) => <button key={p} type="button" aria-pressed={price === p} onClick={() => setPrice(p)}>{euros(p)}</button>)}</div>
      <p className="doux">Partagé entre les huit, {euros(price / ALL.length)} chacun.</p><button type="button" className="vt-large-btn" onClick={() => change({ debts: withExpense(now.debts, price), spent: now.spent + price }, 'Dépense ajoutée')}>Ajouter</button></div></>}
  </Mini>
}
