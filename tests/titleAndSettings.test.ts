import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_CARDS } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import { App } from '../src/App';
import { SoundEngine, soundEngine } from '../src/audio/sound';
import { evaluateTurnPassWarning } from '../src/components/BattleBoard';
import { GameLogo } from '../src/components/GameLogo';
import { SettingsModal } from '../src/components/SettingsModal';
import { TitleScreen } from '../src/components/TitleScreen';
import { TUTORIAL_OPPONENT, TUTORIAL_PLAYER_DECK } from '../src/store/onboarding';
import {
  clearAllAccountData,
  createDefaultSettings,
  loadSettings,
  saveSettings,
  SETTINGS_STORAGE_KEY,
  updateSettings,
} from '../src/store/settings';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Settings Store Persistence & Account Data Cleanup', () => {
  it('loads default settings, persists updates with clamping, and stays 100% SSR/Node-safe', () => {
    const storage = createMemoryStorage();

    // Defaults when storage is empty
    const defaults = loadSettings(storage);
    expect(defaults).toEqual({
      bgmVolume: 75,
      seVolume: 80,
      bgmMuted: false,
      seMuted: false,
      confirmTurnEnd: true,
      reducedMotion: false,
      playerName: 'プレイヤー',
    });

    // Save & update all fields including out-of-range values
    const updated = updateSettings(
      defaults,
      {
        bgmVolume: 120,
        seVolume: -15,
        bgmMuted: true,
        seMuted: true,
        confirmTurnEnd: false,
        reducedMotion: true,
        playerName: '  ソウルの覇者  ',
      },
      storage
    );

    expect(updated).toEqual({
      bgmVolume: 100,
      seVolume: 0,
      bgmMuted: true,
      seMuted: true,
      confirmTurnEnd: false,
      reducedMotion: true,
      playerName: 'ソウルの覇者',
    });

    expect(storage.getItem(SETTINGS_STORAGE_KEY)).toContain('"confirmTurnEnd":false');
    expect(loadSettings(storage)).toEqual(updated);

    // Valid intermediate values
    const mid = updateSettings(
      updated,
      { bgmVolume: 42, seVolume: 65, bgmMuted: false, seMuted: false, playerName: '' },
      storage
    );
    expect(mid.bgmVolume).toBe(42);
    expect(mid.seVolume).toBe(65);
    expect(mid.playerName).toBe('ソウルの覇者'); // empty input falls back cleanly

    // Corrupt JSON resilience
    storage.setItem(SETTINGS_STORAGE_KEY, '{corrupted json');
    expect(loadSettings(storage)).toEqual(createDefaultSettings());

    // Node/SSR safety with null/default storage
    expect(() => loadSettings()).not.toThrow();
    expect(() => saveSettings(updated)).not.toThrow();
    expect(() => updateSettings(defaults, { bgmVolume: 50 }, null)).not.toThrow();
  });

  it('clearAllAccountData wipes all soul_energy_* and soul_memory_* keys while preserving unrelated keys', () => {
    const storage = createMemoryStorage();
    storage.setItem('soul_energy_tcg_profile_v1', '{"coins":9999}');
    storage.setItem('soul_energy_claimed_gifts_v1', '["welcome_standard_30packs"]');
    storage.setItem('soul_energy_onboarding_v1', '{"tutorialCompleted":true}');
    storage.setItem('soul_energy_pvp_profile_v1', '{"rating":1800}');
    storage.setItem('soul_energy_audio_prefs_v1', '{"bgmMuted":true}');
    storage.setItem('soul_energy_settings_v1', '{"bgmVolume":20}');
    storage.setItem('soul_energy_custom_extra_key', 'extra');
    storage.setItem('soul_memory_tcg_profile_v1', '{"legacy":true}');
    storage.setItem('soul_memory_audio_prefs_v1', '{"legacyAudio":true}');
    storage.setItem('unrelated_app_theme', 'dark');
    storage.setItem('other_service_token', 'keep-me');

    const removed = clearAllAccountData(storage);
    expect(removed.length).toBe(9);
    expect(storage.getItem('soul_energy_tcg_profile_v1')).toBeNull();
    expect(storage.getItem('soul_energy_claimed_gifts_v1')).toBeNull();
    expect(storage.getItem('soul_energy_onboarding_v1')).toBeNull();
    expect(storage.getItem('soul_energy_pvp_profile_v1')).toBeNull();
    expect(storage.getItem('soul_energy_audio_prefs_v1')).toBeNull();
    expect(storage.getItem('soul_energy_settings_v1')).toBeNull();
    expect(storage.getItem('soul_energy_custom_extra_key')).toBeNull();
    expect(storage.getItem('soul_memory_tcg_profile_v1')).toBeNull();
    expect(storage.getItem('soul_memory_audio_prefs_v1')).toBeNull();

    // Unrelated keys remain intact
    expect(storage.getItem('unrelated_app_theme')).toBe('dark');
    expect(storage.getItem('other_service_token')).toBe('keep-me');

    // SSR/Node safety when storage is null
    expect(clearAllAccountData(null)).toEqual([]);
  });
});

