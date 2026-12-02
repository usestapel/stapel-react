import { cn } from "../clean/cn.js";

const loud = "bg-[oklch(0.6_0.2_30)]";

export function Composer({ on }: { on: boolean }) {
  return <div className={cn("p-2", on && loud)} />;
}
