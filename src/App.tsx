import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Coins,
  Crown,
  Globe,
  Home,
  Layers,
  Music,
  PackageOpen,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { chooseCpuAction } from '../shared/ai';
import { ALL_CARDS, CARD_MAP, CpuOpponent } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import { BASE_COLORS, COLOR_META, GameAction, GameState, MAX_LIFE, STARTING_LIFE } from '../shared/types';
import { AudioSettings, soundEngine } from './audio/sound';
import { BattleBoard } from './components/BattleBoard';
import { CardView } from './components/CardView';
import { CpuLobby } from './components/CpuLobby';
import { DeckBuilder } from './components/DeckBuilder';
import { PvPLobby } from './components/PvPLobby';
import { ShopView } from './components/ShopView';
import { SpiralTowerView } from './components/SpiralTowerView';
import {
  getCollectionStats,
  loadProfile,
  PlayerProfile,
  saveProfile,
} from './store/collection';
import {
  resolveSpiralTowerMatch,
  SPIRAL_TOWER_FLOORS,
  SpiralTowerOutcome,
} from './store/spiralTower';

type NavPage = 'home' | 'cpu' | 'tower' | 'pvp' | 'deck' | 'shop' | 'rules';

export const App: React.FC = () => {
  const [page, setPage] = useState<NavPage>('home');
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() =>
    soundEngine.getSettings()
  );

  useEffect(() => {
    return soundEngine.subscribe(setAudioSettings);
  }, []);

  // CPU Battle state (shared by standard CPU battles and Spiral Tower floors)
  const [cpuMatch, setCpuMatch] = useState<{
    opponent: CpuOpponent;
    playerDeck: string[];
    state: GameState;
    rewardClaimed: boolean;
    towerFloor?: number;
  } | null>(null);
  const [towerOutcome, setTowerOutcome] = useState<SpiralTowerOutcome | null>(null);
  const [cpuError, setCpuError] = useState<string | null>(null);
  const cpuTimerRef = useRef<number | null>(null);

  // Warm Pokemon-Town BGM outside battles; automatically yields to Battle / Spiral Tower BGM during matches
  useEffect(() => {
    if (cpuMatch) {
      soundEngine.stopLobbyBgm();
    } else {
      soundEngine.startLobbyBgm();
    }
  }, [cpuMatch !== null]);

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

    if (!cpuNeedsAct) return;

    const delay = state.phase === 'mulligan' ? 200 : 520;
    cpuTimerRef.current = window.setTimeout(() => {
      setCpuMatch((prev) => {
        if (!prev) return prev;
        const aiAction = chooseCpuAction(prev.state, 1);
        if (!aiAction) return prev;
        const res = applyAction(prev.state, aiAction);
        if (res.error) {
          // Fallback to END_TURN if AI somehow proposed invalid action
          if (prev.state.activePlayer === 1 && prev.state.pendingPrompt === null) {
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

  return (
    <div className="app-shell" onClick={handleUiClickDelegation}>
      {/* TOP NAVIGATION */}
      <header className="top-nav">
        <div
          className="brand-logo font-display"
          onClick={() => {
            setCpuMatch(null);
            setPage('home');
          }}
        >
          <Sparkles size={20} color="#38bdf8" />
          SOUL ENERGY TCG
        </div>

        <nav className="nav-tabs">
          <button
            className={`nav-tab ${page === 'home' && !cpuMatch ? 'active' : ''}`}
            onClick={() => {
              setCpuMatch(null);
              setPage('home');
            }}
          >
            <Home size={15} /> ホーム
          </button>
          <button
            className={`nav-tab ${
              (page === 'cpu' && !cpuMatch) || (cpuMatch && !cpuMatch.towerFloor) ? 'active' : ''
            }`}
            onClick={() => {
              setCpuMatch(null);
              setPage('cpu');
            }}
          >
            <Bot size={15} /> CPUバトル
          </button>
          <button
            className={`nav-tab nav-tab-tower ${
              (page === 'tower' && !cpuMatch) || Boolean(cpuMatch?.towerFloor) ? 'active' : ''
            }`}
            onClick={() => {
              setCpuMatch(null);
              setPage('tower');
            }}
          >
            <Crown size={15} color="#fde047" /> 螺旋の塔
            {profile.spiralTowerRun && (
              <span className="nav-tower-badge">{profile.spiralTowerRun.wins + 1}F</span>
            )}
          </button>
          <button
            className={`nav-tab ${page === 'pvp' && !cpuMatch ? 'active' : ''}`}
            onClick={() => {
              setCpuMatch(null);
              setPage('pvp');
            }}
          >
            <Globe size={15} /> オンラインPvP
          </button>
          <button
            className={`nav-tab ${page === 'deck' && !cpuMatch ? 'active' : ''}`}
            onClick={() => {
              setCpuMatch(null);
              setPage('deck');
            }}
          >
            <Layers size={15} /> デッキ構築
          </button>
          <button
            className={`nav-tab ${page === 'shop' && !cpuMatch ? 'active' : ''}`}
            onClick={() => {
              setCpuMatch(null);
              setPage('shop');
            }}
          >
            <PackageOpen size={15} /> パックショップ
          </button>
          <button
            className={`nav-tab ${page === 'rules' && !cpuMatch ? 'active' : ''}`}
            onClick={() => {
              setCpuMatch(null);
              setPage('rules');
            }}
          >
            <BookOpen size={15} /> ルール
          </button>
        </nav>

        <div className="nav-status">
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
          <span className="coin-pill">
            <Coins size={15} /> {profile.coins}
          </span>
        </div>
      </header>

      {/* ACTIVE CPU / SPIRAL TOWER BATTLE SCREEN */}
      {cpuMatch ? (
        <BattleBoard
          state={cpuMatch.state}
          viewerId={0}
          mode="cpu"
          bgmTrack={cpuMatch.towerFloor ? 'tower' : 'battle'}
          rewardCoins={cpuMatch.towerFloor ? undefined : cpuMatch.opponent.rewardCoins}
          eventBadge={
            cpuMatch.towerFloor
              ? `🏰 螺旋の塔 第${cpuMatch.towerFloor}層 / 全${SPIRAL_TOWER_FLOORS}層（本気NPC）`
              : undefined
          }
          resultBanner={
            cpuMatch.towerFloor
              ? cpuMatch.state.winner === 0
                ? cpuMatch.towerFloor >= SPIRAL_TOWER_FLOORS
                  ? '👑 螺旋の塔 完全制覇！（5連勝達成）豪華報酬を受け取ろう！'
                  : `✨ 第${cpuMatch.towerFloor}層 突破！ 第${cpuMatch.towerFloor + 1}層へ進もう！`
                : `💀 第${cpuMatch.towerFloor}層で敗退… 獲得報酬を確認しよう`
              : undefined
          }
          exitLabel={
            cpuMatch.towerFloor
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
              : () => startCpuBattle(cpuMatch.opponent, cpuMatch.playerDeck)
          }
          onExit={() => {
            const wasTower = Boolean(cpuMatch.towerFloor);
            setCpuMatch(null);
            setPage(wasTower ? 'tower' : 'cpu');
          }}
        />
      ) : (
        <>
          {/* HOME */}
          {page === 'home' && (
            <div className="page-container">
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
                    <button className="btn btn-primary" onClick={() => setPage('cpu')}>
                      <Swords size={16} /> CPUアリーナ（練習・コイン稼ぎ）
                    </button>
                    <button className="btn btn-gold" onClick={() => setPage('tower')}>
                      <Crown size={16} />{' '}
                      {profile.spiralTowerRun
                        ? `螺旋の塔を再開 (${profile.spiralTowerRun.wins + 1}F)`
                        : '螺旋の塔（本気NPC 5連戦）'}
                    </button>
                    <button className="btn btn-emerald" onClick={() => setPage('pvp')}>
                      <Globe size={16} /> オンライン1vs1対戦
                    </button>
                    <button className="btn" onClick={() => setPage('shop')}>
                      <PackageOpen size={16} /> パック開封 ({profile.coins}コイン)
                    </button>
                    <button className="btn" onClick={() => setPage('deck')}>
                      <Layers size={16} /> デッキを組む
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
          {page === 'cpu' && (
            <CpuLobby
              profile={profile}
              onSelectDeck={(deckId) =>
                updateProfile({ ...profile, activeDeckId: deckId })
              }
              onStartBattle={(opp, deck) => startCpuBattle(opp, deck)}
              onOpenSpiralTower={() => setPage('tower')}
            />
          )}

          {/* SPIRAL TOWER */}
          {page === 'tower' && (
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
          {page === 'pvp' && (
            <PvPLobby
              profile={profile}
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
          {page === 'deck' && (
            <DeckBuilder profile={profile} onUpdateProfile={updateProfile} />
          )}

          {/* PACK SHOP */}
          {page === 'shop' && (
            <ShopView profile={profile} onUpdateProfile={updateProfile} />
          )}

          {/* RULES GUIDE */}
          {page === 'rules' && (
            <div className="page-container" style={{ maxWidth: 900 }}>
              <div className="glass-panel" style={{ padding: 24, lineHeight: 1.75 }}>
                <h2 style={{ marginTop: 0 }}>📘 SOUL ENERGY 公式ルールガイド</h2>
                <h3>1. 勝利条件 ＆ デッキ構築</h3>
                <ul>
                  <li>初期ライフは両者 <strong>{STARTING_LIFE}（上限{MAX_LIFE}）</strong>。回復効果を使っても上限の{MAX_LIFE}を超えて回復することはできません。相手のライフを0以下にすると勝利！</li>
                  <li>山札からカードを引けなくなった（デッキ切れ）プレイヤーは敗北。</li>
                  <li>デッキは<strong>40枚</strong>。全{ALL_CARDS.length}種（6クラス×20種＋無色1種）を自由に混色でき、同名カードは最大<strong>4枚</strong>まで。</li>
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
                  <li><strong>ソウルチャージ（1ターンに1回）</strong>：手札のカード1枚をソウルゾーンに置き、<strong>1枚ドロー</strong>します。無色カード（「ファイナルフラッシュ」）はソウルゾーンに置いてもソウルは増えません。</li>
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
    </div>
  );
};
