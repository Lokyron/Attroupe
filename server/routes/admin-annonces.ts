// Envoi d'annonces par e-mail via l'API Brevo (réservé aux administrateurs de la plateforme).
import type { Express } from 'express'
import { z } from 'zod'
import type { AdminAnnouncementInfo, AdminAnnouncementPreset, AdminAnnouncementResult } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { sendMail } from '../lib/deliver.ts'
import { parse, zText } from '../lib/http.ts'
import { log } from './admins.ts'
import { contactEmails } from './comptes.ts'

const ANNONCE_V2: AdminAnnouncementPreset = {
  id: 'annonce-v2',
  label: 'Annonce V2 — Attroupe a fait peau neuve',
  subject: 'Attroupe a fait peau neuve',
  text: [
    'Salut,',
    '',
    'J’ai refait Attroupe de zéro. L’idée ne bouge pas : trouver une date, savoir qui vient, se répartir les courses, faire les comptes et garder les photos. Tout est plus simple à lire et plus rapide à faire, surtout sur téléphone.',
    '',
    'Ce que tu dois faire : te reconnecter',
    'Ton adresse e-mail et ton mot de passe n’ont pas changé. Si tu passais par Google, continue comme avant.',
    'Tes groupes, soirées, comptes, messages et photos sont déjà là.',
    'Ouvrir Attroupe : https://www.attroupe.fr/',
    '',
    'Si quelque chose cloche, passe par « Suggestions et problèmes » : je lis tout.',
    'À bientôt dans la bande,',
    'Théo',
  ].join('\n'),
  html: `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Attroupe a fait peau neuve</title>
<style>@media(max-width:480px){.m{padding-left:22px!important;padding-right:22px!important}}</style></head>
<body style="margin:0;padding:0;background:#E8F1EB">
<div style="display:none;max-height:0;overflow:hidden">Tes groupes et tes soirées sont déjà dedans. Il te reste à te reconnecter.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#E8F1EB"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td bgcolor="#0B3D2E" style="background:#0B3D2E;padding:22px 32px" class="m"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="https://www.attroupe.fr/icons/icon-192.png" alt="" width="40" height="40" style="display:block;border:0;border-radius:9px"></td><td style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#FFFFFF;font-size:24px;padding-left:12px">Attroupe</td></tr></table></td></tr>
<tr><td bgcolor="#FFD23F" style="background:#FFD23F;padding:36px 32px 28px" class="m"><h1 style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;font-size:36px;line-height:40px;margin:0 0 14px">Attroupe a fait peau neuve.</h1><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px">Salut,</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0">J’ai refait Attroupe de zéro. L’idée ne bouge pas&nbsp;: trouver une date, savoir qui vient, se répartir les courses, faire les comptes et garder les photos. Tout est plus simple à lire et plus rapide à faire, surtout sur téléphone.</p></td></tr>
<tr><td bgcolor="#FFD23F" style="background:#FFD23F;padding:0 32px 32px" class="m"><img src="https://www.attroupe.fr/annonce/telephone.jpg" alt="Une soirée raclette dans Attroupe : la date, le lieu, les amis qui viennent et les boutons Je viens, Peut-être, Pas là." width="280" height="528" style="display:block;width:100%;max-width:280px;height:auto;border:0;margin:0 auto"></td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:32px 32px 32px" class="m"><h2 style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;font-size:24px;line-height:29px;margin:0 0 10px">Ce que tu dois faire&nbsp;: te reconnecter</h2><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px">Ton adresse e-mail et ton mot de passe n’ont pas changé. Si tu passais par Google, continue comme avant.</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 22px">Tes groupes, soirées, comptes, messages et photos sont déjà là.</p><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FFD23F" style="background:#FFD23F;border-radius:28px"><a href="https://www.attroupe.fr/" style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;display:inline-block;padding:15px 28px;font-size:18px;line-height:22px;text-decoration:none">Ouvrir Attroupe</a></td></tr></table></td></tr>
<tr><td bgcolor="#8FE3BE" style="background:#8FE3BE;padding:32px" class="m"><h2 style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;font-size:24px;line-height:29px;margin:0 0 10px">Chaque soirée tient sur une page</h2><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0">En haut, la date, le lieu et ceux qui viennent. Tu réponds d’un geste, en bas de l’écran. Les courses, les comptes et la discussion sont juste à côté.</p></td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:32px 32px 16px" class="m"><h2 style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;font-size:24px;line-height:29px;margin:0 0 10px">Ce qui est nouveau</h2><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>Une vraie version ordinateur</strong><br>L’accueil, l’agenda et les messages occupent enfin tout l’écran. Tes groupes sont dans la colonne de gauche.</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>Colle ta liste de courses</strong><br>Elle est déjà dans tes notes&nbsp;? Colle-la&nbsp;: Attroupe sépare les articles et les quantités. Chacun touche ensuite «&nbsp;Je prends&nbsp;».</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>Les photos d’iPhone passent telles quelles</strong><br>Dépose-les dans l’album de la soirée, sans les convertir avant.</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>Une idée, un bug&nbsp;? Dis-le depuis l’app</strong><br>Dans ton profil, ouvre «&nbsp;Suggestions et problèmes&nbsp;». Tu peux joindre une capture et suivre la réponse.</p></td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:0 32px 32px" class="m"><img src="https://www.attroupe.fr/annonce/ordinateur.jpg" alt="L’accueil d’Attroupe sur ordinateur : la prochaine soirée, les listes en cours et les votes en attente." width="536" height="335" style="display:block;width:100%;max-width:536px;height:auto;border:0;margin:0 auto"></td></tr>
<tr><td bgcolor="#E8F1EB" style="background:#E8F1EB;padding:32px" class="m"><h2 style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;font-size:24px;line-height:29px;margin:0 0 10px">Garde-la sous la main</h2><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>iPhone</strong>&nbsp;: ouvre attroupe.fr dans Safari, touche Partager, puis «&nbsp;Sur l’écran d’accueil&nbsp;».</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px"><strong>Android</strong>&nbsp;: ouvre attroupe.fr dans Chrome, puis choisis «&nbsp;Ajouter à l’écran d’accueil&nbsp;» dans le menu.</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0">Ouvre ensuite Attroupe depuis son icône, va dans ton profil, puis Notifications, pour être prévenu quand une date tombe ou qu’on te confie une tâche. Si tu avais déjà l’ancienne icône et qu’elle s’ouvre mal, supprime-la et recommence.</p></td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:32px" class="m"><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 16px">Si quelque chose cloche, passe par «&nbsp;Suggestions et problèmes&nbsp;»&nbsp;: je lis tout.</p><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:17px;line-height:26px;color:#06281E;margin:0 0 22px">À bientôt dans la bande,<br>Théo</p><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FFD23F" style="background:#FFD23F;border-radius:28px"><a href="https://www.attroupe.fr/" style="font-family:Gabarito,'Trebuchet MS',Verdana,sans-serif;font-weight:800;color:#06281E;display:inline-block;padding:15px 28px;font-size:18px;line-height:22px;text-decoration:none">Ouvrir Attroupe</a></td></tr></table></td></tr>
<tr><td style="padding:22px 32px 40px" class="m"><p style="font-family:'Atkinson Hyperlegible Next',Verdana,Arial,sans-serif;font-size:14px;line-height:21px;color:#3D5A4E;margin:0">Tu reçois ce message parce que tu as un compte sur attroupe.fr.</p></td></tr>
</table></td></tr></table></body></html>`,
}

