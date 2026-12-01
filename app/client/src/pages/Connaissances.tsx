import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lireCarteConnaissances, type CarteConnaissances } from '../api/connaissances';
import { Erreur, messageDe } from '../components/Erreur';
import { t } from '../i18n';
import { initialesDe } from '../lib/initiales';

const COULEURS_GROUPES = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#e11d48'];

interface NoeudGraphe {
  readonly id: string;
  readonly nom: string;
  readonly initiales: string;
  readonly estMoi: boolean;
  readonly groupes: ReadonlyArray<{ readonly group_id: string; readonly name: string }>;
  readonly couleur: string;
  readonly rayon: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

interface LienGraphe {
  readonly source: string;
  readonly cible: string;
  readonly type: 'direct' | 'intra' | 'recoupement';
}

function construireGraphe(carte: CarteConnaissances): {
  noeuds: NoeudGraphe[];
  liens: LienGraphe[];
  groupesUniques: ReadonlyArray<{ readonly group_id: string; readonly name: string; readonly couleur: string }>;
} {
  const couleurParGroupe = new Map<string, string>();
  const groupesUniques: Array<{ group_id: string; name: string; couleur: string }> = [];

  for (const c of carte.connaissances) {
    for (const g of c.groupes) {
      if (!couleurParGroupe.has(g.group_id)) {
        const couleur = COULEURS_GROUPES[groupesUniques.length % COULEURS_GROUPES.length] ?? '#2563eb';
        couleurParGroupe.set(g.group_id, couleur);
        groupesUniques.push({ group_id: g.group_id, name: g.name, couleur });
      }
    }
  }

  const noeuds: NoeudGraphe[] = [
    {
      id: carte.moi.user_id,
      nom: carte.moi.display_name,
      initiales: initialesDe(carte.moi.display_name),
      estMoi: true,
      groupes: [],
      couleur: '#4338ca',
      rayon: 26,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      phase: 0,
    },
  ];

  const total = carte.connaissances.length;
  carte.connaissances.forEach((c, index) => {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    const distance = 160 + (index % 2) * 35;
    const premierGroupe = c.groupes[0]?.group_id;
    noeuds.push({
      id: c.user_id,
      nom: c.display_name,
      initiales: initialesDe(c.display_name),
      estMoi: false,
      groupes: c.groupes,
      couleur: (premierGroupe !== undefined ? couleurParGroupe.get(premierGroupe) : undefined) ?? '#2563eb',
      rayon: c.groupes.length > 1 ? 19 : 16,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      vx: 0,
      vy: 0,
      phase: (index + 1) * 1.37,
    });
  });

  const liens: LienGraphe[] = [];
  for (const c of carte.connaissances) {
    liens.push({ source: carte.moi.user_id, cible: c.user_id, type: 'direct' });
  }
  // Liens intra-groupes entre connaissances partageant déjà un même groupe avec moi.
  for (let i = 0; i < carte.connaissances.length; i++) {
    const a = carte.connaissances[i];
    if (a === undefined) continue;
    const idsA = new Set(a.groupes.map((g) => g.group_id));
    for (let j = i + 1; j < carte.connaissances.length; j++) {
      const b = carte.connaissances[j];
      if (b === undefined) continue;
      if (b.groupes.some((g) => idsA.has(g.group_id))) {
        liens.push({ source: a.user_id, cible: b.user_id, type: 'intra' });
      }
    }
  }
  for (const l of carte.connexions_croisees) {
    liens.push({ source: l.user_a, cible: l.user_b, type: 'recoupement' });
  }

  return { noeuds, liens, groupesUniques };
}

/** Carte interactive des connaissances (graphe façon Obsidian) et connexions croisées hors groupe. */
export function Connaissances() {
  const [carte, setCarte] = useState<CarteConnaissances | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtreGroupe, setFiltreGroupe] = useState<string>('tous');
  const [recherche, setRecherche] = useState<string>('');
  const [selectionne, setSelectionne] = useState<NoeudGraphe | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<{ x: number; y: number; zoom: number }>({ x: 0, y: 0, zoom: 1 });
  const etatRef = useRef<{
    filtreGroupe: string;
    termeRecherche: string;
    selectionneId: string | null;
  }>({ filtreGroupe: 'tous', termeRecherche: '', selectionneId: null });

  etatRef.current.filtreGroupe = filtreGroupe;
  etatRef.current.termeRecherche = recherche.trim().toLowerCase();
  etatRef.current.selectionneId = selectionne?.id ?? null;

  const charger = useCallback((): void => {
    setErreur(null);
    lireCarteConnaissances()
      .then((c) => setCarte(c))
      .catch((err: unknown) => setErreur(messageDe(err)));
  }, []);

  useEffect(charger, [charger]);

