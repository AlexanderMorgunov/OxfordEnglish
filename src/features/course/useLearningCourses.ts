import { useCourseFiles } from '@/content/course-files';
import { useEffect, useMemo, useState } from 'react';
import { useContentStore, useTelephoningStore } from '@/content/store';
import type { LoadedPack } from '@/content/loader';
import { useLearner } from '@/features/learner/store';
import { useUiLang } from '@/features/i18n/uiLang';
import { usesCourseDownloads, useTelephoningAllowed, useTelephoningAvailability } from '@/features/games/availability';
import telephoningArt from '@/assets/courses/telephoning.png';
import publicCatalog from '@/seo/public-catalog.json';
import { TELEPHONING_PROGRAM_PATH } from './links';
import { courseModel } from './model';
import type { CourseModel } from './model';
import { useCourseNavigation } from './navigation';
import { useCourseProgress } from './useCourseProgress';

export const MAIN_PACK_ID = 'dev-english-a2';
export const TELEPHONING_PACK_ID = 'english-for-telephoning';

type CourseDefinition = {
  title: string;
  level: string;
  topics: number;
  days: number;
  artwork: string;
  description: { ru: string; en: string };
  program: string;
  specialist: boolean;
};
const GENERAL: CourseDefinition = {
  title: 'General English', level: 'A1–B2', topics: 36, days: 213,
  artwork: '/assets/pixel/sections/grammar.png',
  description: {
    ru: 'Общий английский для общения, чтения, аудирования и грамотной речи. От первых фраз до самостоятельного общения.',
    en: 'General English for communication, reading, listening and accurate speech, from your first phrases to independent conversation.',
  },
  program: '/syllabus', specialist: false,
};
const TELEPHONING: CourseDefinition = {
  title: publicCatalog.telephoning.title, level: publicCatalog.telephoning.level,
  topics: publicCatalog.telephoning.topics, days: publicCatalog.telephoning.days,
  artwork: telephoningArt, description: publicCatalog.telephoning.description,
  program: TELEPHONING_PROGRAM_PATH, specialist: true,
};
export type LearningCourse = CourseDefinition & {
  id: string;
  pack: LoadedPack | null;
  model: CourseModel | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  load: () => Promise<void>;
};

function courseInfo(
  definition: CourseDefinition,
  id: string,
  pack: LoadedPack | null,
  model: CourseModel | null,
  status: LearningCourse['status'],
  load: LearningCourse['load'],
): LearningCourse {
  return { ...definition, id, pack, model, status, load, topics: pack?.units.length ?? definition.topics, days: model?.total ?? definition.days };
}

export function telephoningCourseInfo(pack: LoadedPack | null, model: CourseModel | null, status: LearningCourse['status'], load: LearningCourse['load']) {
  return courseInfo(TELEPHONING, TELEPHONING_PACK_ID, pack, model, status, load);
}

export function useLearningCourses() {
  const main = useContentStore();
  const specialist = useTelephoningStore();
  const loadMain = main.load;
  const loadSpecialist = specialist.load;
  const allowed = useTelephoningAllowed();
  const phase = useCourseFiles(s => s.phase);
  const native = usesCourseDownloads();
  const installed = !native || phase === 'ready';
  const access = useTelephoningAvailability(s => s.access);
  const progress = useCourseProgress();
  const learner = useLearner();
  const lang = useUiLang(s => s.lang);
  const activePackId = useCourseNavigation(s => s.activePackId);
  const workByPack = useCourseNavigation(s => s.workByPack);
  const [withdrawnNotice, setWithdrawnNotice] = useState(false);
  const mainId = main.pack?.manifest.id ?? MAIN_PACK_ID;
  const currentPrivate = activePackId === TELEPHONING_PACK_ID;
  const privatePending = currentPrivate && !allowed && access !== 'denied';
  const withdrawn = currentPrivate && !allowed && access === 'denied';

  useEffect(() => { void loadMain(); }, [loadMain]);
  useEffect(() => { if (allowed && installed && (native || currentPrivate)) void loadSpecialist(); }, [allowed, installed, native, currentPrivate, loadSpecialist]);
  useEffect(() => {
    if (!withdrawn) return;
    useCourseNavigation.getState().activateCourse(mainId);
    setWithdrawnNotice(true);
  }, [withdrawn, mainId]);
  useEffect(() => { if (allowed) setWithdrawnNotice(false); }, [allowed]);

  const mainWork = workByPack[mainId] ?? null;
  const privateWork = workByPack[TELEPHONING_PACK_ID] ?? null;
  const mainModel = useMemo(() => main.pack
    ? courseModel(main.pack, progress.attempts, mainWork, learner.recommendedUnitId)
    : null, [main.pack, progress.attempts, mainWork, learner.recommendedUnitId]);
  const privateModel = useMemo(() => allowed && specialist.pack
    ? courseModel(specialist.pack, progress.attempts, privateWork, null)
    : null, [allowed, specialist.pack, progress.attempts, privateWork]);

  const general = courseInfo(GENERAL, mainId, main.pack, mainModel, main.status, main.load);
  const privateCourse = allowed
    ? telephoningCourseInfo(specialist.pack, privateModel, specialist.status, specialist.load)
    : null;
  const courses = privateCourse ? [general, privateCourse] : [general];
  const active = privatePending ? null : currentPrivate && privateCourse ? privateCourse : general;
  return {
    courses, active, general, native, installed, privatePending, access, allowed, progress, learner, lang, ru: lang === 'ru',
    withdrawnNotice: withdrawnNotice && !allowed,
    dismissWithdrawal: () => setWithdrawnNotice(false),
  };
}
