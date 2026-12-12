import { useState, type FormEvent } from 'react';
import { creerFilLibre, listerFils, type Fil } from '../api/fils';
import { useRechargement } from '../api/rechargement';
import { BarreAjout } from '../components/BarreAjout';
import { ChargementPage } from '../components/ChargementPage';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { FilDiscussion } from '../components/FilDiscussion';
import { useGroupe, useTempsReelGroupe } from '../components/FournisseurGroupe';
import { IconeMessage } from '../components/Icones';
import { premiereErreur } from '../hooks/etatsLecture';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { lienEvenement } from '../lib/liens';

function libelleDuFil(fil: Fil): string {
  return fil.kind === 'event' ? (fil.event_title ?? t('fils.fil_evenement')) : (fil.title ?? t('fil.titre_defaut'));
}

/** Liste des fils de discussion du groupe (libres et d'événements) + création d'un fil libre. */
export function Fils({ groupId }: { groupId: string }) {
  const mode = useModeInterface();
  const lecture = useLecture<Fil[]>(() => listerFils(groupId), [groupId]);
  const [source, setSource] = useState(lecture.donnees);
  const [fils, setFils] = useState<Fil[] | null>(lecture.donnees);
  if (source !== lecture.donnees) {
    setSource(lecture.donnees);
    setFils(lecture.donnees);
  }
  const [filSelectionneId, setFilSelectionneId] = useState<string | null>(null);
  const [titre, setTitre] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const { erreur: erreurGroupe } = useGroupe();
  const { enCours, lancer } = useSoumission();

  const { recharger, planifier } = useRechargement(
    () => listerFils(groupId),
    setFils,
    (err) => setErreur(messageDe(err)),
  );
  useTempsReelGroupe({
    onOuvert: recharger,
    onEvenement: (e) => {
      if (e.ressource === 'evenement' || e.ressource === 'message') planifier();
    },
  });

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    if (titre.trim() === '') return;
    setErreur(null);
    lancer(() =>
      creerFilLibre(groupId, titre.trim()).then((cree) => {
        setTitre('');
        if (mode === 'pc') {
          setFils((courants) => (courants === null ? [cree] : [cree, ...courants.filter((f) => f.id !== cree.id)]));
          setFilSelectionneId(cree.id);
          return;
        }
        window.location.hash = `#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(cree.id)}`;
      }),
    ).catch((err: unknown) => setErreur(messageDe(err)));
  };

  const listeFils = fils ?? [];
  const filSelectionne = listeFils.find((f) => f.id === filSelectionneId) ?? listeFils[0] ?? null;

  return (
    <section className="page-groupe-pile">
      <EnteteGroupe ongletActif="fils" titre={t('fils.titre')} />
      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      <BarreAjout
        onSubmit={soumettre}
        libelleBouton={enCours ? t('commun.creation') : t('fils.creer_court')}
        desactive={titre.trim() === '' || enCours}
      >
        <input
          type="text"
          value={titre}
          aria-label={t('fils.champ_titre')}
          placeholder={t('fils.placeholder_sujet')}
          onChange={(e) => setTitre(e.target.value)}
          required
        />
      </BarreAjout>

      <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
        {fils === null || fils.length === 0 || filSelectionne === null ? (
          <div className="carte">
            <p className="discret">{t('fils.aucun')}</p>
          </div>
        ) : mode === 'pc' ? (
          <div className="maitre-detail">
            <div className="maitre-detail-liste">
              <div className="carte">
                <ul className="liste-elements">
                  {fils.map((f) => {
                    const libelle = libelleDuFil(f);
                    const actif = f.id === filSelectionne.id;
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          className={`ligne-interactive${actif ? ' actif' : ''}`}
                          aria-current={actif ? 'true' : undefined}
                          onClick={() => setFilSelectionneId(f.id)}
                        >
                          <div className="ligne-membre-info">
                            <span className="depense-icone-rond" aria-hidden="true">
                              <IconeMessage className="icone-mini" />
                            </span>
                            <span className="ligne-titre">{libelle}</span>
                          </div>
                          {f.kind === 'event' && <span className="pilule pilule-agenda">{t('fils.type_evenement')}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
            <div className="maitre-detail-panneau">
              <div className="carte">
                <div className="carte-entete">
                  <h3 className="widget-titre">
                    <IconeMessage className="widget-titre-icone icone-indigo" />
                    <span>{libelleDuFil(filSelectionne)}</span>
                  </h3>
                  <div className="barre-compacte">
                    {filSelectionne.kind === 'event' && filSelectionne.event_id !== null && (
                      <a className="bouton bouton-compact" href={lienEvenement(groupId, filSelectionne.event_id)}>
                        {t('tableau.prochain_voir')}
                      </a>
                    )}
                    <a
                      className="lien-entete-widget"
                      href={`#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(filSelectionne.id)}`}
                    >
                      {t('apercu.ouvrir_complet')}
                    </a>
                  </div>
                </div>
                <FilDiscussion key={`${groupId}/${filSelectionne.id}`} groupId={groupId} filId={filSelectionne.id} />
              </div>
            </div>
          </div>
        ) : (
          <div className="carte">
            <ul className="liste-elements">
              {fils.map((f) => {
                const libelle = libelleDuFil(f);
                const cible =
                  f.kind === 'event' && f.event_id !== null
                    ? lienEvenement(groupId, f.event_id)
                    : `#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(f.id)}`;
                return (
                  <li key={f.id}>
                    <a href={cible} className="ligne-interactive">
                      <div className="ligne-membre-info">
                        <span className="depense-icone-rond" aria-hidden="true">
                          <IconeMessage className="icone-mini" />
                        </span>
                        <span className="ligne-titre">{libelle}</span>
                      </div>
                      {f.kind === 'event' && <span className="pilule pilule-agenda">{t('fils.type_evenement')}</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </ChargementPage>
    </section>
  );
}
