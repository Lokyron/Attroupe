import { useEffect, useMemo, useState } from 'react';
import {
  listerDisponibilitesGroupe,
  listerMonAgenda,
  type CreneauPersonnel,
  type DisponibiliteMembre,
} from '../api/agenda-personnel';
import { listerEvenements, type Evenement } from '../api/evenements';
import { ajouterJours, aujourdhui, grilleMois, jourDeDebut, joursDe, joursDeSemaine, moisVoisin } from '../agenda/dates';
import { estMultiJours, libelleDateHoraire, libelleHoraire, libelleHoraireDansJour, libelleJour, libelleJourCourt, libelleMois, libellePlageCourte } from '../agenda/format';
import { entreesDepuisGroupe } from '../agenda/grille-semaine-groupe';
import type { EntreeGrille } from '../agenda/grille-semaine';
import { ApercuEvenementDialog, type ApercuCible } from '../components/ApercuEvenementDialog';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { useGroupe } from '../components/FournisseurGroupe';
import { GrilleSemaine } from '../components/GrilleSemaine';
import { premiereErreur } from '../hooks/etatsLecture';
import { remplacerFragment, useFragment } from '../hooks/useFragment';
import { t } from '../i18n';
import { JOURS_LISTE_DEFAUT, JOURS_LISTE_MAX, lireEtatAgenda, requeteAgenda, VUES_AGENDA, type EtatAgenda, type VueAgenda } from '../lib/etat-agenda';
import { separerFragment } from '../lib/fragment-route';
import { lienAgendaPersonnel, lienEvenement } from '../lib/liens';
import { cleAccord } from '../lib/pluriel';

type Vue = VueAgenda;

/** Fenêtre à demander au serveur : la grille affichée, élargie d'un jour (les jours sont lus dans le fuseau de l'événement, la fenêtre en UTC). */
function fenetre(vue: Vue, ancre: string, joursListe: number, passes: boolean): { du: string; au?: string } {
  if (vue === 'liste') {
    const ref = aujourdhui();
    return passes
      ? { du: ajouterJours(ref, -joursListe), au: ref }
      : { du: ref, au: ajouterJours(ref, joursListe) };
  }
  const jours = vue === 'mois' ? grilleMois(ancre).flat() : joursDeSemaine(ancre);
  return { du: ajouterJours(jours[0] ?? ancre, -1), au: ajouterJours(jours[jours.length - 1] ?? ancre, 1) };
}

function LigneEvenement({
  groupId,
  e,
  jour,
  court,
  onChoisir,
}: {
  groupId: string;
  e: Evenement;
  jour?: string | undefined;
  court?: boolean;
  onChoisir?: ((e: Evenement) => void) | undefined;
}) {
  const horaire = jour !== undefined ? libelleHoraireDansJour(e, jour) : estMultiJours(e) ? libellePlageCourte(e) : libelleHoraire(e);
  return (
    <a
      className={`evenement${e.status === 'cancelled' ? ' evenement-annule' : ''}`}
      href={lienEvenement(groupId, e.id)}
      onClick={(evt) => {
        if (onChoisir !== undefined && !evt.metaKey && !evt.ctrlKey && !evt.shiftKey && !evt.altKey && evt.button === 0) {
          evt.preventDefault();
          onChoisir(e);
        }
      }}
    >
      <time className="evenement-heure" dateTime={e.starts_at}>
        {horaire}
      </time>{' '}
      {e.title}
      {court !== true && e.created_by_name !== '' && ` · ${t('evenement.par_court', { nom: e.created_by_name })}`}
      {e.status === 'cancelled' && court !== true && ` (${t('agenda.annule')})`}
    </a>
  );
}

