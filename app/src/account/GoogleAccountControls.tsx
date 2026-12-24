import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GoogleIcon } from '@/components/icons/GoogleIcon';
import { PrefetchLink } from '@/components/PrefetchLink';
import { settingsUi } from '@/pages/settingsStyles';
import { toast } from '@/state/toast';
import { appIdentity, checkGoogle, PROBLEM_TEXT, signInToGoogle, signOutOfGoogle, useGoogle } from './google';

/** Google's branding asks for its mark on a white button with its own words. */
const googlePill =
  'inline-flex h-11 w-full max-w-full items-center justify-center gap-2.5 rounded-pill border border-black/10 bg-white px-4 type-[600_14px/18px] text-black shadow-[0_1px_4px_rgb(0_0_0/0.16)] transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.98] disabled:opacity-60';
const quietPill = 'inline-flex h-9 items-center rounded-pill bg-quaternary px-4 type-body-emphasized text-primary active:bg-tertiary';

export const REVOKE_URL = 'https://security.google.com/settings/security/permissions';
export const CLOUD_CREDENTIALS_URL = 'https://console.cloud.google.com/apis/credentials';
const SETUP_GUIDE_URL = 'https://github.com/densan24/Dechord/blob/main/docs/google-sign-in.md';
const outside = { target: '_blank', rel: 'noreferrer', className: 'underline' } as const;

/** One line of identity with a copy button, for pasting into Google Cloud. */
function IdentityLine({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    let worked = false;
    try {
      await navigator.clipboard.writeText(value);
      worked = true;
    } catch {
      // Android's WebView doesn't always expose the async clipboard API.
      const field = document.createElement('textarea');
      field.value = value;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.append(field);
      field.select();
      worked = document.execCommand('copy');
      field.remove();
    }
    if (worked) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }
  return (
    <div className="mt-2">
      <dt className="type-callout-emphasized">{label}</dt>
      <dd className="ms-0 flex items-center gap-2">
        <code className="min-w-0 flex-1 [overflow-wrap:anywhere] select-text">{value}</code>
        <button type="button" className="flex-none rounded-pill bg-quaternary px-3 py-1 type-callout-emphasized text-primary active:bg-tertiary" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </dd>
    </div>
  );
}

