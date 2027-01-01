"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { matchesWorkspaceNavigationQuery, normalizeWorkspaceSearchText, WORKSPACE_NAVIGATION_ALIASES } from "@/lib/workspace-navigation-search";
import Link, { useLinkStatus } from "next/link";

type NavigationItem = {
  label: string;
  href: string;
  key: string;
  icon: ReactNode;
};
type NavigationGroup = { label: string; items: NavigationItem[] };

function NavigationPendingIndicator() {
  const { pending } = useLinkStatus();

  return (
    <>
      <span
        className={pending ? "workspace-nav-pending is-pending" : "workspace-nav-pending"}
        aria-hidden="true"
      />
      <span className="sr-only" role="status" aria-live="polite">
        {pending ? "Chargement de la page…" : ""}
      </span>
    </>
  );
}



export function WorkspaceNavigation({
  groups,
  active,
}: {
  groups: NavigationGroup[];
  active: string;
}) {
  const [query, setQuery] = useState("");
  const searchInputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  const visibleGroups = useMemo(
    () => groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          matchesWorkspaceNavigationQuery(item.label, normalizedQuery, WORKSPACE_NAVIGATION_ALIASES[item.key]),
        ),
      }))
      .filter((group) => group.items.length > 0),
    [groups, normalizedQuery],
  );
  const resultCount = visibleGroups.reduce((count, group) => count + group.items.length, 0);

  useEffect(() => {
    const focusNavigationSearch = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.isComposing) return;
      const target = event.target;
      if (target instanceof Element && (target.closest('input, textarea, select, [role="dialog"], [contenteditable="true"]') || (target instanceof HTMLElement && target.isContentEditable))) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", focusNavigationSearch);
    return () => window.removeEventListener("keydown", focusNavigationSearch);
  }, []);

  return (
    <>
      <div className="workspace-nav-search">
        <label className="sr-only" htmlFor={searchInputId}>Rechercher un module dans la navigation</label>
        <div className="workspace-nav-search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.2 4.2" /></svg>
          <input
            id={searchInputId}
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un module…"
            aria-keyshortcuts="/"
            aria-controls="workspace-navigation-results"
            autoComplete="off"
            spellCheck={false}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !query) return;
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }}
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche">×</button>
          ) : <kbd>/</kbd>}
        </div>
        {normalizedQuery ? (
          <p className="workspace-nav-search-count" role="status">
            {resultCount} module{resultCount > 1 ? "s" : ""} trouvé{resultCount > 1 ? "s" : ""}
          </p>
        ) : null}
      </div>
      <nav
        id="workspace-navigation-results"
        className="workspace-navigation"
        aria-label="Navigation principale"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          const target = event.target instanceof HTMLElement ? event.target : null;
          const group = target?.closest<HTMLDetailsElement>("details.workspace-nav-group");
          const disclosure = target?.closest<HTMLDetailsElement>("details.workspace-nav-disclosure");
          const openDisclosure = group?.open ? group : disclosure?.open ? disclosure : null;
          if (!openDisclosure) return;
          openDisclosure.open = false;
          openDisclosure.querySelector("summary")?.focus();
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {visibleGroups.map((group) => (
          <details
            className="workspace-nav-group"
            key={group.label}
            open={Boolean(normalizedQuery) || group.items.some((item) => active === item.key)}
          >
            <summary className="workspace-nav-group-toggle">
              <span className="workspace-nav-group-label">{group.label}</span>
              <span className="workspace-nav-group-meta">
                <span className="workspace-nav-group-count" aria-label={group.items.length + " modules"}>{group.items.length}</span>
                <span className="workspace-nav-group-chevron" aria-hidden="true">⌄</span>
              </span>
            </summary>
            {group.items.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                className={active === item.key ? "workspace-nav-link is-active" : "workspace-nav-link"}
                aria-current={active === item.key ? "page" : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  if (window.matchMedia("(max-width: 680px)").matches) {
                    event.currentTarget.closest("details.workspace-nav-disclosure")?.removeAttribute("open");
                  }
                }}
              >
                <span className="workspace-nav-icon">{item.icon}</span>{item.label}<NavigationPendingIndicator />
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
