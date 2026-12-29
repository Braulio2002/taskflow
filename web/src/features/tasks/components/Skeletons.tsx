import { Bone } from '../../../shared/components/ui/index.ts';
import './Skeletons.css';

/** Cuánto ocupa el título de cada fila, en porcentaje. */
const ROW_WIDTHS = [
  [62, 54, 47, 40],
  [70, 52, 64, 58, 44, 66],
];

/** La silueta de la lista mientras llega. */
export function ListSkeleton() {
  return (
    <div aria-hidden="true">
      {ROW_WIDTHS.map((widths) => (
        <div key={widths.length} className="list-skeleton">
          <div className="list-skeleton__header">
            <Bone shape="bone--heading" />
          </div>
          {widths.map((width) => (
            <div key={width} className="list-skeleton__row">
              <Bone shape="bone--check" />
              <Bone width={`${width}%`} />
              <Bone shape="bone--time" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** La silueta de una tarea mientras llega. */
export function DetailSkeleton() {
  return (
    <div className="detail-skeleton" aria-hidden="true">
      <Bone shape="bone--title" />
      <Bone shape="bone--title bone--title-end" />
      <Bone />
      <Bone shape="bone--second" />
      <Bone shape="bone--third" />
      <Bone shape="bone--button" />
    </div>
  );
}
