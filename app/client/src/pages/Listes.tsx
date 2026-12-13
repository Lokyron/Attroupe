import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { creerListe, listerListes, type DetailListe, type ResumeListe, type TypeListe } from '../api/listes';
import { useRechargement } from '../api/rechargement';
import { useGroupe, useTempsReelGroupe } from '../components/FournisseurGroupe';
import { ChargementPage } from '../components/ChargementPage';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { GrilleCartes } from '../components/GrilleCartes';
import { IconeListe } from '../components/Icones';
import { premiereErreur } from '../hooks/etatsLecture';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { lienListe } from '../lib/liens';
import { ContenuListe } from './Liste';

function extraireTypeListe(l: ResumeListe): { readonly cleType: string; readonly titrePropre: string } {
  if (l.event_id !== null) {
    return { cleType: t('listes.badge_evenement'), titrePropre: l.title };
  }
  if (l.kind === 'affaires') {
    return { cleType: t('listes.type_affaires'), titrePropre: l.title };
  }
  if (l.kind === 'taches') {
    return { cleType: t('listes.type_taches'), titrePropre: l.title };
  }
  return { cleType: t('listes.type_courses'), titrePropre: l.title };
}

function versResumeListe(detail: DetailListe): ResumeListe {
  return {
    id: detail.id,
    title: detail.title,
    kind: detail.kind,
    event_id: detail.event_id,
    articles_total: detail.articles.length,
    articles_faits: detail.articles.filter((a) => a.is_done).length,
  };
}

