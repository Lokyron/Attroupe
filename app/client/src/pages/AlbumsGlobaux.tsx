import { useMemo, useState } from 'react';
import { listerTousMesAlbums, type AlbumGlobal } from '../api/immich';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { IconeCamera } from '../components/Icones';
import { useLecture } from '../hooks/useLecture';
import { t } from '../i18n';
import { lienAlbum } from '../lib/liens';
import { cleAccord } from '../lib/pluriel';

/** Vue globale multi-groupes de tous les albums photo/vidéo accessibles à l'utilisateur (`#/albums`). */
export function AlbumsGlobaux() {
  const { donnees, etat, erreur, recharger } = useLecture<AlbumGlobal[]>(() => listerTousMesAlbums(), []);
  const [filtreGroupe, setFiltreGroupe] = useState<string>('tous');

  const albums = donnees ?? [];
  const groupesPresents = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of albums) {
      if (!map.has(a.group_id)) map.set(a.group_id, a.group_name);
    }
    return Array.from(map.entries()).map(([id, nom]) => ({ id, nom }));
  }, [albums]);

  const albumsFiltres = useMemo(
    () => (filtreGroupe === 'tous' ? albums : albums.filter((a) => a.group_id === filtreGroupe)),
    [albums, filtreGroupe],
  );

  return (
    <section className="page-groupe-pile">
      <div className="d-carte" style={{ padding: 'var(--espace-4)' }}>
        <div className="d-carte-head" style={{ marginBottom: groupesPresents.length > 1 ? 'var(--espace-3)' : 0 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--taille-xl)' }}>{t('photos.tous_albums_titre')}</h1>
            <p className="discret" style={{ margin: '0.2rem 0 0' }}>
              {t('photos.tous_albums_sous_titre')}
            </p>
          </div>
        </div>
        {groupesPresents.length > 1 && (
          <div className="pills-row" role="group" aria-label={t('photos.tous_groupes')}>
            <button
              type="button"
              className={`pill${filtreGroupe === 'tous' ? ' is-active' : ''}`}
              aria-pressed={filtreGroupe === 'tous'}
              onClick={() => setFiltreGroupe('tous')}
            >
              {t('photos.tous_groupes')}
            </button>
            {groupesPresents.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`pill${filtreGroupe === g.id ? ' is-active' : ''}`}
                aria-pressed={filtreGroupe === g.id}
                onClick={() => setFiltreGroupe(g.id)}
              >
                {g.nom}
              </button>
            ))}
          </div>
        )}
      </div>

      <ChargementPage etat={etat} erreur={erreur} onReessayer={recharger} squelette={<SqueletteCarte />}>
        {albumsFiltres.length === 0 ? (
          <div className="carte">
            <p className="discret">{t('photos.aucun_album_global')}</p>
          </div>
        ) : (
          <div className="gp-albums-grille">
            {albumsFiltres.map((a) => (
              <a
                key={a.id}
                href={lienAlbum(a.group_id, a.id)}
                className="gp-album-carte"
                style={{ textDecoration: 'none' }}
              >
                <div className="gp-album-couverture">
                  {a.cover_url !== null ? (
                    <img src={a.cover_url} alt={''} loading="lazy" decoding="async" />
                  ) : (
                    <div className="gp-album-vide" aria-hidden="true">
                      <IconeCamera className="icone" />
                    </div>
                  )}
                  <div className="gp-album-voile" aria-hidden="true" />
                  <span className="gp-album-badge-groupe">{a.group_name}</span>
                  <div className="gp-album-legende">
                    <strong className="gp-album-titre">{a.title}</strong>
                    <span className="gp-album-compteur">
                      {t(cleAccord('photos.compteur', a.asset_count), { n: String(a.asset_count) }).trim()}
                    </span>
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </ChargementPage>
    </section>
  );
}
