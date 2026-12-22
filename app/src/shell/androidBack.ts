import { useEffect } from 'react';
import { useUi } from '@/state/ui';

/** Everything that sits over the page (or the player) and closes on Escape. */
const OVERLAYS = '[role="menu"], [role="dialog"]:not([data-full-screen]), [role="alertdialog"]';

/**
 * Android's Back, offered to the page before history (MainActivity calls
 * window.__dechordBack, as BitChord's PlayerBackHandler does): closes what is
 * on top (a menu or dialog, then the player's lyrics or queue, the player, the
 * side panel, the drawer) and returns false once nothing is open, so history
 * moves or the app goes to the background.
 */
export function handleBack(): boolean {
  const overlay = [...document.querySelectorAll(OVERLAYS)].at(-1);
  if (overlay) {
    // Menus and dialogs close on Escape, as from a keyboard.
    overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  const ui = useUi.getState();
  if (ui.fullScreenPhase === 'opening' || ui.fullScreenPhase === 'open') {
    if (ui.fullScreenPanel) ui.setFullScreenPanel(null);
    else ui.setFullScreen(false);
    return true;
  }
  if (ui.sidePanel) {
    ui.closeSidePanel();
    return true;
  }
  if (ui.drawerOpen) {
    ui.setDrawerOpen(false);
    return true;
  }
  return false;
}

export function useAndroidBack(): void {
  useEffect(() => {
    const host = window as { __dechordBack?: () => boolean };
    host.__dechordBack = handleBack;
    return () => {
      delete host.__dechordBack;
    };
  }, []);
}
