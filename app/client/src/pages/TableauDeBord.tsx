import { useMemo, useState } from 'react';
import { aujourdhui } from '../agenda/dates';
import { repondre, type ReponsePresence } from '../api/evenements';
import type { Moi } from '../api/groupes';
import { ApercuEvenementDialog, type ApercuCible } from '../components/ApercuEvenementDialog';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { Erreur } from '../components/Erreur';
import { IconeCamera } from '../components/Icones';
import { useFenetreCalendrier, useNavigationCalendrier } from '../hooks/useFenetreCalendrier';
import { useTableauDeBord } from '../hooks/useTableauDeBord';
import { t } from '../i18n';
import { etatActionsCreation } from '../lib/actions-creation';
import { BlocAFaire } from './tableau/BlocAFaire';
import { BlocSolde } from './tableau/BlocSolde';
import { BlocStatistiques } from './tableau/BlocStatistiques';
import { CarteProchain } from './tableau/CarteProchain';
import { Pli } from './tableau/Pli';
import { WidgetAgenda } from './tableau/WidgetAgenda';
import { WidgetGroupes } from './tableau/WidgetGroupes';
import { WidgetPhotos } from './tableau/WidgetPhotos';
import {
  actionsAttendues,
  couleursParGroupe,
  elementsCalendrier,
  groupeDesPhotos,
  lienElementCalendrier,
  nonTermines,
  prochainEvenement,
  resumerSoldes,
  soldesParGroupe,
  type ElementCalendrier,
  type FiltreCalendrier,
  type VueCalendrier,
} from './tableau/selecteurs';
import { formaterDateEvenement } from './tableau/formats';

/**
 * Tableau de bord d'accueil de l'utilisateur connecté, pensé pour le téléphone. Ordre de lecture (= ordre du DOM) :
 * le prochain événement, ce qui attend une action (absent s'il n'y en a pas), sa semaine, son solde net par groupe,
 * puis le reste replié. Les créations (événement, dépense, liste, groupe) vivent dans la feuille « Créer » du bandeau du bas.
 * Deux lectures séparées : `useTableauDeBord` (prochain, à faire, soldes, photos, groupes) ne dépend pas du calendrier ;
 * `useFenetreCalendrier` ne nourrit que « Sa semaine ».
 */
