'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isNative } from '@/hooks/native';
import { clearLastGameId, useLastGameId } from '@/hooks/lastGame';
import { shouldResumeLastTable } from './game-over';

/**
 * Web: a button so you can go back without creating a new table.
 * Native: the Capacitor WebView always boots at `/`, so we send you
 * straight to the last table — that's the force-quit cookie proof.
 * `startFresh` (from `/?fresh=1`) skips resume so game-over can open
 * the create flow instead of bouncing back to an ended table.
 */
export function ResumeTable({ startFresh = false }: { startFresh?: boolean }) {
  const gameId = useLastGameId();
  const router = useRouter();
  const resume = shouldResumeLastTable(gameId, startFresh);

  useEffect(() => {
    if (startFresh) clearLastGameId();
  }, [startFresh]);

  useEffect(() => {
    if (resume && gameId && isNative()) router.replace(`/game/${gameId}`);
  }, [gameId, resume, router]);

  if (!resume) return null;

  if (isNative()) {
    return (
      <p className="text-center text-sm opacity-70" aria-live="polite">
        Returning to your table…
      </p>
    );
  }

  return (
    <Link
      href={`/game/${gameId}`}
      className="block rounded-lg border border-emerald-600 bg-emerald-600/10 px-4 py-3 text-center font-semibold text-emerald-800 dark:text-emerald-200"
    >
      Return to table
    </Link>
  );
}
