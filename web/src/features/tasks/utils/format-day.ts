const format = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });

/** El día como título: «Lunes 28 de diciembre», según la hora del equipo de la persona. */
export function formatDay(date: Date): string {
  const day = format.format(date).replace(',', '');
  return day.charAt(0).toUpperCase() + day.slice(1);
}
