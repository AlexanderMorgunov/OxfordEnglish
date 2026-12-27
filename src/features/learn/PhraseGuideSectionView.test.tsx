import 'fake-indexeddb/auto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Day, PhraseGuideSection } from '@/content/schema';
import { db } from '@/db/db';
import { invalidateDataScope } from '@/features/account/dataScope';
import { addPhraseCard } from '@/features/srs/service';
import { dayActivityIds } from '@/features/progress/completion';
import { PhraseGuideSectionView } from './PhraseGuideSectionView';

vi.mock('@/features/analytics/analytics', () => ({ track: vi.fn() }));

const phrase = "We got cut off.";
const id = 'phrase:we got cut off.';
const section = PhraseGuideSection.parse({
  type: 'phrase-guide',
  id: 'test.guide',
  title: { en: 'Useful phrases', ru: 'Полезные фразы' },
  phrases: [{
    phrase, ru: 'Нас разъединили.', usageRu: 'Связь оборвалась.',
    examples: [{ en: 'Sorry, we got cut off.', ru: 'Прости, нас разъединили.' },
      { en: 'We got cut off again.', ru: 'Нас снова разъединили.' }],
    context: 'Hi again. We got cut off.',
    audio: { src: 'media/audio/test.mp3', license: { type: 'original', attribution: 'DayEnglish' } },
  }],
});

beforeEach(async () => {
  invalidateDataScope();
  await db.srsCards.clear();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const telephoningDirectory = 'public/packs/english-for-telephoning/days';
test.skipIf(!existsSync(telephoningDirectory))('every private telephoning lesson has at least four optional phrases immediately after listening', () => {
  const directory = telephoningDirectory;
  for (const file of readdirSync(directory).filter(file => file.endsWith('.json'))) {
    const day = Day.parse(JSON.parse(readFileSync(directory + '/' + file, 'utf8')));
    const index = day.sections.findIndex(section => section.type === 'phrase-guide');
    expect(index).toBeGreaterThan(0);
    expect(day.sections[index - 1]?.type).toBe('listening');
    const guide = PhraseGuideSection.parse(day.sections[index]);
    expect(guide.phrases.length, day.id).toBeGreaterThanOrEqual(4);
    if (day.level === 'C1') expect(guide.phrases, day.id).toHaveLength(5);
    expect(day.sections.filter(section => section.type === 'phrase-guide')).toHaveLength(1);
    expect(dayActivityIds(day)).toEqual(dayActivityIds({
      ...day, sections: day.sections.filter(section => section.type !== 'phrase-guide'),
    }));
  }
});

test('saves a real phrase with its own translation and preserves an existing card across visits', async () => {
  const first = render(<PhraseGuideSectionView section={section} dayId="test.d01" />);
  fireEvent.click(await screen.findByRole('button', { name: '+ review ' + phrase }));
  expect(await screen.findByRole('button', { name: '✓ in review ' + phrase })).toHaveAttribute('aria-disabled', 'true');
  const saved = await db.srsCards.get(id);
  expect(saved).toMatchObject({ front: phrase, back: 'Нас разъединили.', kind: 'phrase', sourceDayId: 'test.d01', contextSentence: 'Hi again. We got cut off.' });
  expect(saved?.contextGloss).toBeUndefined();
  first.unmount();
  render(<PhraseGuideSectionView section={section} dayId="test.d02" />);
  fireEvent.click(await screen.findByRole('button', { name: '✓ in review ' + phrase }));
  expect(await db.srsCards.toArray()).toEqual([saved]);
});

test('reflects deletion and explicitly restores the card without restarting its schedule', async () => {
  await addPhraseCard(phrase, 'Нас разъединили.');
  const original = await db.srsCards.get(id);
  render(<PhraseGuideSectionView section={section} dayId="test.d01" />);
  await screen.findByRole('button', { name: '✓ in review ' + phrase });
  await act(async () => { await db.srsCards.update(id, { deletedAt: Date.now() }); });
  fireEvent.click(await screen.findByRole('button', { name: 'Restore to review ' + phrase }));
  await screen.findByRole('button', { name: '✓ in review ' + phrase });
  const restored = await db.srsCards.get(id);
  expect(restored?.deletedAt).toBeUndefined();
  expect(restored?.card).toEqual(original?.card);
  expect(restored?.creationId).toBe(original?.creationId);
});

test('reloads review status for a different data scope', async () => {
  await addPhraseCard(phrase, 'Нас разъединили.');
  render(<PhraseGuideSectionView section={section} dayId="test.d01" />);
  await screen.findByRole('button', { name: '✓ in review ' + phrase });
  await act(async () => { invalidateDataScope(); await db.srsCards.clear(); });
  await screen.findByRole('button', { name: '+ review ' + phrase });
});

test('offers a retry after an audio error and reveals additional examples', async () => {
  const { container } = render(<PhraseGuideSectionView section={section} dayId="test.d01" />);
  const audio = container.querySelector('audio')!;
  fireEvent.click(screen.getByRole('button', { name: 'Listen ' + phrase }));
  expect(audio.play).toHaveBeenCalled();
  fireEvent.error(audio);
  expect(screen.getByText('Could not play the phrase. Try again.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry audio ' + phrase }));
  expect(audio.load).toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByText('Could not play the phrase. Try again.')).toBeNull());
  fireEvent.click(screen.getByText('More examples and situations'));
  expect(container.querySelector('details')).toHaveAttribute('open');
});
