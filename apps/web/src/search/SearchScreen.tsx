import type { ChangeEvent, FormEvent } from 'react';
import type { SearchFilters } from '@moneta/core/document-list';
import { routePath, type SearchRoute } from '@moneta/core/routes';
import { RecentList } from '../archive/RecentList';
import { EmptyState } from '../frame/EmptyState';
import { ClearIcon, SearchIcon } from '../icons';
import { Link, navigate } from '../router';
import { SearchFilterChips } from './SearchFilterChips';
import { useSearchResults } from './useSearchResults';
import './search.css';

export function SearchScreen({ route }: { route: SearchRoute }) {
  const { query, filters } = route;
  const trimmed = query.trim();
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    navigate({ ...route, query: event.target.value }, { replace: true });
  }

  function handleClear() {
    navigate({ ...route, query: '' }, { replace: true });
  }

  function changeFilters(next: SearchFilters) {
    const updated = { ...route, filters: next };
    if (routePath(updated) !== routePath(route)) navigate(updated);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Hides the phone keyboard so the results are visible.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  return (
    <div className="screen screen--search">
      <header className="screen-header">
        <h1 className="screen-title">Search</h1>
      </header>
      <div className="search-dock search-dock--form">
        <SearchFilterChips filters={filters ?? {}} onChange={changeFilters} />
        <form role="search" className="search-form" onSubmit={handleSubmit}>
          <label className="search-field">
            <SearchIcon size={20} strokeWidth={1.9} />
            <input
              type="search"
              className="search-field__input"
              aria-label="Search the archive"
              placeholder="Search"
              maxLength={200}
              enterKeyHint="search"
              autoFocus={filters === undefined}
              value={query}
              onChange={handleChange}
            />
            {query !== '' && (
              <button
                type="button"
                className="icon-button"
                aria-label="Clear the search"
                onClick={handleClear}
              >
                <ClearIcon size={18} strokeWidth={2} />
              </button>
            )}
          </label>
          <Link to={{ name: 'archive', view: 'recent' }} className="text-button">
            Cancel
          </Link>
        </form>
      </div>
      {filters && (
        <button
          type="button"
          className="text-button search-clear-filters"
          onClick={() => changeFilters({})}
        >
          Clear filters
        </button>
      )}
      {trimmed !== '' || filters ? (
        <SearchResults key={routePath(route)} query={trimmed} filters={filters} />
      ) : (
        <EmptyState title="Find anything you have filed">
          Search shop names, what you bought, and notes.
        </EmptyState>
      )}
    </div>
  );
}

function SearchResults({ query, filters }: { query: string; filters?: SearchFilters }) {
  const search = useSearchResults(query, filters);
  if (search.loading) {
    return (
      <p className="note" role="status">
        Searching…
      </p>
    );
  }
  if (search.error !== null && search.items.length === 0) {
    return (
      <EmptyState
        title="Search could not be loaded"
        action={
          <button type="button" className="button" onClick={search.retry}>
            Try again
          </button>
        }
      >
        {search.error}
      </EmptyState>
    );
  }
  if (search.items.length === 0) {
    return (
      <EmptyState title="No matches">
        {filters
          ? 'Try changing or clearing a filter.'
          : `Nothing in the archive matches “${query}”.`}
      </EmptyState>
    );
  }
  return (
    <RecentList
      docs={search.items}
      hasMore={search.nextCursor !== null}
      loadingMore={search.loadingMore}
      moreError={search.error}
      onLoadMore={search.loadMore}
    />
  );
}
