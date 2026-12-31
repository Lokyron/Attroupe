import { CaretDown, Check } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { GoogleButton } from '../screens/guest/common.tsx'
import { Wordmark } from '../ui/logo.tsx'
import { Crowd, sirop } from '../ui/people.tsx'
import { INES, JADE, LOU, MALO, NOA, REMI, SAM, TOI, ZOE } from './bande.ts'
import { Frame, TryAccounts, TryDate, TryList } from './Essais.tsx'
import pcAccueil from './vitrine/pc-accueil.webp'
import pcAgenda from './vitrine/pc-agenda.webp'
import pcMessages from './vitrine/pc-messages.webp'
import telPhotos from './vitrine/tel-photos.webp'
import telSoiree from './vitrine/tel-soiree.webp'
import './vitrine.css'

// Page de présentation, vue seulement sur ordinateur et sans être connecté. Le téléphone garde screens/guest/Welcome.tsx.

function Phone({ src, alt, eager }: { src: string; alt: string; eager?: boolean }) {
  return <Frame><img src={src} alt={alt} width={780} height={1688} loading={eager ? 'eager' : 'lazy'} /></Frame>
}
function Desk({ src, alt, eager }: { src: string; alt: string; eager?: boolean }) {
  return <div className="vt-pc"><div className="vt-barre" aria-hidden="true"><i /><i /><i /><span>attroupe.fr</span></div><img src={src} alt={alt} width={2000} height={1250} loading={eager ? 'eager' : 'lazy'} /></div>
}
const Join = ({ google }: { google?: boolean }) => <div className="vt-actions"><Link className="btn pastis" to="/inscription">Créer mon compte</Link><Link className="btn vt-contour" to="/connexion">J’ai déjà un compte</Link>{google && <GoogleButton />}</div>
const Text = ({ title, children }: { title: string; children: ReactNode }) => <div className="vt-texte"><h3>{title}</h3>{children}</div>

type Answer = 'yes' | 'maybe' | 'no'
const ANSWERS: [Answer, string][] = [['yes', 'Je viens'], ['maybe', 'Peut-être'], ['no', 'Pas là']]
/** Le billet de la soirée, en vrai : répondre fait entrer ou sortir le visiteur de la bande. */
function Ticket() {
  const [answer, setAnswer] = useState<Answer | null>(null); const band = [MALO, SAM, NOA, JADE, REMI, LOU], coming = answer === 'yes'
  return <div className="vt-billet">
    <div><h4>Raclette chez Malo</h4><p>Samedi, 19 h 30, 14 rue des Lilas</p></div>
    <div className="vt-reponses" role="group" aria-label="Ta réponse, pour essayer">{ANSWERS.map(([value, label]) => <button key={value} type="button" className="btn" aria-pressed={answer === value} onClick={() => setAnswer(value)}>{answer === value && <Check size={20} weight="bold" />}{label}</button>)}</div>
    <p className="vt-compte" aria-live="polite"><strong>{band.length + Number(coming)}</strong> {coming ? 'attendus, dont toi' : answer === 'maybe' ? 'attendus, et toi peut-être' : answer === 'no' ? 'attendus, une autre fois alors' : 'attendus'}</p>
    <Crowd people={coming ? [...band, TOI] : band} size={84} avoid="pastis" />
  </div>
}

