import { BANKING_PATH, type BankingRoute } from '@moneta/core/routes';
import type { ChargeKey } from '@moneta/core/receipt-links';
import type { Category } from '@moneta/banking/categories';
import { NO_FILTER, type Direction, type TransactionFilter } from '@moneta/banking/filters';

export type Route =
  | { view: 'overview' }
  | { view: 'account'; key: string; filter: TransactionFilter }
  | { view: 'search'; filter: TransactionFilter; receipt: string }
  | { view: 'transaction'; charge: ChargeKey; receipt: string }
  | { view: 'transfer'; from: string }
  | { view: 'subscriptions' };

function bankingRoute(path: string, params = new URLSearchParams()): BankingRoute {
  return {
    name: 'banking',
    path: BANKING_PATH + path,
    search: params.size === 0 ? '' : '?' + params.toString(),
  };
}

export const bankingOverview = bankingRoute('');
export const subscriptionsRoute = bankingRoute('/subscriptions');

export function parseRoute({ path, search }: BankingRoute): Route {
  const params = new URLSearchParams(search);
  const receipt = params.get('receipt') ?? '';
  if (path === BANKING_PATH + '/subscriptions') return { view: 'subscriptions' };
  if (path === BANKING_PATH + '/transfer')
    return { view: 'transfer', from: params.get('from') ?? '' };
  if (path === BANKING_PATH + '/search')
    return { view: 'search', filter: parseFilter(params), receipt };
  if (path === BANKING_PATH + '/transaction') {
    const accountKey = params.get('account');
    const transactionId = params.get('id');
    if (accountKey && transactionId)
      return { view: 'transaction', charge: { accountKey, transactionId }, receipt };
  }
  const match = /^\/banking\/account\/([^/]+)$/.exec(path);
  if (match?.[1]) {
    try {
      return { view: 'account', key: decodeURIComponent(match[1]), filter: parseFilter(params) };
    } catch {
      // A malformed bookmark can still return to the list of accounts.
    }
  }
  return { view: 'overview' };
}

function parseFilter(params: URLSearchParams): TransactionFilter {
  const filter: TransactionFilter = { ...NO_FILTER };
  filter.query = params.get('q') ?? '';
  const direction = params.get('dir');
  if (direction === 'in' || direction === 'out') filter.direction = direction satisfies Direction;
  const period = params.get('period');
  if (period && /^(recent|\d{4}|\d{4}-\d{2})$/.test(period)) filter.period = period;
  const category = params.get('cat');
  if (category) filter.category = category as Category;
  return filter;
}

function filterParams(filter: TransactionFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.query !== '') params.set('q', filter.query);
  if (filter.direction !== 'all') params.set('dir', filter.direction);
  if (filter.period !== 'all') params.set('period', filter.period);
  if (filter.category !== null) params.set('cat', filter.category);
  return params;
}

export function accountRoute(key: string, filter: TransactionFilter = NO_FILTER): BankingRoute {
  return bankingRoute('/account/' + encodeURIComponent(key), filterParams(filter));
}

export function searchRoute(filter: TransactionFilter = NO_FILTER, receipt = ''): BankingRoute {
  const params = filterParams(filter);
  if (receipt !== '') params.set('receipt', receipt);
  return bankingRoute('/search', params);
}

export function transferRoute(fromKey = ''): BankingRoute {
  return bankingRoute('/transfer', new URLSearchParams(fromKey === '' ? {} : { from: fromKey }));
}

export function chargeRoute(charge: ChargeKey, receipt = ''): BankingRoute {
  const params = new URLSearchParams({ account: charge.accountKey, id: charge.transactionId });
  if (receipt !== '') params.set('receipt', receipt);
  return bankingRoute('/transaction', params);
}

// The Saldo address redirects to /banking. The browser carries the old hash through the
// redirect, so both bookmarked account links and their filters can be restored here.
export function legacyBankingPath(path: string, hash: string): string | null {
  if (path !== BANKING_PATH || !hash.startsWith('#/')) return null;
  const [oldPath, query] = hash.slice(1).split(/\?(.*)/s, 2);
  if (!oldPath || !/^\/(?:account\/[^/]+|search|transfer|subscriptions)?$/.test(oldPath))
    return null;
  const params = new URLSearchParams(query);
  return (
    BANKING_PATH + (oldPath === '/' ? '' : oldPath) + (params.size ? '?' + params.toString() : '')
  );
}
