import { useCallback, useEffect, useState } from 'react';

const TICK_MS = 1000;

/** Cuenta hacia atrás guiándose por el reloj: en una pestaña escondida el navegador se salta avisos. */
export function useCountdown() {
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(0);
  const secondsLeft = Math.max(0, Math.ceil((endsAt - now) / TICK_MS));
  const isRunning = secondsLeft > 0;

  useEffect(() => {
    if (!isRunning) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [isRunning]);

  const start = useCallback((seconds: number) => {
    const startedAt = Date.now();
    setNow(startedAt);
    setEndsAt(startedAt + seconds * TICK_MS);
  }, []);

  const stop = useCallback(() => {
    setEndsAt(0);
  }, []);

  return { secondsLeft, start, stop };
}
