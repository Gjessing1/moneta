import { useCallback, useEffect, useState } from 'react';
import type { ArchiveDocument } from '@moneta/core/document';
import type { SearchFilters } from '@moneta/core/document-list';
import { describeError, fetchDocumentPage } from '../api';

interface SearchState {
  items: ArchiveDocument[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}

// SearchResults remounts when its URL changes, so a pending page can only
// update the results for the query and filters that requested it.
export function useSearchResults(query: string, filters?: SearchFilters) {
  const [state, setState] = useState<SearchState>({
    items: [],
    nextCursor: null,
    loading: true,
    loadingMore: false,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(
    function search() {
      let cancelled = false;
      const timer = window.setTimeout(function load() {
        fetchDocumentPage(null, query || null, filters)
          .then(function show(page) {
            if (!cancelled) {
              setState({
                items: page.items,
                nextCursor: page.nextCursor,
                loading: false,
                loadingMore: false,
                error: null,
              });
            }
          })
          .catch(function fail(err: unknown) {
            if (!cancelled) {
              setState({
                items: [],
                nextCursor: null,
                loading: false,
                loadingMore: false,
                error: describeError(err),
              });
            }
          });
      }, 200);
      return function cancel() {
        cancelled = true;
        window.clearTimeout(timer);
      };
    },
    [query, filters, attempt],
  );

  const loadMore = useCallback(
    function loadMore() {
      if (state.nextCursor === null || state.loadingMore) {
        return;
      }
      const cursor = state.nextCursor;
      setState(function mark(previous) {
        return { ...previous, loadingMore: true, error: null };
      });
      fetchDocumentPage(cursor, query || null, filters)
        .then(function append(page) {
          setState(function add(previous) {
            if (previous.nextCursor !== cursor) {
              return previous;
            }
            return {
              ...previous,
              items: [...previous.items, ...page.items],
              nextCursor: page.nextCursor,
              loadingMore: false,
            };
          });
        })
        .catch(function fail(err: unknown) {
          setState(function show(previous) {
            return previous.nextCursor === cursor
              ? { ...previous, loadingMore: false, error: describeError(err) }
              : previous;
          });
        });
    },
    [query, filters, state.nextCursor, state.loadingMore],
  );

  const retry = useCallback(function retry() {
    setState(function mark(previous) {
      return { ...previous, loading: true, error: null };
    });
    setAttempt(function next(previous) {
      return previous + 1;
    });
  }, []);

  return { ...state, loadMore, retry };
}
