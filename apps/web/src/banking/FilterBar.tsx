import type {
  CategoryCount,
  Direction,
  PeriodChoices,
  TransactionFilter,
} from '@moneta/banking/filters';
import { formatMonth } from './format';
import { ClearIcon, SearchIcon } from './Icons';

interface Props {
  filter: TransactionFilter;
  periods: PeriodChoices;
  categories: CategoryCount[];
  onChange: (next: TransactionFilter) => void;
  // The search page is for typing, so it opens with the keyboard up.
  autoFocus?: boolean;
}

const DIRECTION_LABELS: [Direction, string][] = [
  ['all', 'All'],
  ['out', 'Money out'],
  ['in', 'Money in'],
];

export function FilterBar({ filter, periods, categories, onChange, autoFocus = false }: Props) {
  // A period from the address that the data doesn't have still needs an option, or the
  // select would quietly show something else than what's applied.
  const knownPeriods = new Set(['all', 'recent', ...periods.months, ...periods.years]);

  return (
    <section className="filters" aria-label="Filter transactions">
      <div className="search">
        <SearchIcon />
        <input
          type="search"
          aria-label="Search transactions"
          placeholder="Name, amount, range or date"
          value={filter.query}
          onChange={(event) => onChange({ ...filter, query: event.target.value })}
          enterKeyHint="search"
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
        />
        {filter.query !== '' && (
          <button
            className="icon-button"
            type="button"
            aria-label="Clear search"
            onClick={() => onChange({ ...filter, query: '' })}
          >
            <ClearIcon />
          </button>
        )}
      </div>

      <div className="filter-row">
        <div className="segmented" role="radiogroup" aria-label="Direction">
          {DIRECTION_LABELS.map(function option([value, label]) {
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={filter.direction === value}
                onClick={() => onChange({ ...filter, direction: value })}
              >
                {label}
              </button>
            );
          })}
        </div>

        <label className="period">
          <span className="visually-hidden">Period</span>
          <select
            value={filter.period}
            onChange={(event) => onChange({ ...filter, period: event.target.value })}
          >
            <option value="all">All time</option>
            <option value="recent">Last 30 days</option>
            {!knownPeriods.has(filter.period) && (
              <option value={filter.period}>{filter.period}</option>
            )}
            {periods.months.length > 0 && (
              <optgroup label="Month">
                {periods.months.map(function month(value) {
                  return (
                    <option key={value} value={value}>
                      {formatMonth(value)}
                    </option>
                  );
                })}
              </optgroup>
            )}
            {periods.years.length > 1 && (
              <optgroup label="Year">
                {periods.years.map(function year(value) {
                  return (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  );
                })}
              </optgroup>
            )}
          </select>
        </label>
      </div>

      {categories.length > 0 && (
        <div className="chips" role="group" aria-label="Category">
          {categories.map(function chip({ category, count }) {
            const on = filter.category === category;
            return (
              <button
                key={category}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() => onChange({ ...filter, category: on ? null : category })}
              >
                {category}
                <span className="chip-count">{count}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
