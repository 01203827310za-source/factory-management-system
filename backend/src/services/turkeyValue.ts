import prisma from '../lib/prisma';
import { computeTurkeySummary } from './turkey';

// What the live turkeys cost so far — counted as a factory asset, since their money left the factory cash.
export async function turkeyLiveValue(): Promise<{ alive: number; value: number }> {
  const model = (prisma as any).turkeyEntry;
  if (!model?.findMany) return { alive: 0, value: 0 };
  const entries = await model.findMany();
  const s = computeTurkeySummary(entries);
  return { alive: s.alive, value: s.remaining_cost };
}
