import type { ApiFile } from '../../../shared/services/http-client.ts';

/** Safari lee el archivo después del clic: si su dirección se borra al instante, no guarda nada. */
const RELEASE_MS = 60_000;

/** Guarda en el equipo de la persona un archivo que ya llegó. */
export function saveFile({ name, content }: ApiFile): void {
  const address = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(address);
  }, RELEASE_MS);
}
