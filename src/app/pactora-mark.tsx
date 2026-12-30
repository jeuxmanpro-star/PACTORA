type PactoraMarkProps = { size?: number; animated?: boolean; className?: string };

/** Official vector mark supplied with the PACTORA identity system. */
export function PactoraMark({ size = 42, animated = false, className = "" }: PactoraMarkProps) {
  return (
    <span
      className={`pactora-mark-frame ${animated ? "pactora-mark-frame--animated" : ""} ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src="/brand/symbols/pactora-symbol.svg"
        alt=""
        width={size}
        height={size}
        className={`pactora-mark pactora-mark-image ${animated ? "pactora-mark--animated" : ""}`}
        draggable={false}
      />
    </span>
  );
}