describe('SoundEngine Independent Volume & Mute Controls (SSR/Node Safety)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    soundEngine.applySettings({
      bgmVolume: 0.75,
      seVolume: 0.8,
      bgmMuted: false,
      seMuted: false,
    });
    soundEngine.setBgmMode('none');
  });

  it('tracks independent BGM/SE volumes, clamping, mute states, and backward-compatible toggleMute/isMuted safely in Node', () => {
    const engine = new SoundEngine();

    expect(engine.getBgmVolume()).toBeCloseTo(0.75, 5);
    expect(engine.getSeVolume()).toBeCloseTo(0.8, 5);
    expect(engine.isMuted()).toBe(false);

    // Independent BGM & SE volume updates with clamping
    engine.setBgmVolume(0.35);
    engine.setSeVolume(0.95);
    expect(engine.getSettings().bgmVolume).toBeCloseTo(0.35, 5);
    expect(engine.getSettings().seVolume).toBeCloseTo(0.95, 5);

    engine.setBgmVolume(5);
    engine.setSeVolume(-2);
    expect(engine.getBgmVolume()).toBe(1);
    expect(engine.getSeVolume()).toBe(0);

    // Independent mute toggles
    engine.setBgmMuted(true);
    expect(engine.getSettings().bgmMuted).toBe(true);
    expect(engine.getSettings().seMuted).toBe(false);
    expect(engine.isMuted()).toBe(false);

    engine.setSeMuted(true);
    expect(engine.getSettings().seMuted).toBe(true);
    expect(engine.isMuted()).toBe(true);

    // Backward-compatible toggleMute unmutes both when both are muted
    engine.toggleMute();
    expect(engine.isMuted()).toBe(false);
    expect(engine.getSettings().bgmMuted).toBe(false);
    expect(engine.getSettings().seMuted).toBe(false);

    // Calling toggleMute when unmuted mutes both
    engine.toggleMute();
    expect(engine.isMuted()).toBe(true);

    // Singleton SSR safety
    expect(() => soundEngine.setBgmVolume(0.5)).not.toThrow();
    expect(() => soundEngine.setSeVolume(0.6)).not.toThrow();
    expect(() => soundEngine.setBgmMuted(false)).not.toThrow();
    expect(() => soundEngine.setSeMuted(false)).not.toThrow();
    expect(() => soundEngine.playUiClick()).not.toThrow();
  });
});

