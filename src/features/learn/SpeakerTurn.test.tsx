import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Speaker } from '@/content/schema';
import { SpeakerTurn } from './SpeakerTurn';

afterEach(cleanup);

test.each(['div', 'span'] as const)('keeps the dialogue in its own column after a portrait fails (%s)', as => {
  const speaker: Speaker = {
    name: 'Nina',
    portrait: { src: 'media/images/nina.png', license: { type: 'original', attribution: 'Test' } },
  };
  const { container } = render(<SpeakerTurn speaker={speaker} as={as}><span>Hi, Max.</span></SpeakerTurn>);
  const grid = container.firstElementChild!;
  const portraitColumn = grid.firstElementChild!;
  const textColumn = grid.lastElementChild!;
  fireEvent.error(portraitColumn.querySelector('img')!);
  expect(grid.children).toHaveLength(2);
  expect(portraitColumn).toHaveTextContent('N');
  expect(portraitColumn.querySelector('img')).toBeNull();
  expect(textColumn).toContainElement(screen.getByText('Hi, Max.'));
});
