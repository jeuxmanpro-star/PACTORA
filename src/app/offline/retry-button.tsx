"use client";

type RetryButtonProps = {
  className: string;
};

export function RetryButton({ className }: RetryButtonProps) {
  return (
    <button className={className} type="button" onClick={() => window.location.reload()}>
      Réessayer
    </button>
  );
}
