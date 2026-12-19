import type { ReactNode } from "react";
import type { Part, Status } from "@/lib/api";

/** Shared table pieces, so every page's tables look the same. */
export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">{empty ?? children}</tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <td className={`px-4 py-3 align-top ${className}`}>{children}</td>
);

export function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-8 text-center text-zinc-600 dark:text-zinc-400">
        {children}
      </td>
    </tr>
  );
}

const tones = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  bad: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  neutral: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  warn: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
};
export const Badge = ({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
);

export const NeedsKey = () => (
  <p className="text-zinc-600">Set WEB_API_KEY to the shop&apos;s API key (node dist/keys.js web) and restart the web app.</p>
);

const states: Record<Status, { tone: keyof typeof tones; text: string }> = {
  review: { tone: "warn", text: "Needs a look" },
  priced: { tone: "neutral", text: "Quoted" },
  accepted: { tone: "good", text: "Ordered" },
  done: { tone: "neutral", text: "Done" },
};
export const StatusBadge = ({ status }: { status: Status }) => <Badge tone={states[status].tone}>{states[status].text}</Badge>;

/** The outline as it was read from the file, so that a wrong reading is seen before it is ordered. */
export function Drawing({ part }: { part: Part }) {
  const pad = Math.max(part.width, part.height) * 0.04;
  return (
    <figure className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <svg
        viewBox={`${-pad} ${-pad} ${part.width + 2 * pad} ${part.height + 2 * pad}`}
        className="mx-auto max-h-96 w-full"
        role="img"
        aria-label={`Outline of the part with ${part.holes} holes`}
      >
        <path
          d={part.path}
          fillRule="evenodd"
          vectorEffect="non-scaling-stroke"
          className="fill-zinc-200 stroke-zinc-700 dark:fill-zinc-800 dark:stroke-zinc-300"
          strokeWidth={1.5}
        />
      </svg>
      <figcaption className="mt-3 text-center text-sm text-zinc-600 dark:text-zinc-400">
        {mm(part.width)} x {mm(part.height)} mm, {part.holes} {part.holes === 1 ? "hole" : "holes"}
      </figcaption>
    </figure>
  );
}
const mm = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-zinc-600 dark:text-zinc-400">{name}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const Remarks = ({ items }: { items: string[] }) =>
  items.length ? (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  ) : null;