function LigneDisponibilite({
  d,
  monCreneau,
  onChoisirPerso,
  onChoisirDispo,
}: {
  d: DisponibiliteMembre;
  monCreneau: CreneauPersonnel | undefined;
  onChoisirPerso: (c: CreneauPersonnel) => void;
  onChoisirDispo: (d: DisponibiliteMembre) => void;
}) {
  if (monCreneau !== undefined) {
    const titre = monCreneau.title === '' ? t('agenda_perso.sans_titre') : monCreneau.title;
    return (
      <a
        className="evenement evenement-perso bordure-violet"
        href={lienAgendaPersonnel(monCreneau.id)}
        onClick={(evt) => {
          if (!evt.metaKey && !evt.ctrlKey && !evt.shiftKey && !evt.altKey && evt.button === 0) {
            evt.preventDefault();
            onChoisirPerso(monCreneau);
          }
        }}
      >
        <time className="evenement-heure" dateTime={monCreneau.starts_at}>
          {libelleHoraire(monCreneau)}
        </time>{' '}
        {titre}
      </a>
    );
  }
  if (d.visibility === 'details' && d.title !== null) {
    return (
      <button type="button" className="evenement evenement-dispo" onClick={() => onChoisirDispo(d)}>
        <time className="evenement-heure" dateTime={d.starts_at}>
          {libelleHoraire(d)}
        </time>{' '}
        {t('agenda.semaine_occupe_details', { nom: d.display_name, titre: d.title })}
      </button>
    );
  }
  return (
    <div className="evenement evenement-dispo">
      <time className="evenement-heure" dateTime={d.starts_at}>
        {libelleHoraire(d)}
      </time>{' '}
      {t('agenda.semaine_occupe', { nom: d.display_name })}
    </div>
  );
}

