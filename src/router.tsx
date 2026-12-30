import { lazyPage } from '@/shared/lib/lazy-page';
import { createBrowserRouter, redirect, type RouteObject } from 'react-router-dom';

import { AppLayout } from '@/layout/AppLayout';
import { DashboardPage } from '@/pages/DashboardPage';
import { legacyTelephoningPath, TELEPHONING_PROGRAM_PATH } from '@/features/course/links';

// Everything past the dashboard is lazy so the first paint doesn't parse the reader, grammar,
// settings, vocabulary, etc. Named exports are mapped to the default a lazy chunk expects.
const PlacementPage = lazyPage(() => import('@/pages/PlacementPage').then((m) => ({ default: m.PlacementPage })));
const CourseOverviewPage = lazyPage(() => import('@/pages/CourseOverviewPage').then((m) => ({ default: m.CourseOverviewPage })));
const CoursesPage = lazyPage(() => import('@/pages/CoursesPage').then((m) => ({ default: m.CoursesPage })));
const DayPage = lazyPage(() => import('@/pages/DayPage').then((m) => ({ default: m.DayPage })));
const GrammarIndexPage = lazyPage(() => import('@/pages/GrammarReferencePage').then((m) => ({ default: m.GrammarIndexPage })));
const GrammarArticlePage = lazyPage(() => import('@/pages/GrammarReferencePage').then((m) => ({ default: m.GrammarArticlePage })));
const ReviewPage = lazyPage(() => import('@/pages/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const CheckpointPage = lazyPage(() => import('@/pages/CheckpointPage').then((m) => ({ default: m.CheckpointPage })));
const ProgressPage = lazyPage(() => import('@/pages/ProgressPage').then((m) => ({ default: m.ProgressPage })));
const VocabularyPage = lazyPage(() => import('@/pages/VocabularyPage').then((m) => ({ default: m.VocabularyPage })));
const CapturePage = lazyPage(() => import('@/pages/CapturePage').then(m => ({ default: m.CapturePage })));
const TextWorkbenchPage = lazyPage(() => import('@/pages/TextWorkbenchPage').then((m) => ({ default: m.TextWorkbenchPage })));
const SettingsPage = lazyPage(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AccountAccessPage = lazyPage(() => import('@/pages/AccountAccessPage').then((m) => ({ default: m.AccountAccessPage })));
const SupportPage = lazyPage(() => import('@/pages/SupportPage').then((m) => ({ default: m.SupportPage })));
const CreditsPage = lazyPage(() => import('@/pages/CreditsPage').then((m) => ({ default: m.CreditsPage })));
const FeedbackPage = lazyPage(() => import('@/pages/FeedbackPage').then((m) => ({ default: m.FeedbackPage })));
const PrivacyPage = lazyPage(() => import('@/pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const LibraryPage = lazyPage(() => import('@/pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const BookReaderPage = lazyPage(() => import('@/pages/BookReaderPage').then((m) => ({ default: m.BookReaderPage })));
const CatalogReaderPage = lazyPage(() => import('@/pages/CatalogReaderPage').then((m) => ({ default: m.CatalogReaderPage })));
const AboutPage = lazyPage(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const AndroidAppPage = lazyPage(() => import('@/pages/AndroidAppPage').then((m) => ({ default: m.AndroidAppPage })));
const TermsPage = lazyPage(() => import('@/pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const ProPage = lazyPage(() => import('@/pages/ProPage').then((m) => ({ default: m.ProPage })));
const BillingSuccessPage = lazyPage(() => import('@/pages/BillingReturnPage').then((m) => ({ default: m.BillingSuccessPage })));
const BillingFailPage = lazyPage(() => import('@/pages/BillingReturnPage').then((m) => ({ default: m.BillingFailPage })));
const NotFoundPage = lazyPage(() => import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const KitchenSinkPage = lazyPage(() => import('@/pages/KitchenSinkPage').then((m) => ({ default: m.KitchenSinkPage })));
const GamesPage = lazyPage(() => import('@/pages/GamesPage').then(m => ({ default: m.GamesPage })));
const AnnouncementsPage = lazyPage(() => import('@/pages/AnnouncementsPage').then((m) => ({ default: m.AnnouncementsPage })));

const routes: RouteObject[] = [
  { path: '/', element: <DashboardPage /> },
  { path: '/courses', element: <CoursesPage /> },
  { path: '/syllabus', element: <CourseOverviewPage />, loader: ({ request }) => {
    const target = legacyTelephoningPath(new URL(request.url));
    return target ? redirect(target) : null;
  } },
  { path: TELEPHONING_PROGRAM_PATH, element: <CourseOverviewPage /> },
  { path: '/about', element: <AboutPage /> },
  { path: '/android', element: <AndroidAppPage /> },
  { path: '/placement', element: <PlacementPage /> },
  { path: '/course/:unitId/day/:dayId', element: <DayPage /> },
  { path: '/grammar', element: <GrammarIndexPage /> },
  { path: '/grammar/:articleId', element: <GrammarArticlePage /> },
  { path: '/review', element: <ReviewPage /> },
  { path: '/review/session', element: <ReviewPage /> },
  { path: '/review/summary', element: <ReviewPage /> },
  { path: '/checkpoint/:unitId', element: <CheckpointPage /> },
  { path: '/progress', element: <ProgressPage /> },
  { path: '/games', element: <GamesPage /> },
  { path: '/updates', element: <AnnouncementsPage /> },
  { path: '/games/:gameId', element: <GamesPage /> },
  { path: '/games/:gameId/about', element: <GamesPage /> },
  { path: '/games/submit', element: <GamesPage /> },
  { path: '/vocabulary', element: <VocabularyPage /> },
  { path: '/capture', element: <CapturePage /> },
  { path: '/capture-web', element: <CapturePage /> },
  { path: '/vocabulary/entry/:entryId', element: <VocabularyPage /> },
  { path: '/vocabulary/text', element: <TextWorkbenchPage /> },
  { path: '/account/:mode?', element: <AccountAccessPage /> },
  { path: '/library', element: <LibraryPage /> },
  { path: '/library/catalog', element: <LibraryPage /> },
  { path: '/library/catalog/:catalogId', element: <CatalogReaderPage /> },
  { path: '/library/:bookId', element: <BookReaderPage /> },
  { path: '/settings/:section?', element: <SettingsPage /> },
  { path: '/support', element: <SupportPage /> },
  { path: '/credits', element: <CreditsPage /> },
  { path: '/feedback', element: <FeedbackPage /> },
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/terms', element: <TermsPage /> },
  { path: '/pro', element: <ProPage /> },
  // Where the acquirer returns the payer. Configured in the Robokassa merchant panel as SuccessURL /
  // FailURL — changing these paths means changing them there too.
  { path: '/billing/success', element: <BillingSuccessPage /> },
  { path: '/billing/fail', element: <BillingFailPage /> },
  // Dev-only playground — never routed in a production build.
  ...(import.meta.env.DEV ? [{ path: '/kitchen-sink', element: <KitchenSinkPage /> }] : []),
  { path: '*', element: <NotFoundPage /> },
];

export const router = createBrowserRouter([{ element: <AppLayout />, children: routes }]);
