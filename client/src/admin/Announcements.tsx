import { useState } from 'react'
import type { AdminAnnouncementInfo, AdminAnnouncementPreset, AdminAnnouncementResult } from '../../../shared/api.ts'
import { api, useGet, useSend } from '../lib/api.ts'
import { plural } from '../lib/format.ts'
import { Area, Button, Field } from '../ui/kit.tsx'
import { toast } from '../ui/toast.tsx'
import { Dialog, Page, Problem, Wait } from './parts.tsx'

export function Announcements() {
  const q = useGet<AdminAnnouncementInfo>('/admin/annonces')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const [html, setHtml] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const [last, setLast] = useState<AdminAnnouncementResult | null>(null)

  const send = useSend(
    (mode: 'test' | 'all') => api<AdminAnnouncementResult>('POST', '/admin/annonces', { mode, subject, text, html: html.trim() || undefined }),
    {
      refreshes: ['/admin/historique'],
      onSuccess: (r) => {
        setConfirmAll(false)
        setLast(r)
        if (r.mode === 'test') toast(r.sent ? 'E-mail de test envoyé.' : 'L’envoi du test a échoué.', { bad: !r.sent })
        else toast(`${plural(r.sent, 'e-mail')} envoyé(s) sur ${r.total}${r.failed ? ` (${plural(r.failed, 'échec')})` : ''}.`, { bad: r.failed > 0 })
      },
    },
  )

  const loadPreset = (p: AdminAnnouncementPreset) => {
    setSubject(p.subject)
    setText(p.text)
    setHtml(p.html)
    toast('Modèle chargé.')
  }

  const ready = subject.trim().length > 0 && text.trim().length > 0

  return (
    <Page title="Annonces">
      {q.isPending ? <Wait /> : !q.data ? <Problem error={q.error!} retry={() => void q.refetch()} /> : (
        <>
          <section>
            <p className="doux">
              Envoie un e-mail via l’API Brevo à tous les comptes actifs dont l’adresse est vérifiée ({plural(q.data.recipients, 'destinataire')}).
            </p>
            {!q.data.configured && (
              <p className="adm-suspendu" role="status">
                Brevo n’est pas configuré sur ce serveur (ATTROUPE_BREVO_API_KEY ou ATTROUPE_MAIL_FROM manquant) : les messages seront seulement écrits dans les journaux.
              </p>
            )}
            {q.data.presets.length > 0 && (
              <div className="adm-outils">
                {q.data.presets.map((p) => (
                  <Button key={p.id} short look="creux" onClick={() => loadPreset(p)}>
                    Charger : {p.label}
                  </Button>
                ))}
              </div>
            )}
          </section>

          <section className="pile" style={{ maxWidth: 760 }}>
            <Field label="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required />
            <Area label="Message texte" value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={50_000} required hint="Toujours envoyé, et utilisé comme version texte si un HTML est fourni." />
            <Area label="Version HTML (facultatif)" value={html} onChange={(e) => setHtml(e.target.value)} rows={8} maxLength={200_000} hint="Laisse vide pour envoyer un e-mail en texte simple." />

            <div className="adm-boutons" style={{ justifyContent: 'flex-start' }}>
              <Button look="creux" disabled={!ready || send.isPending} busy={send.isPending && send.variables === 'test'} onClick={() => send.mutate('test')}>
                M’envoyer un test ({q.data.adminEmail})
              </Button>
              <Button disabled={!ready || q.data.recipients === 0 || send.isPending} onClick={() => setConfirmAll(true)}>
                Envoyer à tous ({q.data.recipients})
              </Button>
            </div>

            {last && (
              <p className="doux" role="status">
                {last.mode === 'test'
                  ? (last.sent ? 'Dernier test envoyé avec succès.' : 'Le dernier test a échoué.')
                  : `Dernier envoi : ${last.sent} envoyé(s), ${last.failed} échec(s) sur ${last.total} compte(s).`}
              </p>
            )}
          </section>

          <Dialog open={confirmAll} onClose={() => setConfirmAll(false)} title="Envoyer à tous les utilisateurs ?">
            <p>
              L’e-mail <strong>« {subject} »</strong> va partir immédiatement vers <strong>{plural(q.data.recipients, 'compte')}</strong>. Cette action ne peut pas être annulée.
            </p>
            <div className="adm-boutons">
              <Button look="creux" onClick={() => setConfirmAll(false)}>Annuler</Button>
              <Button busy={send.isPending && send.variables === 'all'} onClick={() => send.mutate('all')}>
                Envoyer maintenant
              </Button>
            </div>
          </Dialog>
        </>
      )}
    </Page>
  )
}
