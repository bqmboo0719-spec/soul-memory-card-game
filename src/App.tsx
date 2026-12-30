import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronRight,
  Circle,
  Coins,
  Crown,
  Gift,
  Globe,
  GraduationCap,
  Home,
  Layers,
  Music,
  PackageOpen,
  Settings,
  Swords,
  Ticket,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { chooseCpuAction } from '../shared/ai';
import { ALL_CARDS, CARD_MAP, CpuOpponent } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import { BASE_COLORS, COLOR_META, GameAction, GameState, MAX_LIFE, STARTING_LIFE } from '../shared/types';
import { AudioSettings, soundEngine } from './audio/sound';
import { BattleBoard } from './components/BattleBoard';
import { computeCpuStepDelayMs } from './components/battleFeedback';
import { CardView } from './components/CardView';
import { CpuLobby } from './components/CpuLobby';
import { DeckBuilder } from './components/DeckBuilder';
import { GameLogo } from './components/GameLogo';
import { GiftBoxModal, GiftClaimNotice } from './components/GiftBoxModal';
import { PvPLobby } from './components/PvPLobby';
import { SettingsModal } from './components/SettingsModal';
import { ShopView } from './components/ShopView';
import { SpiralTowerView } from './components/SpiralTowerView';
import { TitleScreen } from './components/TitleScreen';
import {
  createDefaultProfile,
  getCollectionStats,
  getTotalPackTickets,
  loadProfile,
  PlayerProfile,
  saveProfile,
} from './store/collection';
import {
  claimAllGifts,
  ClaimedGiftRecord,
  claimGift,
  getUnclaimedGifts,
  isGiftClaimed,
  loadClaimedGiftRecords,
  saveClaimedGiftRecords,
} from './store/gifts';
import {
  chooseTutorialCpuAction,
  createDefaultOnboardingState,
  dismissOnboardingGuide,
  loadOnboardingState,
  markTenPackOpened,
  markTutorialCompleted,
  markTutorialSkipped,
  OnboardingState,
  saveOnboardingState,
  shouldAutoStartTutorial,
  TUTORIAL_OPPONENT,
  TUTORIAL_PLAYER_DECK,
} from './store/onboarding';
import {
  clearAllAccountData,
  createDefaultSettings,
  DEFAULT_PLAYER_NAME,
  GameSettings,
  loadSettings,
  saveSettings,
  updateSettings as persistUpdatedSettings,
} from './store/settings';
import {
  resolveSpiralTowerMatch,
  SPIRAL_TOWER_FLOORS,
  SpiralTowerOutcome,
} from './store/spiralTower';

export type AppMode = 'title' | 'home' | 'cpu' | 'tower' | 'pvp' | 'deck' | 'shop' | 'rules';

export interface AppProps {
  initialMode?: AppMode;
}

