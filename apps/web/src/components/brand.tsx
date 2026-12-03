export function TrophyMark({ className = 'trophy-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <Laurels />
      <g transform="translate(64 0) scale(-1 1)">
        <Laurels />
      </g>
      <path fill="none" stroke="#ffffff" strokeWidth="2.35" strokeLinecap="round" d={HANDLE_L} />
      <path fill="none" stroke="#ffffff" strokeWidth="2.35" strokeLinecap="round" d={HANDLE_R} />
      <path fill="#ffffff" d={CUP} />
      <path fill="#07130e" d={STAR} />
      <path fill="#ffffff" d={BASE} />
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
    <svg className="bolt-stepper" viewBox="0 0 260 20" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="bolt-step-grad" x1="0" y1="10" x2="260" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2fd27a" />
          <stop offset="0.55" stopColor="#7ce81a" />
          <stop offset="1" stopColor="#a8ff3e" />
        </linearGradient>
      </defs>
      <path fill="url(#bolt-step-grad)" d={BOLT} />
    </svg>
  )
}

function Laurels() {
  return (
    <>
      <path fill="none" stroke="#52d11a" strokeWidth="1.15" strokeLinecap="round" d={LAUREL_ARC} />
      <path fill="#7ce81a" transform="translate(19.51 48.91) rotate(-22.27)" d={LEAF_A} />
      <path fill="#52d11a" transform="translate(16.7 51.47) rotate(-60.27)" d={LEAF_B} />
      <path fill="#52d11a" transform="translate(15.49 43.68) rotate(-12.14)" d={LEAF_C} />
      <path fill="#7ce81a" transform="translate(12.28 45.7) rotate(-50.14)" d={LEAF_D} />
      <path fill="#7ce81a" transform="translate(12.89 38.41) rotate(0.07)" d={LEAF_E} />
      <path fill="#52d11a" transform="translate(9.32 39.7) rotate(-37.93)" d={LEAF_F} />
      <path fill="#52d11a" transform="translate(11.64 33.08) rotate(13.69)" d={LEAF_G} />
      <path fill="#7ce81a" transform="translate(7.86 33.5) rotate(-24.31)" d={LEAF_H} />
      <path fill="#7ce81a" transform="translate(11.7 27.61) rotate(27.34)" d={LEAF_I} />
      <path fill="#52d11a" transform="translate(7.93 27.13) rotate(-10.66)" d={LEAF_J} />
      <path fill="#52d11a" transform="translate(13.09 21.92) rotate(39.62)" d={LEAF_K} />
      <path fill="#7ce81a" transform="translate(9.51 20.65) rotate(1.62)" d={LEAF_L} />
    </>
  )
}

const LAUREL_ARC = 'M19.4 52.2Q2.4 35.2 13.6 15.2'
const LEAF_A = 'M0 0C1.7 -1.67 1.05 -4.18 0 -7.6C-1.05 -5.17 -1.7 -1.52 0 0Z'
const LEAF_B = 'M0 0C1.53 -1.5 0.95 -3.76 0 -6.84C-0.95 -4.65 -1.53 -1.37 0 0Z'
const LEAF_C = 'M0 0C1.62 -1.57 1 -3.92 0 -7.12C-1 -4.84 -1.62 -1.42 0 0Z'
const LEAF_D = 'M0 0C1.46 -1.41 0.9 -3.52 0 -6.41C-0.9 -4.36 -1.46 -1.28 0 0Z'
const LEAF_E = 'M0 0C1.54 -1.46 0.95 -3.65 0 -6.64C-0.95 -4.52 -1.54 -1.33 0 0Z'
const LEAF_F = 'M0 0C1.39 -1.31 0.86 -3.29 0 -5.98C-0.86 -4.06 -1.39 -1.2 0 0Z'
const LEAF_G = 'M0 0C1.46 -1.36 0.91 -3.39 0 -6.16C-0.91 -4.19 -1.46 -1.23 0 0Z'
const LEAF_H = 'M0 0C1.31 -1.22 0.81 -3.05 0 -5.54C-0.81 -3.77 -1.31 -1.11 0 0Z'
const LEAF_I = 'M0 0C1.38 -1.25 0.86 -3.12 0 -5.68C-0.86 -3.86 -1.38 -1.14 0 0Z'
const LEAF_J = 'M0 0C1.24 -1.12 0.77 -2.81 0 -5.11C-0.77 -3.48 -1.24 -1.02 0 0Z'
const LEAF_K = 'M0 0C1.3 -1.14 0.81 -2.86 0 -5.2C-0.81 -3.54 -1.3 -1.04 0 0Z'
const LEAF_L = 'M0 0C1.17 -1.03 0.73 -2.57 0 -4.68C-0.73 -3.18 -1.17 -0.94 0 0Z'
const CUP = 'M22.4 15.3H41.6C43.15 15.3 44.05 16.8 43.7 18.4C42.7 23.6 39.8 29.2 35.4 32.6C34.1 33.6 33.1 34.15 32 34.15C30.9 34.15 29.9 33.6 28.6 32.6C24.2 29.2 21.3 23.6 20.3 18.4C19.95 16.8 20.85 15.3 22.4 15.3Z'
const STAR = 'M32 18.45L33.44 22.62L37.85 22.7L34.33 25.36L35.61 29.58L32 27.05L28.39 29.58L29.67 25.36L26.15 22.7L30.56 22.62Z'
const BASE = 'M31.25 33.9H32.75L33.15 41.15H30.85ZM27.2 41.15H36.8L38.5 44.35H25.5ZM23.9 44.35H40.1V46.2H23.9ZM21.2 46.2H42.8V49.9H21.2Z'
const HANDLE_L = 'M23.2 17.1C15.8 17.6 13.2 23.5 16.4 29.4C18.4 33 22.8 33.4 25.6 30.6'
const HANDLE_R = 'M40.8 17.1C48.2 17.6 50.8 23.5 47.6 29.4C45.6 33 41.2 33.4 38.4 30.6'
const BOLT = 'M0 15.4H70L84 10.2H148L162 5.2H226L240 0.8L259 2.4L242 4.6L228 8.2H164L150 13.2H86L72 18.2H0Z'
