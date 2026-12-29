import './ProgressRing.css';

interface Props {
  /** De 0 a 100. */
  readonly percent: number;
  readonly size: number;
  readonly thickness: number;
}

/** Un anillo que se llena desde arriba. Es adorno: lo que dice está escrito al lado. */
export function ProgressRing({ percent, size, thickness }: Props) {
  const center = size / 2;
  const radius = (size - thickness) / 2;
  const length = 2 * Math.PI * radius;
  const circle = { cx: center, cy: center, r: radius, strokeWidth: thickness };

  return (
    <svg className="progress-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle {...circle} className="progress-ring__track" />
      <circle
        {...circle}
        className="progress-ring__arc"
        strokeDasharray={`${(length * percent) / 100} ${length}`}
        transform={`rotate(-90 ${center} ${center})`}
      />
    </svg>
  );
}
