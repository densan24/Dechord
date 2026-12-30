import { SiDiscord, SiSpotify, SiYoutubemusic } from 'react-icons/si';
import { MdOutlineExtension } from 'react-icons/md';
import { AudioLines, History, Sparkles } from 'lucide-react';
import { GoogleAccountSettings } from '@/account/GoogleAccountControls';
import { CloudSyncControls } from '@/account/CloudSyncControls';
import { LastFmControls } from '@/account/LastFmControls';
import { config } from '@/config';
import { PageHeader } from '@/components/PageHeader';
import { PrefetchLink } from '@/components/PrefetchLink';
import { useDiscord } from '@/extension/useDiscord';
import { useExtension } from '@/extension/useExtension';
import { useYtAuth } from '@/extension/useYtAuth';
import { useHistorySettings } from '@/playback/historyReporting';
import { scrobblingAvailable, useScrobblingSummary } from '@/playback/scrobbling';
import { useYoutubePremium } from '@/playback/youtube/premium';
import { useSignedIn } from '@/data/music/queries';
import { Glyph, LinkRow } from './SettingsPage';
import { CanvasToggle, DiscordIntegration, SpotifyIntegration, Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

function youtubeText(auth: ReturnType<typeof useYtAuth>): string {
  if (auth.state === 'checking') return 'Checking…';
  if (auth.state === 'unavailable') return 'Needs the extension';
  const { browserSignedIn, connected, active } = auth.auth;
  if (!browserSignedIn) return 'Not signed in';
  if (!connected) return 'Disconnected';
  return active ? active.name : 'Signed in';
}

/** Account Management (AccountScreen on the phone): integrations and account-scoped toggles. */
export default function AccountSettingsPage() {
  const extension = useExtension();
  const yt = useYtAuth();
  const discord = useDiscord();
  const shareHistory = useHistorySettings((s) => s.share);
  const setShareHistory = useHistorySettings((s) => s.setShare);
  const present = extension.state === 'present';
  const signedIn = useSignedIn();
  const scrobblingText = useScrobblingSummary();
  const premiumAudio = useYoutubePremium((s) => s.enabled);
  const setPremiumAudio = useYoutubePremium((s) => s.setEnabled);
  const discordText =
    discord.state === 'ready' && discord.discord.connected
      ? discord.discord.enabled
        ? 'On'
        : 'Off'
      : discord.state === 'ready' && discord.discord.available
        ? 'Not connected'
        : null;

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Account & Integrations" back fallback="/settings" />
      <div className={settingsUi.body}>
        <CloudSyncControls />
        <div className="mt-5"><LastFmControls /></div>
        {config.native && <div className="mt-5"><GoogleAccountSettings /></div>}
        <section className={`${settingsUi.group} mt-5`}>
          {!config.native && (
            <div className={settingsUi.integration}>
              <Glyph Icon={SiYoutubemusic} color="#ffffff" ink="#ff0033" />
              <span className={settingsUi.integrationName}>YouTube</span>
              <span className={settingsUi.value}>{youtubeText(yt)}</span>
            </div>
          )}
          <div className={settingsUi.integration}>
            <Glyph Icon={SiSpotify} color="#1ed760" />
            <span className={settingsUi.integrationName}>Spotify</span>
            {present ? (
              <SpotifyIntegration />
            ) : (
              <span className={settingsUi.value}>{config.native ? 'Browser only' : 'Needs the extension'}</span>
            )}
          </div>
          {present && discord.state === 'ready' && discord.discord.available && (
            <LinkRow to="/settings/discord" icon={<Glyph Icon={SiDiscord} color="#5865f2" />} title="Discord" value={discordText} />
          )}
          {scrobblingAvailable && (
            <LinkRow
              to="/settings/scrobbling"
              icon={<Glyph Icon={AudioLines} color="#353070" ink="#eb743b" />}
              title="Scrobbling"
              value={scrobblingText}
            />
          )}
          {!config.desktop && !config.native && (
            <LinkRow
              to="/extension"
              icon={<Glyph Icon={MdOutlineExtension} color="#636366" />}
              title="Dechord Extension"
              value={present ? `v${extension.extension.info.version}` : 'Not installed'}
            />
          )}
        </section>
        {config.native && (
          <p className={settingsUi.footer}>
            Spotify needs a signed-in browser session, which an Android app can’t use, so its playlists are read in the browser and
            desktop versions only.
          </p>
        )}
        <section className={`${settingsUi.group} mt-3 empty:hidden`}>
          {/* The store writes local history only (historyReporting); the old
              copy promised YouTube-side stats that no longer exist. */}
          <Toggle
            label="Save Listening History"
            detail="Songs you play here are saved to your listening history and shape your recommendations."
            icon={<History size={18} />}
            checked={shareHistory}
            onChange={setShareHistory}
          />
          {/* With the account because it's a claim about the account: only a signed-in Premium session is offered the higher Opus rung. */}
          {signedIn && !config.native && (
            <Toggle
              label="YouTube Premium Audio"
              detail="I have Premium: stream the higher-quality ~256 kbps Opus instead of the standard 160 kbps. Applies from the next song."
              icon={<Sparkles size={18} />}
              checked={premiumAudio}
              onChange={setPremiumAudio}
            />
          )}
          <CanvasToggle />
        </section>
      </div>
    </div>
  );
}
