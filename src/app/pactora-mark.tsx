import Image from "next/image";

type PactoraMarkProps = { size?: number; animated?: boolean; className?: string };

export function PactoraMark({ size = 42, animated = false, className = "" }: PactoraMarkProps) {
  return (
    <Image
      src="/brand/pactora-symbol.svg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      priority={animated}
      draggable={false}
      className={["pactora-mark", animated && "pactora-mark--animated", className].filter(Boolean).join(" ")}
    />
  );
}
