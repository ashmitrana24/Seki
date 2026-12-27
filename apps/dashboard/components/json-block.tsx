import { printableJson } from "@seki/shared/printable";
import { cn } from "@/lib/utils";

/** Arguments and definitions as recorded, in mono. Secrets arrive already masked; characters
 * that would hide or reorder text show as escapes. */
export function JsonBlock({ value, className }: { value: unknown; className?: string }) {
  return (
    <pre
      className={cn(
        "rounded-lg border bg-muted/40 p-4 font-mono text-[12.5px] leading-relaxed break-all whitespace-pre-wrap",
        className,
      )}
    >
      {printableJson(value)}
    </pre>
  );
}
