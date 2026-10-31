"use client";

import Link from "next/link";
import { BookOpen, Building2, ChevronRight, ClipboardList, CreditCard, Search, Users } from "lucide-react";
import { useState } from "react";
import { helpArticles, helpCategories, searchHelpArticles, type HelpCategory } from "@/lib/help-articles";
import { IconTile } from "./ui";

const categoryIcons = {
  "Getting started": Building2,
  "People and access": Users,
  "Daily tracking": ClipboardList,
  "Sites and billing": CreditCard,
} satisfies Record<HelpCategory, typeof Building2>;

export function HelpPage({ slug }: { slug: string | null }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<HelpCategory | undefined>();
  const article = slug ? helpArticles.find((item) => item.slug === slug) : undefined;

  if (slug) {
    if (!article) return (
      <section className="help-page">
        <h1>Article not found</h1>
        <p>This guide may have moved.</p>
        <Link className="btn btn-secondary" href="/help">Back to Help</Link>
      </section>
    );
    return (
      <article className="help-page help-article">
        <nav className="help-breadcrumbs" aria-label="Help breadcrumbs">
          <Link href="/help">Help</Link><ChevronRight size={14} aria-hidden="true" /><span>{article.category}</span>
        </nav>
        <span className="help-eyebrow">{article.category}</span>
        <h1>{article.title}</h1>
        <p className="help-lead">{article.summary}</p>
        <section className="help-article-body" aria-labelledby="help-steps-title">
          <h2 id="help-steps-title">{article.sectionTitle ?? "How it works"}</h2>
          <ol>{article.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </section>
        {article.links.length > 0 && (
          <section className="help-related" aria-labelledby="help-related-title">
            <h2 id="help-related-title">Open in ConStat</h2>
            <div>{article.links.map((link) => <Link key={link.href} href={link.href} className="btn btn-secondary">{link.label}<ChevronRight size={15} aria-hidden="true" /></Link>)}</div>
          </section>
        )}
        <Link href="/help" className="help-back">← Back to all Help articles</Link>
      </article>
    );
  }

  const filtered = searchHelpArticles(query, category);
  return (
    <section className="help-page">
      <div className="help-heading">
        <div><span className="help-eyebrow">CONSTAT GUIDE</span><h1>Help</h1><p>Find a short guide for your next step.</p></div>
        <IconTile><BookOpen size={30} /></IconTile>
      </div>
      <label className="help-search">
        <Search size={20} aria-hidden="true" />
        <span className="visually-hidden">Search Help articles</span>
        <input type="search" placeholder="Search articles, features or tasks…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="help-categories" aria-label="Help topics">
        {helpCategories.map((item) => {
          const Icon = categoryIcons[item.name];
          return <button key={item.name} type="button" className={`help-category ${category === item.name ? "is-active" : ""}`} aria-pressed={category === item.name} onClick={() => setCategory(category === item.name ? undefined : item.name)}>
            <IconTile small><Icon size={20} /></IconTile><strong>{item.name}</strong><span>{item.description}</span>
          </button>;
        })}
      </div>
      <div className="help-list-heading">
        <h2>{category ?? "All articles"}</h2>
        {category && <button type="button" onClick={() => setCategory(undefined)}>Clear topic</button>}
      </div>
      {filtered.length ? (
        <div className="help-articles">
          {filtered.map((item) => <Link className="help-article-link" key={item.slug} href={`/help/${item.slug}`}>
            <span><small>{item.category}</small><strong>{item.title}</strong><span>{item.summary}</span></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>)}
        </div>
      ) : (
        <div className="help-no-results" role="status"><Search size={24} aria-hidden="true" /><h3>No matching articles</h3><p>Try another search term or clear the topic filter.</p></div>
      )}
    </section>
  );
}
