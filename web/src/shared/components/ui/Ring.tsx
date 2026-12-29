import './Ring.css';

interface Arc {
  readonly tone: 'blue' | 'blue-soft' | 'track';
  readonly value: number;
}

interface Props {
  /** En su orden, desde arriba y como avanza el reloj. */
  readonly arcs: readonly Arc[];
  /** Lo que vale la vuelta completa. */
  readonly total: number;
  readonly size: number;
  readonly thickness: number;
}

/** Lo que separa un arco del siguiente. */
const GAP = 3;

/** Un anillo que se llena o se reparte. Es adorno: lo que dice está escrito al lado. */
export function Ring({ arcs, total, size, thickness }: Props) {
  // Un arco de largo 0 igual se ve: las puntas redondas dibujan un punto.
  const visibleArcs = arcs.filter(({ value }) => value > 0);
  const center = size / 2;
  const radius = (size - thickness) / 2;
  const length = 2 * Math.PI * radius;
  const isDivided = visibleArcs.length > 1;
  const gap = isDivided ? GAP : 0;
  const circle = { cx: center, cy: center, r: radius, strokeWidth: thickness };

  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {!isDivided && <circle {...circle} className="ring__track" />}
      {visibleArcs.map(({ tone, value }, index) => {
        const before = visibleArcs.slice(0, index).reduce((sum, arc) => sum + arc.value, 0);
        return (
          <circle
            {...circle}
            key={tone}
            className={`ring__arc ring__arc--${tone}`}
            strokeDasharray={`${Math.max(0, (length * value) / total - gap)} ${length}`}
            transform={`rotate(${(360 * before) / total - 90} ${center} ${center})`}
          />
        );
      })}
    </svg>
  );
}
