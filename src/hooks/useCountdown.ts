import { useEffect, useState } from 'react';

// Backend waits 55s before timing out (5s buffer under SDK's 60s limit).
export const PERMISSION_TIMEOUT_SECONDS = 55;

/** Hook: countdown seconds remaining from createdAt. Returns 0 when expired. */
export function useCountdown(createdAt: string | undefined): number {
  const [remaining, setRemaining] = useState(() => {
    if (!createdAt) return PERMISSION_TIMEOUT_SECONDS;
    const elapsed = (Date.now() - new Date(createdAt).getTime()) / 1000;
    return Math.max(0, Math.ceil(PERMISSION_TIMEOUT_SECONDS - elapsed));
  });

  useEffect(() => {
    if (!createdAt) return;

    const tick = () => {
      const elapsed = (Date.now() - new Date(createdAt).getTime()) / 1000;
      setRemaining(Math.max(0, Math.ceil(PERMISSION_TIMEOUT_SECONDS - elapsed)));
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [createdAt]);

  return remaining;
}
