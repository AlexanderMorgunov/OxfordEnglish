import { useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  getDataOwnerRevision,
  subscribeDataScope,
} from '@/features/account/dataScope';
import { CourseToday } from '@/features/course/CourseToday';
import { LearningToday } from '@/features/course/LearningToday';

export function DashboardPage() {
  const owner = useSyncExternalStore(subscribeDataScope, getDataOwnerRevision);
  const [params] = useSearchParams();
  return params.has('unit') ? <CourseToday key={owner} /> : <LearningToday key={owner} />;
}
