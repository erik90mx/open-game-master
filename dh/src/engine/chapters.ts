import type { Campaign } from '../shared/types.ts';

/** El capítulo que estaba en curso en esa fecha; sin fecha útil, el actual. */
export function chapterForDate(campaign: Campaign, at: string | undefined): number {
  const closed = [...(campaign.chapters ?? [])].sort((a, b) => a.number - b.number);
  const stamp = Date.parse(at ?? '');
  if (Number.isFinite(stamp)) {
    for (const chapter of closed) {
      const closedAt = Date.parse(chapter.closedAt);
      if (Number.isFinite(closedAt) && stamp <= closedAt) return chapter.number;
    }
  }
  return campaign.chapter?.number ?? ((closed.at(-1)?.number ?? 0) + 1);
}
