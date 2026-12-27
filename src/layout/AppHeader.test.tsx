import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { AppHeader } from './AppHeader';
import { useGameAvailability } from '@/features/games/availability';

afterEach(() => {
  cleanup();
  useGameAvailability.setState({ access: 'loading', epoch: 0 });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--app-nav-top');
  document.documentElement.style.removeProperty('--app-nav-bottom');
});
function geometry(initialWidth: number, utilityWidth = 180) {
  let width = initialWidth,
    bottomRequired = 350;
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', 900);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
    function (this: HTMLElement) {
      return this.classList.contains('app-container')
        ? Math.min(1160, width)
        : 0;
    }
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      const w = this.classList.contains('app-brand')
        ? 200
        : this.classList.contains('app-nav-primary')
          ? this.children.length * 100
          : this.classList.contains('app-nav-utilities')
            ? utilityWidth
            : this.classList.contains('app-nav-label-probe')
              ? bottomRequired
              : 44;
      return new DOMRect(
        0,
        0,
        w,
        this.classList.contains('app-nav-bottom') ? 74 : 86
      );
    }
  );
  return async (next: number, large = false) => {
    await act(async () => {
      width = next;
      bottomRequired = large ? 420 : 350;
      vi.stubGlobal('innerWidth', width);
      fireEvent.resize(window);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
  };
}
const renderHeader = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppHeader />
    </MemoryRouter>
  );

