import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { GuidedScenario } from './guidedCatalog.js';

const Goal = z.object({
  id: z.string(), title: z.string(), hint: z.string(), criterion: z.string(),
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
export const privateCourseCatalogReady = COURSE_SCENARIOS.length >= 78 && new Set(COURSE_SCENARIOS.map(item => item.id)).size === COURSE_SCENARIOS.length;
