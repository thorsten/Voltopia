import { useEffect, useRef, useState } from 'react';
import type { GlobalStats } from '../shared/types.ts';
import { eventMessageVars, newConsequenceEvents, pickToastEvent } from './frequencyFormat.ts';
import { useI18n, type TranslationKey } from './i18n.tsx';

const TOAST_MS = 5000;

/** Toast when a trip sheds load or blacks out a district (no dismiss, like disasters). */
export function FrequencyBanner({
  frequency,
  onBlackout,
}: {
  frequency: GlobalStats['frequency'];
  onBlackout?: () => void;
}) {
  const { t } = useI18n();
  const seenTick = useRef(Number.POSITIVE_INFINITY);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const log = frequency.log;
    // First stats after load: everything already logged counts as seen.
    if (seenTick.current === Number.POSITIVE_INFINITY) {
      seenTick.current = log.at(-1)?.tick ?? -1;
      return;
    }
    const fresh = newConsequenceEvents(log, seenTick.current);
    if (fresh.length === 0) return;
    const event = pickToastEvent(fresh);
    seenTick.current = fresh[fresh.length - 1].tick;
    const vars = eventMessageVars(event);
    const kind = event.consequence === 'blackout' ? 'blackout' : 'shedding';
    setToast(
      t(`frequency.toast.${kind}` as TranslationKey, {
        ...vars,
        source: t(`frequency.source.${event.source}` as TranslationKey),
      }),
    );
    if (fresh.some((e) => e.consequence === 'blackout')) onBlackout?.();
  }, [frequency.log, t, onBlackout]);

  // Separate effect so a new stats object does not restart the 5 s timer.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <div className="disaster-toast" data-testid="frequency-toast" role="status">
      {toast}
    </div>
  );
}
