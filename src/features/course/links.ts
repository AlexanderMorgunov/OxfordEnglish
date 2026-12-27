import type { CourseDay } from './model';
import type { LearningCourse } from './useLearningCourses';

export function programHref(course: LearningCourse, fromReader = false) {
  return course.program + (fromReader ? (course.program.includes('?') ? '&' : '?') + 'from=reader' : '');
}

export function lessonHref(entry: CourseDay, fromReader = false) {
  return `/course/${encodeURIComponent(entry.unit.id)}/day/${encodeURIComponent(entry.day.id)}${fromReader ? '?from=reader' : ''}`;
}