describe('Turn-End Confirmation Setting Integration', () => {
  it('suppresses turn-pass warning when confirmTurnEnd is false and shows it when true', () => {
    let state = createInitialGameState({
      player0Name: 'プレイヤー',
      player1Name: TUTORIAL_OPPONENT.name,
      player0Deck: TUTORIAL_PLAYER_DECK,
      player1Deck: TUTORIAL_OPPONENT.deck,
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;

    // On turn 1 main phase, player 0 has unspent Soul Charge
    const warningWhenEnabled = evaluateTurnPassWarning(state, 0, 'endTurn', true);
    expect(warningWhenEnabled).not.toBeNull();
    expect(warningWhenEnabled?.hasUnspentSoulCharge).toBe(true);

    const warningWhenDisabled = evaluateTurnPassWarning(state, 0, 'endTurn', false);
    expect(warningWhenDisabled).toBeNull();
  });
});

describe('SSR Rendering: GameLogo, TitleScreen, SettingsModal & App', () => {
  it('renders GameLogo in hero, compact, and mark variants with 6-color Soul Energy crystal SVG', () => {
    const heroHtml = renderToStaticMarkup(React.createElement(GameLogo, { variant: 'hero' }));
    expect(heroHtml).toContain('data-testid="game-logo"');
    expect(heroHtml).toContain('<svg');
    expect(heroHtml).toContain('SOUL ENERGY');
    expect(heroHtml).toContain('TRADING CARD GAME');
    // Verify 6 Soul colors present in SVG crystal petals
    expect(heroHtml).toContain('#ef4444');
    expect(heroHtml).toContain('#3b82f6');
    expect(heroHtml).toContain('#22c55e');
    expect(heroHtml).toContain('#ec4899');
    expect(heroHtml).toContain('#e2e8f0');
    expect(heroHtml).toContain('#a855f7');
    expect(heroHtml).not.toContain('SOUL MEMORY');
    expect(heroHtml).not.toContain('メモリー');

    const compactHtml = renderToStaticMarkup(React.createElement(GameLogo, { variant: 'compact' }));
    expect(compactHtml).toContain('data-testid="game-logo-compact"');
    expect(compactHtml).toContain('SOUL ENERGY TCG');

    const markHtml = renderToStaticMarkup(React.createElement(GameLogo, { variant: 'mark' }));
    expect(markHtml).toContain('data-testid="game-logo-mark"');
  });

  it('renders TitleScreen with SOUL ENERGY logo, GAME START button, Settings button, version pill, and first-time tutorial hint', () => {
    const html = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        onStart: () => {},
        onOpenSettings: () => {},
        playerName: 'テストプレイヤー',
      })
    );
    expect(html).toContain('data-testid="title-screen"');
    expect(html).toContain('SOUL ENERGY');
    expect(html).toContain('TRADING CARD GAME');
    expect(html).toContain('6つのソウルと共有エナジーが交差する本格対戦カードゲーム');
    expect(html).toContain('data-testid="title-start-btn"');
    expect(html).toContain('GAME START');
    expect(html).toContain('ゲームスタート');
    expect(html).toContain('data-testid="title-settings-btn"');
    expect(html).toContain('⚙️ 設定');
    expect(html).toContain(`Ver 1.0 · 全${ALL_CARDS.length}枚`);
    expect(html).toContain('テストプレイヤー');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');

    const firstTimeHtml = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        onStart: () => {},
        onOpenSettings: () => {},
        isFirstTimePlayer: true,
      })
    );
    expect(firstTimeHtml).toContain('初回プレイはチュートリアルバトルから始まります');
    expect(firstTimeHtml).not.toContain('SOUL MEMORY');
    expect(firstTimeHtml).not.toContain('メモリー');
  });

  it('renders SettingsModal with BGM/SE controls, gameplay toggles, return-to-title, and 2-step account deletion', () => {
    const baseSettings = createDefaultSettings();
    const html = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        settings: baseSettings,
        onUpdateSettings: () => {},
        onDeleteAccount: () => {},
        onReturnToTitle: () => {},
        isOnTitleScreen: false,
        onClose: () => {},
      })
    );

    expect(html).toContain('data-testid="settings-modal"');
    expect(html).toContain('サウンド設定');
    expect(html).toContain('data-testid="settings-bgm-slider"');
    expect(html).toContain('75%');
    expect(html).toContain('data-testid="settings-se-slider"');
    expect(html).toContain('80%');
    expect(html).toContain('テスト再生');
    expect(html).toContain('data-testid="settings-player-name-input"');
    expect(html).toContain('data-testid="settings-confirm-turn-end-toggle"');
    expect(html).toContain('ターン終了時の確認ダイアログ');
    expect(html).toContain('data-testid="settings-reduced-motion-toggle"');
    expect(html).toContain('演出の軽量化（モーション軽減）');
    expect(html).toContain('data-testid="settings-return-title-btn"');
    expect(html).toContain('タイトル画面へ戻る');
    expect(html).toContain('data-testid="settings-delete-account-btn"');
    expect(html).toContain('アカウントを削除する');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');

    // Step 2 confirmation view renders consent checkbox and disabled final delete button
    const confirmHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        settings: baseSettings,
        onUpdateSettings: () => {},
        onDeleteAccount: () => {},
        isOnTitleScreen: true,
        onClose: () => {},
        initialConfirmDelete: true,
      })
    );
    expect(confirmHtml).toContain('data-testid="settings-delete-confirm-box"');
    expect(confirmHtml).toContain('data-testid="settings-delete-agree-checkbox"');
    expect(confirmHtml).toContain('上記の内容を理解し、全データを削除することに同意します');
    expect(confirmHtml).toContain('data-testid="settings-delete-final-btn"');
    expect(confirmHtml).toContain('完全に削除して初期化する');
    expect(confirmHtml).toContain('disabled=""');
    expect(confirmHtml).not.toContain('data-testid="settings-return-title-btn"');
    expect(confirmHtml).not.toContain('SOUL MEMORY');
    expect(confirmHtml).not.toContain('メモリー');
  });

  it('mounts App on TitleScreen by default and exposes Settings on Home', () => {
    const defaultHtml = renderToStaticMarkup(React.createElement(App));
    expect(defaultHtml).toContain('data-testid="title-screen"');
    expect(defaultHtml).toContain('data-testid="title-start-btn"');
    expect(defaultHtml).toContain('data-reduced-motion="false"');
    expect(defaultHtml).not.toContain('SOUL MEMORY');
    expect(defaultHtml).not.toContain('メモリー');

    const homeHtml = renderToStaticMarkup(React.createElement(App, { initialMode: 'home' }));
    expect(homeHtml).toContain('data-testid="nav-settings-btn"');
    expect(homeHtml).toContain('data-testid="home-settings-btn"');
    expect(homeHtml).toContain('data-testid="game-logo-compact"');
    expect(homeHtml).not.toContain('SOUL MEMORY');
    expect(homeHtml).not.toContain('メモリー');
  });
});
