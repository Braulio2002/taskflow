import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/** La hora, al día cada minuto: es lo que tardan en cambiar los tiempos que se ven. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, MINUTE_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);

  return now;
}