/** Les listes de courses du groupe, avec leur avancement. Sur PC : Maître-Détail ; sur téléphone : cartes tactiles. */
export function Listes({ groupId }: { groupId: string }) {
  const mode = useModeInterface();
  const estTelephone = mode === 'telephone';
  // Lecture initiale (trois états) ; `listes` en est la copie locale, rafraîchie par le temps réel sans repasser par le squelette.
  const lecture = useLecture(() => listerListes(groupId), [groupId]);
  const [source, setSource] = useState(lecture.donnees);
  const [listes, setListes] = useState<ResumeListe[] | null>(lecture.donnees);
  if (source !== lecture.donnees) {
    setSource(lecture.donnees);
    setListes(lecture.donnees);
  }
  const [listeSelectionneeId, setListeSelectionneeId] = useState<string | null>(null);
  const { erreur: erreurGroupe } = useGroupe();
  const { enCours, lancer } = useSoumission();
  const champTitre = useRef<HTMLInputElement>(null);
  const [titre, setTitre] = useState('');
  const [typeListe, setTypeListe] = useState<TypeListe>('courses');
  const [erreur, setErreur] = useState<string | null>(null);

  const { recharger, planifier } = useRechargement(
    () => listerListes(groupId),
    setListes,
    (err) => setErreur(messageDe(err)),
  );
  useTempsReelGroupe({
    onOuvert: recharger,
    onEvenement: (e) => {
      if (e.ressource === 'liste' || e.ressource === 'article') planifier();
    },
  });

  const creer = (evt: FormEvent): void => {
    evt.preventDefault();
    const net = titre.trim();
    if (net === '') return;
    lancer(() =>
      creerListe(groupId, net, null, typeListe).then((l) => {
        if (mode === 'pc') {
          const resume = versResumeListe(l);
          setTitre('');
          setListes((courantes) => (courantes === null ? [resume] : [resume, ...courantes.filter((x) => x.id !== resume.id)]));
          setListeSelectionneeId(l.id);
          return;
        }
        window.location.hash = lienListe(groupId, l.id);
      }),
    ).catch((err: unknown) => setErreur(messageDe(err)));
  };

  const surListeSupprimee = (listeId: string): void => {
    setListes((courantes) => (courantes === null ? null : courantes.filter((x) => x.id !== listeId)));
    setListeSelectionneeId((actuel) => (actuel === listeId ? null : actuel));
  };

  const surListeChangee = (detail: DetailListe): void => {
    const resume = versResumeListe(detail);
    setListes((courantes) => {
      if (courantes === null) return null;
      const existant = courantes.find((x) => x.id === resume.id);
      if (
        existant !== undefined &&
        existant.title === resume.title &&
        existant.articles_total === resume.articles_total &&
        existant.articles_faits === resume.articles_faits
      ) {
        return courantes;
      }
      return courantes.map((x) => (x.id === resume.id ? resume : x));
    });
  };

  const listeListes = listes ?? [];
  const listeSelectionnee = listeListes.find((l) => l.id === listeSelectionneeId) ?? listeListes[0] ?? null;

  return (
    <section className={estTelephone ? 'm-stack' : 'd-col-stack'}>
      <EnteteGroupe ongletActif="listes" titre={t('listes.titre')} />
      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      <form className={estTelephone ? 'm-carte' : 'd-carte'} onSubmit={creer}>
        <div className="barre-ajout-ligne" style={{ padding: 0 }}>
          <input
            ref={champTitre}
            type="text"
            value={titre}
            maxLength={120}
            aria-label={t('listes.nouvelle')}
            placeholder={t('listes.placeholder_nom')}
            onChange={(e) => setTitre(e.target.value)}
          />
          <select
            aria-label={t('listes.type_label')}
            value={typeListe}
            onChange={(e) => setTypeListe(e.target.value as TypeListe)}
            className="select-type-liste"
          >
            <option value="courses">{t('listes.type_courses')}</option>
            <option value="affaires">{t('listes.type_affaires')}</option>
            <option value="taches">{t('listes.type_taches')}</option>
          </select>
          <button
            type="submit"
            className={estTelephone ? 'm-btn m-btn--primary' : 'btn btn-primary btn-sm'}
            disabled={titre.trim() === '' || enCours}
          >
            {enCours ? t('commun.creation') : t('listes.creer_court')}
          </button>
        </div>
      </form>

      <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
        {listes !== null && (listes.length === 0 || listeSelectionnee === null) ? (
          <div className={estTelephone ? 'm-carte' : 'd-carte'}>
            <div className={estTelephone ? 'm-empty' : 'empty-state'}>
              <p>{t('listes.aucune')}</p>
              <button
                type="button"
                className={estTelephone ? 'm-btn m-btn--primary m-btn--sm' : 'btn btn-primary btn-sm'}
                onClick={() => champTitre.current?.focus()}
              >
                {t('listes.creer')}
              </button>
            </div>
          </div>
        ) : mode === 'pc' && listeSelectionnee !== null ? (
          <div className="d-master-detail">
            <div className="d-master-pane">
              <ul className="d-master-list" style={{ listStyle: 'none', margin: 0, padding: '2px' }}>
                {listeListes.map((l) => {
                  const { cleType, titrePropre } = extraireTypeListe(l);
                  const actif = l.id === listeSelectionnee.id;
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        className={`d-master-item${actif ? ' is-selected' : ''}`}
                        aria-current={actif ? 'true' : undefined}
                        onClick={() => setListeSelectionneeId(l.id)}
                      >
                        <div className="flex-between gap-2" style={{ minWidth: 0 }}>
                          <div className="flex gap-2" style={{ minWidth: 0, flex: 1 }}>
                            <span className="kpi-icone-badge module-icone-badge kpi-badge-emeraude" aria-hidden="true">
                              <IconeListe className="icone" />
                            </span>
                            <div className="stack-sm" style={{ gap: '0.1rem', minWidth: 0, flex: 1 }}>
                              <span className="fw-600 text-sm truncate">{titrePropre}</span>
                              <span className="text-xs text-muted">
                                {t('listes.compteur_court', {
                                  faits: String(l.articles_faits),
                                  total: String(l.articles_total),
                                })}
                              </span>
                            </div>
                          </div>
                          <span className="badge">{cleType}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="d-detail-pane">
              <ContenuListe
                key={`${groupId}/${listeSelectionnee.id}`}
                groupId={groupId}
                listeId={listeSelectionnee.id}
                embarque
                onSupprimee={surListeSupprimee}
                onListeChangee={surListeChangee}
              />
            </div>
          </div>
        ) : (
          <GrilleCartes
            elements={listeListes}
            cle={(l) => l.id}
            rendu={(l) => {
              const { cleType, titrePropre } = extraireTypeListe(l);
              const pct = l.articles_total === 0 ? 0 : Math.round((l.articles_faits / l.articles_total) * 100);
              return (
                <a className="m-carte m-carte-tap" style={{ textDecoration: 'none' }} href={lienListe(groupId, l.id)}>
                  <div className="m-row-between">
                    <span className="kpi-icone-badge module-icone-badge kpi-badge-emeraude">
                      <IconeListe className="icone" />
                    </span>
                    <span className="m-badge">{cleType}</span>
                  </div>
                  <strong className="fw-700" style={{ fontSize: 'var(--taille-base)', color: 'var(--texte)' }}>
                    {titrePropre}
                  </strong>
                  <div className="m-stack-sm" style={{ gap: '0.35rem' }}>
                    <div className="m-progress-track" aria-hidden="true">
                      <div className="m-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-xs m-muted">
                      {t('liste.progression', { faits: String(l.articles_faits), total: String(l.articles_total) })}
                    </span>
                  </div>
                </a>
              );
            }}
          />
        )}
      </ChargementPage>
    </section>
  );
}
