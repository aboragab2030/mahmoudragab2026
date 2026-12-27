import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

const PublicQueueDisplay = lazy(() =>
  import('@/barada/PublicQueueDisplay').then((m) => ({ default: m.PublicQueueDisplay })),
);

export const Route = createFileRoute('/queue-display')({
  component: QueueDisplayRoute,
});

function QueueDisplayRoute() {
  return (
    <ClientOnly fallback={<div className="min-h-screen bg-[#0D2130]" />}>
      <Suspense fallback={<div className="min-h-screen bg-[#0D2130]" />}>
        <PublicQueueDisplay />
      </Suspense>
    </ClientOnly>
  );
}