/** L'agenda du groupe : liste, semaine, mois. La grille est calculée à la main (agenda/dates.ts), sans dépendance. */
export function Agenda({
  groupId,
  versionAgenda = 0,
  onOuvrirCreationEvenement,
}: {
  groupId: string;
  versionAgenda?: number | undefined;
  onOuvrirCreationEvenement?:
    | ((options?: {
        readonly groupeInitial?: string | undefined;
        readonly dateInitiale?: string | undefined;
        readonly heureInitiale?: string | undefined;
        readonly finInitiale?: string | undefined;
        readonly journeeInitiale?: boolean | undefined;
      }) => void)
    | undefined;
}) {
  // Vue, ancre et horizon de la liste vivent dans le fragment d'URL (`?vue=…&date=…&jours=…`) : un lien collé rouvre la même
  // vue, et le rechargement ne perd pas la position. Une valeur absente ou invalide retombe sur le défaut.
  const fragment = useFragment();
  const { vue, ancre, joursListe, passes } = useMemo(
    () =>
      lireEtatAgenda(separerFragment(fragment).requete, {
        vue: 'semaine',
        ancre: aujourdhui(),
        joursListe: JOURS_LISTE_DEFAUT,
      }),
    [fragment],
  );
  const modePasses = passes === true;
  const changerEtat = (suite: Partial<EtatAgenda>): void =>
    remplacerFragment(`#/groupe/${encodeURIComponent(groupId)}/agenda${requeteAgenda({ vue, ancre, joursListe, passes, ...suite })}`);
  const setVue = (v: Vue): void => changerEtat({ vue: v });
  const setAncre = (a: string): void => changerEtat({ ancre: a });
  const [evenements, setEvenements] = useState<Evenement[]>([]);
  const [disponibilites, setDisponibilites] = useState<DisponibiliteMembre[]>([]);
  const [mesCreneaux, setMesCreneaux] = useState<CreneauPersonnel[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [apercu, setApercu] = useState<ApercuCible | null>(null);
  const { erreur: erreurGroupe, nom: nomGroupe } = useGroupe();

  const mesCreneauxParId = useMemo(() => new Map(mesCreneaux.map((c) => [c.id, c])), [mesCreneaux]);

  const ouvrirEvenement = (e: Evenement): void => {
    setApercu({
      sorte: 'groupe',
      groupId,
      eventId: e.id,
      titre: e.title,
      nomGroupe: nomGroupe !== '' ? nomGroupe : undefined,
      horaire: estMultiJours(e) ? libelleDateHoraire(e) : `${libelleJour(jourDeDebut(e))} · ${libelleHoraire(e)}`,
      lieu: e.location_name,
      lienComplet: lienEvenement(groupId, e.id),
    });
  };

  const ouvrirCreneauPerso = (c: CreneauPersonnel): void => {
    setApercu({
      sorte: 'perso',
      creneauId: c.id,
      creneau: c,
      titre: c.title === '' ? t('agenda_perso.sans_titre') : c.title,
      horaire: estMultiJours(c) ? libelleDateHoraire(c) : `${libelleJour(jourDeDebut(c))} · ${libelleHoraire(c)}`,
      lieu: c.location_name,
      lienComplet: lienAgendaPersonnel(c.id),
    });
  };

  const ouvrirDispoDetails = (d: DisponibiliteMembre): void => {
    setApercu({
      sorte: 'perso',
      titre: d.title ?? t('agenda_perso.sans_titre'),
      horaire: estMultiJours(d) ? libelleDateHoraire(d) : `${libelleJour(jourDeDebut(d))} · ${libelleHoraire(d)}`,
      lieu: d.location_name,
      description: d.description,
      fuseau: d.all_day ? undefined : d.time_zone,
      nomMembre: d.display_name,
      lienComplet: null,
    });
  };

  const ouvrirEntreeGrille = (entree: EntreeGrille): void => {
    const trouve = evenements.find((e) => lienEvenement(groupId, e.id) === entree.lien);
    if (trouve !== undefined) {
      ouvrirEvenement(trouve);
      return;
    }
    const perso = mesCreneaux.find((c) => lienAgendaPersonnel(c.id) === entree.lien);
    if (perso !== undefined) ouvrirCreneauPerso(perso);
  };

  const ouvrirCreation = (debut?: string, fin?: string, journee?: boolean): void => {
    if (onOuvrirCreationEvenement !== undefined) {
      onOuvrirCreationEvenement({
        groupeInitial: groupId,
        ...(debut !== undefined ? { dateInitiale: debut.slice(0, 10) } : {}),
        ...(debut !== undefined && debut.length >= 16 && journee !== true ? { heureInitiale: debut.slice(11, 16) } : {}),
        ...(fin !== undefined ? { finInitiale: fin } : {}),
        ...(journee === true ? { journeeInitiale: true } : {}),
      });
      return;
    }
    const params = new URLSearchParams();
    if (debut !== undefined) params.set('debut', debut);
    if (fin !== undefined) params.set('fin', fin);
    if (journee === true) params.set('journee', '1');
    const qs = params.toString();
    window.location.hash = `#/groupe/${encodeURIComponent(groupId)}/evenement-nouveau${qs === '' ? '' : `?${qs}`}`;
  };

  useEffect(() => {
    setErreur(null);
    let abandonne = false;
    const f = fenetre(vue, ancre, joursListe, modePasses);
    Promise.all([listerEvenements(groupId, f), listerDisponibilitesGroupe(groupId, f), listerMonAgenda(f)])
      .then(([lus, dispos, miens]) => {
        if (!abandonne) {
          setEvenements(lus);
          setDisponibilites(dispos);
          setMesCreneaux(miens);
        }
      })
      .catch((err: unknown) => {
        if (!abandonne) setErreur(messageDe(err));
      });
    return () => {
      abandonne = true;
    };
  }, [groupId, vue, ancre, joursListe, modePasses, versionAgenda]);

  const parJour = useMemo(() => {
    const regroupes = new Map<string, Evenement[]>();
    for (const e of evenements) {
      for (const jour of vue === 'liste' ? [jourDeDebut(e)] : joursDe(e)) {
        const duJour = regroupes.get(jour);
        if (duJour === undefined) regroupes.set(jour, [e]);
        else duJour.push(e);
      }
    }
    return regroupes;
  }, [evenements, vue]);

  const disposParJour = useMemo(() => {
    const regroupees = new Map<string, DisponibiliteMembre[]>();
    for (const d of disponibilites) {
      for (const jour of vue === 'liste' ? [jourDeDebut(d)] : joursDe(d)) {
        const duJour = regroupees.get(jour);
        if (duJour === undefined) regroupees.set(jour, [d]);
        else duJour.push(d);
      }
    }
    return regroupees;
  }, [disponibilites, vue]);

  const entreesGrille = useMemo(
    () =>
      entreesDepuisGroupe(evenements, disponibilites, {
        lienEvenement: (id) => lienEvenement(groupId, id),
        titreOccupe: (nom) => t('agenda.semaine_occupe', { nom }),
        titreDetails: (nom, titre) => t('agenda.semaine_occupe_details', { nom, titre }),
        lienPerso: lienAgendaPersonnel,
        creneauPersonnel: (id) => mesCreneauxParId.get(id),
        titreSansTitre: t('agenda_perso.sans_titre'),
      }),
    [evenements, disponibilites, groupId, mesCreneauxParId],
  );

  const precedent = (): void => setAncre(vue === 'mois' ? moisVoisin(ancre, -1) : ajouterJours(ancre, -7));
  const suivant = (): void => setAncre(vue === 'mois' ? moisVoisin(ancre, 1) : ajouterJours(ancre, 7));
  const semaine = useMemo(() => joursDeSemaine(ancre), [ancre]);
  const titre =
    vue === 'mois'
      ? libelleMois(ancre)
      : vue === 'semaine'
        ? t('agenda.semaine_du', { jour: libelleJour(semaine[0] ?? ancre, { day: 'numeric', month: 'long' }) })
        : modePasses
          ? t('agenda.passes')
          : t('agenda.a_venir');

  return (
    <section className="page-groupe-pile">
      <EnteteGroupe
        ongletActif="agenda"
        titre={t('agenda.titre')}
        actions={
          <button type="button" className="bouton bouton-primaire" onClick={() => ouvrirCreation()}>
            {t('groupe.action_evenement')}
          </button>
        }
      />

      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      <div className="carte">
        <div className="calendrier-barre-outils">
          <div className="agenda-outils-haut">
            <div className="barre-onglets" role="group" aria-label={t('agenda.vues')}>
              {VUES_AGENDA.map((v) => (
                <button key={v} type="button" aria-pressed={vue === v} onClick={() => setVue(v)}>
                  {t(`agenda.vue_${v}` as const)}
                </button>
              ))}
            </div>
          </div>

          {vue !== 'liste' && (
            <div className="calendrier-nav">
              <div className="calendrier-nav-boutons">
                <button type="button" className="bouton-compact" onClick={precedent} aria-label={t('agenda.precedent')}>
                  {t('agenda.fleche_precedent')}
                </button>
                <button type="button" className="bouton-compact" onClick={() => setAncre(aujourdhui())}>
                  {t('agenda.aujourdhui')}
                </button>
                <button type="button" className="bouton-compact" onClick={suivant} aria-label={t('agenda.suivant')}>
                  {t('agenda.fleche_suivant')}
                </button>
              </div>
              <strong className="calendrier-periode">{titre}</strong>
            </div>
          )}
        </div>

        {vue === 'mois' && (
          <div className="grille-mois" role="table" aria-label={titre}>
            <div className="grille-ligne" role="row">
              {(grilleMois(ancre)[0] ?? []).map((jour) => (
                <span key={jour} className="grille-entete" role="columnheader">
                  {libelleJourCourt(jour)}
                </span>
              ))}
            </div>
            {grilleMois(ancre).map((ligne) => (
              <div key={ligne[0]} className="grille-ligne" role="row">
                {ligne.map((jour) => {
                  const disposJour = disposParJour.get(jour) ?? [];
                  const disposVisibles = disposJour.slice(0, 2);
                  const resteDispos = disposJour.length - disposVisibles.length;
                  return (
                    <div
                      key={jour}
                      role="cell"
                      className={`grille-jour grille-jour-creatable${jour.slice(0, 7) === ancre.slice(0, 7) ? '' : ' hors-mois'}${jour === aujourdhui() ? ' aujourdhui' : ''}`}
                      onClick={(e) => {
                        if (e.target instanceof Element && e.target.closest('a, button') !== null) return;
                        ouvrirCreation(jour, jour, true);
                      }}
                    >
                      <time className="numero" dateTime={jour}>
                        {Number(jour.slice(8))}
                      </time>
                      {(parJour.get(jour) ?? []).map((e) => (
                        <LigneEvenement key={e.id} groupId={groupId} e={e} jour={jour} court onChoisir={ouvrirEvenement} />
                      ))}
                      {disposVisibles.map((d) => (
                        <LigneDisponibilite
                          key={`${d.id}-${d.membership_id}`}
                          d={d}
                          monCreneau={mesCreneauxParId.get(d.id)}
                          onChoisirPerso={ouvrirCreneauPerso}
                          onChoisirDispo={ouvrirDispoDetails}
                        />
                      ))}
                      {resteDispos > 0 && (
                        <span className="discret ligne-meta">{t(cleAccord('agenda.plus_autres', resteDispos), { n: String(resteDispos) })}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {vue === 'semaine' && (
          <GrilleSemaine
            semaine={semaine}
            entrees={entreesGrille}
            jourActuel={aujourdhui()}
            periode={titre}
            onChoisir={ouvrirEntreeGrille}
            onCreerCreneau={(debut, fin) => ouvrirCreation(debut, fin)}
          />
        )}

        {vue === 'liste' && (
          <>
            <div className="agenda-outils-haut" style={{ marginBottom: '0.75rem' }}>
              <h3 className="sous-titre-compact" style={{ margin: 0 }}>{titre}</h3>
              <div className="barre-onglets" role="group" aria-label={t('agenda.vues')}>
                <button
                  type="button"
                  aria-pressed={!modePasses}
                  onClick={() => changerEtat({ passes: undefined, joursListe: JOURS_LISTE_DEFAUT })}
                >
                  {t('agenda.a_venir')}
                </button>
                <button
                  type="button"
                  aria-pressed={modePasses}
                  onClick={() => changerEtat({ passes: true, joursListe: JOURS_LISTE_DEFAUT })}
                >
                  {t('agenda.passes')}
                </button>
              </div>
            </div>
            {evenements.length === 0 && disponibilites.length === 0 && (
              <p className="discret">{t(modePasses ? 'agenda.aucun_passe' : 'agenda.aucun')}</p>
            )}
            <ul className="jours">
              {[...new Set([...parJour.keys(), ...disposParJour.keys()])]
                .sort((a, b) => (modePasses ? b.localeCompare(a) : a.localeCompare(b)))
                .map((jour) => (
                  <li key={jour}>
                    <h3>
                      <time dateTime={jour}>{libelleJour(jour)}</time>
                    </h3>
                    {(parJour.get(jour) ?? []).map((e) => (
                      <LigneEvenement key={e.id} groupId={groupId} e={e} onChoisir={ouvrirEvenement} />
                    ))}
                    {(disposParJour.get(jour) ?? []).map((d) => (
                      <LigneDisponibilite
                        key={`${d.id}-${d.membership_id}`}
                        d={d}
                        monCreneau={mesCreneauxParId.get(d.id)}
                        onChoisirPerso={ouvrirCreneauPerso}
                        onChoisirDispo={ouvrirDispoDetails}
                      />
                    ))}
                  </li>
                ))}
            </ul>
            <p className="barre-compacte">
              <button
                type="button"
                className="bouton-compact"
                disabled={joursListe >= JOURS_LISTE_MAX}
                onClick={() => changerEtat({ joursListe: Math.min(JOURS_LISTE_MAX, joursListe + JOURS_LISTE_DEFAUT) })}
              >
                {t(modePasses ? 'agenda.jours_precedents' : 'agenda.jours_suivants')}
              </button>
            </p>
          </>
        )}
      </div>
      <ApercuEvenementDialog cible={apercu} onFermer={() => setApercu(null)} />
    </section>
  );
}
