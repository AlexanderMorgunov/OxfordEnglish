import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { AccountSection } from './AccountSection';
import { ApiFailure } from './api';
import { accessCapabilities } from './access-api';
import { useAccount } from './store';
import { useEntitlement } from './entitlement';

vi.mock('./config', () => ({ accountsEnabled: () => true, API_BASE: 'https://api.test' }));
vi.mock('./access-api', () => ({ accessCapabilities: vi.fn() }));
vi.mock('./AccessFlow', () => ({ AccessFlow: () => null }));
vi.mock('./PlanSection', () => ({ PlanSection: () => <span>Plan ready</span> }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('recovers account and plan after a premature online event without a manual retry', async () => {
  vi.useFakeTimers();
  useAccount.setState({ status: 'authenticated', listDevices: vi.fn().mockResolvedValue([]) });
  const load = vi.spyOn(useEntitlement.getState(), 'load').mockResolvedValue(null);
  vi.mocked(accessCapabilities)
    .mockRejectedValueOnce(new ApiFailure('network', 0))
    .mockRejectedValueOnce(new ApiFailure('network', 0))
    .mockResolvedValue({ enabled: true, passwordMin: 15, passwordMax: 128 });
  await act(async () => { render(<MemoryRouter><AccountSection /></MemoryRouter>); });
  expect(screen.getByText('Retry')).toBeTruthy();
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(load).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(screen.getByText('Plan ready')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
  expect(accessCapabilities).toHaveBeenCalledTimes(3);
});
