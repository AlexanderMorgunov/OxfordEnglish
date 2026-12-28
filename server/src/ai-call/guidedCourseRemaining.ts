import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { GuidedScenario } from './guidedCatalog.js';

const Pattern = z.string().min(1).refine(pattern => {
  try { new RegExp(pattern, 'i'); return true; } catch { return false; }
});
const HintContext = z.object({
  requires: z.array(Pattern).min(1),
  fallback: z.string().min(1).max(320),
}).strict();

const Goal = z.object({
  id: z.string(), title: z.string(), hint: z.string(), example: z.string().min(1).max(320).optional(),
  hintContext: HintContext.optional(),
  criterion: z.string(),
  evidence: z.string().optional(), fallbackEvidence: z.string().optional(),
  after: z.array(z.string()).optional(), dependsOn: z.array(z.string()).optional(),
  reply: z.string(), required: z.array(z.string()).optional(), prompt: z.string(),
}).strict();
const Catalog = z.array(z.object({
  id: z.string(), day: z.string(), peer: z.string(), portrait: z.string(), brief: z.string(), briefEn: z.string(),
  level: z.enum(['A2', 'B1', 'B2', 'C1']).optional(), facts: z.string(), peerFacts: z.string(), outcome: z.string(),
  goals: z.array(Goal).min(1), extras: z.array(Goal),
}).strict());
const file = [new URL('../../third-party/telephoning/catalog.json', import.meta.url), new URL('../third-party/telephoning/catalog.json', import.meta.url)].find(path => existsSync(path));
export const COURSE_SCENARIOS: GuidedScenario[] = file ? Catalog.parse(JSON.parse(readFileSync(file, 'utf8'))) : [];
export function repeatableHint(example: string | undefined): boolean {
  if (!example?.trim() || example.length > 320) return false;
  const incomplete = /[А-Яа-яЁё]|…|\.\.\.|\s\/\s/;
  const instruction = /^(?:Ask|Promise|Agree|Confirm|Say|Tell|Offer|Suggest|Explain|Check|Mention|Respond|State|Give|Use|Repeat)\s+(?:what|whether|who|when|why|how|for|if|the|that|to|on|by|a|an)\b/i;
  return !incomplete.test(example) && !instruction.test(example.trim());
}

export function completePrivateCourseCatalog(scenarios: readonly GuidedScenario[]): boolean {
  return scenarios.length >= 78 && new Set(scenarios.map(item => item.id)).size === scenarios.length &&
    new Set(scenarios.map(item => item.day)).size === scenarios.length &&
    scenarios.every(scenario => [...scenario.goals, ...scenario.extras].every(goal =>
      repeatableHint(goal.example) && (!goal.hintContext || repeatableHint(goal.hintContext.fallback))));
}

export const privateCourseCatalogReady = completePrivateCourseCatalog(COURSE_SCENARIOS);
