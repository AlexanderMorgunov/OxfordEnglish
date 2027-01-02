import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function writeUpdateIndex(root: string, paths: string[], manifest: { id: string; version: string }) {
  const files = paths.sort().map(path => {
    const data = readFileSync(join(root, path));
    return { path: path === 'bundle.json' ? 'bundle' : path, bytes: data.length,
      hash: createHash('sha256').update(data).digest('hex') };
  });
  const notes = { ru: process.env.COURSE_NOTES_RU, en: process.env.COURSE_NOTES_EN };
  const revision = Number(process.env.COURSE_RELEASE_REVISION ?? Date.now());
  if (!Number.isSafeInteger(revision) || revision <= 0) throw new Error('Invalid course revision');
  if (Object.values(notes).some(note => note && note.length > 800)) throw new Error('Course notes too long');
  const index = { format: 1, revision, id: manifest.id, version: manifest.version, notes, files };
  writeFileSync(join(root, 'updates.json'), JSON.stringify(index));
}

if (process.argv[2] === '--general') {
  const root = 'dist/packs/dev-english-a2';
  const paths = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name !== 'updates.json')
    .map(entry => join(entry.parentPath, entry.name).replaceAll('\\', '/').slice(root.length + 1));
  writeUpdateIndex(root, paths, JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')));
}
