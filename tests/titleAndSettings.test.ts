import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_CARDS, CARD_MAP } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import { App } from '../src/App';
import { SoundEngine, soundEngine } from '../src/audio/sound';
import { evaluateTurnPassWarning } from '../src/components/BattleBoard';
import { GameLogo } from '../src/components/GameLogo';
import {
  CLASS_TRUMP_CARD_IDS,
  FAVORITE_CARD_STORAGE_KEY,
  getSelectableFavoriteCards,
  HomeLobby,
  isCardOwned,
  loadFavoriteCardId,
  resolveOwnedFavoriteCardId,
  saveFavoriteCardId,
} from '../src/components/HomeLobby';
import { SettingsModal } from '../src/components/SettingsModal';
import { TitleScreen } from '../src/components/TitleScreen';
import { createDefaultProfile, grantGiftRewards } from '../src/store/collection';
import {
  createDefaultOnboardingState,
  TUTORIAL_OPPONENT,
  TUTORIAL_PLAYER_DECK,
} from '../src/store/onboarding';
import { createDefaultPvpProfile } from '../src/store/pvpProfile';
import {
  clearAllAccountData,
  createDefaultSettings,
  DEFAULT_GRAPHICS_QUALITY,
  GRAPHICS_QUALITY_TIERS,
  GraphicsQuality,
  loadSettings,
  sanitizeGraphicsQuality,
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
      graphicsQuality: 'high',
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
        graphicsQuality: 'ultra',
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
      graphicsQuality: 'ultra',
      playerName: 'ソウルの覇者',
    });

    expect(storage.getItem(SETTINGS_STORAGE_KEY)).toContain('"confirmTurnEnd":false');
    expect(storage.getItem(SETTINGS_STORAGE_KEY)).toContain('"graphicsQuality":"ultra"');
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

  it('persists all 4 graphicsQuality tiers, validates invalid values back to high, and resets cleanly on clearAllAccountData', () => {
    const storage = createMemoryStorage();
    expect(DEFAULT_GRAPHICS_QUALITY).toBe('high');
    expect(loadSettings(storage).graphicsQuality).toBe('high');

    // Persist and reload each of the 4 tiers
    let current = loadSettings(storage);
    for (const tier of GRAPHICS_QUALITY_TIERS) {
      current = updateSettings(current, { graphicsQuality: tier }, storage);
      expect(current.graphicsQuality).toBe(tier);
      expect(loadSettings(storage).graphicsQuality).toBe(tier);
    }

    // Invalid values fall back cleanly to 'high'
    expect(sanitizeGraphicsQuality('extreme')).toBe('high');
    expect(sanitizeGraphicsQuality(null)).toBe('high');
    expect(sanitizeGraphicsQuality(42)).toBe('high');
    storage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...createDefaultSettings(), graphicsQuality: 'invalid_tier' })
    );
    expect(loadSettings(storage).graphicsQuality).toBe('high');

    // Reset via clearAllAccountData restores default 'high'
    updateSettings(createDefaultSettings(), { graphicsQuality: 'ultra' as GraphicsQuality }, storage);
    expect(loadSettings(storage).graphicsQuality).toBe('ultra');
    clearAllAccountData(storage);
    expect(loadSettings(storage).graphicsQuality).toBe('high');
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
    expect(html).toContain('data-testid="settings-graphics-quality-group"');
    expect(html).toContain('グラフィック画質');
    expect(html).toContain('data-testid="settings-graphics-quality-ultra"');
    expect(html).toContain('data-testid="settings-graphics-quality-high"');
    expect(html).toContain('data-testid="settings-graphics-quality-medium"');
    expect(html).toContain('data-testid="settings-graphics-quality-low"');
    expect(html).toContain('>最高<');
    expect(html).toContain('>高<');
    expect(html).toContain('>中<');
    expect(html).toContain('>低<');
    expect(html).toContain('data-testid="settings-graphics-quality-desc"');
    expect(html).toContain('高（High / おすすめ・標準）');
    expect(html).toContain('data-testid="settings-confirm-turn-end-toggle"');
    expect(html).toContain('ターン終了時の確認ダイアログ');
    expect(html).toContain('data-testid="settings-reduced-motion-toggle"');
    expect(html).toContain('演出の軽量化（モーション軽減）');
    expect(html).toContain('data-testid="settings-return-title-btn"');
    expect(html).toContain('タイトル画面へ戻る');
    expect(html).toContain('data-testid="settings-delete-account-btn"');
    expect(html).toContain('アカウントを削除する');
    expect(html).toContain('data-testid="settings-sound-credits"');
    expect(html).toContain('サウンドクレジット');
    expect(html).toContain('ホーム（ロビー）BGM');
    expect(html).toContain('Music by AtlasAudio (Pixabay License)');
    expect(html).toContain('通常バトルBGM');
    expect(html).toContain('Music by Nunusev (Pixabay License)');
    expect(html).toContain('螺旋の塔BGM');
    expect(html).toContain('Music by NastelBom (Pixabay License)');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');

    // Ultra quality selection renders ULTRA helper copy and live pill
    const ultraHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        settings: { ...baseSettings, graphicsQuality: 'ultra' },
        onUpdateSettings: () => {},
        onDeleteAccount: () => {},
        onClose: () => {},
      })
    );
    expect(ultraHtml).toContain('ULTRA MAX');
    expect(ultraHtml).toContain('最高（Ultra）');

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

  it('mounts App on TitleScreen by default and renders consolidated HomeLobby header & Rules 6-class showcase', () => {
    const defaultHtml = renderToStaticMarkup(React.createElement(App));
    expect(defaultHtml).toContain('data-testid="title-screen"');
    expect(defaultHtml).toContain('data-testid="title-start-btn"');
    expect(defaultHtml).toContain('data-reduced-motion="false"');
    expect(defaultHtml).toContain('data-graphics-quality="high"');
    expect(defaultHtml).not.toContain('SOUL MEMORY');
    expect(defaultHtml).not.toContain('メモリー');
    expect(defaultHtml).not.toContain('121枚');

    const homeHtml = renderToStaticMarkup(React.createElement(App, { initialMode: 'home' }));
    expect(homeHtml).toContain('data-graphics-quality="high"');
    expect(homeHtml).toContain('data-testid="nav-settings-btn"');
    expect(homeHtml).toContain('data-testid="nav-player-pill"');
    expect(homeHtml).toContain('data-testid="nav-audio-toggle"');
    expect(homeHtml).toContain('data-testid="game-logo-compact"');
    expect(homeHtml).toContain('data-testid="home-lobby"');
    expect(homeHtml).toContain('data-testid="favorite-ace-showcase"');
    expect(homeHtml).toContain('home-ace-card-native');
    expect(homeHtml).toContain('data-native-crisp="true"');
    expect(homeHtml).not.toContain('home-ace-card-scale');
    // Default starter profile owns red_u12 (闘魂の連撃王) as its top card and does NOT own red_u05 (剣豪・武蔵)
    expect(homeHtml).toContain('闘魂の連撃王');
    expect(homeHtml).not.toContain('剣豪・武蔵');
    expect(homeHtml).not.toContain('剣豪スカーレット');
    expect(homeHtml).not.toContain('data-testid="home-settings-btn"');
    expect(homeHtml).not.toContain('SOUL MEMORY');
    expect(homeHtml).not.toContain('メモリー');
    expect(homeHtml).not.toContain('121枚');

    const rulesHtml = renderToStaticMarkup(React.createElement(App, { initialMode: 'rules' }));
    expect(rulesHtml).toContain('data-testid="rules-classes-showcase"');
    expect(rulesHtml).toContain('ファイター');
    expect(rulesHtml).toContain('ウィザード');
    expect(rulesHtml).not.toContain('SOUL MEMORY');
    expect(rulesHtml).not.toContain('メモリー');
    expect(rulesHtml).not.toContain('121枚');
  });
});

