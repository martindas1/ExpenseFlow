import * as React from 'react';
import {
  CategoryScale, Chart as ChartJS, Filler, Legend, LineElement, LinearScale, PointElement, Tooltip
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { ISlice, IMonthlySeries } from '../../utils/finance';
import styles from './finance.module.scss';

/** Distinct hues; the legend always carries label + value, so colour is never the only cue. */
const PALETTE = ['#6246ea', '#1f6fd1', '#c2306b', '#b45309', '#0f766e', '#7c5cd6', '#5b6b84'];
export const colourFor = (i: number): string => PALETTE[i % PALETTE.length];

const percent = (value: number, total: number): string => (total > 0 ? Math.round((value / total) * 100) + '%' : '0%');

/* ------------------------------------------------------------------ donut (SVG) */
export const DonutChart: React.FC<{ label: string; slices: ReadonlyArray<ISlice>; money: (n: number) => string }> = ({ label, slices, money }) => {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const r = 56; const c = 2 * Math.PI * r;
  let offset = 0;
  const summary = label + ': ' + slices.map((s) => s.label + ' ' + money(s.value) + ' (' + percent(s.value, total) + ')').join(', ');
  return (
    <div className={styles.donutWrap}>
      <svg className={styles.donut} viewBox="0 0 160 160" role="img" aria-label={summary}>
        <g transform="rotate(-90 80 80)">
          <circle cx="80" cy="80" r={r} fill="none" stroke="#e4def9" strokeWidth="22" />
          {total > 0 && slices.map((s, i) => {
            const len = (s.value / total) * c;
            const el = <circle key={s.label} cx="80" cy="80" r={r} fill="none" stroke={colourFor(i)} strokeWidth="22" strokeDasharray={len + ' ' + (c - len)} strokeDashoffset={-offset} />;
            offset += len;
            return el;
          })}
        </g>
        <text x="80" y="85" textAnchor="middle" className={styles.donutTotal}>{money(total)}</text>
      </svg>
      <ul className={styles.legend} aria-label={label + ' breakdown'}>
        {slices.map((s, i) => (
          <li key={s.label} className={styles.legendItem}>
            <span className={styles.swatch} style={{ background: colourFor(i) }} aria-hidden="true" />
            <span className={styles.legendLabel} title={s.label}>{s.label}</span>
            <span className={styles.legendValue}>{money(s.value)} ({percent(s.value, total)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/* ------------------------------------------------------------------ horizontal bars (SVG) */
export const BarList: React.FC<{ label: string; slices: ReadonlyArray<ISlice>; money: (n: number) => string }> = ({ label, slices, money }) => {
  const max = slices.reduce((m, s) => Math.max(m, s.value), 0);
  return (
    <ul className={styles.bars} aria-label={label}>
      {slices.map((s) => (
        <li key={s.label}>
          <div className={styles.barHead}><span>{s.label}</span><span className={styles.barValue}>{money(s.value)}</span></div>
          <svg className={styles.barSvg} viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect x="0" y="0" width="100" height="10" rx="2" fill="#e4def9" />
            <rect x="0" y="0" width={max > 0 ? Math.max(1, (s.value / max) * 100) : 0} height="10" rx="2" fill="#6246ea" />
          </svg>
        </li>
      ))}
    </ul>
  );
};

/* ------------------------------------------------------------------ sparkline (SVG) */
export const Sparkline: React.FC<{ label: string; values: ReadonlyArray<number>; caption: string }> = ({ label, values, caption }) => {
  const max = values.reduce((m, v) => Math.max(m, v), 0);
  const n = values.length;
  const pts = values.map((v, i) => (n > 1 ? (i / (n - 1)) * 96 + 2 : 50) + ',' + (max > 0 ? 28 - (v / max) * 24 : 28)).join(' ');
  const lastX = n > 1 ? 98 : 50;
  const lastY = max > 0 && n > 0 ? 28 - (values[n - 1] / max) * 24 : 28;
  return (
    <div>
      <svg className={styles.spark} viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={label + ': ' + values.join(', ')}>
        <polyline points={pts} fill="none" stroke="#6246ea" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <circle cx={lastX} cy={lastY} r="2" fill="#6246ea" />
      </svg>
      <div className={styles.sparkCaption}>{caption}</div>
    </div>
  );
};

/* ------------------------------------------------------------------ line chart (chart.js) */
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

export const MonthlyLineChart: React.FC<{ series: IMonthlySeries; money: (n: number) => string }> = ({ series, money }) => {
  const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const summary = 'Monthly submitted and reimbursed totals: ' + series.labels.map((l, i) => l + ' submitted ' + money(series.submitted[i]) + ', reimbursed ' + money(series.reimbursed[i])).join('; ');
  const data = {
    labels: series.labels,
    datasets: [
      { label: 'Submitted', data: series.submitted, borderColor: '#6246ea', backgroundColor: '#6246ea', pointStyle: 'circle', pointRadius: 4, tension: 0.25 },
      { label: 'Reimbursed', data: series.reimbursed, borderColor: '#c2306b', backgroundColor: '#c2306b', borderDash: [6, 4], pointStyle: 'triangle', pointRadius: 5, tension: 0.25 }
    ]
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: reduceMotion ? (false as const) : undefined,
    plugins: {
      legend: { position: 'bottom' as const, labels: { usePointStyle: true } },
      tooltip: { callbacks: { label: (ctx: { dataset: { label?: string }; parsed: { y: number | null } }): string => (ctx.dataset.label || '') + ': ' + money(ctx.parsed.y || 0) } }
    },
    scales: { y: { beginAtZero: true, ticks: { callback: (v: string | number): string => money(Number(v)) } } }
  };
  return (
    <>
      <div className={styles.chartBox} role="img" aria-label={summary}>
        <Line data={data} options={options} />
      </div>
      <details className={styles.tableToggle}>
        <summary>View as table</summary>
        <table className={styles.dataTable}>
          <caption className={styles.muted}>Monthly totals</caption>
          <thead><tr><th scope="col">Month</th><th scope="col">Submitted</th><th scope="col">Reimbursed</th></tr></thead>
          <tbody>{series.labels.map((l, i) => <tr key={l}><th scope="row">{l}</th><td>{money(series.submitted[i])}</td><td>{money(series.reimbursed[i])}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
};
