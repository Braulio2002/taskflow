const time = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const weekday = new Intl.DateTimeFormat('es-PE', { weekday: 'short' });
const month = new Intl.DateTimeFormat('es-PE', { month: 'short' });

/** Sin el punto ni la mayúscula que trae la abreviatura cuando va suelta: aquí va dentro de una frase. */
const abbreviate = (format: Intl.DateTimeFormat, date: Date): string =>
  format.format(date).replace('.', '').toLowerCase();

function describeDay(date: Date, now: Date): string {
  const isThisYear = date.getFullYear() === now.getFullYear();
  const isThisMonth = isThisYear && date.getMonth() === now.getMonth();
  if (isThisMonth && date.getDate() === now.getDate()) return 'hoy';
  if (isThisMonth) return `${abbreviate(weekday, date)} ${date.getDate()}`;
  const day = `${date.getDate()} ${abbreviate(month, date)}`;
  return isThisYear ? day : `${day} ${date.getFullYear()}`;
}

/** «hoy, 09:00» o «jue 24, 10:02». De otro mes, «24 nov, 10:02»: solo con el día no se sabría de cuándo es. */
export function formatMoment(date: Date, now: Date): string {
  return `${describeDay(date, now)}, ${time.format(date)}`;
}
