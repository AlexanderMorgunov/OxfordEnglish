import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useUiLang } from '@/features/i18n/uiLang';
import { TermsPage } from './TermsPage';

vi.mock('@/features/account/useBillingCatalog', () => ({
  useBillingCatalog: () => ({
    catalog: { state: 'ready', value: { available: true, plans: [
      { code: 'pro_month', days: 30, title: 'Pro', priceKopecks: 29900 },
      { code: 'pro_quarter', days: 90, title: 'Pro', priceKopecks: 49900 },
      { code: 'pro_year', days: 365, title: 'Pro', priceKopecks: 149900 },
    ] } },
  }),
}));

test('the service terms show current server prices rather than obsolete fixed amounts', () => {
  useUiLang.setState({ lang: 'en' });
  render(<TermsPage />);
  expect(screen.getByText(/299 ₽ for 30 days/)).toBeInTheDocument();
  expect(screen.queryByText(/199 ₽ for 30 days/)).not.toBeInTheDocument();
});