const MORE: [string, string][] = [
  ['Plusieurs bandes, sans mélange', 'La coloc, le foot, les amis d’enfance\u00a0: chaque groupe a sa couleur, ses soirées et ses comptes. Personne ne voit ceux des autres.'],
  ['Dans le magasin, sans réseau', 'Tes listes restent lisibles et tu coches quand même. Tout se met à jour dès que le réseau revient.'],
  ['Prévenu quand ça te concerne', 'Une date fixée, une tâche confiée, une dépense ajoutée. Tu choisis ce qui mérite une notification.'],
  ['Dans ton agenda habituel', 'Abonne le calendrier de ton téléphone à tes soirées\u00a0: elles s’y ajoutent et se corrigent toutes seules.'],
  ['Des tâches avec un nom dessus', 'Réserver le chalet, emprunter un deuxième appareil\u00a0: quelqu’un s’en charge, et tout le monde sait qui.'],
  ['Ni publicité, ni pistage', 'Tu peux télécharger tes données ou supprimer ton compte quand tu veux, depuis ton profil.'],
]
const QUESTIONS: [string, string][] = [
  ['Mes amis doivent-ils créer un compte\u00a0?', 'Oui, chacun a le sien. Tu envoies un lien à la bande, chacun s’inscrit et arrive directement dans ton groupe.'],
  ['Il faut télécharger une application\u00a0?', 'Non. Attroupe s’ouvre dans le navigateur, sur ordinateur comme sur téléphone. Sur le téléphone, tu peux ensuite l’ajouter à l’écran d’accueil\u00a0: elle s’ouvre alors comme les autres applis.'],
  ['L’argent passe par Attroupe\u00a0?', 'Non. Attroupe calcule qui doit combien à qui. Vous vous remboursez comme d’habitude, puis tu touches «\u00a0C’est réglé\u00a0».'],
  ['Qui voit nos photos et nos messages\u00a0?', 'Les membres du groupe. Un groupe n’apparaît nulle part et on n’y entre que sur invitation.'],
]

