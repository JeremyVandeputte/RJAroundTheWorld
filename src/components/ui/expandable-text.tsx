"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/ui/icons";

// Literal classes, so that Tailwind generates them.
const CLAMPS = { 3: "line-clamp-3", 6: "line-clamp-6" } as const;

/**
 * A text shown on a few lines, with "Voir plus" to read the rest. The button
 * only appears when the text is actually longer (measured on the screen it is
 * shown on); line breaks are kept.
 */
export function ExpandableText({ text, lines, className = "" }: { text: string; lines: keyof typeof CLAMPS; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();

  useEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    // Turning the phone, resizing the window: more or fewer lines fit.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, text]);

  return (
    <div className={className}>
      <p ref={ref} id={id} className={`whitespace-pre-line ${expanded ? "" : CLAMPS[lines]}`}>
        {text}
      </p>
      {overflows || expanded ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls={id}
          className="mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          {expanded ? "Voir moins" : "Voir plus"}
          <ChevronDownIcon className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      ) : null}
    </div>
  );
}