const BATCH_SIZE = 10

export function adminAnnouncementRoutes(app: Express): void {
  app.get('/api/admin/annonces', (_req, res) => {
    const info: AdminAnnouncementInfo = {
      recipients: contactEmails().length,
      configured: !!(config.brevoKey && config.mailFrom),
      adminEmail: res.locals.admin.login,
      presets: [ANNONCE_V2],
    }
    res.json(info)
  })

  app.post('/api/admin/annonces', async (req, res) => {
    const b = parse(z.strictObject({
      mode: z.enum(['test', 'all']),
      subject: zText(200),
      text: zText(50_000),
      html: z.string().max(200_000).optional(),
    }), req.body)
    const html = b.html?.trim() || undefined
    const recipients = b.mode === 'test' ? [res.locals.admin.login as string] : contactEmails()
    let sent = 0
    let failed = 0
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE)
      const results = await Promise.all(batch.map((to) => sendMail(to, b.subject, b.text, html)))
      for (const ok of results) if (ok) sent++; else failed++
    }
    log(res, b.mode === 'test' ? `Annonce de test envoyée : ${b.subject}` : `Annonce envoyée par e-mail à ${sent}/${recipients.length} compte(s) : ${b.subject}`)
    const result: AdminAnnouncementResult = { mode: b.mode, total: recipients.length, sent, failed }
    res.json(result)
  })
}
