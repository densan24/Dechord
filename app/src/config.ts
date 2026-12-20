/** Build-time configuration, from Vite's `VITE_*` environment variables. */
export const config = {
  /** Pinned in development by the manifest `key` (extension/wxt.config.ts). */
  chromiumExtensionId: import.meta.env.VITE_EXTENSION_ID_CHROMIUM || DEV_EXTENSION_ID,
  /** The extension packages (extension: `pnpm package` copies them into public/downloads). */
  extensionChromeUrl: import.meta.env.VITE_EXTENSION_CHROME_URL || '/downloads/dechord-extension-chrome.zip',
  extensionFirefoxUrl: import.meta.env.VITE_EXTENSION_FIREFOX_URL || '/downloads/dechord-extension-firefox.zip',
  /** The version the zips above hold, for the "update available" notice. */
  extensionManifestUrl: import.meta.env.VITE_EXTENSION_MANIFEST_URL || '/downloads/extension.json',
  /** Where the "Get the App" links point; overridden per environment. */
  androidAppUrl: import.meta.env.VITE_ANDROID_APP_URL || 'https://github.com/densan24/Dechord/releases',
  /** Dechord's Listen Together server. vite.config.ts refuses a production build without it. */
  partyServerUrl: import.meta.env.VITE_PARTY_SERVER_URL ?? '',
  /**
   * Running in the desktop app (desktop), whose preload sets this flag.
   * The app is its own bridge there, so nothing asks for the extension.
   */
  desktop: typeof window !== 'undefined' && !!(window as { dechordDesktop?: unknown }).dechordDesktop,
  /**
   * Running inside the Android shell, which proxies YouTube through a loopback
   * server (shell/native.ts). Read this lazily: installNativeShell() sets the
   * flag asynchronously before React mounts, but this module is imported
   * before that promise resolves. Eager evaluation permanently misclassified
   * the APK as a browser and showed the "Needs the extension" UI.
   */
  get native() {
    return typeof window !== 'undefined' && !!(window as { dechordNative?: unknown }).dechordNative;
  },
} as const;
