import type { ReportFailureCode } from '../types/report.ts';

const FAILURES: Readonly<Record<ReportFailureCode, string>> = {
  REPORT_TIMED_OUT: 'El servicio de reportes no respondió a tiempo. Tus tareas no cambiaron.',
  GENERATION_FAILED: 'El servicio de reportes no pudo calcularlo. Tus tareas no cambiaron.',
  COPY_INCOMPLETE: 'El servicio de reportes no recibió todas tus tareas. Tus tareas no cambiaron.',
};

export const reportsTexts = {
  name: 'Reporte',
  loading: 'Cargando tu reporte',
  generating: 'Estamos preparando tu reporte. Tarda unos segundos y puedes seguir con tus tareas.',
  isReady: 'Tu reporte está listo',
  outdated: (changedTasks: number) =>
    changedTasks === 1
      ? 'Cambiaste 1 tarea después de este reporte. Genera otro para incluirla.'
      : `Cambiaste ${changedTasks} tareas después de este reporte. Genera otro para incluirlas.`,
  progress: {
    title: 'Avance',
    total: (total: number) => `de ${total}`,
    ofTheTotal: 'completadas',
    counts: { completed: 'Completadas', inProgress: 'En curso', pending: 'Pendientes' },
    average: 'Tu promedio, desde que creas una tarea hasta que la completas.',
    noAverage: 'Todavía no tienes un promedio. Aparece cuando completas tu primera tarea.',
  },
  slowest: {
    all: 'Cuánto tardó cada una',
    some: (count: number) => `Las ${count} que más tardaron`,
    averageLine: 'Línea: tu promedio',
  },
  steps: {
    label: 'Seguimiento del reporte',
    titles: { ready: 'Cómo se generó', generating: 'Cómo va', failed: 'Qué pasó' },
    marks: { done: 'Hecho', now: 'En curso', failed: 'Falló', next: 'Falta' },
    names: {
      requested: 'Pedido recibido',
      calculating: 'Calculando métricas',
      calculated: 'Métricas calculadas',
      'not-calculated': 'No se calcularon las métricas',
      ready: 'Reporte listo',
      'not-ready': 'Reporte listo',
    },
    reviewedTasks: (count: number) => (count === 1 ? '1 tarea revisada' : `${count} tareas revisadas`),
    unanswered: (seconds: number) => `Sin respuesta en ${seconds} segundos`,
  },
  actions: {
    generateFirst: 'Generar reporte',
    generate: { ready: 'Generar otro', failed: 'Generar otra vez' },
    generating: 'Generando',
    download: 'Descargar CSV',
    downloading: 'Descargando',
  },
  none: {
    title: 'Todavía no tienes un reporte',
    text: 'Resume cuántas tareas completaste y cuánto tardaste en promedio. Puedes descargarlo en CSV.',
  },
  noTasks: {
    title: 'Crea una tarea primero',
    text: 'El reporte resume tus tareas, y todavía no tienes ninguna.',
    goToTasks: 'Ir a mis tareas',
  },
  failed: { title: 'No se pudo generar el reporte', text: FAILURES },
  loadFailed: {
    title: 'No se pudo abrir tu reporte',
    text: 'Revisa tu conexión y vuelve a intentarlo.',
    reload: 'Volver a cargar',
  },
  notices: {
    requesting: 'Pidiendo el reporte',
    requestFailed: 'No se pudo pedir el reporte.',
    tooMany: (minutes: number) => {
      const wait = minutes === 1 ? '1 minuto' : `${minutes} minutos`;
      return `Generaste muchos reportes seguidos. Podrás generar otro en ${wait}.`;
    },
    downloading: 'Descargando el reporte',
    downloadFailed: 'No se pudo descargar el reporte.',
    fileGone: 'El archivo de este reporte ya no está disponible.',
    refreshFailed: 'No se pudo poner al día tu reporte.',
    refreshing: 'Poniendo al día tu reporte',
    retry: 'Reintentar',
  },
} as const;
