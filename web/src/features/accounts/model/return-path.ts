export const HOME_PATH = '/';

const OWN_ORIGIN = 'https://taskflow.invalid';

/**
 * A dónde volver después de ingresar. El valor viene en la dirección y cualquiera puede armar ese enlace,
 * así que solo se acepta una ruta de TaskFlow. Se compara lo que entiende el navegador y no el texto:
 * «/\t/otro.com» y «/.//otro.com» parecen internas y no lo son.
 */
export function toInternalPath(value: string | null): string {
  if (value === null || !URL.canParse(value, OWN_ORIGIN)) return HOME_PATH;
  const { origin, pathname, search, hash } = new URL(value, OWN_ORIGIN);
  const isInternal = origin === OWN_ORIGIN && !pathname.startsWith('//');
  return isInternal ? pathname + search + hash : HOME_PATH;
}