test('wide navigation shows Games when allowed and keeps Progress, Pro and DEV kit in More', async () => {
  geometry(1440);
  renderHeader('/grammar/present-simple');
  const primary = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(within(primary).getAllByRole('link')).toHaveLength(6);
  expect(within(primary).getByRole('link', { name: 'Courses' })).toHaveAttribute('href', '/courses');
  expect(screen.getByRole('link', { name: 'Grammar' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Games' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.queryByRole('link', { name: 'Games' })).not.toBeInTheDocument();
  act(() => useGameAvailability.setState({ access: 'allowed' }));
  const games = within(primary).getByRole('link', { name: 'Games' });
  expect(games).toHaveAttribute('href', '/games');
  expect(within(primary).getAllByRole('link')).toHaveLength(7);
  const secondary = within(
    screen.getByRole('navigation', { name: 'Additional sections' })
  );
  expect(secondary.getByRole('link', { name: 'Progress' })).toHaveAttribute(
    'href',
    '/progress'
  );
  expect(
    secondary.queryByRole('link', { name: 'Games' })
  ).not.toBeInTheDocument();
  expect(
    within(primary).queryByRole('link', { name: 'Progress' })
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'DayEnglish Pro' })
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'UI kit' })).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Grammar' })).toHaveLength(1);
  act(() => games.focus());
  act(() => useGameAvailability.setState({ access: 'denied' }));
  expect(screen.queryByRole('link', { name: 'Games' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
});

test('mobile keeps Courses among five destinations and allowed Games, Grammar and Progress in More', async () => {
  geometry(360);
  useGameAvailability.setState({ access: 'allowed' });
  renderHeader('/progress');
  const primary = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(primary).toHaveClass('app-nav-bottom');
  expect(within(primary).getAllByRole('link')).toHaveLength(5);
  expect(within(primary).getByRole('link', { name: 'Courses' })).toHaveAttribute(
    'href',
    '/courses'
  );
  expect(within(primary).queryByRole('link', { name: 'Games' })).not.toBeInTheDocument();
  const more = screen.getByRole('button', { name: 'More · Progress' });
  await userEvent.click(more);
  const additional = within(
    screen.getByRole('navigation', { name: 'Additional sections' })
  );
  expect(additional.getByRole('link', { name: 'Grammar' })).toHaveAttribute(
    'href',
    '/grammar'
  );
  expect(additional.getByRole('link', { name: 'Games' })).toHaveAttribute('href', '/games');
  expect(screen.getByRole('link', { name: 'Progress' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await userEvent.keyboard('{Escape}');
  expect(more).toHaveFocus();
  expect(more).toHaveTextContent('Progress');
});

test('wider help utilities switch to the bottom bar when the full desktop navigation does not fit', () => {
  geometry(1440, 330);
  useGameAvailability.setState({ access: 'allowed' });
  renderHeader();
  const primary = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(primary).toHaveClass('app-nav-bottom');
  expect(within(primary).getByRole('link', { name: 'Games' })).toBeVisible();
  expect(within(primary).getByRole('link', { name: 'Grammar' })).toBeVisible();
});

test('large labels use a complete Sections disclosure instead of clipping the bottom bar', async () => {
  const resize = geometry(390);
  useGameAvailability.setState({ access: 'allowed' });
  renderHeader('/library/catalog/alice');
  await resize(390, true);
  expect(
    screen.queryByRole('navigation', { name: 'Main navigation' })
  ).not.toBeInTheDocument();
  const sections = screen.getByRole('button', { name: 'Sections · Library' });
  expect(sections).toHaveAttribute('data-tour', 'nav-sections');
  await userEvent.click(sections);
  expect(
    within(
      screen.getByRole('navigation', { name: 'Main navigation' })
    ).getAllByRole('link')
  ).toHaveLength(5);
  expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

test('resize transfers focused primary and secondary destinations without leaving focus in a removed element', async () => {
  const resize = geometry(1440);
  renderHeader();
  act(() => screen.getByRole('link', { name: 'Settings' }).focus());
  await resize(390);
  const more = screen.getByRole('button', { name: 'More' });
  expect(more).toHaveFocus();
  await userEvent.click(more);
  act(() => screen.getByRole('link', { name: 'Settings' }).focus());
  await resize(1440);
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveFocus();
  act(() => screen.getByRole('link', { name: 'Library' }).focus());
  await resize(390, true);
  expect(screen.getByRole('button', { name: /^Sections/ })).toHaveFocus();
  await resize(1440);
  expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
});

test('resizing across the mobile breakpoint moves a focused Grammar link between the bottom bar and More', async () => {
  const resize = geometry(800);
  renderHeader('/grammar/present-simple');
  act(() => screen.getByRole('link', { name: 'Grammar' }).focus());
  await resize(767);
  const more = screen.getByRole('button', { name: 'More · Grammar' });
  expect(more).toHaveFocus();
  await userEvent.click(more);
  const grammar = screen.getByRole('link', { name: 'Grammar' });
  expect(grammar).toHaveAttribute('aria-current', 'page');
  act(() => grammar.focus());
  await resize(768);
  expect(screen.getByRole('link', { name: 'Grammar' })).toHaveFocus();
  expect(screen.getAllByRole('link', { name: 'Grammar' })).toHaveLength(1);
});

test('Tab reaches the social links and exits without a focus trap or trigger refocus', async () => {
  geometry(1440);
  render(
    <MemoryRouter>
      <AppHeader />
      <button>After header</button>
    </MemoryRouter>
  );
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  act(() => screen.getByRole('link', { name: 'UI kit' }).focus());
  await userEvent.tab();
  expect(screen.getByRole('link', { name: 'Android app' })).toHaveFocus();
  await userEvent.tab();
  expect(screen.getByRole('link', { name: /^Telegram / })).toHaveFocus();
  await userEvent.tab();
  expect(screen.getByRole('link', { name: /^VK / })).toHaveFocus();
  await userEvent.tab();
  expect(screen.getByRole('link', { name: 'What we share' })).toHaveFocus();
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'After header' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'More' })).toHaveAttribute(
    'aria-expanded',
    'false'
  );
});

function Back() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)}>History back</button>;
}
test('browser history and query-only navigation close an open disclosure', async () => {
  geometry(390);
  render(
    <MemoryRouter
      initialEntries={['/grammar', '/settings/interface']}
      initialIndex={1}
    >
      <AppHeader />
      <Back />
    </MemoryRouter>
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'More · Settings' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'History back' }));
  const more = screen.getByRole('button', { name: 'More · Grammar' });
  await waitFor(() =>
    expect(more).toHaveAttribute('aria-expanded', 'false')
  );
  await userEvent.click(more);
  expect(screen.getByRole('link', { name: 'Grammar' })).toHaveAttribute(
    'aria-current',
    'page'
  );
});
