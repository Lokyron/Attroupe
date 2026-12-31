import { Bug, Camera, Lightbulb, PaperPlaneRight, Plus, X } from '@phosphor-icons/react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { TicketDetail, TicketFile, TicketHome } from '../../../../shared/api.ts'
import { FLOW } from '../../../../shared/demandes.ts'
import { api, useGet, useSend } from '../../lib/api.ts'
import { ago, plural } from '../../lib/format.ts'
import { Area, Block, Button, Empty, Failed, Field, IconButton, Loading, Row, Screen, Segmented, Sheet } from '../../ui/kit.tsx'
import { toast } from '../../ui/toast.tsx'

const MAX = 4
/** Ce qui aide à reproduire un problème. Montré à la personne avant l'envoi. */
function device(): string {
  const a = navigator.userAgent, has = (r: RegExp) => r.test(a)
  const what = has(/iPhone/) ? 'iPhone' : has(/iPad/) || (has(/Macintosh/) && navigator.maxTouchPoints > 1) ? 'iPad' : has(/Android/) ? 'Android' : has(/Windows/) ? 'Windows' : has(/Mac/) ? 'Mac' : 'Autre appareil'
  const browser = has(/Firefox|FxiOS/) ? 'Firefox' : has(/Edg/) ? 'Edge' : has(/SamsungBrowser/) ? 'Samsung Internet' : has(/Chrome|CriOS/) ? 'Chrome' : has(/Safari/) ? 'Safari' : 'autre navigateur'
  return `${what}, ${browser}${matchMedia('(display-mode: standalone)').matches ? ' (application installée)' : ''}, écran ${innerWidth} × ${innerHeight}, version du ${__VERSION__}`
}
const form = (fields: Record<string, string>, files: File[]) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); for (const x of files) f.append('files', x); return f }
const pick = (now: File[], list: FileList | null) => { const all = [...now, ...(list ?? [])]; if (all.length > MAX) toast(`${MAX} images au plus.`, { bad: true }); return all.slice(0, MAX) }

function Preview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]); const [seen, setSeen] = useState(true)
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <li>{seen ? <img src={url} alt={file.name} onError={() => setSeen(false)} /> : <span className="petit">{file.name}</span>}<button type="button" aria-label={`Retirer ${file.name}`} onClick={onRemove}><X size={16} weight="bold" /></button></li>
}
const Previews = ({ files, set }: { files: File[]; set: (f: File[]) => void }) => files.length > 0 && <ul className="gr-captures">{files.map((f, i) => <Preview key={`${f.name}${f.lastModified}${f.size}`} file={f} onRemove={() => set(files.filter((_, k) => k !== i))} />)}</ul>
const Shots = ({ files }: { files: TicketFile[] }) => files.length > 0 && <div className="gr-captures">{files.map((f, i) => <a key={f.id} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`Image ${i + 1}, ouvrir en grand`} loading="lazy" /></a>)}</div>

