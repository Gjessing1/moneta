// The web app's URLs. Deep links, the Android shell's shortcuts and the share
// target all open these paths, so they are part of the app's contract (A10):
// rename one only together with every native entry point that opens it.

// The archive's ways of arranging documents. Recent is the timeline; the others
// exist because a timeline can't find a purchase from two years ago.
import { isCalendarDate, isCurrencyCode, isDocumentKind, isDocumentSource } from './document.js';
import {
  parseAmountMinorBound,
  type DocumentFilters,
  type SearchFilters,
} from './document-list.js';

export const ARCHIVE_VIEWS = ['recent', 'shops', 'tags', 'starred', 'bills'] as const;
export type ArchiveView = (typeof ARCHIVE_VIEWS)[number];

export interface RecentBrowse extends DocumentFilters {
  sort?: 'oldest';
}

export type SearchRoute = { name: 'search'; query: string; filters?: SearchFilters };

export const BANKING_PATH = '/banking';

export interface BankingRoute {
  name: 'banking';
  path: string;
  search: string;
}

export type Route =
  | BankingRoute
  | { name: 'archive'; view: ArchiveView; filter?: string; browse?: RecentBrowse }
  | SearchRoute
  | { name: 'capture' }
  | { name: 'settings' }
  | { name: 'recentlyDeleted' }
  | { name: 'document'; id: string }
  // The document's original full screen, for pinch zoom. A route of its own so
  // the back button (the browser's, and Android's through history) closes it.
  | { name: 'original'; id: string }
  | { name: 'notFound'; path: string };

// Top-level destinations, in navigation order.
export type Section = 'archive' | 'capture' | 'banking' | 'settings';

const ARCHIVE_VIEW_PATHS: Record<ArchiveView, string> = {
  recent: '/',
  shops: '/shops',
  tags: '/tags',
  starred: '/starred',
  bills: '/bills',
};

export function parseRoute(pathname: string, search: string): Route {
  const path = normalizePath(pathname);

  if (path === '/warranty') return { name: 'archive', view: 'starred' };

  for (const view of ARCHIVE_VIEWS) {
    if (ARCHIVE_VIEW_PATHS[view] === path) {
      if (view === 'recent') {
        const browse: RecentBrowse = readDocumentFilters(search);
        if (readQueryParam(search, 'sort') === 'oldest') browse.sort = 'oldest';
        if (Object.keys(browse).length > 0) return { name: 'archive', view, browse };
      }
      if (view === 'shops' || view === 'tags') {
        const filter = readQueryParam(search, view === 'shops' ? 'shop' : 'tag');
        if (filter !== '') return { name: 'archive', view, filter };
      }
      return { name: 'archive', view };
    }
  }
  if (path === '/search') {
    const route: SearchRoute = { name: 'search', query: readQueryParam(search, 'q') };
    const filters: SearchFilters = readDocumentFilters(search);
    const min = parseAmountMinorBound(readQueryParam(search, 'minAmountMinor'));
    const max = parseAmountMinorBound(readQueryParam(search, 'maxAmountMinor'));
    if (min !== null && (max === null || min <= max)) filters.minAmountMinor = min;
    if (max !== null) filters.maxAmountMinor = max;
    const currency = readQueryParam(search, 'currency').toUpperCase();
    if ((min !== null || max !== null) && isCurrencyCode(currency)) {
      filters.currency = currency;
    }
    if (Object.keys(filters).length > 0) route.filters = filters;
    return route;
  }
  if (path === BANKING_PATH || path.startsWith(BANKING_PATH + '/')) {
    return { name: 'banking', path, search };
  }
  if (path === '/capture') {
    return { name: 'capture' };
  }
  if (path === '/settings') {
    return { name: 'settings' };
  }
  if (path === '/settings/deleted') {
    return { name: 'recentlyDeleted' };
  }

  const documentMatch = /^\/d\/([^/]+)(\/original)?$/.exec(path);
  if (documentMatch?.[1]) {
    const id = decodeURIComponent(documentMatch[1]);
    if (documentMatch[2] !== undefined) {
      return { name: 'original', id };
    }
    return { name: 'document', id };
  }
  return { name: 'notFound', path };
}

