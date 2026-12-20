import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { connecter, demanderReinitialisation, inscrire, lireMethodesConnexion } from '../api/groupes';
import { Erreur, messageDe } from '../components/Erreur';
import { PiedDePage } from '../components/PiedDePage';
import { t } from '../i18n';

type Mode = 'connexion' | 'inscription' | 'oubli';

const REGEX_USERNAME = /^[A-Za-z0-9_.-]{3,32}$/;

interface PropsConnexion {
  onConnecte: () => void;
  modeInitial?: 'connexion' | 'inscription';
  afficherRetourAccueil?: boolean;
}

/** Écran minimal de connexion / inscription / mot de passe oublié. `onConnecte` est appelé une fois la session ouverte. */
export function Connexion({ onConnecte, modeInitial = 'connexion', afficherRetourAccueil = true }: PropsConnexion) {
  const [mode, setMode] = useState<Mode>(modeInitial);
  useEffect(() => {
    setMode(modeInitial);
    setErreur(null);
    setInfo(null);
    setErreursChamps({});
  }, [modeInitial]);
  const [email, setEmail] = useState('');
  const [nom, setNom] = useState('');
  const [nomAffiche, setNomAffiche] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [erreursChamps, setErreursChamps] = useState<{
    email?: string;
    nom?: string;
    nomAffiche?: string;
    motDePasse?: string;
  }>({});
  const idBase = useId();
  // Une requête en vol bloque la suivante : un double clic enverrait deux inscriptions ou deux e-mails de
  // réinitialisation. Le garde est un `ref` : React groupe les mises à jour, donc un état serait encore à `false`
  // pour tous les clics d'une même salve. L'état `envoi` ne sert qu'à griser le bouton.
  const enVol = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const [googleActif, setGoogleActif] = useState(false);

  useEffect(() => {
    let annule = false;
    lireMethodesConnexion()
      .then((m) => {
        if (!annule) setGoogleActif(m.google);
      })
      .catch(() => {
        // Sans réponse, le bouton Google reste masqué sans bloquer la connexion classique.
      });
    return () => {
      annule = true;
    };
  }, []);

  useEffect(() => {
    const idx = window.location.hash.indexOf('?');
    if (idx < 0) return;
    const params = new URLSearchParams(window.location.hash.slice(idx + 1));
    const code = params.get('erreur');
    if (code === null) return;
    const messages: Record<string, string> = {
      google_annule: t('connexion.erreur_google_annule'),
      google_email_non_verifie: t('connexion.erreur_google_email_non_verifie'),
      inscription_fermee: t('connexion.erreur_google_inscription_fermee'),
    };
    setErreur(messages[code] ?? t('connexion.erreur_google_echec'));
  }, []);

  const changerMode = (suivant: Mode): void => {
    setMode(suivant);
    setErreur(null);
    setInfo(null);
    setErreursChamps({});
  };

  const validerInscription = (): boolean => {
    const suivantes: typeof erreursChamps = {};
    const emailPropre = email.trim();
    if (emailPropre === '' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
      suivantes.email = t('connexion.erreur_email');
    }
    if (!REGEX_USERNAME.test(nom.trim())) {
      suivantes.nom = t('connexion.erreur_nom_utilisateur');
    }
    if (nomAffiche.trim().length > 60) {
      suivantes.nomAffiche = t('connexion.erreur_nom_affiche_long');
    }
    if (motDePasse.length < 10) {
      suivantes.motDePasse = t('connexion.erreur_mot_de_passe_court');
    }
    setErreursChamps(suivantes);
    return Object.keys(suivantes).length === 0;
  };

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    if (enVol.current) return;
    setErreur(null);
    setInfo(null);
    if (mode === 'inscription' && !validerInscription()) return;
    enVol.current = true;
    setEnvoi(true);
    let action: Promise<void>;
    if (mode === 'inscription') {
      action = inscrire(email.trim(), nom.trim(), motDePasse, nomAffiche).then(() => {
        setInfo(t('connexion.inscription_envoyee'));
        setMode('connexion');
        setErreursChamps({});
      });
    } else if (mode === 'oubli') {
      // Réponse volontairement identique que l'adresse existe ou non : l'écran ne doit pas révéler l'inverse.
      action = demanderReinitialisation(email).then(() => {
        setInfo(t('oubli.envoye'));
        setMode('connexion');
      });
    } else {
      action = connecter(email, motDePasse).then(onConnecte);
    }
    action.catch((err: unknown) => setErreur(messageDe(err))).finally(() => {
      enVol.current = false;
      setEnvoi(false);
    });
  };

  const titre = mode === 'inscription' ? 'connexion.titre_inscription' : mode === 'oubli' ? 'oubli.titre' : 'connexion.titre_connexion';

  return (
    <main className="connexion-enveloppe">
      <section className="carte connexion-carte">
        <div className="connexion-entete">
          <img src="/icons/logo.png" alt={''} className="connexion-logo" aria-hidden="true" />
          <h1 className="marque">{t('app.nom')}</h1>
          <p className="discret">{t('app.accroche')}</p>
        </div>
        <h2>{t(titre)}</h2>
        {mode === 'oubli' && <p className="discret">{t('oubli.explication')}</p>}
        {googleActif && mode !== 'oubli' && (
          <>
            <a href="/api/auth/google" className="bouton bouton-secondaire bouton-google">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>{t('connexion.continuer_google')}</span>
            </a>
            <div className="connexion-separateur" aria-hidden="true">
              <span>{t('connexion.ou_bien')}</span>
            </div>
          </>
        )}
        <form onSubmit={soumettre} className="formulaire" noValidate={mode === 'inscription'}>
          <label htmlFor={`${idBase}-email`}>{t('connexion.email')}</label>
          <input
            id={`${idBase}-email`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            aria-invalid={erreursChamps.email !== undefined}
            {...(erreursChamps.email !== undefined ? { 'aria-describedby': `${idBase}-err-email` } : {})}
          />
          {erreursChamps.email !== undefined && (
            <p id={`${idBase}-err-email`} className="erreur-champ">
              {erreursChamps.email}
            </p>
          )}
          {mode === 'inscription' && (
            <>
              <label htmlFor={`${idBase}-nom`}>{t('connexion.nom_utilisateur')}</label>
              <input
                id={`${idBase}-nom`}
                type="text"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                required
                minLength={3}
                maxLength={32}
                autoComplete="username"
                aria-invalid={erreursChamps.nom !== undefined}
                aria-describedby={
                  erreursChamps.nom !== undefined ? `${idBase}-aide-nom ${idBase}-err-nom` : `${idBase}-aide-nom`
                }
              />
              <p id={`${idBase}-aide-nom`} className="texte-doux">
                {t('connexion.aide_nom_utilisateur')}
              </p>
              {erreursChamps.nom !== undefined && (
                <p id={`${idBase}-err-nom`} className="erreur-champ">
                  {erreursChamps.nom}
                </p>
              )}

              <label htmlFor={`${idBase}-nom-affiche`}>{t('connexion.nom_affiche')}</label>
              <input
                id={`${idBase}-nom-affiche`}
                type="text"
                value={nomAffiche}
                onChange={(e) => setNomAffiche(e.target.value)}
                maxLength={60}
                autoComplete="name"
                aria-invalid={erreursChamps.nomAffiche !== undefined}
                aria-describedby={
                  erreursChamps.nomAffiche !== undefined
                    ? `${idBase}-aide-nom-affiche ${idBase}-err-nom-affiche`
                    : `${idBase}-aide-nom-affiche`
                }
              />
              <p id={`${idBase}-aide-nom-affiche`} className="texte-doux">
                {t('connexion.aide_nom_affiche')}
              </p>
              {erreursChamps.nomAffiche !== undefined && (
                <p id={`${idBase}-err-nom-affiche`} className="erreur-champ">
                  {erreursChamps.nomAffiche}
                </p>
              )}
            </>
          )}
          {mode !== 'oubli' && (
            <>
              <div className="connexion-champ-entete">
                <label htmlFor={`${idBase}-mdp`}>{t('connexion.mot_de_passe')}</label>
                {mode === 'connexion' && (
                  <button type="button" className="connexion-oubli-lien" onClick={() => changerMode('oubli')}>
                    {t('oubli.lien')}
                  </button>
                )}
              </div>
              <input
                id={`${idBase}-mdp`}
                type="password"
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
                required
                minLength={mode === 'inscription' ? 10 : undefined}
                autoComplete={mode === 'inscription' ? 'new-password' : 'current-password'}
                aria-invalid={erreursChamps.motDePasse !== undefined}
                aria-describedby={
                  mode === 'inscription'
                    ? erreursChamps.motDePasse !== undefined
                      ? `${idBase}-aide-mdp ${idBase}-err-mdp`
                      : `${idBase}-aide-mdp`
                    : undefined
                }
              />
              {mode === 'inscription' && (
                <p id={`${idBase}-aide-mdp`} className="texte-doux">
                  {t('connexion.aide_mot_de_passe')}
                </p>
              )}
              {erreursChamps.motDePasse !== undefined && (
                <p id={`${idBase}-err-mdp`} className="erreur-champ">
                  {erreursChamps.motDePasse}
                </p>
              )}
            </>
          )}
          <button type="submit" className="bouton-primaire connexion-soumettre" disabled={envoi}>
            {mode === 'inscription' ? t('connexion.s_inscrire') : mode === 'oubli' ? t('oubli.envoyer') : t('connexion.se_connecter')}
          </button>
        </form>
        {info !== null && (
          <p role="status" className="info">
            {info}
          </p>
        )}
        <Erreur message={erreur} />
        <div className="connexion-actions-secondaires">
          <button
            type="button"
            className="connexion-bascule"
            onClick={() => changerMode(mode === 'connexion' ? 'inscription' : 'connexion')}
          >
            {mode === 'inscription' ? t('connexion.vers_connexion') : mode === 'oubli' ? t('oubli.retour') : t('connexion.vers_inscription')}
          </button>
          {afficherRetourAccueil && (
            <a href="#/" className="connexion-retour-accueil">
              {t('landing.retour_accueil')}
            </a>
          )}
        </div>
      </section>
      <div className="connexion-pied">
        <PiedDePage />
      </div>
    </main>
  );
}
