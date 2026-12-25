import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { settingsUi } from '@/pages/settingsStyles';
import { toast } from '@/state/toast';
import { clearLastFmCache, getLastFmKey, setLastFmKey } from '@/data/music/lastfm';

const input = 'h-9 w-full rounded-lg border border-black/15 bg-quaternary px-3 type-body text-primary outline-none focus:border-key';
const pill = 'inline-flex h-9 shrink-0 items-center rounded-pill bg-quaternary px-4 type-body-emphasized text-primary active:bg-tertiary disabled:opacity-60';

/** Optional Last.fm key that guides radio and AutoPlay toward similar artists. */
export function LastFmControls() {
  const [key, setKey] = useState(() => getLastFmKey() ?? '');
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setKey(getLastFmKey() ?? '');
  }, []);

  function save() {
    const trimmed = key.trim();
    setLastFmKey(trimmed || null);
    clearLastFmCache();
    setEditing(false);
    toast(trimmed ? 'Last.fm guidance is on' : 'Last.fm guidance removed');
  }

  return (
    <section>
      <div className={`${settingsUi.group} p-4`}>
        <div className="flex items-center gap-3">
          <span className="inline-grid flex-none place-items-center rounded-full bg-quaternary text-primary" style={{ width: 40, height: 40 }} aria-hidden="true">
            <Radio size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate type-title-3">Last.fm Guidance</p>
            <p className="truncate type-callout text-secondary">
              {getLastFmKey() ? 'On — similar artists guide radio' : 'Off — YouTube order with quality filtering'}
            </p>
          </div>
          {!editing && (
            <button className={pill} onClick={() => setEditing(true)}>
              {getLastFmKey() ? 'Edit' : 'Set Key'}
            </button>
          )}
        </div>
        {editing && (
          <div className="mt-3 flex flex-col gap-2">
            <label className="type-callout text-secondary" htmlFor="lastfm-key">
              Your Last.fm API key (kept on this device only)
            </label>
            <div className="flex gap-2">
              <input
                id="lastfm-key"
                className={input}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Paste your Last.fm API key"
              />
              <button className={pill} onClick={save}>Save</button>
            </div>
            <button
              className="self-start type-callout text-secondary underline"
              onClick={() => {
                setKey('');
                setLastFmKey(null);
                clearLastFmCache();
                setEditing(false);
                toast('Last.fm guidance removed');
              }}
            >
              Remove key
            </button>
          </div>
        )}
      </div>
      <p className={settingsUi.footer}>
        Without a key Dechord still leaves out AI covers, loops, shorts and other unwanted videos from radio and AutoPlay.
      </p>
    </section>
  );
}
