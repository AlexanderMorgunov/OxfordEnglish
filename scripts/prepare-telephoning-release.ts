import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CourseIndex, Day, PackManifest } from '../src/content/schema';

const source = resolve('public/packs/english-for-telephoning');
const output = resolve('.planning/private-release/english-for-telephoning');
const read = (path: string): unknown => JSON.parse(readFileSync(join(source, path), 'utf8'));
const manifest = PackManifest.parse(read('manifest.json'));
const course = CourseIndex.parse(read('course.json'));
const days = course.units.flatMap(unit => unit.dayIds.map(id => Day.parse(read(`days/${id}.json`))));
const scenarios = JSON.parse(readFileSync('server/third-party/telephoning/catalog.json', 'utf8')) as { id: string; day: string }[];
const scenarioDays = new Set(scenarios.map(scenario => scenario.day));
for (const day of days) {
  const roleCalls = day.sections.filter(section => section.type === 'reading' && section.roleCall?.required);
  const freeCalls = day.sections.filter(section => section.type === 'reading' && section.adaptiveCall);
  const guideIndex = day.sections.findIndex(section => section.type === 'phrase-guide');
  if (roleCalls.length !== 1 || freeCalls.length !== 1 || guideIndex < 1 || day.sections[guideIndex - 1]?.type !== 'listening') throw new Error(`Incomplete course day: ${day.id}`);
  if (day.id !== 'tel-02.d01' && !scenarioDays.has(day.id) && !/^tel-0[1-4]\.d0[1-3]$/.test(day.id)) throw new Error(`Private scenario missing: ${day.id}`);
}
if (scenarios.length + 12 !== days.length) throw new Error('Private scenario catalog and pack disagree');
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
console.log(`Private Telephoning release: ${days.length} days, ${paths.size} media files, ${output}`);
