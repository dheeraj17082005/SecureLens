import { Suspense } from 'react';
import { FindingsWorkspace } from '@/components/findings/FindingsWorkspace';
import { Skeleton } from '@/components/ui/Panel';

export default function FindingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-16 w-64" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <FindingsWorkspace />
    </Suspense>
  );
}
