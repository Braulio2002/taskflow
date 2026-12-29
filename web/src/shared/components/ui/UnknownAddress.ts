import { createContext } from 'react';

/** Le dice a la ventana que la dirección no lleva a nada, para que el menú no marque ninguna sección. */
export const unknownAddress = createContext<(isUnknown: boolean) => void>(() => undefined);
