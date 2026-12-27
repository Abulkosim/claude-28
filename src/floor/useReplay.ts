import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Shift } from "./shift";

/** Move `ms` of busy time forward from t, jumping over stretches when nobody walks. */
export function advance(shift: Shift, t: number, ms: number): number {
  let at = t + ms;
  for (const [from, to] of shift.idle) {
    if (to <= t) continue;
    if (from >= at) break;
    at += to - Math.max(from, t);
  }
  return Math.min(at, shift.span[1]);
}

/** Replay clock. At rate 1 the busy part of the shift plays in `seconds`. */
export function useReplay(shift: Shift | undefined, opts: { seconds?: number; autoplay?: boolean } = {}) {
  const { seconds = 20, autoplay = false } = opts;
  const [time, setTime] = useState(shift?.span[1] ?? 0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const now = useRef(time);
  const auto = useRef(autoplay);
  auto.current = autoplay;

  const seek = useCallback(
    (t: number) => {
      if (!shift) return;
      now.current = Math.min(Math.max(t, shift.span[0]), shift.span[1]);
      setTime(now.current);
    },
    [shift],
  );

  useLayoutEffect(() => {
    if (!shift) return setPlaying(false);
    const start = auto.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    seek(shift.span[start ? 0 : 1]);
    setPlaying(start);
  }, [shift, seek]);

  const speed = useMemo(() => {
    if (!shift) return 0;
    const rest = shift.idle.reduce((n, [a, b]) => n + b - a, 0);
    return (shift.span[1] - shift.span[0] - rest) / (seconds * 1000);
  }, [shift, seconds]);

  useEffect(() => {
    if (!playing || !shift) return;
    let frame = 0;
    let last = performance.now();
    const step = (t: number) => {
      // A tab that was in the background picks up where it left off.
      const dt = Math.min(100, Math.max(0, t - last));
      last = t;
      seek(advance(shift, now.current, dt * speed * rate));
      if (now.current >= shift.span[1]) setPlaying(false);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, shift, speed, rate, seek]);

  const play = useCallback(() => {
    if (!shift) return;
    if (now.current >= shift.span[1]) seek(shift.span[0]);
    setPlaying(true);
  }, [shift, seek]);
  const pause = useCallback(() => setPlaying(false), []);
  const toggle = useCallback(() => (playing ? pause() : play()), [playing, pause, play]);

  return { time, playing, rate, play, pause, toggle, seek, setRate };
}
