"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { getAgendaKeyboardTarget, getAgendaMonthGrid } from "@/lib/agenda";

export type AgendaEvent = {
  id: string;
  title: string;
  date: string;
  kind: "task" | "invoice" | "obligation";
  status: string;
  priority: string;
  href: string;
  detail: string;
};

const weekDays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function monthKey(date: Date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
function formatMonth(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(date);
}
function formatDay(value: string) {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" }).format(new Date(value + "T12:00:00"));
}

export function AgendaWorkspace({ events, timeZone, today, sourceOverflow = false }: { events: AgendaEvent[]; timeZone: string; today: string; sourceOverflow?: boolean }) {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const [year, month] = today.split("-").map(Number);
    return new Date(year, month - 1, 1);
  });
  const [selectedDate, setSelectedDate] = useState(today);
  const [focusedDate, setFocusedDate] = useState(today);
  const dayButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const restoreGridFocus = useRef(false);
  const grid = useMemo(() => getAgendaMonthGrid(monthKey(visibleMonth)), [visibleMonth]);
  const byDate = useMemo(() => {
    const map = new Map<string, AgendaEvent[]>();
    for (const event of events) map.set(event.date, [...(map.get(event.date) ?? []), event]);
    return map;
  }, [events]);
  const selectedEvents = byDate.get(selectedDate) ?? [];
  const monthEvents = events.filter((event) => event.date.startsWith(monthKey(visibleMonth)));
  const overdueCount = events.filter((event) => event.date < today && !["completed", "cancelled", "paid", "void"].includes(event.status)).length;

  useEffect(() => {
    if (!restoreGridFocus.current) return;
    restoreGridFocus.current = false;
    dayButtonRefs.current.get(focusedDate)?.focus();
  }, [focusedDate, visibleMonth]);

  function selectDate(dateKey: string, restoreFocus = false) {
    setSelectedDate(dateKey);
    setFocusedDate(dateKey);
    const date = new Date(dateKey + "T12:00:00");
    if (monthKey(date) !== monthKey(visibleMonth)) {
      setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
    restoreGridFocus.current = restoreFocus;
  }

  function handleDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const nextDate = getAgendaKeyboardTarget(day, event.key, event.shiftKey);
    if (!nextDate) return;
    event.preventDefault();
    selectDate(nextDate, true);
  }

  function shiftMonth(delta: number) {
    const next = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + delta, 1);
    const firstDay = next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0") + "-01";
    setVisibleMonth(next);
    setSelectedDate(firstDay);
    setFocusedDate(firstDay);
    restoreGridFocus.current = false;
  }
  function goToday() {
    const [year, month] = today.split("-").map(Number);
    setVisibleMonth(new Date(year, month - 1, 1));
    setSelectedDate(today);
    setFocusedDate(today);
    restoreGridFocus.current = false;
  }

  return (
    <section className="agenda-layout" aria-label="Calendrier des échéances">
      <div className="agenda-overview">
        <article><span>ÉCHÉANCES DU MOIS</span><strong>{monthEvents.length}</strong><small>Tâches, factures et engagements à suivre</small></article>
        <article><span>EN RETARD</span><strong>{overdueCount}</strong><small>Échéances non clôturées</small></article>
        <article><span>AUJOURD’HUI</span><strong>{byDate.get(today)?.length ?? 0}</strong><small>Événements prévus ce jour</small></article>
      </div>
      {sourceOverflow && <p className="agenda-source-overflow" role="status">Certaines sources dépassent la limite de chargement de cette vue. Le calendrier signale les éléments chargés, mais consultez les modules Tâches, Créances et Contrats pour vérifier l’ensemble des échéances.</p>}
      <div className="agenda-main">
        <section className="agenda-calendar-card">
          <header className="agenda-calendar-head">
            <div><p className="eyebrow">VUE CALENDRIER</p><h2 aria-live="polite" aria-atomic="true">{formatMonth(visibleMonth)}</h2><small>Fuseau : {timeZone}</small></div>
            <div className="agenda-calendar-controls">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="Mois précédent">←</button>
              <button type="button" onClick={goToday}>Aujourd’hui</button>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="Mois suivant">→</button>
            </div>
          </header>
          <div className="agenda-grid" role="grid" aria-label={formatMonth(visibleMonth)} aria-rowcount={7} aria-colcount={7}>
            <div className="agenda-weekdays" role="row">
              {weekDays.map((day) => <div className="agenda-weekday" role="columnheader" key={day}>{day}</div>)}
            </div>
            {Array.from({ length: 6 }, (_, weekIndex) => {
              const week = grid.slice(weekIndex * 7, weekIndex * 7 + 7);
              return (
                <div className="agenda-week-row" role="row" key={week[0]}>
                  {week.map((day) => {
                    const date = new Date(day + "T12:00:00");
                    const inMonth = monthKey(date) === monthKey(visibleMonth);
                    const items = byDate.get(day) ?? [];
                    const selected = day === selectedDate;
                    return <button
                      type="button"
                      role="gridcell"
                      key={day}
                      ref={(element) => {
                        if (element) dayButtonRefs.current.set(day, element);
                        else dayButtonRefs.current.delete(day);
                      }}
                      tabIndex={day === focusedDate ? 0 : -1}
                      aria-label={formatDay(day) + ", " + items.length + " échéance(s)"}
                      aria-selected={selected}
                      aria-current={day === today ? "date" : undefined}
                      className={"agenda-day" + (inMonth ? "" : " is-outside") + (selected ? " is-selected" : "") + (day === today ? " is-today" : "")}
                      onClick={() => selectDate(day)}
                      onKeyDown={(event) => handleDayKeyDown(event, day)}
                    >
                      <span>{date.getDate()}</span>
                      <i className="agenda-day-dots" aria-hidden="true">
                        {items.slice(0, 3).map((item) => <b key={item.id} className={item.kind === "invoice" ? "is-invoice" : item.kind === "obligation" ? "is-obligation" : "is-task"} />)}
                      </i>
                      {items.length > 3 && <small>+{items.length - 3}</small>}
                    </button>;
                  })}
                </div>
              );
            })}
          </div>
          <footer className="agenda-legend"><span><i className="is-task" /> Tâches</span><span><i className="is-invoice" /> Factures</span><span><i className="is-obligation" /> Contrats</span></footer>
        </section>
        <aside className="agenda-day-panel">
          <div className="agenda-day-panel-head"><p className="eyebrow">ÉCHÉANCES SÉLECTIONNÉES</p><h2 aria-live="polite" aria-atomic="true">{formatDay(selectedDate)}</h2><span aria-live="polite" aria-atomic="true">{selectedEvents.length} élément{selectedEvents.length > 1 ? "s" : ""}</span></div>
          {selectedEvents.length ? <ul>
            {selectedEvents.map((event) => <li key={event.id} className={"agenda-event is-" + event.kind}>
              <span className="agenda-event-type">{event.kind === "task" ? "TÂCHE" : event.kind === "invoice" ? "FACTURE" : "ENGAGEMENT"}</span>
              <strong>{event.title}</strong>
              <small>{event.detail}</small>
              <span className="agenda-event-status">{event.status.replaceAll("_", " ")}</span>
              <Link href={event.href}>Ouvrir le module ↗</Link>
            </li>)}
          </ul> : <div className="agenda-empty"><span aria-hidden="true">✳</span><strong>Rien de planifié</strong><p>Aucune échéance enregistrée pour cette date.</p></div>}
        </aside>
      </div>
      <p className="agenda-note">L’agenda regroupe les échéances déjà enregistrées dans PACTORA. Les rendez-vous libres, événements récurrents et invitations externes ne sont pas encore pris en charge.</p>
    </section>
  );
}
