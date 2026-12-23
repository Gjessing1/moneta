import { useEffect, useState } from 'react';
import {
  DOCUMENT_KINDS,
  DOCUMENT_SOURCES,
  isDocumentKind,
  isDocumentSource,
} from '@moneta/core/document';
import type { SearchFilters } from '@moneta/core/document-list';
import { KIND_LABELS, SOURCE_LABELS } from '@moneta/core/archive-list';
import { describeError, fetchArchiveFacets } from '../api';
import { SearchRangeDialog } from './SearchRangeDialog';

export function SearchFilterChips({
  filters,
  onChange,
}: {
  filters: SearchFilters;
  onChange: (filters: SearchFilters) => void;
}) {
  const [shops, setShops] = useState<string[]>([]);
  const [shopError, setShopError] = useState<string | null>(null);
  const [range, setRange] = useState<'date' | 'amount' | null>(null);

  useEffect(function loadShops() {
    let active = true;
    fetchArchiveFacets().then(
      function loaded(facets) {
        if (active) setShops(facets.shops.map((shop) => shop.name));
      },
      function failed(reason) {
        if (active) setShopError(describeError(reason));
      },
    );
    return function cancel() {
      active = false;
    };
  }, []);

  const hasDate = filters.from !== undefined || filters.to !== undefined;
  const hasAmount = filters.minAmountMinor !== undefined || filters.maxAmountMinor !== undefined;
  return (
    <>
      <div className="search-filters" role="group" aria-label="Search filters">
        <select
          aria-label="Kind"
          data-active={filters.kind !== undefined}
          value={filters.kind ?? ''}
          onChange={function change(event) {
            const value = event.target.value;
            onChange({ ...filters, kind: isDocumentKind(value) ? value : undefined });
          }}
        >
          <option value="">Kind</option>
          {DOCUMENT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
        <select
          aria-label="Source"
          data-active={filters.source !== undefined}
          value={filters.source ?? ''}
          onChange={function change(event) {
            const value = event.target.value;
            onChange({ ...filters, source: isDocumentSource(value) ? value : undefined });
          }}
        >
          <option value="">Source</option>
          {DOCUMENT_SOURCES.map((source) => (
            <option key={source} value={source}>
              {SOURCE_LABELS[source]}
            </option>
          ))}
        </select>
        <select
          aria-label="Shop"
          data-active={filters.shop !== undefined}
          value={filters.shop ?? ''}
          onChange={(event) => onChange({ ...filters, shop: event.target.value || undefined })}
        >
          <option value="">Shop</option>
          {filters.shop && !shops.includes(filters.shop) && (
            <option value={filters.shop}>{filters.shop}</option>
          )}
          {shops.map((shop) => (
            <option key={shop} value={shop}>
              {shop}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-active={hasDate}
          aria-label={hasDate ? 'Dates (filter applied)' : 'Dates'}
          aria-haspopup="dialog"
          onClick={() => setRange('date')}
        >
          Dates
        </button>
        <button
          type="button"
          data-active={hasAmount}
          aria-label={hasAmount ? 'Amount (filter applied)' : 'Amount'}
          aria-haspopup="dialog"
          onClick={() => setRange('amount')}
        >
          Amount
        </button>
      </div>
      {shopError !== null && (
        <p className="note" role="status">
          Could not load shops. {shopError}
        </p>
      )}
      {range !== null && (
        <SearchRangeDialog
          kind={range}
          filters={filters}
          onClose={() => setRange(null)}
          onChange={onChange}
        />
      )}
    </>
  );
}