export default function Vitrine() {
  const page = useRef<HTMLDivElement>(null)
  // C'est ce bloc qui défile, pas la page : sans le focus, espace et flèches ne feraient rien.
  useEffect(() => { page.current?.focus({ preventScroll: true }) }, [])
  const jump = (id: string) => (e: React.MouseEvent) => { e.preventDefault(); const t = document.getElementById(id)!; t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); t.focus({ preventScroll: true }) }
  return (
    <div className="vt" ref={page} tabIndex={-1}>
      <header className="vt-tete"><div className="vt-large"><Wordmark size={28} />
        <nav aria-label="Sur cette page"><a href="#soiree" onClick={jump('soiree')}>Comment ça marche</a><a href="#plus" onClick={jump('plus')}>Tout le reste</a><a href="#questions" onClick={jump('questions')}>Questions</a></nav>
        <Link className="vt-entrer" to="/connexion">Me connecter</Link></div></header>
      <main>
        <section className="vt-hero">
          <div className="vt-large"><div className="vt-accroche"><h1>La prochaine soirée de la bande commence ici.</h1>
            <p>Trouver une date, savoir qui vient, se répartir les courses, faire les comptes et garder les photos. Tout au même endroit, entre amis.</p><Join google /></div>
            <div className="vt-scene"><Desk eager src={pcAccueil} alt="L’accueil d’Attroupe sur ordinateur&nbsp;: la prochaine soirée, les listes en cours et ce qu’il reste à faire." /><Phone eager src={telSoiree} alt="La page de la raclette sur téléphone&nbsp;: la date, le lieu et les personnes qui viennent." /></div></div>
          <div className="vt-bande" aria-hidden="true"><Crowd people={[ZOE, MALO, JADE, SAM]} size={104} /><Crowd people={[NOA, REMI, INES]} size={104} /></div>
        </section>

        <section id="soiree" tabIndex={-1} className="vt-intro"><div className="vt-large"><h2>Prenons une raclette. Voilà comment elle passe de l’idée au souvenir.</h2></div></section>
        <section className="vt-acte vt-gauche" style={sirop('cassis')}><div className="vt-large">
          <div className="vt-pose vt-vif"><TryDate /><div className="vt-voisins" aria-hidden="true"><Crowd people={[MALO, INES]} size={96} avoid="cassis" /></div></div>
          <Text title="On se met d’accord sur une date"><p>Propose deux ou trois soirs, chacun répond oui, peut-être ou non. La date en tête se voit tout de suite. Vote sur le téléphone&nbsp;: ta voix peut tout faire basculer.</p><p>Un bouton, et le sondage devient une soirée. Ceux qui avaient dit oui y sont déjà.</p></Text>
        </div></section>
        <section className="vt-acte vt-essai" style={sirop('pastis')}><div className="vt-large">
          <Text title="On sait qui vient"><p>Chaque personne qui répond «&nbsp;Je viens&nbsp;» entre dans la bande, debout au bas du billet. Essaie.</p></Text><Ticket />
        </div></section>
        <section className="vt-acte" style={sirop('menthe')}><div className="vt-large">
          <Text title="Chacun prend quelque chose"><p>Fini les quatre paquets de chips et zéro fromage&nbsp;: tu touches «&nbsp;Je prends&nbsp;», et ton nom s’affiche pour tout le monde. Essaie, il reste le vin à prendre.</p><p>Ta liste est déjà dans tes notes&nbsp;? Colle-la, Attroupe sépare les articles et les quantités.</p></Text>
          <div className="vt-pose vt-vif"><TryList /></div>
        </div></section>
        <section className="vt-acte vt-clair vt-ecran"><div className="vt-large">
          <Text title="La discussion reste avec la soirée"><p>Chaque soirée a son fil. L’adresse et le covoiturage ne se perdent plus entre deux vidéos de chat.</p></Text>
          <Desk src={pcMessages} alt="La messagerie sur ordinateur, avec la discussion de la raclette ouverte." />
        </div></section>
        <section className="vt-acte vt-gauche" style={sirop('curacao')}><div className="vt-large">
          <div className="vt-pose vt-vif"><TryAccounts /></div>
          <Text title="Les comptes tombent juste"><p>Note qui a payé quoi, à parts égales ou non. Attroupe calcule qui rembourse qui, sans détour inutile.</p><p>Quand c’est rendu, tu touches «&nbsp;C’est réglé&nbsp;». Personne n’a à relancer personne. Essaie de remettre tout le monde à zéro.</p></Text>
        </div></section>
        <section className="vt-acte" style={sirop('peche')}><div className="vt-large">
          <Text title="Les photos ne restent pas dans dix téléphones"><p>Un album par soirée, où chacun dépose les siennes. L’année suivante, il remonte à l’accueil.</p></Text>
          <div className="vt-pose"><Phone src={telPhotos} alt="Les albums du groupe&nbsp;: un week-end à la neige, trois jours en Ardèche, une crémaillère." /><div className="vt-voisins" aria-hidden="true"><Crowd people={[ZOE, JADE]} size={96} avoid="peche" /></div></div>
        </div></section>

        <section className="vt-acte vt-nuit vt-ecran"><div className="vt-large">
          <Text title="Et toutes tes bandes dans un seul agenda"><p>Une couleur par groupe, tes rendez-vous perso à côté. Tu vois d’un coup d’œil le samedi encore libre.</p></Text>
          <Desk src={pcAgenda} alt="L’agenda du mois sur ordinateur, avec les événements de quatre groupes, chacun dans sa couleur." />
        </div></section>

        <section id="plus" tabIndex={-1} className="vt-plus"><div className="vt-large"><h2>Tout le reste</h2><dl>{MORE.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></div></section>
        <section id="questions" tabIndex={-1} className="vt-questions"><div className="vt-large"><h2>Avant de te lancer</h2><div>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}<CaretDown size={22} weight="bold" /></summary><p>{a}</p></details>)}</div></div></section>
        <section className="vt-fin"><div className="vt-large"><h2>Il ne manque plus que la bande.</h2><Join /></div>
          <div className="vt-foule" aria-hidden="true"><Crowd people={[LOU, SAM, NOA, INES, MALO, ZOE, JADE, REMI]} size={150} /></div></section>
      </main>
    </div>
  )
}
