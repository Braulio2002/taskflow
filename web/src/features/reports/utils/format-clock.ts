const format = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** «16:42:07», según la hora del equipo de la persona. */
export function formatClock(date: Date): string {
  return format.format(date);
}
