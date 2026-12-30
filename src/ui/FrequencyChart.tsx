import { BALANCE } from '../shared/constants.ts';
import type { GlobalStats } from '../shared/types.ts';
import { useI18n } from './i18n.tsx';

const W = 1000;
const H = 120;
const TOP = 50.2;
const BOTTOM = 47;

/** The last trip's frequency curve, drawn in the EnergyGraph style. */
export function FrequencyChart({ frequency }: { frequency: GlobalStats['frequency'] }) {
  const { t } = useI18n();
  const trace = frequency.lastTrace;
  const last = frequency.log.at(-1);
  if (!last || trace.length === 0) return null;
  const y = (hz: number) => ((TOP - Math.min(TOP, Math.max(BOTTOM, hz))) / (TOP - BOTTOM)) * H;
  const x = (i: number) => (i / Math.max(1, trace.length - 1)) * W;
  const f = BALANCE.frequency;
  return (
    <div className="hud-row-graph frequency-chart" data-testid="frequency-chart">
      <div className="energy-graph-legend">
        {t('frequency.chart.title', { district: last.island, nadir: last.nadir.toFixed(1) })}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t('frequency.chart.aria')}
      >
        {[f.baseHz, f.sheddingThresholdHz, f.blackoutThresholdHz].map((hz) => (
          <line
            key={hz}
            x1={0}
            x2={W}
            y1={y(hz)}
            y2={y(hz)}
            style={{ stroke: 'var(--hud-track)' }}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polyline
          points={trace.map((hz, i) => `${x(i)},${y(hz)}`).join(' ')}
          fill="none"
          style={{
            stroke:
              last.consequence === 'held'
                ? 'var(--hud-positive-strong)'
                : 'var(--hud-negative-strong)',
          }}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
