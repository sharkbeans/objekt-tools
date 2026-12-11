import type { Metadata } from "next";
import Link from "next/link";
import { DOCS } from "./docs";

export const metadata: Metadata = {
  title: "Docs | objekt.my",
  description: "How objekt.my works.",
};

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-10">
      <h1 className="text-2xl font-bold">Docs</h1>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {DOCS.map(({ href, title, description }) => (
          <li key={href}>
            <Link
              href={href}
              className="block px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <p className="font-semibold">{title}</p>
              <p className="text-sm text-muted-foreground">{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