export const App: React.FC<AppProps> = ({ initialMode = 'title' }) => {
  const [mode, setMode] = useState<AppMode>(initialMode);
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [claimedGifts, setClaimedGifts] = useState<ClaimedGiftRecord[]>(() =>
    loadClaimedGiftRecords()
  );
  const [onboarding, setOnboarding] = useState<OnboardingState>(() => loadOnboardingState());
  const [settings, setSettings] = useState<GameSettings>(() => {
    const loaded = loadSettings();
    const loadedProfile = loadProfile();
    if (
      loaded.playerName === DEFAULT_PLAYER_NAME &&
      loadedProfile.playerName &&
      loadedProfile.playerName !== DEFAULT_PLAYER_NAME
    ) {
      return { ...loaded, playerName: loadedProfile.playerName };
    }
    return loaded;
  });
  const [giftBoxOpen, setGiftBoxOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountResetEpoch, setAccountResetEpoch] = useState(0);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() =>
    soundEngine.getSettings()
  );

  // Sync saved audio volume & mute preferences to soundEngine on boot
  useEffect(() => {
    soundEngine.applySettings({
      bgmVolume: settings.bgmVolume / 100,
      seVolume: settings.seVolume / 100,
      bgmMuted: settings.bgmMuted,
      seMuted: settings.seMuted,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return soundEngine.subscribe((nextAudio) => {
      setAudioSettings(nextAudio);
      setSettings((prev) => {
        const nextBgmVol = Math.round(nextAudio.bgmVolume * 100);
        const nextSeVol = Math.round(nextAudio.seVolume * 100);
        if (
          prev.bgmMuted === nextAudio.bgmMuted &&
          prev.seMuted === nextAudio.seMuted &&
          prev.bgmVolume === nextBgmVol &&
          prev.seVolume === nextSeVol
        ) {
          return prev;
        }
        const synced: GameSettings = {
          ...prev,
          bgmMuted: nextAudio.bgmMuted,
          seMuted: nextAudio.seMuted,
          bgmVolume: nextBgmVol,
          seVolume: nextSeVol,
        };
        saveSettings(synced);
        return synced;
      });
    });
  }, []);

  // CPU Battle state (shared by standard CPU battles, Spiral Tower floors, and Interactive Tutorial)
  const [cpuMatch, setCpuMatch] = useState<{
    opponent: CpuOpponent;
    playerDeck: string[];
    state: GameState;
    rewardClaimed: boolean;
    towerFloor?: number;
    isTutorial?: boolean;
    tutorialNewlyCompleted?: boolean;
  } | null>(null);
  const [towerOutcome, setTowerOutcome] = useState<SpiralTowerOutcome | null>(null);
  const [cpuError, setCpuError] = useState<string | null>(null);
  const cpuTimerRef = useRef<number | null>(null);
  const lastCpuActionRef = useRef<GameAction['type'] | 'PLAY_OVERFLOW' | null>(null);

  // Warm lobby BGM outside title & battles; automatically yields to Battle / Spiral Tower BGM during matches
  useEffect(() => {
    if (mode === 'title') {
      soundEngine.stopLobbyBgm();
      soundEngine.stopBattleBgm();
    } else if (cpuMatch) {
      soundEngine.stopLobbyBgm();
    } else {
      soundEngine.startLobbyBgm();
    }
  }, [mode === 'title', cpuMatch !== null]);

  useEffect(() => {
    return () => {
      soundEngine.stopLobbyBgm();
    };
  }, []);

  // Delegated UI click / tab / cancel feedback across all screens (skips when dedicated SE already fired)
  const handleUiClickDelegation = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const control = target.closest('button, [role="button"], .brand-logo') as
      | (HTMLElement & { disabled?: boolean })
      | null;
    if (!control) return;
    if (control.hasAttribute('data-no-ui-se')) return;
    if (control.disabled || control.getAttribute('aria-disabled') === 'true') return;

    const isTab =
      control.classList.contains('nav-tab') ||
      control.classList.contains('brand-logo') ||
      control.getAttribute('role') === 'tab';

    const label = (control.textContent ?? '').trim();
    const ariaLabel = (control.getAttribute('aria-label') ?? '').trim();
    const combined = `${label} ${ariaLabel}`;
    const isCancel =
      control.classList.contains('btn-danger') ||
      control.classList.contains('tower-retire-btn') ||
      /閉じる|キャンセル|戻る|削除|リタイア|退室|減らす|^−$|^-$/.test(combined);

    soundEngine.playUiClickIfQuiet(isTab ? 'uiTab' : isCancel ? 'uiCancel' : 'uiClick');
  };

  const updateProfile = (next: PlayerProfile) => {
    setProfile(next);
    saveProfile(next);
    if (next.playerName && next.playerName !== settings.playerName) {
      setSettings((prev) => persistUpdatedSettings(prev, { playerName: next.playerName }));
    }
  };

  const handleUpdateSettings = (patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = persistUpdatedSettings(prev, patch);
      if (patch.playerName !== undefined && next.playerName !== profile.playerName) {
        const nextProfile = { ...profile, playerName: next.playerName };
        setProfile(nextProfile);
        saveProfile(nextProfile);
      }
      return next;
    });
  };

  const handleStartFromTitle = () => {
    soundEngine.playUiClick();
    if (shouldAutoStartTutorial(onboarding)) {
      setMode('home');
      startTutorialBattle();
      return;
    }
    soundEngine.setBgmMode('lobby');
    setMode('home');
  };

  const handleSkipTutorialToHome = () => {
    soundEngine.playUiClick();
    if (!onboarding.tutorialCompleted && !onboarding.tutorialSkipped) {
      updateOnboarding(markTutorialSkipped(onboarding));
    }
    setCpuMatch(null);
    setCpuError(null);
    setMode('home');
  };

  const navigateFromTopNav = (nextMode: AppMode) => {
    if (cpuMatch?.isTutorial && !onboarding.tutorialCompleted && !onboarding.tutorialSkipped) {
      updateOnboarding(markTutorialSkipped(onboarding));
    }
    setCpuMatch(null);
    setMode(nextMode);
  };

  const handleReturnToTitle = () => {
    setCpuMatch(null);
    setCpuError(null);
    setSettingsOpen(false);
    setGiftBoxOpen(false);
    soundEngine.setBgmMode('none');
    setMode('title');
  };

  const handleDeleteAccount = () => {
    clearAllAccountData();
    const freshProfile = createDefaultProfile();
    const freshOnboarding = createDefaultOnboardingState();
    const freshSettings = createDefaultSettings();

    setCpuMatch(null);
    setCpuError(null);
    setTowerOutcome(null);
    setGiftBoxOpen(false);
    setSettingsOpen(false);

    setProfile(freshProfile);
    setClaimedGifts([]);
    setOnboarding(freshOnboarding);
    setSettings(freshSettings);
    setAccountResetEpoch((n) => n + 1);

    soundEngine.setBgmMode('none');
    soundEngine.applySettings({
      bgmVolume: freshSettings.bgmVolume / 100,
      seVolume: freshSettings.seVolume / 100,
      bgmMuted: freshSettings.bgmMuted,
      seMuted: freshSettings.seMuted,
    });

    setMode('title');
  };

  const updateOnboarding = (next: OnboardingState) => {
    setOnboarding(next);
    saveOnboardingState(next);
  };

  const handleClaimGift = (giftId: string): GiftClaimNotice | null => {
    const res = claimGift(profile, claimedGifts, giftId, {
      tutorialCompleted: onboarding.tutorialCompleted,
    });
    if (!res.claimedGift) return null;
    updateProfile(res.nextProfile);
    setClaimedGifts(res.nextClaimed);
    saveClaimedGiftRecords(res.nextClaimed);
    return {
      title: `「${res.claimedGift.title}」`,
      coins: res.claimedGift.rewards.coins ?? 0,
      packTickets: res.claimedGift.rewards.packTickets ?? {},
    };
  };

  const handleClaimAllGifts = (): GiftClaimNotice | null => {
    const res = claimAllGifts(profile, claimedGifts, {
      tutorialCompleted: onboarding.tutorialCompleted,
    });
    if (res.claimedGifts.length === 0) return null;
    updateProfile(res.nextProfile);
    setClaimedGifts(res.nextClaimed);
    saveClaimedGiftRecords(res.nextClaimed);
    return {
      title:
        res.claimedGifts.length === 1
          ? `「${res.claimedGifts[0].title}」`
          : `プレゼント ${res.claimedGifts.length}件`,
      coins: res.totalCoins,
      packTickets: res.totalTicketsByPack,
    };
  };

  // Start Interactive Tutorial Battle
  const startTutorialBattle = () => {
    const initial = createInitialGameState({
      player0Name: profile.playerName || 'プレイヤー',
      player1Name: TUTORIAL_OPPONENT.name,
      player0Deck: TUTORIAL_PLAYER_DECK,
      player1Deck: TUTORIAL_OPPONENT.deck,
      firstPlayer: 0,
    });
    lastCpuActionRef.current = null;
    setCpuMatch({
      opponent: TUTORIAL_OPPONENT,
      playerDeck: TUTORIAL_PLAYER_DECK,
      state: initial,
      rewardClaimed: false,
      isTutorial: true,
      tutorialNewlyCompleted: false,
    });
    setCpuError(null);
  };

  // Start CPU Battle (normal or Spiral Tower floor)
  const startCpuBattle = (
    opponent: CpuOpponent,
    playerDeck: string[],
    towerFloor?: number
  ) => {
    const initial = createInitialGameState({
      player0Name: profile.playerName || 'プレイヤー',
      player1Name: opponent.name,
      player0Deck: playerDeck,
      player1Deck: opponent.deck,
    });
    lastCpuActionRef.current = null;
    setCpuMatch({
      opponent,
      playerDeck,
      state: initial,
      rewardClaimed: false,
      towerFloor,
    });
    setCpuError(null);
  };

  // Handle human action in CPU match
  const handleCpuHumanAction = (action: GameAction) => {
    setCpuMatch((prev) => {
      if (!prev) return prev;
      const res = applyAction(prev.state, action);
      if (res.error) {
        setCpuError(res.error);
        return prev;
      }
      setCpuError(null);
      return { ...prev, state: res.state };
    });
  };

  // Drive CPU AI actions automatically with natural visual pacing
  useEffect(() => {
    if (!cpuMatch) return;
    const { state, opponent, rewardClaimed } = cpuMatch;

    // Claim reward once on gameover
    if (state.phase === 'gameover' && !rewardClaimed) {
      const won = state.winner === 0;
      if (cpuMatch.isTutorial) {
        let newlyCompleted = false;
        if (won) {
          const res = markTutorialCompleted(onboarding);
          newlyCompleted = res.newlyCompleted;
          if (res.newlyCompleted) {
            updateOnboarding(res.nextState);
          }
        }
        setCpuMatch((prev) =>
          prev ? { ...prev, rewardClaimed: true, tutorialNewlyCompleted: newlyCompleted } : prev
        );
        return;
      }

      setCpuMatch((prev) => (prev ? { ...prev, rewardClaimed: true } : prev));
      if (cpuMatch.towerFloor !== undefined) {
        const res = resolveSpiralTowerMatch(profile, won);
        if (res) {
          updateProfile(res.nextProfile);
          setTowerOutcome(res.outcome);
        }
      } else {
        updateProfile({
          ...profile,
          coins: profile.coins + (won ? opponent.rewardCoins : 0),
          wins: profile.wins + (won ? 1 : 0),
          losses: profile.losses + (won ? 0 : 1),
        });
      }
      return;
    }

    if (state.phase === 'gameover') return;

    const cpuNeedsAct =
      (state.phase === 'mulligan' && !state.players[1].mulliganDone) ||
      (state.pendingPrompt !== null && state.pendingPrompt.playerId === 1) ||
      (state.phase === 'main' && state.pendingPrompt === null && state.activePlayer === 1);

    if (!cpuNeedsAct) {
      if (state.activePlayer === 0 && state.pendingPrompt === null) {
        lastCpuActionRef.current = null;
      }
      return;
    }

    const delay = computeCpuStepDelayMs(
      state,
      lastCpuActionRef.current,
      Boolean(cpuMatch.isTutorial)
    );
    cpuTimerRef.current = window.setTimeout(() => {
      setCpuMatch((prev) => {
        if (!prev) return prev;
        const aiAction = prev.isTutorial
          ? chooseTutorialCpuAction(prev.state, 1)
          : chooseCpuAction(prev.state, 1);
        if (!aiAction) return prev;
        lastCpuActionRef.current =
          aiAction.type === 'PLAY_CARD' && aiAction.useOverflow
            ? 'PLAY_OVERFLOW'
            : aiAction.type;
        const res = applyAction(prev.state, aiAction);
        if (res.error) {
          // Fallback to END_TURN if AI somehow proposed invalid action
          if (prev.state.activePlayer === 1 && prev.state.pendingPrompt === null) {
            lastCpuActionRef.current = 'END_TURN';
            const fallback = applyAction(prev.state, { type: 'END_TURN', playerId: 1 });
            return { ...prev, state: fallback.state };
          }
          return prev;
        }
        return { ...prev, state: res.state };
      });
    }, delay);

    return () => {
      if (cpuTimerRef.current !== null) {
        window.clearTimeout(cpuTimerRef.current);
        cpuTimerRef.current = null;
      }
    };
  }, [cpuMatch]);

  const stats = getCollectionStats(profile);
  const unclaimedGifts = getUnclaimedGifts(claimedGifts, {
    tutorialCompleted: onboarding.tutorialCompleted,
  });
  const totalPackTickets = getTotalPackTickets(profile);
  const welcomeGiftClaimed = isGiftClaimed(claimedGifts, 'welcome_standard_30packs');
  const onboardingStepsDoneCount =
    (welcomeGiftClaimed ? 1 : 0) +
    (onboarding.openedTenPack ? 1 : 0) +
    (onboarding.tutorialCompleted ? 1 : 0);
  const showBeginnerGuide = !onboarding.guideDismissed && onboardingStepsDoneCount < 3;

  return (
    <div
      className={`app-shell${settings.reducedMotion ? ' reduced-motion' : ''}`}
      data-reduced-motion={settings.reducedMotion ? 'true' : 'false'}
      onClick={handleUiClickDelegation}
    >
      {mode === 'title' ? (
        <TitleScreen
          onStart={handleStartFromTitle}
          onOpenSettings={() => setSettingsOpen(true)}
          totalCards={ALL_CARDS.length}
          playerName={settings.playerName}
          bgmMuted={audioSettings.bgmMuted}
          onToggleBgmMute={() => soundEngine.toggleBgmMute()}
          isFirstTimePlayer={shouldAutoStartTutorial(onboarding)}
        />
      ) : (
        <>
          {/* TOP NAVIGATION */}
          <header className="top-nav">
            <div
              className="brand-logo font-display"
              onClick={() => navigateFromTopNav('home')}
            >
              <GameLogo variant="compact" />
            </div>

            <nav className="nav-tabs">
              <button
                className={`nav-tab ${mode === 'home' && !cpuMatch ? 'active' : ''}`}
                onClick={() => navigateFromTopNav('home')}
              >
                <Home size={15} /> ホーム
              </button>
              <button
                className={`nav-tab ${
                  (mode === 'cpu' && !cpuMatch) ||
                  (cpuMatch && !cpuMatch.towerFloor && !cpuMatch.isTutorial)
                    ? 'active'
                    : ''
                }`}
                onClick={() => navigateFromTopNav('cpu')}
              >
                <Bot size={15} /> CPUバトル
              </button>
              <button
                className={`nav-tab nav-tab-tower ${
                  (mode === 'tower' && !cpuMatch) || Boolean(cpuMatch?.towerFloor) ? 'active' : ''
                }`}
                onClick={() => navigateFromTopNav('tower')}
              >
                <Crown size={15} color="#fde047" /> 螺旋の塔
                {profile.spiralTowerRun && (
                  <span className="nav-tower-badge">{profile.spiralTowerRun.wins + 1}F</span>
                )}
              </button>
              <button
                className={`nav-tab ${mode === 'pvp' && !cpuMatch ? 'active' : ''}`}
                onClick={() => navigateFromTopNav('pvp')}
              >
                <Globe size={15} /> オンラインPvP
              </button>
              <button
                className={`nav-tab ${mode === 'deck' && !cpuMatch ? 'active' : ''}`}
                onClick={() => navigateFromTopNav('deck')}
              >
                <Layers size={15} /> デッキ構築
              </button>
              <button
                className={`nav-tab ${mode === 'shop' && !cpuMatch ? 'active' : ''}`}
                onClick={() => navigateFromTopNav('shop')}
              >
                <PackageOpen size={15} /> パックショップ
              </button>
              <button
                className={`nav-tab ${mode === 'rules' && !cpuMatch ? 'active' : ''}`}
                onClick={() => navigateFromTopNav('rules')}
              >
                <BookOpen size={15} /> ルール
              </button>
            </nav>

            <div className="nav-status">
              <button
                type="button"
                className={`nav-gift-btn ${unclaimedGifts.length > 0 ? 'has-unread' : ''}`}
                data-testid="nav-gift-btn"
                onClick={() => setGiftBoxOpen(true)}
                title="運営からのプレゼントボックスを開く"
              >
                <Gift size={14} />
                <span>プレゼント</span>
                {unclaimedGifts.length > 0 && (
                  <span className="nav-gift-badge" data-testid="nav-gift-badge">
                    {unclaimedGifts.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="audio-toggle-btn nav-settings-btn"
                data-testid="nav-settings-btn"
                onClick={() => setSettingsOpen(true)}
                title="音量・表示・アカウント設定を開く"
              >
                <Settings size={13} />
                設定
              </button>
              <button
                className={`audio-toggle-btn ${audioSettings.bgmMuted ? 'muted' : 'active'}`}
                onClick={() => soundEngine.toggleBgmMute()}
                title={
                  audioSettings.bgmMuted
                    ? 'BGM（ホーム・バトル・螺旋の塔）をONにする'
                    : 'BGM（ホーム・バトル・螺旋の塔）をミュートする'
                }
              >
                <Music size={13} />
                BGM {audioSettings.bgmMuted ? 'OFF' : 'ON'}
              </button>
              <button
                className={`audio-toggle-btn ${audioSettings.seMuted ? 'muted' : 'active'}`}
                data-no-ui-se="true"
                onClick={() => soundEngine.toggleSeMute()}
                title={audioSettings.seMuted ? '効果音(SE)をONにする' : '効果音(SE)をミュートする'}
              >
                {audioSettings.seMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                SE {audioSettings.seMuted ? 'OFF' : 'ON'}
              </button>
              <span style={{ color: '#94a3b8', fontWeight: 700 }}>
                <Trophy size={14} style={{ verticalAlign: 'middle', marginRight: 4, color: '#fbbf24' }} />
                {profile.wins}勝 {profile.losses}敗
              </span>
              <span style={{ color: '#94a3b8', fontWeight: 700 }}>
                図鑑 {stats.uniqueOwned}/{stats.totalCards}
              </span>
              {totalPackTickets > 0 && (
                <button
                  type="button"
                  className="ticket-pill"
                  onClick={() => {
                    setCpuMatch(null);
                    setMode('shop');
                  }}
                  title="所持中の無料パックチケットでパックショップへ"
                >
                  <Ticket size={14} /> {totalPackTickets}
                </button>
              )}
              <span className="coin-pill">
                <Coins size={15} /> {profile.coins}
              </span>
            </div>
          </header>

          {/* ACTIVE CPU / SPIRAL TOWER / TUTORIAL BATTLE SCREEN */}
          {cpuMatch ? (
            <BattleBoard
              state={cpuMatch.state}
              viewerId={0}
              mode="cpu"
              isTutorial={Boolean(cpuMatch.isTutorial)}
              confirmTurnEnd={settings.confirmTurnEnd}
              bgmTrack={cpuMatch.towerFloor ? 'tower' : 'battle'}
          rewardCoins={
            cpuMatch.towerFloor || cpuMatch.isTutorial
              ? undefined
              : cpuMatch.opponent.rewardCoins
          }
          eventBadge={
            cpuMatch.isTutorial
              ? '📖 チュートリアル実践バトル（VS 指南役ルミナ）'
              : cpuMatch.towerFloor
              ? `🏰 螺旋の塔 第${cpuMatch.towerFloor}層 / 全${SPIRAL_TOWER_FLOORS}層（本気NPC）`
              : undefined
          }
          resultBanner={
            cpuMatch.isTutorial
              ? cpuMatch.state.winner === 0
                ? cpuMatch.tutorialNewlyCompleted
                  ? '🎉 チュートリアル完了！達成報酬（300コイン）がプレゼントボックスに届きました！'
                  : '🎉 チュートリアル実践バトル勝利！基本操作はバッチリです！'
                : '💡 大丈夫！ソウルチャージとユニット展開を意識して再挑戦しよう！'
              : cpuMatch.towerFloor
              ? cpuMatch.state.winner === 0
                ? cpuMatch.towerFloor >= SPIRAL_TOWER_FLOORS
                  ? '👑 螺旋の塔 完全制覇！（5連勝達成）豪華報酬を受け取ろう！'
                  : `✨ 第${cpuMatch.towerFloor}層 突破！ 第${cpuMatch.towerFloor + 1}層へ進もう！`
                : `💀 第${cpuMatch.towerFloor}層で敗退… 獲得報酬を確認しよう`
              : undefined
          }
          exitLabel={
            cpuMatch.isTutorial
              ? cpuMatch.state.winner === 0 && cpuMatch.tutorialNewlyCompleted
                ? 'ホームへ戻って報酬を受け取る'
                : 'ホームに戻る'
              : cpuMatch.towerFloor
              ? cpuMatch.state.winner === 0 && cpuMatch.towerFloor < SPIRAL_TOWER_FLOORS
                ? '次の階層へ進む'
                : '結果・報酬を確認する'
              : 'ロビーに戻る'
          }
          errorToast={cpuError}
          onAction={handleCpuHumanAction}
          onRematch={
            cpuMatch.towerFloor
              ? undefined
              : cpuMatch.isTutorial
              ? () => startTutorialBattle()
              : () => startCpuBattle(cpuMatch.opponent, cpuMatch.playerDeck)
          }
          onSkipTutorial={cpuMatch.isTutorial ? handleSkipTutorialToHome : undefined}
          onExit={() => {
            const wasTower = Boolean(cpuMatch.towerFloor);
            const wasTutorial = Boolean(cpuMatch.isTutorial);
            const shouldOpenGifts = Boolean(
              cpuMatch.isTutorial && cpuMatch.tutorialNewlyCompleted
            );
            if (wasTutorial && !onboarding.tutorialCompleted && !onboarding.tutorialSkipped) {
              updateOnboarding(markTutorialSkipped(onboarding));
            }
            setCpuMatch(null);
            setMode(wasTower ? 'tower' : wasTutorial ? 'home' : 'cpu');
            if (shouldOpenGifts) {
              setGiftBoxOpen(true);
            }
          }}
        />
      ) : (
        <>
          {/* HOME */}
          {mode === 'home' && (
            <div className="page-container">
              {/* Collapsible / Dismissible Beginner Onboarding Checklist Card */}
              {showBeginnerGuide && (
                <section
                  className="glass-panel onboarding-guide-card"
                  data-testid="beginner-guide-card"
                  aria-label="はじめてのSOUL ENERGY ガイド"
                >
                  <div className="onboarding-guide-head">
                    <div className="onboarding-guide-title-group">
                      <span className="onboarding-guide-badge">🔰 初心者ガイド</span>
                      <h2 className="onboarding-guide-title">
                        はじめてのSOUL ENERGY ガイド
                      </h2>
                      <span className="onboarding-progress-pill font-display">
                        {onboardingStepsDoneCount} / 3 完了
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm onboarding-dismiss-btn"
                      onClick={() => updateOnboarding(dismissOnboardingGuide(onboarding))}
                      title="このガイドパネルを閉じる（チュートリアル・プレゼントはいつでも利用可能）"
                    >
                      <X size={13} /> 非表示
                    </button>
                  </div>

                  <div className="onboarding-checklist">
                    <button
                      type="button"
                      className={`onboarding-step-item ${welcomeGiftClaimed ? 'is-done' : ''}`}
                      onClick={() => setGiftBoxOpen(true)}
                    >
                      <span className="onboarding-step-check">
                        {welcomeGiftClaimed ? (
                          <CheckCircle2 size={18} color="#34d399" />
                        ) : (
                          <Circle size={18} color="#fbbf24" />
                        )}
                      </span>
                      <span className="onboarding-step-text">
                        <strong>🎁 プレゼントボックスで基本パック30連を受け取る</strong>
                        <span>運営からの新規応援ギフト（150枚分）を無料受取！</span>
                      </span>
                      <span className="onboarding-step-cta">
                        {welcomeGiftClaimed ? '受取済み' : '受け取る'}
                        <ChevronRight size={14} />
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`onboarding-step-item ${onboarding.openedTenPack ? 'is-done' : ''}`}
                      onClick={() => setMode('shop')}
                    >
                      <span className="onboarding-step-check">
                        {onboarding.openedTenPack ? (
                          <CheckCircle2 size={18} color="#34d399" />
                        ) : (
                          <Circle size={18} color="#38bdf8" />
                        )}
                      </span>
                      <span className="onboarding-step-text">
                        <strong>✨ パックショップで10連開封を体験する</strong>
                        <span>
                          {totalPackTickets > 0
                            ? `所持チケット ${totalPackTickets}パックで今すぐ無料10連開封！`
                            : 'パックショップで10連開封を楽しもう！'}
                        </span>
                      </span>
                      <span className="onboarding-step-cta">
                        {onboarding.openedTenPack ? '達成済み' : 'ショップへ'}
                        <ChevronRight size={14} />
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`onboarding-step-item ${onboarding.tutorialCompleted ? 'is-done' : ''}`}
                      onClick={startTutorialBattle}
                    >
                      <span className="onboarding-step-check">
                        {onboarding.tutorialCompleted ? (
                          <CheckCircle2 size={18} color="#34d399" />
                        ) : (
                          <Circle size={18} color="#a855f7" />
                        )}
                      </span>
                      <span className="onboarding-step-text">
                        <strong>📖 チュートリアルバトルをクリアする</strong>
                        <span>指南役ルミナと実戦練習！クリアで300コイン報酬が解放</span>
                      </span>
                      <span className="onboarding-step-cta">
                        {onboarding.tutorialCompleted ? 'クリア済み' : '開始する'}
                        <ChevronRight size={14} />
                      </span>
                    </button>
                  </div>
                </section>
              )}

              <div
                className="glass-panel"
                style={{
                  padding: '28px 26px',
                  marginBottom: 20,
                  background:
                    'radial-gradient(circle at 80% 20%, rgba(56,189,248,0.18), rgba(15,22,40,0.92) 60%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 24,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ maxWidth: 660 }}>
                  <div
                    className="font-display"
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: '#38bdf8',
                      letterSpacing: '0.15em',
                      marginBottom: 6,
                    }}
                  >
                    6 CLASSES // {ALL_CARDS.length} CARDS // 5-0-5 SHARED ENERGY GAUGE
                  </div>
                  <h1 style={{ margin: '0 0 10px', fontSize: 32, lineHeight: 1.2 }}>
                    ソウルを刻み、エナジーを奪い合え。
                  </h1>
                  <p style={{ margin: '0 0 20px', fontSize: 14, color: '#cbd5e1', lineHeight: 1.65 }}>
                    6色自由混色の40枚デッキ、共有シーソー型「5〜0〜5エナジーゲージ」、独立したソウルゾーン＆墓地、タップ／アンタップ＆ブロッカー攻防をブラウザで完全再現した1vs1トレーディングカードゲーム。
                  </p>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-tutorial"
                      data-testid="home-tutorial-btn"
                      onClick={startTutorialBattle}
                    >
                      <GraduationCap size={16} /> 📖 チュートリアル
                      {onboarding.tutorialCompleted && (
                        <span className="btn-mini-done">クリア済</span>
                      )}
                    </button>
                    <button
                      className="btn btn-gift-home"
                      data-testid="home-gift-btn"
                      onClick={() => setGiftBoxOpen(true)}
                    >
                      <Gift size={16} /> 🎁 プレゼント
                      {unclaimedGifts.length > 0 && (
                        <span className="nav-gift-badge">{unclaimedGifts.length}</span>
                      )}
                    </button>
                    <button className="btn btn-primary" onClick={() => setMode('cpu')}>
                      <Swords size={16} /> CPUアリーナ（練習・コイン稼ぎ）
                    </button>
                    <button className="btn btn-gold" onClick={() => setMode('tower')}>
                      <Crown size={16} />{' '}
                      {profile.spiralTowerRun
                        ? `螺旋の塔を再開 (${profile.spiralTowerRun.wins + 1}F)`
                        : '螺旋の塔（本気NPC 5連戦）'}
                    </button>
                    <button className="btn btn-emerald" onClick={() => setMode('pvp')}>
                      <Globe size={16} /> オンライン1vs1対戦
                    </button>
                    <button className="btn" onClick={() => setMode('shop')}>
                      <PackageOpen size={16} /> パック開封 (
                      {totalPackTickets > 0
                        ? `🎟️${totalPackTickets}パック / ${profile.coins}コイン`
                        : `${profile.coins}コイン`}
                      )
                    </button>
                    <button className="btn" onClick={() => setMode('deck')}>
                      <Layers size={16} /> デッキを組む
                    </button>
                    <button
                      type="button"
                      className="btn"
                      data-testid="home-settings-btn"
                      onClick={() => setSettingsOpen(true)}
                    >
                      <Settings size={16} /> ⚙️ 設定
                    </button>
                  </div>
                </div>

                {/* Featured Signature Cards */}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <CardView card={CARD_MAP['red_u05']} />
                  <CardView card={CARD_MAP['black_s05']} />
                </div>
              </div>

              {/* 6 Classes Showcase */}
              <h3 style={{ margin: '0 0 12px', fontSize: 16, color: '#cbd5e1' }}>
                6大クラス ＆ 全{ALL_CARDS.length}種のカードプール
              </h3>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: 12,
                }}
              >
                {BASE_COLORS.map((col) => {
                  const meta = COLOR_META[col];
                  const count = ALL_CARDS.filter((c) => c.color === col).length;
                  return (
                    <div
                      key={col}
                      className="glass-panel"
                      style={{
                        padding: 15,
                        borderTop: `4px solid ${meta.hex}`,
                        background: 'rgba(15,23,42,0.85)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: 6,
                        }}
                      >
                        <strong style={{ color: meta.hex, fontSize: 15 }}>
                          {meta.className}
                        </strong>
                        <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>
                          {meta.label} / {count}種
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                        {meta.role}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* CPU LOBBY */}
          {mode === 'cpu' && (
            <CpuLobby
              profile={profile}
              onSelectDeck={(deckId) =>
                updateProfile({ ...profile, activeDeckId: deckId })
              }
              onStartBattle={(opp, deck) => startCpuBattle(opp, deck)}
              onOpenSpiralTower={() => setMode('tower')}
            />
          )}

          {/* SPIRAL TOWER */}
          {mode === 'tower' && (
            <SpiralTowerView
              profile={profile}
              recentOutcome={towerOutcome}
              onDismissOutcome={() => setTowerOutcome(null)}
              onSelectDeck={(deckId) =>
                updateProfile({ ...profile, activeDeckId: deckId })
              }
              onUpdateProfile={updateProfile}
              onStartFloorBattle={(opp, deck, floor) => startCpuBattle(opp, deck, floor)}
              onOutcomeProduced={(outcome) => setTowerOutcome(outcome)}
            />
          )}

          {/* ONLINE PVP LOBBY */}
          {mode === 'pvp' && (
            <PvPLobby
              key={accountResetEpoch}
              profile={profile}
              confirmTurnEnd={settings.confirmTurnEnd}
              onUpdateProfile={updateProfile}
              onRecordResult={(won, coinReward) =>
                setProfile((prev) => {
                  const next: PlayerProfile = {
                    ...prev,
                    wins: prev.wins + (won ? 1 : 0),
                    losses: prev.losses + (won ? 0 : 1),
                    coins: prev.coins + (coinReward ?? (won ? 150 : 40)),
                  };
                  saveProfile(next);
                  return next;
                })
              }
            />
          )}

          {/* DECK BUILDER */}
          {mode === 'deck' && (
            <DeckBuilder profile={profile} onUpdateProfile={updateProfile} />
          )}

          {/* PACK SHOP */}
          {mode === 'shop' && (
            <ShopView
              profile={profile}
              onUpdateProfile={updateProfile}
              onTenPackOpened={() => updateOnboarding(markTenPackOpened(onboarding))}
            />
          )}

          {/* RULES GUIDE */}
          {mode === 'rules' && (
            <div className="page-container" style={{ maxWidth: 900 }}>
              <div className="glass-panel" style={{ padding: 24, lineHeight: 1.75 }}>
                <h2 style={{ marginTop: 0 }}>📘 SOUL ENERGY 公式ルールガイド</h2>
                <h3>1. 勝利条件 ＆ デッキ構築</h3>
                <ul>
                  <li>初期ライフは両者 <strong>{STARTING_LIFE}（上限{MAX_LIFE}）</strong>。回復効果を使っても上限の{MAX_LIFE}を超えて回復することはできません。相手のライフを0以下にすると勝利！</li>
                  <li>山札からカードを引けなくなった（デッキ切れ）プレイヤーは敗北。</li>
                  <li>デッキは<strong>40枚</strong>。全{ALL_CARDS.length}種（6クラス×20種）を自由に混色でき、同名カードは最大<strong>4枚</strong>まで。</li>
                </ul>

                <h3>2. マリガン ＆ ターン進行（アンタップ・凍結ルール）</h3>
                <ul>
                  <li>対戦開始時に5枚ドローし、好きな枚数（0〜5枚）を山札に戻してシャッフル＆同数ドロー（マリガン）。</li>
                  <li>先攻1ターン目は<strong>エナジー0開始・ドローなし</strong>。</li>
                  <li><strong>ターン開始時のアンタップ（起立）＆ ❄ 凍結</strong>：ターン開始時、自分のタップ済みユニットはすべてアンタップ（起立）し召喚酔いが解除されます。<strong>ただし「❄ 凍結（次ターンアンタップ不可）」状態のユニットは、そのターン開始時にはアンタップせずタップ状態のまま維持され、凍結状態が解除されます</strong>（さらに次のターン開始時には通常通りアンタップします）。</li>
                  <li>その後、1ドロー → ターン開始パッシブが発動します。</li>
                </ul>

                <h3>3. 共有「5〜0〜5」エナジーゲージ</h3>
                <ul>
                  <li>エナジーは自分側 <code>5・4・3・2・1</code> — <code>0</code> — 相手側 <code>1・2・3・4・5</code> のシーソー式！</li>
                  <li>コスト C のカードをプレイすると、エナジーが相手側へ C 移動します（相手側5を超えるプレイは不可）。</li>
                  <li>カードの効果（青のエナジー+1/+2など）を全て解決した時点でエナジーが<strong>相手側（0未満）</strong>にあれば、ターン自動終了し、相手はその数値から開始します！</li>
                  <li>エナジー0以上の状態で<strong>「ターン終了（パス）」</strong>を押すと、相手の開始エナジーが<strong>2</strong>になってターン終了します。</li>
                </ul>

                <h3>4. ソウルゾーン・最低ソウル1条件 ＆ 墓地</h3>
                <ul>
                  <li><strong>ソウルチャージ（1ターンに1回）</strong>：手札のカード1枚をソウルゾーンに置き、<strong>1枚ドロー</strong>します。</li>
                  <li><strong>【重要】6色クラスカードの最低ソウル1条件</strong>：赤・青・緑・桃・白・黒の6クラスに属する全てのユニット・スペル・フィールドは、通常プレイ時に<strong>自色のソウルが最低1枚以上</strong>必要です（例：赤コスト1ユニットでも赤ソウル1以上が必要）。高コストカードは「赤2」「青5」「赤7」などさらに多くのソウルを要求します。</li>
                  <li><strong>例外</strong>：キーワード能力<strong>「オーバーフロー (OF)」</strong>による登場や、サモナー（緑）の<strong>ソウルゾーンからの踏み倒し召喚</strong>、ダンサー（桃）の<strong>山札からのリクルート召喚</strong>、ウィザード（黒）の<strong>墓地蘇生</strong>などのカード効果による登場ではコストやソウル条件を無視できます。</li>
                  <li>破壊されたユニットや使用済みスペルは<strong>墓地</strong>へ送られ、ウィザード（黒）の蘇生・参照効果に利用されます。</li>
                </ul>

                <h3>5. バトル場の上限・「バトル場に出す」裁定 ＆ オーバーフロー (OF)</h3>
                <ul>
                  <li><strong>バトル場の上限</strong>：ユニットやフィールドを出すゾーンを<strong>「バトル場」</strong>と呼びます。各プレイヤーのバトル場には、<strong>ユニット最大7体</strong>、<strong>フィールド最大3枚</strong>まで展開できます。</li>
                  <li><strong>【重要裁定】「バトル場に出す」と登場時効果の違い</strong>：
                    <ul>
                      <li><strong>「バトル場に出す」</strong>と書かれた効果（緑のソウル展開・桃の山札リクルート・黒の「インフェルノ・サモン」など）で出たユニットは、<strong>登場時効果が発動しない</strong>。</li>
                      <li>通常のプレイ・OF（<strong>「バトル場に登場させる」</strong>）・<strong>「蘇生する」</strong>（リッチ・ネクロロード・ハデス・ネクロ・リバイブ）で出たユニットは、<strong>登場時効果が発動する</strong>。</li>
                    </ul>
                  </li>
                  <li><strong>オーバーフロー（略称：OF）</strong>：<strong>コストやソウル条件を満たさずにバトル場へ登場させることができるキーワード能力</strong>です。</li>
                  <li>例：青UR「星詠みの大賢者」（コスト5／青ソウル7／パワー20）は、<em>「OF：このターン、自分がカードを5枚以上プレイしていた場合、このカードをバトル場に登場させる。」</em>を持ち、条件達成時に手札から<strong>コスト0・ソウル無視</strong>でOF発動できます（もちろん通常のコスト5＋青ソウル7でもプレイ可能）。</li>
                  <li>画面上部に<strong>「このターンのプレイ枚数」</strong>が常時表示されます。</li>
                </ul>

                <h3>6. タップ／アンタップ戦闘・速攻・パワー0破壊 ＆ 踏み倒しメタ処理順</h3>
                <ul>
                  <li>バトル場に出したターンのユニットは<strong>召喚酔い</strong>となり攻撃不可ですが、<strong>⚡速攻</strong>を持つユニット（固有またはカード効果で付与されたユニット）は出したターンから即座に攻撃できます！</li>
                  <li>アンタップ状態のユニットをタップして攻撃宣言！ 対象は<strong>「相手プレイヤー」</strong>または<strong>「タップ状態の相手ユニット」</strong>のみ（アンタップ状態の相手ユニットには攻撃不可）。</li>
                  <li>防御側にアンタップ状態の<strong>ブロッカー</strong>がいる場合、タップして攻撃を肩代わりできます。</li>
                  <li>ユニット同士のバトルは現在パワー比較（高い方が勝利し低い方を破壊、同値なら相打ち）。</li>
                  <li>デバフ等でユニットの現在パワーが<strong>0以下</strong>になると即座に破壊され墓地へ送られます！</li>
                  <li><strong>⚖️ 踏み倒しメタ（白パッシブ）の解決順</strong>：相手がコストを踏み倒してユニットをバトル場に出したとき（OF・「蘇生する」・緑ソウル展開・桃山札リクルート・「インフェルノ・サモン」など全て対象）、<strong>① 登場時効果が発動する出し方（OF・蘇生）の場合はまず登場時効果を最後まで解決</strong>し、<strong>② その解決後に踏み倒しメタが発動して、そのユニットを持ち主の山札の下に送ります</strong>（「バトル場に出す」の場合は登場時効果が発動せずそのまま山札の下へ送られます／通常のコスト支払いプレイや、ユグドラのソウル軽減による通常プレイは対象外）。</li>
                </ul>

                <h3>7. 6大クラスの特徴</h3>
                <ul>
                  {BASE_COLORS.map((col) => {
                    const meta = COLOR_META[col];
                    return (
                      <li key={col}>
                        <strong style={{ color: meta.hex }}>
                          {meta.className}（{meta.jpColor} / {meta.label}）
                        </strong>
                        ：{meta.role}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}
        </>
      )}

      {/* OFFICIAL GIFT BOX MODAL */}
      {giftBoxOpen && (
        <GiftBoxModal
          claimedRecords={claimedGifts}
          tutorialCompleted={onboarding.tutorialCompleted}
          onClaimGift={handleClaimGift}
          onClaimAll={handleClaimAllGifts}
          onOpenShop={() => {
            setCpuMatch(null);
            setMode('shop');
          }}
          onClose={() => setGiftBoxOpen(false)}
        />
      )}
        </>
      )}

      {/* GAME SETTINGS MODAL (Accessible from Title Screen, Top Nav, and Home) */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          isOnTitleScreen={mode === 'title'}
          onUpdateSettings={handleUpdateSettings}
          onReturnToTitle={handleReturnToTitle}
          onDeleteAccount={handleDeleteAccount}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
