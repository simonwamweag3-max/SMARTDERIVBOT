export type StrategyName = "normal" | "reverse" | "over_under";
export type StrategySignal = { strategy: StrategyName; contract: "DIGITEVEN" | "DIGITODD" | "DIGITOVER" | "DIGITUNDER"; barrier?: number; reason: string; digit: number };
export type StrategyConfig = { enabled: StrategyName[]; minGapPct: number };
export type StrategyState = { lowRun: number; lastSignalAt: number; lastWindowKey: string };

export function createStrategyState(): StrategyState {
  return { lowRun: 0, lastSignalAt: -1, lastWindowKey: "" };
}

export function rankDigits(frequencies: readonly number[]): number[] {
  return frequencies.map((_, digit) => digit).sort((a, b) => frequencies[b] - frequencies[a] || a - b);
}

/** Evaluate one newly arrived tick against the preceding rolling sample. */
export function evaluateStrategies(
  history: readonly number[],
  digit: number,
  config: StrategyConfig,
  state: Record<StrategyName, StrategyState>,
): StrategySignal[] {
  if (history.length < 1000 || !Number.isInteger(digit) || digit < 0 || digit > 9) return [];
  const counts = Array<number>(10).fill(0);
  for (const d of history) if (d >= 0 && d <= 9) counts[d]++;
  const total = history.length || 1;
  const pct = counts.map(n => n / total * 100);
  const even = pct[0] + pct[2] + pct[4] + pct[6] + pct[8];
  const odd = 100 - even;
  const dominantEven = even >= odd;
  const dominantDigits = dominantEven ? [0,2,4,6,8] : [1,3,5,7,9];
  const lowDigits = dominantEven ? [1,3,5,7,9] : [0,2,4,6,8];
  const top = rankDigits(pct);
  const dominantLeadersConfirmed = dominantDigits.includes(top[0]) && dominantDigits.includes(top[1]);
  const signals: StrategySignal[] = [];

  for (const name of ["normal", "reverse"] as const) {
    const s = state[name];
    const active = config.enabled.includes(name);
    if (!active || !dominantLeadersConfirmed) { s.lowRun = 0; continue; }
    const lowSide = name === "normal" ? lowDigits : dominantDigits;
    const highSide = name === "normal" ? dominantDigits : lowDigits;
    if (lowSide.includes(digit)) {
      s.lowRun++;
      continue;
    }
    if (s.lowRun >= 3 && highSide.includes(digit) && s.lastSignalAt !== history.length) {
      const targetEven = name === "normal" ? dominantEven : !dominantEven;
      signals.push({
        strategy: name,
        contract: targetEven ? "DIGITEVEN" : "DIGITODD",
        reason: name === "normal"
          ? "Three consecutive low-frequency-side digits followed by the dominant side."
          : "Three consecutive dominant-side digits followed by the opposite side.",
        digit,
      });
      s.lastSignalAt = history.length;
    }
    s.lowRun = 0;
  }

  if (config.enabled.includes("over_under")) {
    const s = state.over_under;
    const most = top[0], second = top[1], third = top[2];
    const gap = pct[most] - pct[second];
    const over = second >= 5;
    if (gap >= config.minGapPct && digit === third && s.lastSignalAt !== history.length) {
      signals.push({
        strategy: "over_under",
        contract: over ? "DIGITOVER" : "DIGITUNDER",
        barrier: over ? 4 : 5,
        reason: `Top-frequency gap ${gap.toFixed(2)}%; third-ranked digit ${third} appeared; second-ranked digit ${second} selects ${over ? "Over 4" : "Under 5"}.`,
        digit,
      });
      s.lastSignalAt = history.length;
    }
  }
  return signals;
}
