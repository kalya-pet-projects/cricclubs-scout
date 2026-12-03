export function TrophyMark({ className = 'trophy-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <Laurels />
      <g transform="translate(64 0) scale(-1 1)">
        <Laurels />
      </g>
      <path fill="#ffffff" fillRule="evenodd" d={`${CUP} ${STAR}`} />
      <path fill="#ffffff" d={BASE} />
      <path fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" d={HANDLE_L} />
      <path fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" d={HANDLE_R} />
    </svg>
  )
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={className ? `logo wordmark ${className}` : 'logo wordmark'}>
      <span className="wm-play">PlayWith</span>
      <span className="wm-iq">IQ</span>
    </span>
  )
}

export function Brand({ league, compact = false }: { league?: string; compact?: boolean }) {
  return (
    <div className="brand">
      <TrophyMark />
      <Wordmark />
      {compact || !league ? null : <span className="lgname">{league}</span>}
    </div>
  )
}

export function AppFooter() {
  return (
    <footer className="app-foot">
      <p className="foot-copy">© 2026 PlayWithIQ</p>
      <div className="foot-lockup">
        <p className="foot-tag">PLAY • AI SCOUT • GET BETTER • WIN</p>
        <BoltStepper />
      </div>
    </footer>
  )
}

function BoltStepper() {
  return (
    <svg className="bolt-stepper" viewBox="0 0 102 36" aria-hidden="true">
      <path fill="#2fd27a" d="M6 33L15 33L12 25L19 25L8 16L12 23L4 23Z" />
      <path fill="#54dc4a" d="M40 33L52 33L48 22L57 22L42 8L48 20L36 20Z" />
      <path fill="#7ce81a" d="M76 33L90 33L85 18L98 18L74 2L82 16L70 16Z" />
    </svg>
  )
}

function Laurels() {
  return (
    <>
      <Leaf color="#7ce81a" transform="translate(8 16) rotate(-40)" />
      <Leaf color="#2fd27a" transform="translate(5 26) rotate(-16)" />
      <Leaf color="#7ce81a" transform="translate(5 36) rotate(14)" />
      <Leaf color="#2fd27a" transform="translate(9 45) rotate(38)" />
    </>
  )
}

function Leaf({ color, transform }: { color: string; transform: string }) {
  return <path fill={color} transform={transform} d="M0 0C1.6-3.6 9.2-4.8 15-.4 9.4 3.4 2.2 2.8 0 0Z" />
}

const CUP = 'M23.5 16.5H40.5C43 16.5 44.2 21.2 42.2 27.4C40 34 36.4 37.2 32 37.2C27.6 37.2 24 34 21.8 27.4C19.8 21.2 21 16.5 23.5 16.5Z'
const STAR = 'M32 20.9L33.32 24.58L37.23 24.7L34.14 27.1L35.23 30.85L32 28.65L28.77 30.85L29.86 27.1L26.77 24.7L30.68 24.58Z'
const BASE = 'M30.2 36.4H33.8V42.1H30.2ZM25.4 42.1H38.6L40.8 46.3H23.2ZM21.4 46.3H42.6V49.9H21.4Z'
const HANDLE_L = 'M24.2 19.4C17.8 19.6 16.2 26 19.8 29.6C22 31.6 25 30.4 26 27.6'
const HANDLE_R = 'M39.8 19.4C46.2 19.6 47.8 26 44.2 29.6C42 31.6 39 30.4 38 27.6'
