import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { AdminLive, AdminStats, StatSeries } from '../../../shared/api.ts'
import { api, type ApiFailure } from '../lib/api.ts'
import { Bars, daily, nb, pct, Ranking } from './charts.tsx'
import { Choice, Page, Problem, stamp, Wait } from './parts.tsx'

const SPANS = [{ value: '7', label: '7 jours' }, { value: '30', label: '30 jours' }, { value: '90', label: '90 jours' }, { value: '365', label: '1 an' }] as const
type Span = (typeof SPANS)[number]['value']
const size = (b: number) => { const u = ['o', 'Ko', 'Mo', 'Go', 'To']; let i = 0; while (b >= 1000 && i < 4) { b /= 1000; i++ } return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: b < 10 && i ? 1 : 0 }).format(b)} ${u[i]}` }
const change = (s: Pick<StatSeries, 'period' | 'previous'>) => {
  if (!s.previous) return s.period ? 'Rien avant' : 'Stable'
  const r = (s.period - s.previous) / s.previous
  return Math.abs(r) < .005 ? 'Stable' : new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0, signDisplay: 'always' }).format(r)
}
const Fact = ({ label, value, note }: { label: string; value: string; note?: string }) => <div><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>

export function Dashboard({ live }: { live?: AdminLive }) {
  const [span, setSpan] = useState<Span>('30'); const [shown, setShown] = useState('actifs')
  const q = useQuery<AdminStats, ApiFailure>({ queryKey: ['admin', 'stats', span], queryFn: () => api('GET', `/admin/stats?jours=${span}`), refetchInterval: 60_000, placeholderData: keepPreviousData })
  const s = q.data
  if (q.isPending) return <Page title="Tableau de bord"><Wait /></Page>
  if (!s) return <Page title="Tableau de bord"><Problem error={q.error!} retry={() => void q.refetch()} /></Page>
  const users = live?.users ?? s.online.users, screens = live?.screens ?? s.online.screens
  const extra: (Omit<StatSeries, 'total' | 'period' | 'previous'> & { peak: number; unit: string })[] = [
    { key: 'actifs', label: 'Comptes venus dans la journée', values: s.actives, peak: Math.max(...s.actives), unit: 'comptes venus' },
    { key: 'simultanes', label: 'Personnes en même temps', values: s.peaks, peak: Math.max(...s.peaks), unit: 'personnes en même temps' },
  ]
  const peak = extra.find((e) => e.key === shown), picked = peak ?? s.series.find((x) => x.key === shown)!
  const created = s.series.find((x) => x.key === 'comptes')!, word = SPANS.find((x) => x.value === span)!.label
  return (
    <Page title="Tableau de bord" actions={<Choice label="Période" value={span} onChange={setSpan} options={SPANS} />}>
      <section className="adm-direct" aria-label="En ce moment">
        <div><p className="adm-geant">{nb(users)}</p><p><strong>{users > 1 ? 'personnes en ligne' : 'personne en ligne'}</strong><br />sur {nb(screens)} {screens > 1 ? 'écrans' : 'écran'}, en ce moment</p></div>
        <div><h2>Connexions simultanées, dernières 24 h</h2><Bars height={96} unit="en même temps" data={s.last24.map((h, i) => ({ label: `vers ${new Date(`${h.at}:00:00Z`).getHours()} h`, tick: i % 6 === 5 ? `${new Date(`${h.at}:00:00Z`).getHours()} h` : undefined, value: h.users }))} /></div>
      </section>

      <dl className="adm-cles">
        <Fact label="Comptes" value={nb(s.accounts.total)} note={`dont ${nb(created.period)} ${created.period > 1 ? 'nouveaux' : 'nouveau'} en ${word}`} />
        <Fact label="Venus aujourd’hui ou hier" value={nb(s.accounts.active1)} />
        <Fact label="Venus en 7 jours" value={nb(s.accounts.active7)} />
        <Fact label="Venus en 30 jours" value={nb(s.accounts.active30)} />
        <Fact label="Groupes" value={nb(s.groups.total)} note={`dont ${nb(s.groups.active)} ${s.groups.active > 1 ? 'actifs' : 'actif'} en ${word}`} />
        <Fact label="Taille moyenne" value={s.groups.averageSize === null ? '0' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(s.groups.averageSize)} note="membres par groupe" />
      </dl>

      <section>
        <h2>{picked.label}</h2>
        {peak && s.measuredSince && s.days[0]! < s.measuredSince && <p className="doux">Mesuré depuis le {stamp(s.measuredSince, false)}. Avant cette date, rien n’était enregistré.</p>}
        <Bars key={shown} data={daily(s.days, picked.values, peak ? 'max' : 'sum')} unit={peak?.unit ?? picked.label.toLowerCase()} />
        <div className="adm-table"><table>
          <thead><tr><th>Mesure, à choisir pour l’afficher</th><th className="n">Sur {word}</th><th className="n">Avant</th><th className="n">Évolution</th><th className="n">Depuis le début</th></tr></thead>
          <tbody>
            {extra.map((e) => <tr key={e.key} data-choisi={shown === e.key || undefined}><td><button type="button" aria-pressed={shown === e.key} onClick={() => setShown(e.key)}>{e.label}</button></td><td className="n">{nb(e.peak)} au plus</td><td /><td /><td /></tr>)}
            {s.series.map((x) => <tr key={x.key} data-choisi={shown === x.key || undefined}><td><button type="button" aria-pressed={shown === x.key} onClick={() => setShown(x.key)}>{x.label}</button></td><td className="n">{nb(x.period)}</td><td className="n doux">{nb(x.previous)}</td><td className="n">{change(x)}</td><td className="n">{nb(x.total)}</td></tr>)}
          </tbody>
        </table></div>
      </section>

      <div className="adm-duo">
        <section><h2>Heures d’activité</h2><p className="doux">Tout ce qui est créé dans les groupes, sur {word}, heure de Paris.</p><Bars height={130} unit="créations" data={s.hours.map((value, h) => ({ label: `entre ${h} h et ${h + 1} h`, tick: h % 6 ? undefined : `${h} h`, value }))} /></section>
        <section><h2>Fonctions utilisées</h2><p className="doux">Nombre de groupes qui s’en sont servis sur {word}, parmi {nb(s.groups.total)}.</p><Ranking max={s.groups.total} rows={s.adoption.map((a) => ({ label: a.label, value: a.groups }))} /></section>
      </div>
      <div className="adm-duo trois">
        <section><h2>Taille des groupes</h2><Ranking rows={s.groups.sizes.map((x) => ({ label: x.label, value: x.count }))} /></section>
        <section><h2>Appareils</h2><p className="doux">Comptes vus en 30 jours, par appareil.</p>{s.devices.length ? <Ranking rows={s.devices.map((x) => ({ label: x.label, value: x.count }))} /> : <p>Aucun appareil récent.</p>}</section>
        <section><h2>Taux</h2><dl className="adm-lignes">
          <Fact label="Reviennent après leur premier mois" value={pct(s.accounts.returning)} /><Fact label="Viennent chaque jour, parmi les venus du mois" value={pct(s.accounts.stickiness)} />
          <Fact label="Font partie d’un groupe" value={pct(s.accounts.withGroup)} /><Fact label="Adresse confirmée" value={pct(s.accounts.verified)} /><Fact label="Connexion Google liée" value={pct(s.accounts.google)} />
          <Fact label="Notifications activées sur un appareil" value={pct(s.accounts.withPush)} /><Fact label={`Notifications lues, sur ${word}`} value={pct(s.engagement.notificationsRead)} />
          <Fact label="Invitations acceptées" value={pct(s.engagement.invitationsAccepted)} /><Fact label="Articles de liste cochés" value={pct(s.engagement.itemsDone)} /><Fact label="Tâches terminées" value={pct(s.engagement.tasksDone)} />
        </dl></section>
      </div>
      <section><h2>Serveur</h2><dl className="adm-cles">
        <Fact label="Base de données" value={size(s.system.databaseBytes)} /><Fact label="Photos et fichiers" value={size(s.system.filesBytes)} note={`${nb(s.system.files)} fichiers`} /><Fact label="Place libre" value={size(s.system.freeBytes)} />
        <Fact label="Mémoire utilisée" value={size(s.system.memoryBytes)} /><Fact label="Erreurs" value={nb(s.system.errors)} note="depuis le démarrage" /><Fact label="Démarré" value={stamp(s.system.startedAt)} />
      </dl></section>
    </Page>
  )
}
