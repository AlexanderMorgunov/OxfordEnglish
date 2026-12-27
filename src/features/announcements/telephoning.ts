import type { Announcement } from './model';
import artwork from '@/assets/courses/telephoning.png';

export const telephoningAnnouncement: Announcement = {
  id: 'telephoning-course-launch',
  placement: 'today',
  title: { ru: 'English for Telephoning', en: 'English for Telephoning' },
  description: {
    ru: 'Научитесь уверенно общаться по телефону — от простых звонков до сложных переговоров. 30 тем, 90 дней, уровень A2–C1. Живые диалоги с ИИ доступны с Pro или в пробный период.',
    en: 'Learn to communicate confidently on the phone, from everyday calls to complex negotiations. 30 topics, 90 days, A2–C1. Live AI conversations are available with Pro or a trial.',
  },
  action: { ru: 'Открыть курс', en: 'Open course' },
  to: '/syllabus?course=telephoning',
  artwork,
};
