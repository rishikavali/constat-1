"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Database } from "@/lib/models";
import { displayDate } from "@/lib/format";
import {
  todayOnSiteItems,
  mostUrgentSiteIssue,
  type TodaySource,
  type TodayLoadStates,
} from "@/lib/today-on-site";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { Button } from "./ui";

const sourceLabels: Record<TodaySource, string> = {
  workforce: "Workforce",
  dailyWork: "Daily Work",
  costs: "Costs",
  materials: "Materials",
  customTracking: "Tracking settings",
  issues: "Reports / Issues",
};
export function TodayOnSite({
  db,
  projectId,
  date,
  hasSiteRecords,
  states,
  onRetry,
}: {
  db: Database;
  projectId: string;
  date: string;
  hasSiteRecords: boolean;
  states: TodayLoadStates;
  onRetry: (source: TodaySource) => void;
}) {
  const items = todayOnSiteItems(db, projectId, date);
  const sources = Object.keys(states) as TodaySource[];
  const failed = sources.find((source) => states[source] === "error");
  const pending = sources.some((source) => states[source] === "loading");
  const blocked =
    states.customTracking !== "ready" ||
    (!hasSiteRecords && (failed || pending));
  const blockingError =
    states.customTracking === "error" ? "customTracking" : failed;
  const first = items.find((item) => item.id === "work") ?? items[0];
  const starting = !hasSiteRecords && !blocked && first;
  const attention = items.filter(
    (item) => states[item.source] !== "ready" || (item.daily && !item.recorded),
  );
  const completed = items.filter(
    (item) => states[item.source] === "ready" && item.recorded,
  );
  const optional = items.filter(
    (item) => states[item.source] === "ready" && !item.daily && !item.recorded,
  );
  const caughtUp = !attention.length && items.some((item) => item.daily);
  const showIssues =
    states.customTracking === "ready" &&
    workspaceTrackingItems(db, projectId).some((item) => item.id === "issues");
  const issue =
    states.issues === "ready" ? mostUrgentSiteIssue(db, projectId) : undefined;
  const statusText = (item: (typeof items)[number]) =>
    item.recorded
      ? "Recorded today"
      : item.daily
        ? "Not recorded today"
        : "No entry today";
  return (
    <section className="today-on-site" aria-labelledby="today-on-site-title">
      <header className="today-on-site-heading">
        <h2 id="today-on-site-title">Today on site</h2>
        <span>{displayDate(date)}</span>
      </header>
      {blocked ? (
        <div
          className="today-on-site-feedback"
          role={blockingError ? "alert" : "status"}
        >
          <p>
            {blockingError
              ? "Site records could not be loaded. Today's entry status is unavailable."
              : "Loading site activity…"}
          </p>
          {blockingError && (
            <Button variant="secondary" onClick={() => onRetry(blockingError)}>
              Retry {sourceLabels[blockingError]}
            </Button>
          )}
        </div>
      ) : !items.length ? (
        <p className="today-on-site-empty">
          No daily tracking items are enabled for this site.{" "}
          <Link href="/custom-tracking">Manage Metrics</Link>
        </p>
      ) : starting ? (
        <>
          <div className="today-on-site-start">
            <p>
              Your site is ready. Add your first entry to see activity and
              trends here.
            </p>
            <div className="today-on-site-first-action">
              <Link className="btn btn-secondary" href={first.href}>
                {first.action}
              </Link>
              <span>{statusText(first)}</span>
            </div>
          </div>
          <nav
            className="today-on-site-start-links"
            aria-label="Other site entries"
          >
            {items
              .filter((item) => item.id !== first.id)
              .map((item) => (
                <Link key={item.id} href={item.href}>
                  {item.label}
                  <span>{statusText(item)}</span>
                </Link>
              ))}
          </nav>
        </>
      ) : (
        <>
          {caughtUp && (
            <p className="today-on-site-caught-up">All caught up for today</p>
          )}
          {attention.length > 0 && (
            <ul
              className="today-on-site-items"
              aria-label="Today’s entries to record or check"
            >
              {attention.map((item) => {
                const state = states[item.source];
                return (
                  <li key={item.id}>
                    <div>
                      <Link
                        href={item.href}
                        aria-label={`${item.recorded && state === "ready" ? "Review" : "Open"} ${item.label}`}
                      >
                        {item.label}
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                      <span
                        className="today-on-site-status"
                        role={
                          state === "error"
                            ? "alert"
                            : state === "loading"
                              ? "status"
                              : undefined
                        }
                      >
                        {state === "error"
                          ? "Could not load entries"
                          : state === "loading"
                            ? "Loading…"
                            : statusText(item)}
                      </span>
                    </div>
                    {state === "error" && (
                      <button
                        type="button"
                        className="today-on-site-retry"
                        onClick={() => onRetry(item.source)}
                        aria-label={`Retry ${item.label}`}
                      >
                        Retry
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {completed.length > 0 && (
            <nav
              className="today-on-site-completed"
              aria-label="Recorded today"
            >
              <span>Recorded today:</span>
              {completed.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-label={`Review ${item.label}`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
          {optional.length > 0 && (
            <nav
              className="today-on-site-optional"
              aria-label="Optional site entries"
            >
              {optional.map((item) => (
                <Link key={item.id} href={item.href}>
                  {item.label}
                  <span>No entry today</span>
                </Link>
              ))}
            </nav>
          )}
        </>
      )}
      {showIssues && (
        <aside className="today-on-site-issue" aria-label="Current site issue">
          {states.issues === "loading" ? (
            <span role="status">Loading site issues…</span>
          ) : states.issues === "error" ? (
            <>
              <span role="alert">Site issues could not be loaded.</span>
              <button
                type="button"
                className="today-on-site-retry"
                onClick={() => onRetry("issues")}
              >
                Retry issues
              </button>
            </>
          ) : issue ? (
            <>
              <span className="today-on-site-issue-label">
                Priority issue{" "}
                <strong data-severity={issue.severity}>{issue.severity}</strong>
              </span>
              <Link
                href={`/issues?issue=${encodeURIComponent(issue.id)}`}
                aria-label={`View issue: ${issue.title}`}
              >
                {issue.title} <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            </>
          ) : (
            <span>No open site issues.</span>
          )}
        </aside>
      )}
    </section>
  );
}
