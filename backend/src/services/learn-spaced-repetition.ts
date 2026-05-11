/**
 * SM-2 spaced repetition algorithm.
 *
 * Quality is a 0-5 score derived from the user's most recent quiz attempt:
 *   100% → 5  (perfect recall)
 *    90% → 4  (correct with hesitation)
 *    80% → 3  (correct with difficulty)
 *    70% → 2  (incorrect; "easy to recall")
 *    50% → 1  (incorrect; familiar)
 *     0% → 0  (complete blackout)
 *
 * Algorithm reference: P.A. Wozniak, SuperMemo 2 (1987).
 */

export interface SRSState {
  easeFactor: number
  intervalDays: number
  repetitions: number
  nextReviewAt: Date
}

export function scoreToQuality(score: number): number {
  if (score >= 95) return 5
  if (score >= 85) return 4
  if (score >= 75) return 3
  if (score >= 65) return 2
  if (score >= 50) return 1
  return 0
}

export function nextSRSState(
  prev: { easeFactor: number; intervalDays: number; repetitions: number },
  quality: number
): SRSState {
  let { easeFactor, intervalDays, repetitions } = prev
  const q = Math.max(0, Math.min(5, quality))

  if (q < 3) {
    // Failed recall — restart the interval, but keep history of attempts
    repetitions = 0
    intervalDays = 1
  } else {
    repetitions += 1
    if (repetitions === 1) intervalDays = 1
    else if (repetitions === 2) intervalDays = 6
    else intervalDays = Math.round(intervalDays * easeFactor)
  }

  // Update ease factor (clamped at 1.3 minimum to prevent feedback collapse)
  easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))

  const nextReviewAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)
  return { easeFactor, intervalDays, repetitions, nextReviewAt }
}