describe('HomeLobby (Owned-Only Favorite Ace) & Persistence', () => {
  it('enforces owned-only checks with isCardOwned and deterministic fallback in resolveOwnedFavoriteCardId', () => {
    const starterProfile = createDefaultProfile();
    const starterOwned = starterProfile.ownedCards;

    // Starter profile owns red_u12 (SR) and red_u04 (R), does NOT own red_u05 (UR) or blue_u12 (UR)
    expect(isCardOwned('red_u12', starterOwned)).toBe(true);
    expect(isCardOwned('  red_u12  ', starterOwned)).toBe(true);
    expect(isCardOwned('red_u05', starterOwned)).toBe(false);
    expect(isCardOwned('blue_u12', starterOwned)).toBe(false);
    expect(isCardOwned('non_existent_card', starterOwned)).toBe(false);
    expect(isCardOwned(null, starterOwned)).toBe(false);
    expect(isCardOwned('', starterOwned)).toBe(false);
    expect(isCardOwned('red_u05', { red_u05: 0 })).toBe(false);
    expect(isCardOwned('red_u05', { red_u05: -2 })).toBe(false);

    // Saved ID is returned ONLY when owned
    expect(resolveOwnedFavoriteCardId('red_u04', starterOwned)).toBe('red_u04');

    // Unowned saved ID (e.g. red_u05) or null falls back to best owned card (SR red_u12 in starter profile)
    expect(resolveOwnedFavoriteCardId('red_u05', starterOwned)).toBe('red_u12');
    expect(resolveOwnedFavoriteCardId(null, starterOwned)).toBe('red_u12');
    expect(resolveOwnedFavoriteCardId('invalid_id', starterOwned)).toBe('red_u12');

    // Rarity priority: UR > SR > R > C
    expect(
      resolveOwnedFavoriteCardId(null, {
        red_u01: 2, // C
        red_u04: 2, // R
        red_u11: 1, // SR
        red_u13: 1, // UR (non-trump)
      })
    ).toBe('red_u13');

    // Iconic trump tie-breaker among URs
    expect(
      resolveOwnedFavoriteCardId(null, {
        red_u13: 2, // UR non-trump
        blue_u12: 1, // UR iconic trump
      })
    ).toBe('blue_u12');

    // Higher cost & higher power tie-breakers at same rarity (non-trump SRs)
    expect(
      resolveOwnedFavoriteCardId(null, {
        red_u11: 1, // SR cost 3, power 10
        red_s04: 1, // SR cost 4, spell (no power)
        blue_u11: 1, // SR cost 4, power 8
        blue_u09: 1, // SR cost 4, power 9
      })
    ).toBe('blue_u09');

    // Empty collection (or only zero/invalid entries) returns null gracefully
    expect(resolveOwnedFavoriteCardId('red_u05', {})).toBeNull();
    expect(resolveOwnedFavoriteCardId(null, { red_u05: 0, unknown_card_999: 4 })).toBeNull();
  });

  it('persists favorite card ID ONLY when owned, ignores unowned saves, stays SSR-safe, and resets cleanly on account wipe', () => {
    const storage = createMemoryStorage();
    const starterOwned = createDefaultProfile().ownedCards;
    const ownedWithBlueUr: Record<string, number> = { ...starterOwned, blue_u12: 1 };

    // Default when storage is empty resolves to best owned card (red_u12 in starter profile)
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u12');

    // Attempting to save an UNOWNED card is ignored and never persisted
    expect(saveFavoriteCardId('blue_u12', starterOwned, storage)).toBeNull();
    expect(storage.getItem(FAVORITE_CARD_STORAGE_KEY)).toBeNull();
    expect(saveFavoriteCardId('red_u05', starterOwned, storage)).toBeNull();
    expect(storage.getItem(FAVORITE_CARD_STORAGE_KEY)).toBeNull();

    // Saving an OWNED card succeeds and reloads cleanly
    expect(saveFavoriteCardId('red_u04', starterOwned, storage)).toBe('red_u04');
    expect(storage.getItem(FAVORITE_CARD_STORAGE_KEY)).toBe('red_u04');
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u04');

    // Attempting to overwrite with an unowned or invalid ID leaves previously saved owned favorite untouched
    expect(saveFavoriteCardId('blue_u12', starterOwned, storage)).toBeNull();
    expect(saveFavoriteCardId('non_existent_card', starterOwned, storage)).toBeNull();
    expect(storage.getItem(FAVORITE_CARD_STORAGE_KEY)).toBe('red_u04');

    // If storage contains an unowned card (e.g. legacy save or after data change), loadFavoriteCardId falls back to owned
    storage.setItem(FAVORITE_CARD_STORAGE_KEY, 'blue_u12');
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u12');
    expect(loadFavoriteCardId(ownedWithBlueUr, storage)).toBe('blue_u12');

    // Corrupt / blank stored ID falls back to best owned card
    storage.setItem(FAVORITE_CARD_STORAGE_KEY, 'removed_legacy_card_999');
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u12');
    storage.setItem(FAVORITE_CARD_STORAGE_KEY, '   ');
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u12');

    // clearAllAccountData wipes favorite card preference as part of soul_energy_* cleanup
    saveFavoriteCardId('blue_u12', ownedWithBlueUr, storage);
    const removed = clearAllAccountData(storage);
    expect(removed).toContain(FAVORITE_CARD_STORAGE_KEY);
    expect(loadFavoriteCardId(starterOwned, storage)).toBe('red_u12');

    // Empty collection returns null from load/save without throwing
    expect(loadFavoriteCardId({}, storage)).toBeNull();
    expect(saveFavoriteCardId('red_u12', {}, storage)).toBeNull();

    // SSR / Node safety (null storage)
    expect(() => loadFavoriteCardId(starterOwned)).not.toThrow();
    expect(loadFavoriteCardId(starterOwned, null)).toBe('red_u12');
    expect(() => saveFavoriteCardId('red_u12', starterOwned)).not.toThrow();
    expect(saveFavoriteCardId('red_u12', starterOwned, null)).toBe('red_u12');
    expect(saveFavoriteCardId('red_u05', starterOwned, null)).toBeNull();
  });

  it('partitions getSelectableFavoriteCards strictly into ownedCards and unownedCards sorted by UR > SR > R > C', () => {
    const profile = createDefaultProfile();
    const { ownedCards, unownedCards } = getSelectableFavoriteCards(profile);

    expect(ownedCards.length + unownedCards.length).toBe(ALL_CARDS.length);
    for (const card of ownedCards) {
      expect(profile.ownedCards[card.id] ?? 0).toBeGreaterThan(0);
    }
    for (const card of unownedCards) {
      expect(profile.ownedCards[card.id] ?? 0).toBe(0);
    }
    // Starter profile owns no URs, so all 6 class trump URs must be in unownedCards, never ownedCards
    const ownedIdSet = new Set(ownedCards.map((c) => c.id));
    for (const trumpId of CLASS_TRUMP_CARD_IDS) {
      expect(ownedIdSet.has(trumpId)).toBe(false);
    }
    // Top owned card in starter profile is the SR card (red_u12)
    expect(ownedCards[0].id).toBe('red_u12');
    expect(ownedCards[0].rarity).toBe('SR');
  });

  it('renders HomeLobby SSR with owned favorite card, never unowned default, empty-collection fallback, and owned-only picker with locked unowned view', () => {
    const baseProfile = grantGiftRewards(createDefaultProfile(), {
      packTickets: { standard: 30 },
    });
    // Grant red_u05 so this profile explicitly owns 剣豪・武蔵
    const profileOwningMusashi = {
      ...baseProfile,
      ownedCards: { ...baseProfile.ownedCards, red_u05: 2 },
      wins: 7,
      losses: 3,
      spiralTowerRun: {
        id: 'tower_test_run',
        deckId: baseProfile.decks[0].id,
        deckName: baseProfile.decks[0].name,
        deckCards: [...baseProfile.decks[0].cards],
        opponentIds: [
          'tower_red',
          'tower_blue',
          'tower_green',
          'tower_pink',
          'tower_white',
          'tower_black',
          'tower_red',
          'tower_blue',
          'tower_green',
          'tower_pink',
        ],
        wins: 2,
        startedAt: 1700000000000,
      },
    };
    const pvpProfile = { ...createDefaultPvpProfile('p_test'), rating: 1580 };
    const onboarding = { ...createDefaultOnboardingState(), tutorialCompleted: true };

    const html = renderToStaticMarkup(
      React.createElement(HomeLobby, {
        profile: profileOwningMusashi,
        pvpProfile,
        onboarding,
        welcomeGiftClaimed: false,
        favoriteCardId: 'red_u05',
        onChangeFavoriteCard: () => {},
        onNavigate: () => {},
        onStartTutorial: () => {},
        onOpenGiftBox: () => {},
        onDismissBeginnerGuide: () => {},
        onReturnToTitle: () => {},
      })
    );

    // Favorite Ace Showcase renders owned red_u05 cleanly with UR border and no in-deck rim leak
    expect(html).toContain('data-testid="favorite-ace-showcase"');
    expect(html).toContain('FAVORITE ACE');
    expect(html).toContain('剣豪・武蔵');
    expect(html).toContain('card-rarity-ur');
    expect(html).not.toContain('card-in-current-deck');
    expect(html).toContain('推しカード変更');

    // Mode Panels
    expect(html).toContain('data-testid="home-pvp-panel"');
    expect(html).toContain('⚔️ オンライン対戦');
    expect(html).toContain('レート戦・通常戦・合言葉マッチ');
    expect(html).toContain('ゴールド');
    expect(html).toContain('1580');

    expect(html).toContain('data-testid="home-cpu-panel"');
    expect(html).toContain('🤖 CPUアリーナ（6色練習・コイン稼ぎ）');

    expect(html).toContain('data-testid="home-tower-panel"');
    expect(html).toContain('🗼 螺旋の塔（全10階層・10連戦イベント）');
    expect(html).toContain('現在 2勝 / 進行中！');

    expect(html).toContain('data-testid="home-deck-panel"');
    expect(html).toContain('🃏 デッキ編成');
    expect(html).toContain('40/40');
    expect(html).toContain(baseProfile.decks[0].name);

    expect(html).toContain('data-testid="home-shop-panel"');
    expect(html).toContain('✨ パックショップ');
    expect(html).toContain('data-testid="home-shop-ticket-badge"');
    expect(html).toContain('🎟️ 無料チケット 30枚！');

    // Bottom Dock
    expect(html).toContain('data-testid="home-lobby-dock"');
    expect(html).toContain(`/ ${ALL_CARDS.length}`);
    expect(html).toContain('7勝');
    expect(html).toContain('3敗');
    expect(html).toContain('現在レート');
    expect(html).toContain('📖 チュートリアル');
    expect(html).toContain('クリア済');
    expect(html).toContain('📘 ルール・6大クラス解説');
    expect(html).toContain('🏠 タイトルへ');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
    expect(html).not.toContain('121枚');

    // Starter profile with UNOWNED favoriteCardId ('red_u05') + default picker (所持のみ ON)
    const starterProfile = createDefaultProfile();
    const pickerOwnedOnlyHtml = renderToStaticMarkup(
      React.createElement(HomeLobby, {
        profile: starterProfile,
        pvpProfile: createDefaultPvpProfile('p_default'),
        onboarding: createDefaultOnboardingState(),
        welcomeGiftClaimed: false,
        favoriteCardId: 'red_u05', // Unowned in starter profile!
        onChangeFavoriteCard: () => {},
        onNavigate: () => {},
        onStartTutorial: () => {},
        onOpenGiftBox: () => {},
        onDismissBeginnerGuide: () => {},
        onReturnToTitle: () => {},
        initialPickerOpen: true,
      })
    );
    expect(pickerOwnedOnlyHtml).toContain(
      '本気6色NPC 10連戦・最上階10F制覇で3,180コイン＋8パック'
    );
    expect(pickerOwnedOnlyHtml).toContain('150コイン / 10連1500コイン');
    // Auto-resolved active favorite is owned SR red_u12 (闘魂の連撃王), NOT unowned red_u05 (剣豪・武蔵)
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-ace-name">闘魂の連撃王');
    expect(pickerOwnedOnlyHtml).not.toContain('剣豪・武蔵');
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-picker-modal"');
    expect(pickerOwnedOnlyHtml).toContain(
      `所持カードから選択（72 / ${ALL_CARDS.length}種）`
    );
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-filter-owned"');
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-filter-all"');
    // Owned cards appear selectable with owned count badge & active badge
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-option-red_u12"');
    expect(pickerOwnedOnlyHtml).toContain('data-testid="favorite-owned-count-red_u12"');
    expect(pickerOwnedOnlyHtml).toContain('★ 設定中');
    // Unowned cards are hidden in default "所持のみ" view
    for (const trumpId of CLASS_TRUMP_CARD_IDS) {
      expect(pickerOwnedOnlyHtml).not.toContain(`data-testid="favorite-option-${trumpId}"`);
    }
    expect(pickerOwnedOnlyHtml).not.toContain('data-testid="favorite-picker-unowned-section"');
    expect(pickerOwnedOnlyHtml).not.toContain('card-in-current-deck');
    expect(pickerOwnedOnlyHtml).not.toContain('SOUL MEMORY');
    expect(pickerOwnedOnlyHtml).not.toContain('メモリー');

    // Picker with "すべて表示（未所持ロック）" shows unowned cards disabled with aria-disabled="true" and 未所持 badge
    const pickerAllHtml = renderToStaticMarkup(
      React.createElement(HomeLobby, {
        profile: starterProfile,
        pvpProfile: createDefaultPvpProfile('p_default'),
        onboarding: createDefaultOnboardingState(),
        welcomeGiftClaimed: false,
        favoriteCardId: 'red_u05',
        onChangeFavoriteCard: () => {},
        onNavigate: () => {},
        onStartTutorial: () => {},
        onOpenGiftBox: () => {},
        onDismissBeginnerGuide: () => {},
        onReturnToTitle: () => {},
        initialPickerOpen: true,
        initialPickerOwnershipFilter: 'all',
      })
    );
    expect(pickerAllHtml).toContain('data-testid="favorite-picker-owned-section"');
    expect(pickerAllHtml).toContain('data-testid="favorite-picker-unowned-section"');
    // Unowned red_u05 button must be disabled, aria-disabled="true", data-owned="false", and labeled 未所持
    const redU05Match = pickerAllHtml.match(
      /<button[^>]*data-testid="favorite-option-red_u05"[^>]*>/
    );
    expect(redU05Match).not.toBeNull();
    expect(redU05Match![0]).toContain('disabled=""');
    expect(redU05Match![0]).toContain('aria-disabled="true"');
    expect(redU05Match![0]).toContain('data-owned="false"');
    expect(pickerAllHtml).toContain('未所持');
    // Owned cards come strictly before unowned section in DOM order
    expect(pickerAllHtml.indexOf('data-testid="favorite-option-red_u12"')).toBeLessThan(
      pickerAllHtml.indexOf('data-testid="favorite-option-red_u05"')
    );
    expect(pickerAllHtml).not.toContain('SOUL MEMORY');
    expect(pickerAllHtml).not.toContain('メモリー');

    // Empty collection (0 owned cards) renders gracefully without crashing and prompts to open packs
    const emptyProfile = {
      ...starterProfile,
      ownedCards: {},
    };
    const emptyHtml = renderToStaticMarkup(
      React.createElement(HomeLobby, {
        profile: emptyProfile,
        pvpProfile: createDefaultPvpProfile('p_empty'),
        onboarding: createDefaultOnboardingState(),
        welcomeGiftClaimed: false,
        favoriteCardId: 'red_u05',
        onChangeFavoriteCard: () => {},
        onNavigate: () => {},
        onStartTutorial: () => {},
        onOpenGiftBox: () => {},
        onDismissBeginnerGuide: () => {},
        onReturnToTitle: () => {},
        initialPickerOpen: true,
      })
    );
    expect(emptyHtml).toContain('data-testid="favorite-ace-empty"');
    expect(emptyHtml).toContain('所持カードがありません');
    expect(emptyHtml).toContain('パックを開封して');
    expect(emptyHtml).toContain('data-testid="favorite-picker-empty-owned"');
    expect(emptyHtml).not.toContain(CARD_MAP.red_u05.name);
    expect(emptyHtml).not.toContain('SOUL MEMORY');
    expect(emptyHtml).not.toContain('メモリー');
  });
});
