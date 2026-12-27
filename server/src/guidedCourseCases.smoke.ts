import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
const file = new URL('../../.planning/private-release/guided-cases.json', import.meta.url);
const Cases = z.record(z.string(), z.array(z.object({ id: z.string(), text: z.string() })));
export const COURSE_CASES = existsSync(file) ? Cases.parse(JSON.parse(readFileSync(file, 'utf8'))) : {};
