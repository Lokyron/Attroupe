import { useMemo, useState } from 'react';
import { aujourdhui } from '../agenda/dates';
import { repondre, type ReponsePresence } from '../api/evenements';
import type { Moi } from '../api/groupes';
import { ApercuEvenementDialog, type ApercuCible } from '../components/ApercuEvenementDialog';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { Erreur } from '../components/Erreur';
import { IconeBalance, IconeCamera } from '../components/Icones';
import { useFenetreCalendrier, useNavigationCalendrier } from '../hooks/useFenetreCalendrier';
import { useModeInterface } from '../hooks/useModeInterface';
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
import { formaterDateEvenement, formaterMontant } from './tableau/formats';

/**
 * Tableau de bord d'accueil de l'utilisateur connecté, adapté dynamiquement au mode Téléphone ou PC.
 * - Téléphone : en-tête compact avec pilule de solde, prochain événement, carrousel « À faire », groupes, semaine, solde, photos repliées.
 * - PC : ruban 4 KPIs en haut, grille haut (prochain + à faire), semaine pleine largeur, Bento bas (soldes + groupes), puis photos.
 */
export function TableauDeBord({ moi }: { moi: Moi }) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';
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

  const premierGroupeId = donnees?.groupes[0]?.group_id ?? null;
  const groupeSoldeId = soldes[0]?.group_id ?? premierGroupeId;
  const premiereDevise = resumeSoldes.devises[0];
  const libellePiluleSolde =
    resumeSoldes.sens === 'positif' && premiereDevise !== undefined
      ? `${t('tableau.solde_on_vous_doit')} ${formaterMontant(Math.abs(resumeSoldes.total), premiereDevise[0])}`
      : resumeSoldes.sens === 'negatif' && premiereDevise !== undefined
        ? `${t('tableau.solde_vous_devez')} ${formaterMontant(Math.abs(resumeSoldes.total), premiereDevise[0])}`
        : resumeSoldes.sens === 'multi'
          ? `${t('tableau.solde_titre')} · ${resumeSoldes.devises.map(([dev, val]) => formaterMontant(val, dev, true)).join(' · ')}`
          : t('tableau.solde_equilibre');
  const classePiluleSolde =
    resumeSoldes.sens === 'positif'
      ? 'solde-positif'
      : resumeSoldes.sens === 'negatif'
        ? 'solde-negatif'
        : '';

  const carteProchain = donnees !== null && (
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
  );

  const blocAFaire = (
    <BlocAFaire
      actions={aFaire}
      envoiRsvpId={envoiRsvpId}
      onRepondre={(groupId, id, statut) => void repondreDirectement(groupId, id, statut)}
      onOuvrir={ouvrirElement}
    />
  );

  const widgetAgenda = (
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
  );

  const sectionGroupes = donnees !== null && donnees.groupes.length > 0 && (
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
              <div className="page-entete-ligne">
                <h2 className="page-titre-visible">{t('tableau.bonjour', { nom: moi.display_name })}</h2>
                {estTelephone && groupeSoldeId !== null && (
                  <a
                    href={soldes.length > 1 ? '#solde-titre' : `#/groupe/${encodeURIComponent(groupeSoldeId)}/depenses`}
                    className={`tableau-pilule-solde${classePiluleSolde !== '' ? ` ${classePiluleSolde}` : ''}`}
                    onClick={
                      soldes.length > 1
                        ? (e) => {
                            e.preventDefault();
                            const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                            const cible = document.getElementById('solde-titre');
                            (cible?.closest('section') ?? cible)?.scrollIntoView({ behavior: reduit ? 'auto' : 'smooth' });
                          }
                        : undefined
                    }
                  >
                    <span className="tableau-pilule-solde-icone" aria-hidden="true">
                      <IconeBalance className="icone-mini" />
                    </span>
                    <span className="tableau-pilule-solde-montant">{libellePiluleSolde}</span>
                  </a>
                )}
              </div>
              <p className="discret">
                {aFaire.total > 0
                  ? t('tableau.sous_titre_actions', { n: String(aFaire.total) })
                  : t('tableau.sous_titre_ajour')}
              </p>
            </header>

            {estTelephone ? (
              <>
                {carteProchain}
                {blocAFaire}
                {sectionGroupes}
                {widgetAgenda}
                <BlocSolde soldes={soldes} />
                {photos.length > 0 && (
                  <div className="tableau-replie">
                    <Pli titre={t('tableau.photos_titre')} icone={<IconeCamera className="widget-titre-icone icone-rose" />}>
                      <WidgetPhotos
                        photos={photos}
                        groupePhotosId={groupePhotos?.group_id ?? null}
                        couleurParGroupe={couleurParGroupe}
                      />
                    </Pli>
                  </div>
                )}
              </>
            ) : (
              <>
                <BlocStatistiques
                  statistiques={donnees.statistiques}
                  resumeSoldes={resumeSoldes}
                  premierGroupeId={premierGroupeId}
                />

                <div className="tableau-haut">
                  {carteProchain}
                  {blocAFaire}
                </div>

                {widgetAgenda}

                {soldes.length > 0 && donnees.groupes.length > 0 ? (
                  <div className="tableau-bento-bas">
                    <BlocSolde soldes={soldes} />
                    {sectionGroupes}
                  </div>
                ) : (
                  <>
                    <BlocSolde soldes={soldes} />
                    {sectionGroupes}
                  </>
                )}

                {photos.length > 0 && (
                  <section className="carte" aria-labelledby="photos-tableau-titre">
                    <div className="carte-entete">
                      <h2 id="photos-tableau-titre" className="bloc-titre">
                        <IconeCamera className="widget-titre-icone icone-rose" />
                        <span>{t('tableau.photos_titre')}</span>
                      </h2>
                    </div>
                    <WidgetPhotos
                      photos={photos}
                      groupePhotosId={groupePhotos?.group_id ?? null}
                      couleurParGroupe={couleurParGroupe}
                    />
                  </section>
                )}
              </>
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
