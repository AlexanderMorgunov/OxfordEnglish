import type { CourseDay } from './model';
import type { LearningCourse } from './useLearningCourses';

export const TELEPHONING_PROGRAM_PATH = '/courses/telephoning';

export function legacyTelephoningPath(url: URL): string | undefined {
  if (url.pathname.replace(/\/+$/, '') !== '/syllabus' || url.searchParams.get('course') !== 'telephoning') return;
  const params = new URLSearchParams(url.searchParams);
  params.delete('course');
  return `${TELEPHONING_PROGRAM_PATH}${params.size ? `?${params}` : ''}${url.hash}`;
}

export function programHref(course: LearningCourse, fromReader = false) {
  return course.program + (fromReader ? (course.program.includes('?') ? '&' : '?') + 'from=reader' : '');
}

export function lessonHref(entry: CourseDay, fromReader = false) {
  return `/course/${encodeURIComponent(entry.unit.id)}/day/${encodeURIComponent(entry.day.id)}${fromReader ? '?from=reader' : ''}`;
}
