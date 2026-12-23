// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '@/components/Dialog';
import { useUi } from '@/state/ui';
import { handleBack } from './androidBack';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  useUi.setState({ fullScreen: false, fullScreenPhase: 'closed', fullScreenPanel: null, sidePanel: null, drawerOpen: false });
});

afterEach(() => {
  document.body.innerHTML = '';
});

const ui = () => useUi.getState();

describe('handleBack', () => {
  it('leaves Back to history when nothing is open', () => {
    expect(handleBack()).toBe(false);
  });

  it('closes the lyrics, then the player', () => {
    useUi.setState({ fullScreen: true, fullScreenPhase: 'open', fullScreenPanel: 'lyrics' });
    expect(handleBack()).toBe(true);
    expect([ui().fullScreenPanel, ui().fullScreenPhase]).toEqual([null, 'open']);
    expect(handleBack()).toBe(true);
    expect(ui().fullScreenPhase).toBe('closing');
    // Already on its way out: the next press is history's.
    expect(handleBack()).toBe(false);
  });

  it('closes a dialog over the player first', () => {
    useUi.setState({ fullScreen: true, fullScreenPhase: 'open' });
    const onClose = vi.fn();
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<Dialog title="Sure?" onClose={onClose} actions={[]} />));
    act(() => void expect(handleBack()).toBe(true));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ui().fullScreenPhase).toBe('open');
    act(() => root.unmount());
  });

  it('closes the side panel and the drawer', () => {
    useUi.setState({ sidePanel: 'lyrics', drawerOpen: true });
    expect(handleBack()).toBe(true);
    expect(ui().sidePanel).toBeNull();
    expect(handleBack()).toBe(true);
    expect(ui().drawerOpen).toBe(false);
    expect(handleBack()).toBe(false);
  });
});
