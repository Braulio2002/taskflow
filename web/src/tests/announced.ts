import { screen } from '@testing-library/react';

/** Lo que el lector de pantalla dice por su cuenta, esté en la región que esté. Con `alert`, interrumpe para decirlo. */
export function announced(role: 'status' | 'alert'): string {
  return screen
    .queryAllByRole(role)
    .map((region) => region.textContent)
    .join('');
}
