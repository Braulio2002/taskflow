/** Con qué nombre se guarda cada respuesta. Al cambiar de persona se borra todo, en `AppLayout.tsx`. */
export const reportKeys = {
  latest: ['reports', 'latest'],
  /** Lo que se está pidiendo. */
  request: ['reports', 'request'],
  download: ['reports', 'download'],
} as const;
