import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useAccount } from '@/features/account/store';
import { useEntitlement } from '@/features/account/entitlement';
import type { Entitlement } from '@/features/account/contract';
import { useUiLang } from '@/features/i18n/uiLang';
import { AdaptiveCall } from './AdaptiveCall';

const mock = vi.hoisted(() => ({ pilot: false, start: vi.fn(), end: vi.fn() }));
vi.mock('./api', () => ({ adaptiveCallsEnabled: true, get localCallPilot() { return mock.pilot; },
  calls: { start: mock.start, end: mock.end }, callAudioUrl: (url: string) => url, CallError: Error }));
const free: Entitlement = { plan: 'free', active: false, ai: { used: 0, limit: 0 } };
const paid: Entitlement = { plan: 'pro', active: true, paidUntil: Date.now() + 86_400_000, ai: { used: 0, limit: 100 } };
const originalLoad = useEntitlement.getState().load;
const open = () => render(<MemoryRouter><AdaptiveCall /></MemoryRouter>);
const callButton = () => screen.getByRole('button', { name: 'Позвонить Бену' });
const offer = () => screen.queryByRole('link', { name: 'Выбрать период Pro' });

beforeEach(() => {
  mock.pilot = false;
  mock.start.mockReset();
  useUiLang.setState({ lang: 'ru' });
  useAccount.setState({ status: 'anonymous', accountId: null });
  useEntitlement.setState({ entitlement: null, loading: false, load: originalLoad });
});
afterEach(() => {
  cleanup();
  useUiLang.setState({ lang: 'en' });
  useEntitlement.setState({ load: originalLoad });
});

test('a guest sees the real purchase link and cannot start or select extras', async () => {
  open();
  expect(callButton()).toBeDisabled();
  expect(offer()).toHaveAttribute('href', '/pro#pro-purchase');
  expect(screen.getAllByRole('checkbox').every(input => input.matches(':disabled'))).toBe(true);
  await userEvent.click(callButton());
  expect(mock.start).not.toHaveBeenCalled();
});

test('free and expired plans show the offer, trial and Pro unlock without an account remount', () => {
  useAccount.setState({ status: 'authenticated', accountId: 'call-test' });
  useEntitlement.setState({ entitlement: free });
  open();
  expect(offer()).toBeVisible();
  act(() => useEntitlement.setState({ entitlement: { ...paid, paidUntil: Date.now() - 1 } }));
  expect(callButton()).toBeDisabled();
  expect(offer()).toBeVisible();
  act(() => useEntitlement.setState({ entitlement: { ...paid, plan: 'trial', paidUntil: undefined, trialEndsAt: Date.now() + 60_000 } }));
  expect(callButton()).toBeEnabled();
  expect(offer()).toBeNull();
  act(() => useEntitlement.setState({ entitlement: paid }));
  expect(callButton()).toBeEnabled();
  expect(offer()).toBeNull();
  expect(screen.getAllByRole('checkbox').every(input => !input.matches(':disabled'))).toBe(true);
});

test('unknown access and low/spent quota have appropriate next actions rather than a purchase offer', async () => {
  const load = vi.fn().mockResolvedValue(null);
  useAccount.setState({ status: 'authenticated', accountId: 'call-test' });
  useEntitlement.setState({ load });
  open();
  expect(callButton()).toBeDisabled();
  expect(offer()).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Проверить подписку' }));
  expect(load).toHaveBeenCalledOnce();
  act(() => useEntitlement.setState({ entitlement: { ...paid, ai: { used: 95, limit: 100 } } }));
  expect(callButton()).toBeDisabled();
  expect(screen.getByText(/нужно 6 AI-запросов. Осталось 5/)).toBeVisible();
  expect(offer()).toBeNull();
  act(() => useEntitlement.setState({ entitlement: { ...paid, ai: { used: 100, limit: 100 } } }));
  expect(screen.getByText('Лимит AI на этот период исчерпан')).toBeVisible();
  expect(offer()).toBeNull();
  act(() => useEntitlement.setState({ entitlement: { ...paid, ai: { used: 94, limit: 100 } } }));
  expect(callButton()).toBeEnabled();
});

test('local pilot remains available to an anonymous tester', () => {
  mock.pilot = true;
  open();
  expect(callButton()).toBeEnabled();
  expect(offer()).toBeNull();
});
