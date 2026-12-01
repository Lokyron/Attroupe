import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { connecter, demanderReinitialisation, inscrire } from '../api/groupes';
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
              <label htmlFor={`${idBase}-mdp`}>{t('connexion.mot_de_passe')}</label>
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
          <button type="submit" className="bouton-primaire" disabled={envoi}>
            {mode === 'inscription' ? t('connexion.s_inscrire') : mode === 'oubli' ? t('oubli.envoyer') : t('connexion.se_connecter')}
          </button>
        </form>
        {info !== null && (
          <p role="status" className="info">
            {info}
          </p>
        )}
        <Erreur message={erreur} />
        {mode === 'connexion' && (
          <button type="button" className="lien" onClick={() => changerMode('oubli')}>
            {t('oubli.lien')}
          </button>
        )}
        <button type="button" className="lien" onClick={() => changerMode(mode === 'connexion' ? 'inscription' : 'connexion')}>
          {mode === 'inscription' ? t('connexion.vers_connexion') : mode === 'oubli' ? t('oubli.retour') : t('connexion.vers_inscription')}
        </button>
        {afficherRetourAccueil && (
          <a href="#/" className="lien connexion-retour-accueil">
            {t('landing.retour_accueil')}
          </a>
        )}
      </section>
      <div className="connexion-pied">
        <PiedDePage />
      </div>
    </main>
  );
}