  const graphe = useMemo(() => (carte === null ? null : construireGraphe(carte)), [carte]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || graphe === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;

    const { noeuds, liens } = graphe;
    const parId = new Map(noeuds.map((n) => [n.id, n]));
    const mouvementReduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let largeur = canvas.clientWidth;
    let hauteur = canvas.clientHeight;
    let dpr = window.devicePixelRatio || 1;
    let survole: NoeudGraphe | null = null;
    let glisse: NoeudGraphe | null = null;
    let panEnCours = false;
    let dernierPointeur = { x: 0, y: 0 };
    let distanceGlissement = 0;
    let animId = 0;

    const redimensionner = (): void => {
      largeur = canvas.clientWidth;
      hauteur = canvas.clientHeight;
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(largeur * dpr);
      canvas.height = Math.floor(hauteur * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const noeudVisible = (n: NoeudGraphe): boolean =>
      n.estMoi || etatRef.current.filtreGroupe === 'tous' || n.groupes.some((g) => g.group_id === etatRef.current.filtreGroupe);

    const lienVisible = (l: LienGraphe): boolean => {
      const a = parId.get(l.source);
      const b = parId.get(l.cible);
      return a !== undefined && b !== undefined && noeudVisible(a) && noeudVisible(b);
    };

    const sontConnectes = (idA: string, idB: string): boolean =>
      idA === idB ||
      liens.some((l) => lienVisible(l) && ((l.source === idA && l.cible === idB) || (l.source === idB && l.cible === idA)));

    const ecranVersMonde = (sx: number, sy: number): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const cam = cameraRef.current;
      return {
        x: (sx - rect.left - largeur / 2 - cam.x) / cam.zoom,
        y: (sy - rect.top - hauteur / 2 - cam.y) / cam.zoom,
      };
    };

    const trouverNoeudSous = (mx: number, my: number): NoeudGraphe | null => {
      for (let i = noeuds.length - 1; i >= 0; i--) {
        const n = noeuds[i];
        if (n === undefined || !noeudVisible(n)) continue;
        const dx = mx - n.x;
        const dy = my - n.y;
        if (dx * dx + dy * dy <= (n.rayon + 6) * (n.rayon + 6)) return n;
      }
      return null;
    };

    const surPointerDown = (e: PointerEvent): void => {
      canvas.setPointerCapture(e.pointerId);
      const monde = ecranVersMonde(e.clientX, e.clientY);
      const cible = trouverNoeudSous(monde.x, monde.y);
      dernierPointeur = { x: e.clientX, y: e.clientY };
      distanceGlissement = 0;
      if (cible !== null) {
        glisse = cible;
      } else {
        panEnCours = true;
      }
      canvas.classList.add('en-glissement');
    };

    const surPointerMove = (e: PointerEvent): void => {
      const dx = e.clientX - dernierPointeur.x;
      const dy = e.clientY - dernierPointeur.y;
      distanceGlissement += Math.hypot(dx, dy);
      dernierPointeur = { x: e.clientX, y: e.clientY };

      const monde = ecranVersMonde(e.clientX, e.clientY);
      if (glisse !== null) {
        glisse.x = monde.x;
        glisse.y = monde.y;
        glisse.vx = 0;
        glisse.vy = 0;
      } else if (panEnCours) {
        cameraRef.current.x += dx;
        cameraRef.current.y += dy;
      } else {
        survole = trouverNoeudSous(monde.x, monde.y);
        canvas.style.cursor = survole !== null ? 'pointer' : 'grab';
      }
    };

    const surPointerUp = (): void => {
      if (glisse !== null && distanceGlissement < 5) {
        const cible = glisse;
        setSelectionne((prec) => (prec?.id === cible.id ? null : cible));
      } else if (panEnCours && distanceGlissement < 5) {
        setSelectionne(null);
      }
      glisse = null;
      panEnCours = false;
      canvas.classList.remove('en-glissement');
    };

    const surWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const facteur = e.deltaY < 0 ? 1.09 : 0.92;
      cameraRef.current.zoom = Math.min(2.2, Math.max(0.45, cameraRef.current.zoom * facteur));
    };

    redimensionner();
    window.addEventListener('resize', redimensionner);
    canvas.addEventListener('pointerdown', surPointerDown);
    canvas.addEventListener('pointermove', surPointerMove);
    canvas.addEventListener('pointerup', surPointerUp);
    canvas.addEventListener('wheel', surWheel, { passive: false });

    const boucle = (temps: number): void => {
      const actifs = noeuds.filter(noeudVisible);
      for (let i = 0; i < actifs.length; i++) {
        for (let j = i + 1; j < actifs.length; j++) {
          const a = actifs[i];
          const b = actifs[j];
          if (a === undefined || b === undefined) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist2 = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(dist2);
          const force = 2500 / dist2;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          if (a !== glisse) {
            a.vx -= fx;
            a.vy -= fy;
          }
          if (b !== glisse) {
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      for (const l of liens) {
        if (!lienVisible(l)) continue;
        const a = parId.get(l.source);
        const b = parId.get(l.cible);
        if (a === undefined || b === undefined) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const longueurCible = l.type === 'direct' ? 180 : l.type === 'recoupement' ? 160 : 125;
        const raideur = l.type === 'direct' ? 0.016 : l.type === 'recoupement' ? 0.01 : 0.008;
        const force = (dist - longueurCible) * raideur;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        if (a !== glisse) {
          a.vx += fx;
          a.vy += fy;
        }
        if (b !== glisse) {
          b.vx -= fx;
          b.vy -= fy;
        }
      }

      for (const n of actifs) {
        if (n === glisse) continue;
        const rappel = n.estMoi ? 0.025 : 0.004;
        n.vx -= n.x * rappel;
        n.vy -= n.y * rappel;
        if (!mouvementReduit) {
          n.vx += Math.sin(temps * 0.0012 + n.phase) * 0.032;
          n.vy += Math.cos(temps * 0.001 + n.phase * 1.3) * 0.032;
        }
        n.vx *= 0.88;
        n.vy *= 0.88;
        n.x += n.vx;
        n.y += n.vy;
      }

      const styles = getComputedStyle(document.documentElement);
      const couleurTexte = styles.getPropertyValue('--texte').trim() || '#0f172a';
      const couleurTexteDoux = styles.getPropertyValue('--texte-doux').trim() || '#475569';
      const couleurSurface = styles.getPropertyValue('--surface').trim() || '#ffffff';
      const couleurRecoupement = '#db2777';
      const focusId = survole?.id ?? etatRef.current.selectionneId;

      ctx.clearRect(0, 0, largeur, hauteur);
      ctx.save();
      ctx.translate(largeur / 2 + cameraRef.current.x, hauteur / 2 + cameraRef.current.y);
      ctx.scale(cameraRef.current.zoom, cameraRef.current.zoom);

      for (const l of liens) {
        if (!lienVisible(l)) continue;
        const a = parId.get(l.source);
        const b = parId.get(l.cible);
        if (a === undefined || b === undefined) continue;
        const actif = focusId === null || l.source === focusId || l.cible === focusId;

        ctx.save();
        ctx.globalAlpha = actif ? 1 : 0.14;
        ctx.beginPath();
        if (l.type === 'recoupement') {
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(mx - dy * 0.14, my + dx * 0.14, b.x, b.y);
          ctx.strokeStyle = couleurRecoupement;
          ctx.lineWidth = actif && focusId !== null ? 3 : 2.2;
          ctx.setLineDash([7, 5]);
          if (!mouvementReduit) ctx.lineDashOffset = -(temps * 0.018);
        } else {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = l.type === 'intra' ? 'rgba(99, 102, 241, 0.22)' : 'rgba(100, 116, 139, 0.36)';
          ctx.lineWidth = l.type === 'direct' ? 1.8 : 1.1;
        }
        ctx.stroke();
        ctx.restore();
      }

      for (const n of noeuds) {
        if (!noeudVisible(n)) continue;
        const rechercheOk =
          etatRef.current.termeRecherche === '' || n.nom.toLowerCase().includes(etatRef.current.termeRecherche);
        const lieAuFocus = focusId === null || sontConnectes(focusId, n.id);
        const estFocus = n.id === focusId;

        ctx.save();
        ctx.globalAlpha = (rechercheOk ? 1 : 0.16) * (lieAuFocus ? 1 : 0.2);

        if (n.estMoi || estFocus) {
          ctx.beginPath();
          const pulse = mouvementReduit ? 0 : Math.sin(temps * 0.003) * 1.5;
          ctx.arc(n.x, n.y, n.rayon + 7 + pulse, 0, Math.PI * 2);
          ctx.fillStyle = n.estMoi ? 'rgba(99, 102, 241, 0.18)' : 'rgba(219, 39, 119, 0.18)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.rayon, 0, Math.PI * 2);
        ctx.fillStyle = n.couleur;
        ctx.fill();
        ctx.lineWidth = n.id === etatRef.current.selectionneId ? 3 : 2;
        ctx.strokeStyle = couleurSurface;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${n.estMoi ? 12 : 10.5}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.initiales, n.x, n.y + 0.5);

        ctx.fillStyle = estFocus ? couleurTexte : couleurTexteDoux;
        ctx.font = `${n.estMoi || estFocus ? '700' : '600'} 12px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillText(n.nom, n.x, n.y + n.rayon + 14);

        ctx.restore();
      }

      ctx.restore();
      animId = requestAnimationFrame(boucle);
    };

    animId = requestAnimationFrame(boucle);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', redimensionner);
      canvas.removeEventListener('pointerdown', surPointerDown);
      canvas.removeEventListener('pointermove', surPointerMove);
      canvas.removeEventListener('pointerup', surPointerUp);
      canvas.removeEventListener('wheel', surWheel);
    };
  }, [graphe]);

  const recentrer = (): void => {
    cameraRef.current.x = 0;
    cameraRef.current.y = 0;
    cameraRef.current.zoom = 1;
  };

  if (erreur !== null) {
    return (
      <section className="carte">
        <h2>{t('connaissances.titre')}</h2>
        <Erreur message={erreur} onReessayer={charger} />
      </section>
    );
  }

  if (carte === null || graphe === null) {
    return (
      <section className="carte">
        <h2>{t('connaissances.titre')}</h2>
        <p className="texte-doux">{t('commun.chargement')}</p>
      </section>
    );
  }

  if (carte.connaissances.length === 0) {
    return (
      <section className="carte">
        <h2>{t('connaissances.titre')}</h2>
        <p className="discret">{t('connaissances.vide')}</p>
      </section>
    );
  }

  const noeudParId = new Map(graphe.noeuds.map((n) => [n.id, n]));
  const croiseesSelection =
    selectionne === null
      ? []
      : carte.connexions_croisees
          .filter((l) => l.user_a === selectionne.id || l.user_b === selectionne.id)
          .map((l) => noeudParId.get(l.user_a === selectionne.id ? l.user_b : l.user_a))
          .filter((n): n is NoeudGraphe => n !== undefined);

  return (
    <section className="carte connaissances-page">
      <div className="carte-entete">
        <div>
          <h2>{t('connaissances.titre')}</h2>
          <p className="texte-doux">{t('connaissances.sous_titre')}</p>
        </div>
        <button type="button" className="bouton bouton-compact" onClick={recentrer}>
          {t('connaissances.recentrer')}
        </button>
      </div>

      {!carte.moi.cross_group_links_visible && (
        <p className="message-info">
          {t('connaissances.desactive_info')} <a href="#/compte">{t('nav.compte')}</a>
        </p>
      )}

      <div className="connaissances-barre">
        <input
          type="search"
          className="connaissances-recherche"
          placeholder={t('connaissances.rechercher')}
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
        />
        <div className="connaissances-filtres">
          <button
            type="button"
            className={`pilule${filtreGroupe === 'tous' ? ' active' : ''}`}
            onClick={() => setFiltreGroupe('tous')}
          >
            {t('connaissances.tous')}
          </button>
          {graphe.groupesUniques.map((g) => (
            <button
              key={g.group_id}
              type="button"
              className={`pilule${filtreGroupe === g.group_id ? ' active' : ''}`}
              onClick={() => setFiltreGroupe(g.group_id)}
            >
              <span className="connaissances-point" style={{ backgroundColor: g.couleur }} aria-hidden="true" />
              {g.name}
            </button>
          ))}
        </div>
      </div>

      <div className="connaissances-scene">
        <canvas ref={canvasRef} className="connaissances-canvas" aria-label={t('connaissances.titre')} />
        <div className="connaissances-legende">
          <span>
            <i className="connaissances-trait-direct" aria-hidden="true" />
            {t('connaissances.legende_direct')}
          </span>
          <span>
            <i className="connaissances-trait-croise" aria-hidden="true" />
            {t('connaissances.legende_croise')}
          </span>
        </div>
      </div>

      {selectionne !== null && (
        <aside className="connaissances-detail" aria-live="polite">
          <div className="connaissances-detail-entete">
            <strong>{selectionne.nom}</strong>
            <button type="button" className="bouton bouton-compact" onClick={() => setSelectionne(null)}>
              {t('connaissances.fermer')}
            </button>
          </div>
          {!selectionne.estMoi && (
            <div className="connaissances-detail-bloc">
              <p className="texte-doux">{t('connaissances.groupes_communs')}</p>
              <div className="connaissances-etiquettes">
                {selectionne.groupes.map((g) => (
                  <a key={g.group_id} href={`#/groupe/${encodeURIComponent(g.group_id)}`} className="pilule">
                    {g.name}
                  </a>
                ))}
              </div>
            </div>
          )}
          <div className="connaissances-detail-bloc">
            <p className="texte-doux">{t('connaissances.connexions_croisees')}</p>
            {croiseesSelection.length === 0 ? (
              <p className="texte-doux">{t('connaissances.aucune_croisee')}</p>
            ) : (
              <>
                <div className="connaissances-etiquettes">
                  {croiseesSelection.map((autre) => (
                    <span key={autre.id} className="pilule connaissances-pilule-croisee">
                      {t('connaissances.connait', { nom: autre.nom })}
                    </span>
                  ))}
                </div>
                <p className="texte-doux">{t('connaissances.note_cloisonnement')}</p>
              </>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
