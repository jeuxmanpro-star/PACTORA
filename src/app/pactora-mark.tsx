type PactoraMarkProps = { size?: number; animated?: boolean; className?: string };

export function PactoraMark({ size = 42, animated = false, className = "" }: PactoraMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={`pactora-mark ${animated ? "pactora-mark--animated" : ""} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="pactora-mark-gradient" x1="12" y1="10" x2="82" y2="82" gradientUnits="userSpaceOnUse">
          <stop stopColor="#B45BDB" />
          <stop offset=".52" stopColor="#5539C8" />
          <stop offset="1" stopColor="#15213F" />
        </linearGradient>
      </defs>
      <path d="M18 20H53C70 20 81 29 81 43C81 57 70 66 53 66H38V83H18V46H52C58 46 61 44 61 40C61 36 58 34 52 34H18V20Z" fill="url(#pactora-mark-gradient)"/>
      <path d="M8 62C17 42 42 27 68 25C87 24 94 34 89 48C83 64 57 79 31 82C18 84 8 81 5 75" stroke="url(#pactora-mark-gradient)" strokeWidth="5" strokeLinecap="round"/>
      <path d="M78 5L81 14L90 17L81 20L78 29L75 20L66 17L75 14L78 5Z" fill="#6C4AD0"/>
    </svg>
  );
}
