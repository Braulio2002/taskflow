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
            <span className="bone bone--heading" />
          </div>
          {widths.map((width) => (
            <div key={width} className="list-skeleton__row">
              <span className="bone bone--check" />
              <span className="bone" style={{ width: `${width}%` }} />
              <span className="bone bone--time" />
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
      <span className="bone bone--title" />
      <span className="bone bone--title bone--title-end" />
      <span className="bone" />
      <span className="bone bone--second" />
      <span className="bone bone--third" />
      <span className="bone bone--button" />
    </div>
  );
}
