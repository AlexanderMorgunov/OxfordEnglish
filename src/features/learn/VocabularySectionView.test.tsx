import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { db } from '@/db/db';
import { addWordCard } from '@/features/srs/service';
import { VocabularySectionView } from './VocabularySectionView';

vi.mock('@/features/analytics/analytics', () => ({ track: vi.fn() }));

afterEach(async () => {
  cleanup();
  await db.srsCards.clear();
});

test('reflects existing and subsequently saved review cards without clicking the lesson button', async () => {
  await addWordCard('name', 'имя');
  render(<VocabularySectionView section={{
    id: 'words', type: 'vocabulary', title: { en: 'Words', ru: 'Слова' },
    words: [{ word: 'Name', ru: 'имя' }, { word: 'age', ru: 'возраст' }],
  }} />);
  expect((await screen.findByRole('button', { name: /in review/i })).hasAttribute('disabled')).toBe(true);
  await act(async () => { await addWordCard('age', 'возраст'); });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /in review/i })).toHaveLength(2));
});
