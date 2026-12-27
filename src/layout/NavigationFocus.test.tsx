import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NavigationFocus } from './NavigationFocus';
import { NAVIGATION_INSETS_EVENT } from '@/shared/lib/navigation-insets';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 60, 44, 44)
  );
  document.documentElement.style.setProperty('--reader-header-height', '118px');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--reader-header-height');
  document.documentElement.style.removeProperty('--app-nav-top');
});

test.each(['rd-reader-header', 'rdc-dock'])(
  'restoring focus inside %s keeps the reading position',
  (className) => {
    render(
      <>
        <NavigationFocus />
        <main className="app-main">
          <div className="rd-book-view">
            <div className={className}>
              <button>Help</button>
            </div>
          </div>
        </main>
      </>
    );
    act(() => {
      screen.getByRole('button').focus({ preventScroll: true });
      vi.advanceTimersByTime(32);
    });
    expect(window.scrollBy).not.toHaveBeenCalled();
  }
);

test('content focus covered by the reader header is still revealed', () => {
  render(
    <>
      <NavigationFocus />
      <main className="app-main">
        <div className="rd-book-view">
          <button>Word</button>
        </div>
      </main>
    </>
  );
  act(() => {
    screen.getByRole('button').focus();
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).toHaveBeenCalledWith({
    top: -70,
    behavior: 'instant',
  });
});

function mobileViewport(height: number) {
  const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  return viewport;
}

test('browser toolbar resizing after scrolling away from a focused link preserves the scroll', () => {
  const viewport = mobileViewport(740);
  const bounds = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
  bounds.mockReturnValue(new DOMRect(10, 107, 100, 44));
  render(<><NavigationFocus /><main className="app-main"><a href="/">Today</a></main></>);
  act(() => {
    screen.getByRole('link').focus({ preventScroll: true });
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).not.toHaveBeenCalled();

  bounds.mockReturnValue(new DOMRect(10, -1393, 100, 44));
  act(() => {
    viewport.height = 800;
    viewport.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(32);
    document.documentElement.style.setProperty('--app-nav-top', '74px');
    window.dispatchEvent(new Event(NAVIGATION_INSETS_EVENT));
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).not.toHaveBeenCalled();
});

test('a keyboard shrinking the viewport reveals a newly obscured focused input', () => {
  const viewport = mobileViewport(740);
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue(new DOMRect(10, 580, 200, 44));
  render(<><NavigationFocus /><main className="app-main"><input aria-label="Answer" /></main></>);
  act(() => {
    screen.getByRole('textbox').focus();
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).not.toHaveBeenCalled();
  act(() => {
    viewport.height = 500;
    viewport.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).toHaveBeenCalledWith({ top: 136, behavior: 'instant' });
});

test('scrolling away before a queued focus frame does not restore the old position', () => {
  const viewport = mobileViewport(740);
  const bounds = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
  vi.stubGlobal('scrollY', 0);
  bounds.mockReturnValue(new DOMRect(10, 107, 100, 44));
  render(<><NavigationFocus /><main className="app-main"><a href="/">Today</a></main></>);
  act(() => {
    screen.getByRole('link').focus({ preventScroll: true });
    vi.stubGlobal('scrollY', 1500);
    bounds.mockReturnValue(new DOMRect(10, -1393, 100, 44));
    viewport.height = 800;
    viewport.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).not.toHaveBeenCalled();
});

test('a larger navigation inset reveals an element newly covered by the header', () => {
  mobileViewport(740);
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue(new DOMRect(10, 60, 100, 44));
  render(<><NavigationFocus /><main className="app-main"><button>Answer</button></main></>);
  act(() => {
    screen.getByRole('button').focus();
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).not.toHaveBeenCalled();
  act(() => {
    document.documentElement.style.setProperty('--app-nav-top', '74px');
    window.dispatchEvent(new Event(NAVIGATION_INSETS_EVENT));
    vi.advanceTimersByTime(32);
  });
  expect(window.scrollBy).toHaveBeenCalledWith({ top: -26, behavior: 'instant' });
});