function NewSuggestion({ onDone }: { onDone: (t: TicketDetail) => void }) {
  const [kind, setKind] = useState<'suggestion' | 'bug'>('suggestion'); const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [files, setFiles] = useState<File[]>([]); const context = useMemo(() => device(), []), bug = kind === 'bug'
  const send = useSend(() => api<TicketDetail>('POST', '/moi/suggestions', form({ kind, title: title.trim(), body: body.trim(), ...(bug ? { context } : {}) }, files)), { done: 'C’est envoyé', refreshes: ['/moi/suggestions'], onSuccess: onDone })
  return <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate() }}>
    <Segmented label="Type" value={kind} onChange={setKind} options={[{ value: 'suggestion', label: 'Une suggestion' }, { value: 'bug', label: 'Un problème' }]} />
    <Field label="En quelques mots" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required enterKeyHint="next" />
    <Area label="Explique" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={5} required hint={bug ? 'Ce que tu faisais, et ce qui s’est passé.' : 'Ce que tu voudrais, et à quoi ça te servirait.'} />
    <Previews files={files} set={setFiles} />
    {files.length < MAX && <label className="btn creux large gr-fichier"><Camera size={22} />{files.length ? 'Ajouter une autre image' : 'Joindre une capture d’écran'}<input type="file" className="sr" accept="image/*,.heic,.heif" multiple onChange={(e) => { setFiles(pick(files, e.target.files)); e.target.value = '' }} /></label>}
    {bug && <p className="petit doux">Envoyé avec, pour nous aider : {context}.</p>}
    <Button wide type="submit" busy={send.isPending} disabled={!title.trim() || !body.trim()}>Envoyer</Button>
  </form>
}
export function SuggestionsScreen() {
  const q = useGet<TicketHome>('/moi/suggestions'); const nav = useNavigate(); const [adding, setAdding] = useState(false)
  const add = () => (q.data?.left === 0 ? toast(`Tu as déjà envoyé ${q.data.perDay} demandes aujourd’hui. Tu pourras en écrire d’autres demain.`, { bad: true }) : setAdding(true)), rows = q.data?.rows ?? []
  return (
    <Screen title="Suggestions et problèmes" back="/moi" actions={<IconButton label="Nouvelle demande" onClick={add}><Plus size={26} weight="bold" /></IconButton>}>
      {q.isPending ? <Loading /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !rows.length ? <Empty title="Une idée pour Attroupe ?" text="Propose quelque chose ou signale un problème. Tu suis ici où ça en est, et on te répond." action={<Button onClick={add}>Écrire</Button>} />
        : <div className="marge pile"><Block>{rows.map((t) => { const Icon = t.kind === 'bug' ? Bug : Lightbulb; return <Row key={t.id} to={`/moi/suggestions/${t.id}`} icon={<Icon size={24} />} title={t.title} detail={t.waiting ? <strong>On attend ta réponse</strong> : `${t.state}, ${ago(t.updatedAt).toLowerCase()}`} /> })}</Block>
          {q.data.left <= 3 && <p className="petit doux">{q.data.left ? `Encore ${plural(q.data.left, 'demande')} possible${q.data.left > 1 ? 's' : ''} aujourd’hui.` : 'Tu pourras en écrire d’autres demain.'}</p>}</div>}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Nouvelle demande"><NewSuggestion onDone={(t) => { setAdding(false); nav(`/moi/suggestions/${t.id}`) }} /></Sheet>
    </Screen>
  )
}
export function SuggestionScreen() {
  const id = useParams().id!; const q = useGet<TicketDetail>(`/moi/suggestions/${id}`); const [text, setText] = useState(''); const [files, setFiles] = useState<File[]>([]); const t = q.data
  const send = useSend(() => api('POST', `/moi/suggestions/${id}/reponses`, form({ body: text.trim() }, files)), { refreshes: ['/moi/suggestions'], onSuccess: () => { setText(''); setFiles([]) } })
  const check = useSend((fixed: boolean) => api('POST', `/moi/suggestions/${id}/verification`, { fixed }), { refreshes: ['/moi/suggestions'], onSuccess: (_, fixed) => toast(fixed ? 'Merci, c’est noté' : 'Merci, on reprend') })
  return (
    <Screen title={t ? `${FLOW[t.kind].label} n° ${t.number}` : 'Demande'} back="/moi/suggestions" footer={t && <form className="pile" style={{ gap: 8 }} onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) send.mutate() }}>
      <Previews files={files} set={setFiles} /><div className="ligne"><label className="rond gr-fichier"><Camera size={24} /><span className="sr">Joindre une image</span><input type="file" className="sr" accept="image/*,.heic,.heif" multiple onChange={(e) => { setFiles(pick(files, e.target.files)); e.target.value = '' }} /></label>
        <input className="saisie" aria-label="Ajouter une précision" placeholder={t.waiting ? 'Ta réponse' : 'Ajouter une précision'} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" />
        <IconButton type="submit" label="Envoyer" disabled={!text.trim() || send.isPending}><PaperPlaneRight size={25} weight="fill" /></IconButton></div></form>}>
      {q.isPending ? <Loading /> : !t ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <div className="pile-l marge">
        <div className="pile"><h2>{t.title}</h2>
          <div className="gr-parcours"><p><strong>{t.state}</strong></p>{t.steps.length > 0 && <ol aria-label={`Étape ${t.at + 1} sur ${t.steps.length}`}>{t.steps.map((s, i) => <li key={s} data-fait={i <= t.at || undefined} title={s} />)}</ol>}{t.steps[t.at + 1] && !t.closed && <p className="petit doux">Ensuite : {t.steps[t.at + 1]!.toLowerCase()}</p>}{t.merged && <p className="petit doux">D’autres personnes l’ont demandé aussi : on avance pour tout le monde en même temps.</p>}</div>
          {t.toCheck && <div className="gr-creux"><p><strong>On pense que c’est réparé. Ça marche chez toi ?</strong></p><div className="ligne"><Button short busy={check.isPending} onClick={() => check.mutate(true)}>C’est réglé</Button><Button short look="creux" disabled={check.isPending} onClick={() => check.mutate(false)}>Toujours pas</Button></div></div>}
          <p className="gr-texte">{t.body}</p><Shots files={t.files} />{t.context && <p className="petit doux">{t.context}</p>}</div>
        {t.thread.length > 0 && <ul className="pile">{t.thread.map((r) => <li key={r.id} className={`gr-reponse${r.fromAdmin ? ' admin' : ''}`}><p className="petit doux">{r.fromAdmin ? 'Attroupe' : 'Toi'}, {ago(r.createdAt).toLowerCase()}</p><p className="gr-texte">{r.body}</p><Shots files={r.files} /></li>)}</ul>}
        {t.waiting && <p className="gr-centre"><strong>On attend ta réponse pour avancer.</strong></p>}
      </div>}
    </Screen>
  )
}
