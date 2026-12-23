import { useEffect, useRef } from 'react';
import type { BalancePoint } from '@moneta/banking/snapshots';
import { formatHistoryDate, formatMoney } from './format';

const DAY_MS = 86_400_000;
const INSET = 5;
const DOT_RADIUS = 2.5;

function draw(canvas: HTMLCanvasElement, days: BalancePoint[], min: number, max: number) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const first = Date.parse(days[0]?.date ?? '');
  const last = Date.parse(days.at(-1)?.date ?? '');
  if (!ctx || width <= INSET * 2 || height <= INSET * 2 || !(last > first)) {
    return;
  }
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const styles = getComputedStyle(canvas);
  const range = max - min;
  const plotHeight = height - INSET * 2;
  const guides = range === 0 ? [height / 2] : [INSET, height / 2, height - INSET];
  ctx.beginPath();
  ctx.strokeStyle = styles.getPropertyValue('--share').trim();
  for (const y of guides) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  const points = days.map(function position(point) {
    const time = Date.parse(point.date);
    const x = INSET + ((time - first) / (last - first)) * (width - INSET * 2);
    const y = range === 0 ? height / 2 : INSET + ((max - point.balance) / range) * plotHeight;
    return { time, x, y };
  });

  const accent = styles.getPropertyValue('--accent').trim();
  ctx.beginPath();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  let previousTime: number | undefined;
  for (const { time, x, y } of points) {
    // A break means Moneta has no observation for the intervening day.
    if (previousTime !== undefined && time - previousTime === DAY_MS) {
      ctx.lineTo(x, y);
    } else {
      ctx.moveTo(x, y);
    }
    previousTime = time;
  }
  ctx.stroke();

  ctx.beginPath();
  ctx.fillStyle = accent;
  for (const { x, y } of points) {
    ctx.moveTo(x + DOT_RADIUS, y);
    ctx.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
  }
  ctx.fill();
}

export function HistoryPlot({ days, currency }: { days: BalancePoint[]; currency: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  let min = Infinity;
  let max = -Infinity;
  for (const { balance } of days) {
    min = Math.min(min, balance);
    max = Math.max(max, balance);
  }
  const balances = min === max ? [min] : [max, (min + max) / 2, min];
  const first = days[0];
  const last = days.at(-1);

  useEffect(
    function observePlot() {
      const plot = canvas.current;
      if (!plot) {
        return;
      }
      const redraw = () => draw(plot, days, min, max);
      const resize = new ResizeObserver(redraw);
      resize.observe(plot);
      const scheme = window.matchMedia('(prefers-color-scheme: dark)');
      scheme.addEventListener('change', redraw);
      return () => {
        resize.disconnect();
        scheme.removeEventListener('change', redraw);
      };
    },
    [days, min, max],
  );

  if (!first || !last) {
    return null;
  }
  const firstDate = formatHistoryDate(first.date);
  const lastDate = formatHistoryDate(last.date);

  return (
    <>
      <figure
        className="history-plot"
        aria-label={`Balance history in ${currency}, ${firstDate} to ${lastDate}`}
      >
        <div className="history-scale" aria-hidden="true">
          {balances.map(function label(balance) {
            return <span key={balance}>{formatMoney(balance)}</span>;
          })}
        </div>
        <canvas ref={canvas} aria-hidden="true" />
        <figcaption className="history-dates" aria-hidden="true">
          <span>{firstDate}</span>
          <span>{lastDate}</span>
        </figcaption>
      </figure>
      <details className="history-values">
        <summary>Daily balances</summary>
        <div className="history-table" role="region" aria-label="Saved daily balances" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Balance ({currency})</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map(function day(point) {
                return (
                  <tr key={point.date}>
                    <th scope="row">{formatHistoryDate(point.date)}</th>
                    <td className="amount">{formatMoney(point.balance)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