export function AccountPicture({ size }: { size: number }) {
  const account = useGoogle((s) => s.account);
  const [failed, setFailed] = useState(false);
  if (account?.picture && !failed) {
    return <img className="flex-none rounded-full object-cover" src={account.picture} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  return (
    <span className="inline-grid flex-none place-items-center rounded-full bg-quaternary type-body-emphasized text-secondary" style={{ width: size, height: size }} aria-hidden="true">
      {(account?.name ?? '').slice(0, 1).toUpperCase()}
    </span>
  );
}

export function GoogleSignInButton() {
  const busy = useGoogle((s) => s.status === 'signing-in' || s.status === 'checking');
  const waiting = useGoogle((s) => s.status === 'signing-in');
  return (
    <button className={googlePill} onClick={() => void signInToGoogle()} disabled={busy}>
      <GoogleIcon size={18} />
      <span>{waiting ? 'Waiting for Google…' : 'Continue with Google'}</span>
    </button>
  );
}

/** What went wrong last, and for a build Google doesn't know, what to register. */
export function GoogleProblemNote() {
  const problem = useGoogle((s) => s.problem);
  const [identity, setIdentity] = useState<{ packageName: string; sha1: string } | null>(null);
  useEffect(() => {
    if (problem !== 'NOT_REGISTERED') return;
    let current = true;
    appIdentity().then((found) => current && setIdentity(found), () => undefined);
    return () => void (current = false);
  }, [problem]);
  if (!problem) return null;
  return (
    <div role="alert" className="type-callout text-secondary">
      <p>{PROBLEM_TEXT[problem]}</p>
      {problem === 'NOT_REGISTERED' && (
        <>
          {identity ? (
            <>
              <dl className="[overflow-wrap:anywhere] select-text">
                <IdentityLine label="Package name" value={identity.packageName} />
                <IdentityLine label="SHA-1 certificate fingerprint" value={identity.sha1} />
              </dl>
              <p className="mt-2">
                Add these to an <strong>Android OAuth client</strong> in{' '}
                <a href={CLOUD_CREDENTIALS_URL} {...outside}>Google Cloud Credentials</a>, enable the{' '}
                <strong>YouTube Data API v3</strong>, and set up the OAuth consent screen. Follow the{' '}
                <a href={SETUP_GUIDE_URL} {...outside}>step-by-step guide</a>. Google can take a few minutes to notice a new client.
              </p>
              <p className="mt-1">
                The SHA-1 is the certificate of the <em>APK installed on this phone</em>. A build signed with another key needs its own
                OAuth client — see <a href={SETUP_GUIDE_URL} {...outside}>the signing key guide</a> to make builds keep the same key.
              </p>
            </>
          ) : (
            <p className="mt-2">Couldn’t read this build’s certificate. See the <a href={SETUP_GUIDE_URL} {...outside}>Google sign-in guide</a>.</p>
          )}
        </>
      )}
    </div>
  );
}

/** The YouTube account in Account & Integrations, on the phone. */
export function GoogleAccountSettings() {
  const { status, account } = useGoogle();
  const [leaving, setLeaving] = useState(false);

  async function leave() {
    setLeaving(false);
    const revoked = await signOutOfGoogle();
    toast(revoked ? 'Signed out' : 'Signed out here. Google still lists Dechord until you remove it there.');
  }

  return (
    <section>
      <div className={`${settingsUi.group} p-4`}>
        <div className="flex items-center gap-3">
          {account ? <AccountPicture size={40} /> : <GoogleIcon size={24} />}
          <div className="min-w-0 flex-1">
            <p className="truncate type-title-3">{account ? account.name : 'YouTube'}</p>
            <p className="truncate type-callout text-secondary" role="status">
              {account ? account.email : status === 'checking' ? 'Checking…' : 'Not signed in'}
            </p>
          </div>
          {account && (
            <button className={quietPill} onClick={() => setLeaving(true)} disabled={status === 'signing-in'}>
              Sign Out
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-3 empty:hidden">
          {status === 'expired' && <p className="type-callout text-secondary">Google wants you to sign in again before Dechord can read your playlists.</p>}
          <GoogleProblemNote />
          {(!account || status === 'expired' || status === 'signing-in') && status !== 'checking' && <GoogleSignInButton />}
          {status === 'unchecked' && (
            <button className={`${quietPill} self-start`} onClick={() => void checkGoogle()}>
              Try Again
            </button>
          )}
          {account && status === 'in' && (
            <PrefetchLink to="/library/youtube" className={`${quietPill} self-start`}>
              Open Your YouTube Library
            </PrefetchLink>
          )}
        </div>
      </div>
      <p className={settingsUi.footer}>
        Signing in is optional. It shows your YouTube playlists, liked videos and subscriptions here, and Dechord can’t change them.
        It doesn’t include YouTube Music’s library, your YouTube history or Premium. Playing music, and the likes and playlists on
        this phone, never need an account.
      </p>
      <p className={settingsUi.footer}>
        By signing in you agree to the <a href="https://www.youtube.com/t/terms" {...outside}>YouTube Terms of Service</a>. See the{' '}
        <a href="https://policies.google.com/privacy" {...outside}>Google Privacy Policy</a> and{' '}
        <a href="https://github.com/densan24/Dechord/blob/main/docs/privacy.md" {...outside}>Dechord’s</a>. You can also remove
        Dechord’s access on <a href={REVOKE_URL} {...outside}>Google’s own page</a>.
      </p>
      {leaving && (
        <ConfirmDialog title="Sign out of YouTube?" confirmLabel="Sign Out" onConfirm={() => void leave()} onCancel={() => setLeaving(false)}>
          Your YouTube playlists disappear from Dechord. The likes, playlists and history on this phone stay.
        </ConfirmDialog>
      )}
    </section>
  );
}

/** The account at the foot of the phone's Library tab. */
export function GoogleAccountLink() {
  const { status, account } = useGoogle();
  if (status === 'unsupported' || (status === 'checking' && !account)) return null;
  if (!account) {
    return (
      <div className="flex flex-col gap-3">
        <GoogleSignInButton />
        <GoogleProblemNote />
      </div>
    );
  }
  return (
    <PrefetchLink to="/settings/account" className="flex min-h-[52px] items-center gap-3.5 type-title-3 text-primary">
      <AccountPicture size={28} />
      <span className="min-w-0 flex-1 truncate">{account.name}</span>
      {status === 'expired' && <span className="type-callout text-key">Sign in again</span>}
    </PrefetchLink>
  );
}
