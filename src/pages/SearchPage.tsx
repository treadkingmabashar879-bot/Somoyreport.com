import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Clock, Search, TrendingUp } from 'lucide-react';
import { ArticleCard } from '../components/ArticleCard';
import { ArticleMediaFrame } from '../components/ArticleMediaFrame';
import { ArticleShareBar } from '../components/ArticleShareBar';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import { db } from '../lib/firebase';
import { getArticleHeadline, getArticleSummary, getCategoryName, UI_COPY } from '../lib/i18n';
import type { Article } from '../types/news';

interface SearchPageProps {
  initialQuery: string;
  initialTag: string;
  onNavigate: (path: string) => void;
}

export function SearchPage({ initialQuery, initialTag, onNavigate }: SearchPageProps) {
  const { lang, categories, authors, tags } = usePortal();
  const t = UI_COPY[lang];

  const [keyword, setKeyword] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedAuthor, setSelectedAuthor] = useState('all');
  const [selectedLang, setSelectedLang] = useState<'all' | 'bn' | 'en'>('all');
  const [selectedTag, setSelectedTag] = useState(initialTag);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageSize, setPageSize] = useState(12);

  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('cdp_recent_searches');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    setKeyword(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setSelectedTag(initialTag);
  }, [initialTag]);

  useEffect(() => {
    let active = true;
    async function loadAllPublished() {
      setLoading(true);
      try {
        const snap = await getDocs(
          query(collection(db, 'articles'), where('status', '==', 'published'), limit(100))
        );
        if (!active) return;
        setArticles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) })));
      } finally {
        if (active) setLoading(false);
      }
    }
    loadAllPublished();
    return () => {
      active = false;
    };
  }, []);

  const saveRecentSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...recentSearches.filter((x) => x !== clean)].slice(0, 6);
    setRecentSearches(next);
    try {
      localStorage.setItem('cdp_recent_searches', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveRecentSearch(keyword);
  };

  const results = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const now = Date.now();

    return articles.filter((a) => {
      if (selectedCategory !== 'all' && a.categorySlug !== selectedCategory) return false;
      if (selectedAuthor !== 'all' && a.authorId !== selectedAuthor) return false;
      if (selectedLang !== 'all' && a.language !== 'both' && a.language !== selectedLang) return false;
      if (selectedTag && !(a.tags || []).includes(selectedTag)) return false;

      if (dateFilter !== 'all') {
        const ts =
          a.publishedAt && 'toDate' in a.publishedAt
            ? a.publishedAt.toDate().getTime()
            : a.createdAt && 'toDate' in a.createdAt
            ? a.createdAt.toDate().getTime()
            : 0;
        const days = dateFilter === 'today' ? 1 : dateFilter === '7d' ? 7 : 30;
        if (now - ts > days * 86400000) return false;
      }

      if (!q) return true;
      const haystack = [
        a.headlineBn,
        a.headlineEn,
        a.summaryBn,
        a.summaryEn,
        a.authorName,
        a.categorySlug,
        ...(a.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [articles, keyword, selectedCategory, selectedAuthor, selectedLang, selectedTag, dateFilter]);

  const popular = useMemo(
    () => [...articles].sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).slice(0, 5),
    [articles]
  );

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8">
      <SeoHead
        title={lang === 'bn' ? 'সংবাদ অনুসন্ধান' : 'Search News Archive'}
        canonicalPath="/search"
      />

      <div className="border-b-2 border-[#0B1B36] pb-4 mb-6">
        <h1 className="font-editorial text-3xl font-bold text-[#0B1B36]">
          {lang === 'bn' ? 'সংবাদ ও আর্কাইভ অনুসন্ধান' : 'Search & Discovery'}
        </h1>
      </div>

      {/* Filter & Search Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-slate-50 border border-slate-200 rounded-md p-5 mb-8 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
            />
          </div>
          <button
            type="submit"
            className="px-6 py-2.5 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap"
          >
            {t.searchButton}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব বিভাগ' : 'All Categories'}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {getCategoryName(c, lang)}
              </option>
            ))}
          </select>

          <select
            value={selectedAuthor}
            onChange={(e) => setSelectedAuthor(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব প্রতিবেদক' : 'All Authors'}</option>
            {authors.map((a) => (
              <option key={a.id} value={a.id}>
                {lang === 'bn' ? a.nameBn : a.nameEn}
              </option>
            ))}
          </select>

          <select
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value as 'all' | 'bn' | 'en')}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব ভাষা' : 'All Languages'}</option>
            <option value="bn">বাংলা</option>
            <option value="en">English</option>
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'যেকোনো সময়' : 'Any Date'}</option>
            <option value="today">{lang === 'bn' ? 'গত ২৪ ঘণ্টা' : 'Last 24 Hours'}</option>
            <option value="7d">{lang === 'bn' ? 'গত ৭ দিন' : 'Past 7 Days'}</option>
            <option value="30d">{lang === 'bn' ? 'গত ৩০ দিন' : 'Past 30 Days'}</option>
          </select>
        </div>

        {selectedTag && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>
              {lang === 'bn' ? 'নির্বাচিত ট্যাগ:' : 'Filtered by tag:'} <strong>#{selectedTag}</strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className="text-[#B91C1C] underline"
            >
              {lang === 'bn' ? 'মুছুন' : 'Clear'}
            </button>
          </div>
        )}
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8">
          <div className="text-xs font-medium text-slate-500 mb-4 tabular-nums">
            {results.length} {lang === 'bn' ? 'টি ফলাফল পাওয়া গেছে' : 'matching reports'}
          </div>

          {loading ? (
            <div className="space-y-4 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 bg-slate-100 rounded" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="border border-slate-200 rounded p-8 text-center text-sm text-slate-600">
              {lang === 'bn'
                ? 'আপনার অনুসন্ধানের সাথে মিলে এমন কোনো প্রকাশিত সংবাদ পাওয়া যায়নি।'
                : 'No published reports matched your current search criteria.'}
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-200">
                {results.slice(0, pageSize).map((item) => {
                  const itemHeadline = getArticleHeadline(item, lang);
                  const itemSummary = getArticleSummary(item, lang);
                  return (
                    <article key={item.id} className="py-5 first:pt-0 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/article/${item.slug}`)}
                        className="w-full text-left grid grid-cols-1 sm:grid-cols-12 gap-4 group"
                      >
                        <div className="sm:col-span-8 space-y-1.5">
                          <div className="text-xs font-semibold text-[#B91C1C] uppercase">
                            {item.categorySlug}
                          </div>
                          <h2 className="font-editorial text-xl font-bold text-[#0B1B36] group-hover:text-[#B91C1C]">
                            {itemHeadline}
                          </h2>
                          <p className="text-sm text-slate-600 line-clamp-2">{itemSummary}</p>
                          <div className="text-xs text-slate-500">{item.authorName}</div>
                        </div>
                        {(item.featuredImage || item.videoUrl) && (
                          <div className="sm:col-span-4">
                            <ArticleMediaFrame
                              article={item}
                              headline={itemHeadline}
                              categoryLabel={item.categorySlug}
                            />
                          </div>
                        )}
                      </button>
                      <ArticleShareBar
                        slug={item.slug}
                        headline={itemHeadline}
                        summary={itemSummary}
                        variant="card"
                        className="mt-1 pt-2"
                      />
                    </article>
                  );
                })}
              </div>

              {pageSize < results.length && (
                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => setPageSize((p) => p + 12)}
                    className="px-5 py-2 text-xs font-semibold border border-[#0B1B36] text-[#0B1B36] rounded hover:bg-[#0B1B36] hover:text-white"
                  >
                    {lang === 'bn' ? 'আরও ফলাফল দেখুন' : 'Load More Results'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Discovery Sidebar */}
        <aside className="lg:col-span-4 space-y-8">
          {recentSearches.length > 0 && (
            <div className="border border-slate-200 rounded p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B1B36] mb-3">
                <Clock className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'সাম্প্রতিক অনুসন্ধান' : 'Latest Searches'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setKeyword(term)}
                    className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="border-b-2 border-[#0B1B36] pb-2 mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#B91C1C]" />
              <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.trendingTopics}</h2>
            </div>
            <div className="divide-y divide-slate-200">
              {tags.map((tg) => (
                <button
                  key={tg.id}
                  type="button"
                  onClick={() => setSelectedTag(tg.slug)}
                  className="w-full py-2 text-left text-sm text-slate-700 hover:text-[#B91C1C]"
                >
                  #{lang === 'bn' ? tg.nameBn : tg.nameEn}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="border-b-2 border-[#B91C1C] pb-2 mb-3">
              <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.mustRead}</h2>
            </div>
            {popular.map((p) => (
              <ArticleCard key={p.id} article={p} variant="compact" onNavigate={onNavigate} />
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
