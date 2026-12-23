import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isCalendarDate, isCurrencyCode } from '@moneta/core/document';
import { formatAmountInput, parseAmount } from '@moneta/core/document-edit';
import type { SearchFilters } from '@moneta/core/document-list';

export function SearchRangeDialog({
  kind,
  filters,
  onChange,
  onClose,
}: {
  kind: 'date' | 'amount';
  filters: SearchFilters;
  onChange: (filters: SearchFilters) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const isDate = kind === 'date';

  useEffect(function open() {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const minimum = String(values.get('minimum') ?? '');
    const maximum = String(values.get('maximum') ?? '');
    if (isDate) {
      if ((minimum && !isCalendarDate(minimum)) || (maximum && !isCalendarDate(maximum))) {
        setError('Enter a valid date.');
        return;
      }
      if (minimum && maximum && minimum > maximum) {
        setError('The start date must be on or before the end date.');
        return;
      }
      onChange({ ...filters, from: minimum || undefined, to: maximum || undefined });
    } else {
      const min = parseAmount(minimum);
      const max = parseAmount(maximum);
      if (!min.ok) {
        setError(min.error);
        return;
      }
      if (!max.ok) {
        setError(max.error);
        return;
      }
      if (min.value !== null && max.value !== null && min.value > max.value) {
        setError('The minimum amount must be at or below the maximum amount.');
        return;
      }
      const currency =
        String(values.get('currency') ?? '')
          .trim()
          .toUpperCase() || 'NOK';
      const hasBound = min.value !== null || max.value !== null;
      if (hasBound && !isCurrencyCode(currency)) {
        setError('Enter a three-letter currency code such as NOK.');
        return;
      }
      onChange({
        ...filters,
        minAmountMinor: min.value ?? undefined,
        maxAmountMinor: max.value ?? undefined,
        currency: hasBound && currency !== 'NOK' ? currency : undefined,
      });
    }
    dialog.current?.close();
  }

  function clear() {
    if (isDate) {
      onChange({ ...filters, from: undefined, to: undefined });
    } else {
      onChange({
        ...filters,
        minAmountMinor: undefined,
        maxAmountMinor: undefined,
        currency: undefined,
      });
    }
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      className="search-range"
      aria-labelledby="search-range-title"
      onClose={onClose}
    >
      <form onSubmit={save}>
        <h2 id="search-range-title" className="screen-title screen-title--small">
          {isDate ? 'Date range' : 'Amount range'}
        </h2>
        <div className="search-range__fields">
          <label>
            {isDate ? 'From' : 'Minimum'}
            <input
              name="minimum"
              type={isDate ? 'date' : 'text'}
              inputMode={isDate ? undefined : 'decimal'}
              defaultValue={
                isDate ? filters.from : formatAmountInput(filters.minAmountMinor ?? null)
              }
            />
          </label>
          <label>
            {isDate ? 'To' : 'Maximum'}
            <input
              name="maximum"
              type={isDate ? 'date' : 'text'}
              inputMode={isDate ? undefined : 'decimal'}
              defaultValue={isDate ? filters.to : formatAmountInput(filters.maxAmountMinor ?? null)}
            />
          </label>
          {!isDate && (
            <label>
              Currency
              <input
                name="currency"
                autoCapitalize="characters"
                maxLength={3}
                defaultValue={filters.currency ?? 'NOK'}
              />
            </label>
          )}
        </div>
        {error !== null && (
          <p className="note" role="alert">
            {error}
          </p>
        )}
        <div className="search-range__actions">
          <button type="button" className="text-button" onClick={clear}>
            Clear
          </button>
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="button button--primary">
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
