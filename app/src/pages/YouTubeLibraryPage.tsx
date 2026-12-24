import { Navigate } from 'react-router';
import { GoogleProblemNote, GoogleSignInButton } from '@/account/GoogleAccountControls';
import { useGoogle } from '@/account/google';
import { useAccountPlaylists, useSubscriptions } from '@/account/youtube';
import { PageHeader } from '@/components/PageHeader';
import { CircleLockup, SquareLockup } from '@/components/music/Lockups';
import { LoadMoreError, stateStyles } from '@/components/music/States';
import { PlainSkeleton } from '@/skeletons/PageSkeletons';
import { seeAllGrid } from './pageStyles';

type List = ReturnType<typeof useAccountPlaylists>;

function Section({ title, empty, list }: { title: string; empty: string; list: List }) {
  const items = list.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <section className="mt-7">
      <h2 className="mx-(--body-gutter) type-title-2-emphasized">{title}</h2>
      {list.isPending && <p className="mx-(--body-gutter) mt-3 type-body text-secondary">Loading…</p>}
      {list.isError && !list.data && (
        <div className="mx-(--body-gutter) mt-3">
          <p className="type-body text-secondary" role="alert">
            {list.error.message}
          </p>
          <button className={stateStyles.button} onClick={() => void list.refetch()}>
            Try Again
          </button>
        </div>
      )}
      {list.data && !items.length && <p className="mx-(--body-gutter) mt-3 type-body text-secondary">{empty}</p>}
      {items.length > 0 && (
        <ul className={seeAllGrid}>
          {items.map((item) => (
            <li key={item.id}>{item.kind === 'artist' ? <CircleLockup item={item} /> : <SquareLockup item={item} />}</li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError ? (
        <LoadMoreError onRetry={() => void list.fetchNextPage()} />
      ) : (
        list.hasNextPage && (
          <div className="flex justify-center py-5">
            <button className="type-body-emphasized text-key" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Loading…' : 'Show More'}
            </button>
          </div>
        )
      )}
    </section>
  );
}

/** The signed-in account's playlists, likes and subscriptions, apart from the library on this phone. */
export default function YouTubeLibraryPage() {
  const { status, account } = useGoogle();
  const playlists = useAccountPlaylists();
  const subscriptions = useSubscriptions();

  if (status === 'unsupported') return <Navigate to="/library/playlists" replace />;
  if (status === 'checking' && !playlists.data) return <PlainSkeleton />;
  return (
    <>
      <PageHeader title="Your YouTube" back fallback="/library" />
      {!account || status === 'expired' || (status === 'signing-in' && !playlists.data) ? (
        <div className={stateStyles.state}>
          <p className={stateStyles.title}>{account ? 'Sign in again' : 'See your YouTube playlists here'}</p>
          <p className={stateStyles.detail}>Your playlists, liked videos and subscriptions, read from your YouTube account.</p>
          <div className="mt-3 flex w-full flex-col gap-3">
            <GoogleSignInButton />
            <GoogleProblemNote />
          </div>
        </div>
      ) : (
        <>
          <Section title="Playlists" empty="This account has no playlists on YouTube." list={playlists} />
          <Section title="Subscriptions" empty="This account isn’t subscribed to any channels." list={subscriptions} />
        </>
      )}
    </>
  );
}
