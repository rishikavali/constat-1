"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { searchSites, siteDirectoryPage, sitesInTab, type SiteDirectoryTab } from "@/lib/my-sites-directory";
import { useTabMotion } from "./interaction-motion";
import { Button, PageHeading, SearchInput } from "./ui";

export type SiteDirectoryRow = {
  id: string;
  companyId: string;
  name: string;
  location: string;
  status: string;
  startDate: string;
};

const pageSize = 15;

export function MySitesDirectory({ sites, currentSiteId, isAdmin, dateLabel, subscriptionSiteId, onAddSite, addSiteDisabled, onSelectSite, renderManagement, afterDirectory }: {
  sites: SiteDirectoryRow[];
  dateLabel: "Reporting start date" | "First payment date";
  currentSiteId: string;
  isAdmin: boolean;
  subscriptionSiteId?: string;
  onAddSite?: () => void;
  addSiteDisabled?: boolean;
  onSelectSite: (site: SiteDirectoryRow) => void;
  renderManagement: (site: SiteDirectoryRow, dateCell: ReactNode) => ReactNode;
  afterDirectory?: ReactNode;
}) {
  const [tab, setTab] = useState<SiteDirectoryTab>(() =>
    sites.find(site => site.id === subscriptionSiteId)?.status.toLowerCase() === "completed" ? "completed" : "active");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(() => {
    const index = sitesInTab(sites, tab).findIndex(site => site.id === subscriptionSiteId);
    return Math.max(0, Math.floor(index / pageSize));
  });
  useEffect(() => {
    if (subscriptionSiteId) {
      document.getElementById(`subscription-${subscriptionSiteId}`)?.scrollIntoView({ block: "center" });
    }
  }, [subscriptionSiteId]);
  const tabsRef = useTabMotion(tab);
  const activeSites = sitesInTab(sites, "active");
  const completedSites = sitesInTab(sites, "completed");
  const categorySites = tab === "active" ? activeSites : completedSites;
  const matchingSites = searchSites(categorySites, search);
  const currentPage = siteDirectoryPage(matchingSites.length, page, pageSize);
  const visibleSites = matchingSites.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const pageCount = Math.ceil(matchingSites.length / pageSize);
  const chooseTab = (next: SiteDirectoryTab) => { setTab(next); setPage(0); };

  return <div className="my-sites-page">
    <PageHeading title="My Sites" description="Manage your sites and their details." hideIcon action={isAdmin && onAddSite && <Button disabled={addSiteDisabled} onClick={onAddSite}><Plus size={16} /> Add Site</Button>} />
    <div ref={tabsRef} className="my-sites-tab-toolbar access-tabs">
      <span className="tab-motion-indicator" aria-hidden="true" />
      <div className="my-sites-tabs" role="tablist" aria-label="Site categories">
        {(["active", "completed"] as const).map((item, index) => <button
          key={item} type="button" role="tab" id={`my-sites-tab-${item}`}
          aria-controls="my-sites-results" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1}
          className={tab === item ? "selected" : ""}
          onClick={() => chooseTab(item)}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + 2) % 2;
            chooseTab((["active", "completed"] as const)[next]);
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}
        >{item === "active" ? "Ongoing" : "Completed"}<span className="my-sites-tab-count">{item === "active" ? activeSites.length : completedSites.length}</span></button>)}
      </div>
      <div className="my-sites-search"><SearchInput value={search} onChange={value => { setSearch(value); setPage(0); }} placeholder="Search sites…" ariaLabel="Search sites" type="search" /></div>
    </div>
    <div className="tab-motion-body" id="my-sites-results" role="tabpanel" aria-labelledby={`my-sites-tab-${tab}`}>
      {matchingSites.length ? <div className="site-directory"><table className="workspace-table">
        <thead><tr>
          <th scope="col">Site</th>
          <th scope="col" className="site-status-heading">Access</th>
          <th scope="col" className="site-date-heading">{dateLabel}</th>
          <th scope="col" className="site-actions-heading">Actions</th>
        </tr></thead>
        <tbody>{visibleSites.map((site) => <tr key={site.id}>
          <td className="site-project-cell"><div className="site-project-name"><strong>{site.name}</strong>{currentSiteId === site.id && <span className="site-current-label">Current site</span>}</div>
            <div className="site-location">{site.location}</div>
            {isAdmin && site.status.toLowerCase() === "completed" && <Link href="/dashboard" onClick={() => onSelectSite(site)}>View history</Link>}
          </td>
          {renderManagement(site, <td className="site-date-cell" data-table-column="date">
            <span className="mobile-site-date-label">{dateLabel}</span>{site.startDate}
          </td>)}
        </tr>)}</tbody>
      </table></div> : <div className="my-sites-empty" role="status">
        <strong>{search.trim() ? "No sites match your search." : tab === "completed" ? "No completed sites." : isAdmin ? "No ongoing sites." : "No ongoing construction sites assigned yet."}</strong>
        <p>{search.trim() ? "Try another site name or location." : tab === "completed" ? "Completed sites will appear here with read-only history." : isAdmin ? "Add a site to start managing your projects." : "Ask your administrator for site access."}</p>
      </div>}
      <div className="my-sites-list-footer"><span role="status">{search.trim() ? `${matchingSites.length} ${matchingSites.length === 1 ? "result" : "results"} in ${tab === "active" ? "ongoing" : "completed"} sites` : `${categorySites.length} ${categorySites.length === 1 ? "site" : "sites"}`}</span>
        {pageCount > 1 && <div className="my-sites-pagination"><Button type="button" variant="secondary" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></Button><span>Page {currentPage + 1} of {pageCount}</span><Button type="button" variant="secondary" aria-label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></Button></div>}
      </div>
      <p className="my-sites-switch-note">Switch sites using the site selector in the header.</p>
    </div>
    {afterDirectory}
  </div>;
}