export function routePath(route: Route): string {
  switch (route.name) {
    case 'archive':
      if (route.view === 'recent' && route.browse) {
        const params: string[] = [];
        for (const key of ['sort', 'kind', 'source', 'shop', 'from', 'to'] as const) {
          const value = route.browse[key];
          if (value) params.push(`${key}=${encodeURIComponent(value)}`);
        }
        return params.length > 0 ? `/?${params.join('&')}` : '/';
      }
      if (route.filter && (route.view === 'shops' || route.view === 'tags')) {
        return `${ARCHIVE_VIEW_PATHS[route.view]}?${route.view === 'shops' ? 'shop' : 'tag'}=${encodeURIComponent(route.filter)}`;
      }
      return ARCHIVE_VIEW_PATHS[route.view];
    case 'search': {
      const params: string[] = [];
      if (route.query !== '') params.push(`q=${encodeURIComponent(route.query)}`);
      for (const key of [
        'kind',
        'source',
        'shop',
        'from',
        'to',
        'minAmountMinor',
        'maxAmountMinor',
        'currency',
      ] as const) {
        const value = route.filters?.[key];
        if (value !== undefined) params.push(`${key}=${encodeURIComponent(value)}`);
      }
      return params.length > 0 ? `/search?${params.join('&')}` : '/search';
    }
    case 'banking':
      return route.path + route.search;
    case 'capture':
      return '/capture';
    case 'settings':
      return '/settings';
    case 'recentlyDeleted':
      return '/settings/deleted';
    case 'document':
      return `/d/${encodeURIComponent(route.id)}`;
    case 'original':
      return `/d/${encodeURIComponent(route.id)}/original`;
    case 'notFound':
      return route.path;
  }
}

function readDocumentFilters(search: string): DocumentFilters {
  const filters: DocumentFilters = {};
  const kind = readQueryParam(search, 'kind');
  if (isDocumentKind(kind)) filters.kind = kind;
  const source = readQueryParam(search, 'source');
  if (isDocumentSource(source)) filters.source = source;
  const shop = readQueryParam(search, 'shop').trim();
  if (shop.length > 0 && shop.length <= 500) filters.shop = shop;
  const from = readQueryParam(search, 'from');
  const to = readQueryParam(search, 'to');
  if (isCalendarDate(to)) filters.to = to;
  if (isCalendarDate(from) && (!filters.to || from <= filters.to)) filters.from = from;
  return filters;
}

// Which navigation entry is highlighted. Search and a single document belong to
// the archive: they are ways into it, not places of their own.
export function sectionOf(route: Route): Section | null {
  switch (route.name) {
    case 'archive':
    case 'search':
    case 'document':
    case 'original':
      return 'archive';
    case 'banking':
      return 'banking';
    case 'capture':
      return 'capture';
    case 'settings':
    case 'recentlyDeleted':
      return 'settings';
    case 'notFound':
      return null;
  }
}

// Trailing slashes and doubled slashes come from hand-typed or shared links;
// treat them as the same page rather than a 404.
function normalizePath(pathname: string): string {
  const collapsed = pathname.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  if (collapsed === '') {
    return '/';
  }
  return collapsed;
}

// core has no DOM or Node typings, so no URLSearchParams. Form-encoded "+" is
// a space, as browsers write it when a search form is submitted.
function readQueryParam(search: string, name: string): string {
  const pairs = search.replace(/^\?/, '').split('&');
  for (const pair of pairs) {
    const separator = pair.indexOf('=');
    let key = pair;
    let value = '';
    if (separator !== -1) {
      key = pair.slice(0, separator);
      value = pair.slice(separator + 1);
    }
    if (decodeQueryPart(key) === name) {
      return decodeQueryPart(value);
    }
  }
  return '';
}

function decodeQueryPart(part: string): string {
  try {
    return decodeURIComponent(part.replace(/\+/g, ' '));
  } catch {
    // A malformed escape (a hand-edited link) is kept as typed.
    return part;
  }
}
