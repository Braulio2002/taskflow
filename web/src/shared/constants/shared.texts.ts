/** Los textos que usa más de una feature. */
export const sharedTexts = {
  brand: 'TaskFlow',
  showPassword: 'Mostrar la contraseña',
  hidePassword: 'Ocultar la contraseña',
  errorCode: (code: string) => `Código del error: ${code}`,
  failures: {
    noConnection: 'No hay conexión con TaskFlow. Revisa tu internet y vuelve a intentarlo.',
    timeout: 'TaskFlow tardó demasiado en responder. Vuelve a intentarlo.',
    tooManyRequests: 'Hiciste muchas solicitudes seguidas. Espera un momento y vuelve a intentarlo.',
    unexpected: 'Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos.',
  },
} as const;
