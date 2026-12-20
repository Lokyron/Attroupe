import { useState, type FormEvent } from 'react';
import { creerFilLibre, listerFils, type Fil } from '../api/fils';
import { useRechargement } from '../api/rechargement';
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
export function Fils({
  groupId,
  onNotificationsLues,
}: {
  groupId: string;
  onNotificationsLues?: (() => void) | undefined;
}) {
  const mode = useModeInterface();
  const estTelephone = mode === 'telephone';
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
    <section className={estTelephone ? 'm-stack' : 'd-col-stack'}>
      <EnteteGroupe ongletActif="fils" titre={t('fils.titre')} />
      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      <form className={estTelephone ? 'm-carte' : 'd-carte'} onSubmit={soumettre}>
        <div className={estTelephone ? 'm-quick-add' : 'd-inline-form'}>
          <input
            type="text"
            value={titre}
            aria-label={t('fils.champ_titre')}
            placeholder={t('fils.placeholder_sujet')}
            onChange={(e) => setTitre(e.target.value)}
            required
          />
          <button
            type="submit"
            className={estTelephone ? 'm-btn m-btn--primary' : 'btn btn-primary btn-sm'}
            disabled={titre.trim() === '' || enCours}
          >
            {enCours ? t('commun.creation') : t('fils.creer_court')}
          </button>
        </div>
      </form>

      <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
        {fils === null || fils.length === 0 || filSelectionne === null ? (
          <div className={estTelephone ? 'm-carte' : 'd-carte'}>
            <div className={estTelephone ? 'm-empty' : 'empty-state'}>
              <p>{t('fils.aucun')}</p>
            </div>
          </div>
        ) : mode === 'pc' ? (
          <div className="d-master-detail">
            <div className="d-master-pane">
              <ul className="d-master-list" style={{ listStyle: 'none', margin: 0, padding: '2px' }}>
                {fils.map((f) => {
                  const libelle = libelleDuFil(f);
                  const actif = f.id === filSelectionne.id;
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
                        className={`d-master-item${actif ? ' is-selected' : ''}`}
                        aria-current={actif ? 'true' : undefined}
                        onClick={() => setFilSelectionneId(f.id)}
                      >
                        <div className="flex-between gap-2" style={{ minWidth: 0 }}>
                          <div className="flex gap-2" style={{ minWidth: 0, flex: 1 }}>
                            <span className="depense-icone-rond" aria-hidden="true">
                              <IconeMessage className="icone-sm" />
                            </span>
                            <span className="fw-600 text-sm truncate">{libelle}</span>
                          </div>
                          {f.kind === 'event' && <span className="badge badge-primary">{t('fils.type_evenement')}</span>}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="d-detail-pane">
              <div className="d-carte">
                <div className="d-carte-head">
                  <h3 className="d-carte-title">
                    <IconeMessage className="icone-sm" />
                    <span>{libelleDuFil(filSelectionne)}</span>
                  </h3>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    {filSelectionne.kind === 'event' && filSelectionne.event_id !== null && (
                      <a
                        className="btn btn-secondary btn-sm"
                        style={{ textDecoration: 'none' }}
                        href={lienEvenement(groupId, filSelectionne.event_id)}
                      >
                        {t('tableau.prochain_voir')}
                      </a>
                    )}
                    <a
                      className="link-btn"
                      style={{ textDecoration: 'none' }}
                      href={`#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(filSelectionne.id)}`}
                    >
                      {t('apercu.ouvrir_complet')}
                    </a>
                  </div>
                </div>
                <FilDiscussion key={`${groupId}/${filSelectionne.id}`} groupId={groupId} filId={filSelectionne.id} onLecture={onNotificationsLues} />
              </div>
            </div>
          </div>
        ) : (
          <div className="m-carte">
            <ul className="m-stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {fils.map((f) => {
                const libelle = libelleDuFil(f);
                const cible =
                  f.kind === 'event' && f.event_id !== null
                    ? lienEvenement(groupId, f.event_id)
                    : `#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(f.id)}`;
                return (
                  <li key={f.id}>
                    <a
                      href={cible}
                      className="m-carte-soft m-carte-tap"
                      style={{
                        textDecoration: 'none',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span className="m-row m-grow">
                        <span className="depense-icone-rond" aria-hidden="true">
                          <IconeMessage className="icone-sm" />
                        </span>
                        <span className="fw-600 m-truncate">{libelle}</span>
                      </span>
                      {f.kind === 'event' && <span className="m-badge m-badge--agenda">{t('fils.type_evenement')}</span>}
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
