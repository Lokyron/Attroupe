/** Deux amis en portent un troisième : à eux trois, ils font un A. */
export function Symbol({ size = 64, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <g strokeLinecap="round" strokeWidth="18">
        <path d="M22 88 42 43" stroke="var(--grenadine)" /><circle cx="38.5" cy="18.5" r="11" fill="var(--grenadine)" />
        <path d="M78 88 58 43" stroke="var(--pastis)" /><circle cx="61.5" cy="18.5" r="11" fill="var(--pastis)" />
        <path d="M14 77 66 65" stroke="var(--menthe)" /><circle cx="88" cy="53" r="11" fill="var(--menthe)" />
      </g>
    </svg>
  )
}
/** À poser sur vert bouteille (ou fond sombre). */
export const Wordmark = ({ size = 40 }: { size?: number }) => <span className="ligne" style={{ gap: size * .22, color: 'inherit' }}><Symbol size={size * 1.15} /><span style={{ font: `800 ${size}px/1 var(--titre)`, letterSpacing: '-.03em' }}>Attroupe</span></span>
