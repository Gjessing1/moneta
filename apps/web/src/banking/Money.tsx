import { splitMoney } from './format';

// The one loud element: kroner large, øre small and raised, like a price tag.
export function BigMoney({ amount, label }: { amount: number; label: string }) {
  const { whole, fraction } = splitMoney(amount);
  return (
    <p className="big-money" aria-label={`${label}: ${whole}${fraction} kroner`}>
      <span className="big-money-whole">{whole}</span>
      <span className="big-money-fraction">{fraction}</span>
      <span className="big-money-currency">kr</span>
    </p>
  );
}