export function TableauDeBord({ moi }: { moi: Moi }) {
  const jourActuel = aujourdhui();
  const [filtreCalendrier, setFiltreCalendrier] = useState<FiltreCalendrier>('tous');
  const [vueCalendrier, setVueCalendrier] = useState<VueCalendrier>('semaine');
  const [jourSelectionne, setJourSelectionne] = useState<string | null>(null);
  const [envoiRsvpId, setEnvoiRsvpId] = useState<string | null>(null);
  const [excuseOuverteId, setExcuseOuverteId] = useState<string | null>(null);
  const [excuseEnregistreeId, setExcuseEnregistreeId] = useState<string | null>(null);
  const [apercu, setApercu] = useState<ApercuCible | null>(null);
  const navigation = useNavigationCalendrier(vueCalendrier);
  const tableau = useTableauDeBord();
  const fenetre = useFenetreCalendrier(vueCalendrier, navigation.ancre);
  const donnees = tableau.donnees;

  const changerVue = (vue: VueCalendrier): void => {
    setVueCalendrier(vue);
    setJourSelectionne(vue === 'liste' ? jourActuel : null);
  };

  const repondreDirectement = async (groupId: string, eventId: string, status: ReponsePresence): Promise<void> => {
    if (envoiRsvpId !== null) return;
    setEnvoiRsvpId(eventId);
    setExcuseEnregistreeId(null);
    try {
      await repondre(groupId, eventId, { status, guests_count: 0, comment: null });
      setExcuseOuverteId(status === 'no' ? eventId : null);
      await Promise.all([tableau.rafraichir(), fenetre.recharger()]);
    } finally {
      setEnvoiRsvpId(null);
    }
  };

  const enregistrerExcuse = async (groupId: string, eventId: string, raison: string): Promise<void> => {
    if (envoiRsvpId !== null) return;
    setEnvoiRsvpId(eventId);
    try {
      await repondre(groupId, eventId, {
        status: 'no',
        guests_count: 0,
        comment: raison === '' ? null : raison,
      });
      setExcuseEnregistreeId(eventId);
      await Promise.all([tableau.rafraichir(), fenetre.recharger()]);
    } finally {
      setEnvoiRsvpId(null);
    }
  };

  const ouvrirElement = (el: ElementCalendrier): void => {
    const horaire = formaterDateEvenement(el.starts_at, el.all_day, el.time_zone);
    const lienComplet = lienElementCalendrier(el);
    if (el.sorte === 'groupe') {
      setApercu({
        sorte: 'groupe',
        groupId: el.group_id,
        eventId: el.id,
        titre: el.title,
        nomGroupe: el.group_name,
        horaire,
        lieu: el.location_name,
        lienComplet,
      });
    } else {
      setApercu({
        sorte: 'perso',
        titre: el.title,
        horaire,
        lieu: el.location_name,
        lienComplet,
      });
    }
  };
  // Tant que la lecture n'a pas abouti (ou a échoué), les groupes de `moi` tiennent lieu de repli.
  const groupesConnus = donnees?.groupes ?? moi.groupes;
  const couleurParGroupe = useMemo(() => couleursParGroupe(groupesConnus), [groupesConnus]);
  // Un seul groupe : l'événement se crée d'un geste ; plusieurs : c'est la feuille « Créer » qui laisse choisir.
  const lienCreation = useMemo(() => etatActionsCreation(groupesConnus, '')[0]?.lien ?? null, [groupesConnus]);

  // Tout ce qui suit dérive de la lecture indépendante de la fenêtre. Mémoïsé sur `donnees` (et non sur ses champs,
  // dont le repli `?? []` changerait à chaque rendu).
  const prochain = useMemo(
    () => (donnees === null ? null : prochainEvenement(elementsCalendrier(donnees, 'tous'), new Date(), jourActuel)),
    [donnees, jourActuel],
  );
  const aFaire = useMemo(
    () =>
      actionsAttendues(
        donnees === null ? [] : nonTermines(elementsCalendrier(donnees, 'tous'), new Date(), jourActuel),
        moi.invitations_en_attente,
        prochain,
      ),
    [donnees, jourActuel, moi.invitations_en_attente, prochain],
  );
  const soldes = useMemo(() => soldesParGroupe(donnees?.soldes ?? []), [donnees]);
  const resumeSoldes = useMemo(() => resumerSoldes(donnees?.soldes ?? []), [donnees]);
  const groupePhotos = groupeDesPhotos(donnees?.groupes ?? [], []);
  const photos = donnees?.photos ?? [];

  // La seule dérivation qui suit la navigation : la grille / le ruban de la semaine.
  // Référence stable entre deux rendus : `WidgetAgenda` en dérive son regroupement par jour.
  const donneesFenetre = fenetre.donnees;
  const elementsAgenda = useMemo(
    () => (donneesFenetre === null ? [] : elementsCalendrier(donneesFenetre, filtreCalendrier)),
    [donneesFenetre, filtreCalendrier],
  );

  return (
    <div className="tableau-de-bord">
      <ChargementPage
        etat={tableau.etat}
        erreur={tableau.erreur}
        onReessayer={tableau.recharger}
        squelette={
          <>
            <SqueletteCarte />
            <SqueletteCarte />
          </>
        }
      >
        {/* Une relecture ratée garde l'écran intact : le message s'affiche à côté du contenu. */}
        {tableau.etat === 'pret' && <Erreur message={tableau.erreur} onReessayer={tableau.rafraichir} />}
        {donnees !== null && (
          <>
            <header className="tableau-accueil-entete">
              <h2 className="page-titre-visible">{t('tableau.bonjour', { nom: moi.display_name })}</h2>
              <p className="discret">
                {aFaire.total > 0
                  ? t('tableau.sous_titre_actions', { n: String(aFaire.total) })
                  : t('tableau.sous_titre_ajour')}
              </p>
            </header>

            <div className="tableau-haut">
              <CarteProchain
                prochain={prochain}
                jourActuel={jourActuel}
                couleurParGroupe={couleurParGroupe}
                lienCreation={lienCreation}
                aucunGroupe={donnees.groupes.length === 0}
                envoiEnCours={prochain !== null && prochain.sorte === 'groupe' && envoiRsvpId === prochain.id}
                excuseOuverte={prochain !== null && prochain.sorte === 'groupe' && excuseOuverteId === prochain.id}
                excuseEnregistree={prochain !== null && prochain.sorte === 'groupe' && excuseEnregistreeId === prochain.id}
                onRepondre={(groupId, id, statut) => void repondreDirectement(groupId, id, statut)}
                onEnregistrerExcuse={(groupId, id, raison) => void enregistrerExcuse(groupId, id, raison)}
                onFermerExcuse={() => setExcuseOuverteId(null)}
                onOuvrir={prochain !== null ? () => ouvrirElement(prochain) : undefined}
              />
              <BlocAFaire
                actions={aFaire}
                envoiRsvpId={envoiRsvpId}
                onRepondre={(groupId, id, statut) => void repondreDirectement(groupId, id, statut)}
                onOuvrir={ouvrirElement}
              />
            </div>

            <BlocStatistiques
              statistiques={donnees.statistiques}
              resumeSoldes={resumeSoldes}
              premierGroupeId={donnees.groupes[0]?.group_id ?? null}
            />

            <WidgetAgenda
              elements={elementsAgenda}
              lecture={fenetre}
              groupes={moi.groupes}
              couleurParGroupe={couleurParGroupe}
              jourActuel={jourActuel}
              ancre={navigation.ancre}
              vue={vueCalendrier}
              onVue={changerVue}
              filtre={filtreCalendrier}
              onFiltre={setFiltreCalendrier}
              jourSelectionne={jourSelectionne}
              onJour={setJourSelectionne}
              onPrecedent={navigation.precedent}
              onAujourdhui={navigation.aujourdhui}
              onSuivant={navigation.suivant}
              onRsvpChange={() => void Promise.all([tableau.rafraichir(), fenetre.recharger()])}
            />

            <div className="tableau-bento-bas">
              <BlocSolde soldes={soldes} />

              {donnees.groupes.length > 0 && (
                <section className="carte" aria-labelledby="groupes-tableau-titre">
                  <div className="carte-entete">
                    <h2 id="groupes-tableau-titre" className="bloc-titre">
                      <span>{t('tableau.groupes_titre')}</span>
                    </h2>
                    <a href="#/nouveau" className="bouton bouton-secondaire">
                      {t('nav.nouveau_groupe')}
                    </a>
                  </div>
                  <WidgetGroupes groupes={donnees.groupes} />
                </section>
              )}
            </div>

            {photos.length > 0 && (
              <div className="tableau-replie">
                <Pli titre={t('tableau.photos_titre')} icone={<IconeCamera className="widget-titre-icone icone-rose" />}>
                  <WidgetPhotos photos={photos} groupePhotosId={groupePhotos?.group_id ?? null} couleurParGroupe={couleurParGroupe} />
                </Pli>
              </div>
            )}
          </>
        )}
      </ChargementPage>
      <ApercuEvenementDialog
        cible={apercu}
        onFermer={() => setApercu(null)}
        onRsvpChange={() => void Promise.all([tableau.rafraichir(), fenetre.recharger()])}
      />
    </div>
  );
}
