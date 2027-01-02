import { writeUpdateIndex } from './course-update-index.ts';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CourseIndex, Day, PackManifest } from '../src/content/schema';
import { privateCourseCatalogReady } from '../server/src/ai-call/guidedCourseRemaining';
import { GUIDED_SCENARIOS } from '../server/src/ai-call/guidedCatalog';
import { SCENARIO } from '../server/src/ai-call/scenario';

if (!privateCourseCatalogReady) throw new Error('Private Telephoning catalog is missing complete repeatable hints. Use the current release catalog.');

const source = resolve('public/packs/english-for-telephoning');
const output = resolve('.planning/private-release/english-for-telephoning');
const read = (path: string): unknown => JSON.parse(readFileSync(join(source, path), 'utf8'));
const manifest = PackManifest.parse(read('manifest.json'));
const course = CourseIndex.parse(read('course.json'));
const days = course.units.flatMap(unit => unit.dayIds.map(id => Day.parse(read(`days/${id}.json`))));
const scenariosByDay = new Map(GUIDED_SCENARIOS.map(scenario => [scenario.day, scenario]));
if (scenariosByDay.size + 1 !== days.length) throw new Error('Private scenario catalog and pack disagree');
for (const day of days) {
  const roleCalls = day.sections.filter(section => section.type === 'reading' && section.roleCall?.required);
  const freeCalls = day.sections.flatMap(section => section.type === 'reading' && section.adaptiveCall ? [section.adaptiveCall] : []);
  const guideIndex = day.sections.findIndex(section => section.type === 'phrase-guide');
  if (roleCalls.length !== 1 || freeCalls.length !== 1 || guideIndex < 1 || day.sections[guideIndex - 1]?.type !== 'listening') throw new Error(`Incomplete course day: ${day.id}`);
  const call = freeCalls[0];
  if (!call) throw new Error(`Free call missing: ${day.id}`);
  if (typeof call === 'string') {
    if (day.id !== 'tel-02.d01' || call !== 'ben-interview') throw new Error(`Unexpected legacy free call: ${day.id}`);
    continue;
  }
  const scenario = scenariosByDay.get(day.id);
  const isBen = day.id === 'tel-02.d01';
  const expectedId = scenario?.id ?? (isBen ? 'ben-interview' : undefined);
  const expectedPeer = scenario?.peer ?? (isBen ? SCENARIO.peer : undefined);
  const expectedGoals = scenario?.goals.map(goal => goal.title) ?? (isBen ? SCENARIO.goals : []);
  const extras = scenario?.extras ?? (isBen ? SCENARIO.extraGoals : []);
  if (call.id !== expectedId || call.peer !== expectedPeer ||
      (scenario && call.portrait.src !== scenario.portrait) ||
      JSON.stringify(call.goals) !== JSON.stringify(expectedGoals) ||
      JSON.stringify(call.extraGoals.map(goal => [goal.id, goal.title])) !== JSON.stringify(extras.map(goal => [goal.id, goal.title]))) {
    throw new Error(`Private scenario metadata disagrees with pack: ${day.id}`);
  }
}
const paths = new Set<string>();
function collect(value: unknown) {
  if (!value || typeof value !== 'object') return;
  if ('src' in value && typeof value.src === 'string' && value.src.startsWith('media/')) paths.add(value.src);
  Object.values(value).forEach(collect);
}
days.forEach(collect);
for (const path of paths) {
  if (!/^media\/(?:audio\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:mp3|wav)|images\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:png|jpg|svg))$/.test(path)) throw new Error(`Invalid course media path: ${path}`);
  mkdirSync(dirname(join(output, path)), { recursive: true });
  copyFileSync(join(source, path), join(output, path));
}
mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'bundle.json'), JSON.stringify({ manifest, course, days }));
writeUpdateIndex(output, ['bundle.json', ...paths], manifest);
console.log(`Private Telephoning release: ${days.length} days, ${paths.size} media files, ${output}`);
