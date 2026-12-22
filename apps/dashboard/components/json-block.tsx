import { cn } from "@/lib/utils";

/** Arguments and definitions exactly as recorded, in mono. Secrets arrive already masked. */
export function JsonBlock({ value, className }: { value: unknown; className?: string }) {
  return (
    <pre
      className={cn(
        "rounded-lg border bg-muted/40 p-4 font-mono text-[12.5px] leading-relaxed break-all whitespace-pre-wrap",
        className,
      )}
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}
