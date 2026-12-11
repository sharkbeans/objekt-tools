import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

// What the pages under /docs are built from.

export function DocPage({
  title,
  lead,
  contents,
  children,
}: {
  title: string;
  lead: ReactNode;
  /** Section titles by id, for a list of links to them. */
  contents?: Record<string, string>;
  children: ReactNode;
}) {
  return (
    <article className="mx-auto max-w-2xl space-y-9 pb-10 text-sm leading-relaxed sm:text-base">
      <header className="space-y-2">
        <Link
          href="/docs"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Docs
        </Link>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-muted-foreground">{lead}</p>
      </header>
      {contents && (
        <nav
          aria-label="On this page"
          className="rounded-lg border border-border bg-card p-4 text-sm"
        >
          <ol className="gap-x-6 space-y-1.5 sm:columns-2">
            {Object.entries(contents).map(([id, name]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {name}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {children}
    </article>
  );
}

export function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4 space-y-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
      {children}
    </ul>
  );
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-foreground underline underline-offset-4"
    >
      {children}
    </a>
  );
}
