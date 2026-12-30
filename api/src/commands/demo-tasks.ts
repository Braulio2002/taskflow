/** Las 24 tareas del diseño (design/screens/js/datos.js), con sus fechas tal como se ven allí. */

/** El «ahora» del diseño, en la hora de Perú. Cada fecha se guarda a la misma distancia del momento de ejecutar. */
export const DESIGN_NOW = '2026-12-28T16:42';
export const DESIGN_OFFSET = '-05:00';

/** Título, cuándo se creó y, si corresponde, cuándo se empezó y cuándo se completó. */
export type DemoTask = readonly [title: string, created: string, started?: string, completed?: string];

export const DEMO_TASKS: readonly DemoTask[] = [
  ['Corregir el redondeo del IGV en las boletas', '2026-12-28T09:15', '2026-12-28T10:05'],
  ['Renovar el certificado TLS de producción', '2026-12-24T12:30', '2026-12-28T11:20'],
  ['Preparar la demo para el cliente', '2026-12-24T10:02', '2026-12-28T09:00'],
  ['Migrar los archivos adjuntos a S3', '2026-12-23T17:40', '2026-12-24T09:10'],
  ['Revisar el contrato del proveedor de correo', '2026-12-18T16:15'],
  ['Pedir acceso al ambiente de pruebas', '2026-12-21T11:10'],
  ['Ordenar las carpetas de contratos', '2026-12-22T17:50'],
  ['Medir cuánto demora la búsqueda de clientes', '2026-12-23T09:30'],
  ['Actualizar la guía de instalación', '2026-12-23T15:25'],
  ['Quitar los permisos de administrador que ya no se usan', '2026-12-24T09:48'],
  ['Probar la restauración de la copia de seguridad', '2026-12-24T16:31'],
  ['Responder las observaciones del área contable', '2026-12-28T10:05'],
  ['Definir cuánto tiempo se guardan los registros de auditoría', '2026-12-28T11:20'],
  ['Avisar cuando falla una factura', '2026-12-24T08:40', '2026-12-24T09:00', '2026-12-28T10:20'],
  ['Agregar un límite de intentos al inicio de sesión', '2026-12-23T11:50', '2026-12-23T14:10', '2026-12-24T15:50'],
  ['Reducir el peso de las imágenes', '2026-12-23T10:30', '2026-12-23T11:00', '2026-12-24T12:10'],
  ['Validar el RUC al registrar clientes', '2026-12-22T09:00', '2026-12-22T09:30', '2026-12-24T11:45'],
  ['Exportar las ventas a Excel', '2026-12-21T16:05', '2026-12-22T09:00', '2026-12-23T17:30'],
  ['Cambiar el logo de los comprobantes', '2026-12-22T14:10', '2026-12-22T14:15', '2026-12-22T17:30'],
  ['Separar los permisos de caja y almacén', '2026-12-18T08:50', '2026-12-18T10:00', '2026-12-22T12:30'],
  ['Cerrar los puertos que no se usan', '2026-12-21T15:20', '2026-12-21T16:00', '2026-12-22T10:40'],
  ['Traducir los correos de bienvenida', '2026-12-21T10:15', '2026-12-21T10:20', '2026-12-21T13:00'],
  ['Corregir el orden de los pagos', '2026-12-17T09:20', '2026-12-17T11:00', '2026-12-18T17:05'],
  ['Crear el índice de búsqueda de clientes', '2026-12-17T11:40', '2026-12-17T12:00', '2026-12-17T18:10'],
];

export const DEMO_DESCRIPTIONS: Readonly<Record<string, string>> = {
  'Preparar la demo para el cliente':
    'Armar el ambiente con datos de prueba, repasar el recorrido completo y dejar listo un respaldo en video.',
  'Responder las observaciones del área contable':
    'Son tres notas sobre las boletas con descuento. Contestar cada una con su ejemplo.',
};
