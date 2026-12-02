import { cn } from "./cn.js";

const base = "rounded-md bg-surface-raised text-text shadow-low";
const tones = { calm: "bg-surface", loud: "bg-brand text-text-on-accent" };

export function Card({ loud, wide }: { loud: boolean; wide: boolean }) {
  return (
    <div className={cn(base, loud ? tones.loud : tones.calm, wide && "tablet:p-6", "p-[13px] w-[340px]")}>
      <div className="dark:bg-surface-sunken hover:bg-brand-hover/80 border border-border-subtle" />
    </div>
  );
}
