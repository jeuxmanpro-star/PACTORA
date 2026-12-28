"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";

type NavigationItem = {
  label: string;
  href: string;
  key: string;
  icon: ReactNode;
};
type NavigationGroup = { label: string; items: NavigationItem[] };

export function WorkspaceNavigation({
  groups,
  active,
}: {
  groups: NavigationGroup[];
  active: string;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase("fr");
  const visibleGroups = useMemo(
    () => groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          !normalizedQuery || item.label.toLocaleLowerCase("fr").includes(normalizedQuery),
        ),
      }))
      .filter((group) => group.items.length > 0),
    [groups, normalizedQuery],
  );
  const resultCount = visibleGroups.reduce((count, group) => count + group.items.length, 0);

  return (
    <>
      <div className="workspace-nav-search">
        <label className="workspace-nav-search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.2 4.2" /></svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un module…"
            aria-label="Rechercher un module dans la navigation"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche">×</button>
          ) : <kbd>⌘ K</kbd>}
        </label>
        {normalizedQuery ? (
          <p className="workspace-nav-search-count" role="status">
            {resultCount} module{resultCount > 1 ? "s" : ""} trouvé{resultCount > 1 ? "s" : ""}
          </p>
        ) : null}
      </div>
      <nav className="workspace-navigation" aria-label="Navigation principale">
        {visibleGroups.map((group) => (
          <details
            className="workspace-nav-group"
            key={group.label}
            open={Boolean(normalizedQuery) || group.items.some((item) => active === item.key)}
          >
            <summary className="workspace-nav-group-toggle">
              {group.label}<span aria-hidden="true">⌄</span>
            </summary>
            {group.items.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                className={active === item.key ? "workspace-nav-link is-active" : "workspace-nav-link"}
                aria-current={active === item.key ? "page" : undefined}
              >
                <span className="workspace-nav-icon">{item.icon}</span>{item.label}
              </Link>
            ))}
          </details>
        ))}
        {normalizedQuery && resultCount === 0 ? (
          <p className="workspace-nav-no-results">Aucun module ne correspond à « {query.trim()} ».</p>
        ) : null}
      </nav>
    </>
  );
}
