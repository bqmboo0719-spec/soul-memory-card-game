import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Coins,
  Crown,
  Flag,
  Flame,
  Lock,
  PackageOpen,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Trophy,
  Zap,
} from 'lucide-react';
import { CpuOpponent } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import { COLOR_META } from '../../shared/types';
import { soundEngine } from '../audio/sound';
import { PACK_PRICE, PlayerProfile } from '../store/collection';
import {
  getSpiralTowerReward,
  getTowerOpponentById,
  retireSpiralTowerRun,
  SPIRAL_TOWER_ENTRY_FEE,
  SPIRAL_TOWER_FLOORS,
  SPIRAL_TOWER_REWARDS,
  SpiralTowerOutcome,
  startSpiralTowerRun,
} from '../store/spiralTower';
import { CardView } from './CardView';
import { OpeningPackItem, PackOpeningModal } from './PackOpeningModal';

interface SpiralTowerViewProps {
  profile: PlayerProfile;
  recentOutcome: SpiralTowerOutcome | null;
  onDismissOutcome: () => void;
  onSelectDeck: (deckId: string) => void;
  onUpdateProfile: (next: PlayerProfile) => void;
  onStartFloorBattle: (opponent: CpuOpponent, deckCards: string[], floor: number) => void;
  onOutcomeProduced?: (outcome: SpiralTowerOutcome) => void;
}

export const SpiralTowerView: React.FC<SpiralTowerViewProps> = ({
  profile,
  recentOutcome,
  onDismissOutcome,
  onSelectDeck,
  onUpdateProfile,
  onStartFloorBattle,
  onOutcomeProduced,
}) => {
  const [entryError, setEntryError] = useState<string | null>(null);
  const [isPackModalOpen, setIsPackModalOpen] = useState<boolean>(false);
  const [packModalStartIndex, setPackModalStartIndex] = useState<number>(0);
  const [packsOpened, setPacksOpened] = useState<boolean>(false);

  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0];
  const deckValidation = validateDeck(activeDeck?.cards ?? []);
  const run = profile.spiralTowerRun;

  // Reset pack opening modal state whenever a new terminal outcome arrives
  useEffect(() => {
    if (recentOutcome && (recentOutcome.status === 'cleared' || recentOutcome.status === 'defeated')) {
      setIsPackModalOpen(false);
      setPackModalStartIndex(0);
      setPacksOpened(false);
      if (recentOutcome.status === 'cleared') {
        soundEngine.playSe('victory');
      }
    }
  }, [recentOutcome]);

  const handleStartRun = () => {
    if (!activeDeck) return;
    const res = startSpiralTowerRun(profile, activeDeck.id);
    if (!res.ok) {
      setEntryError(res.error);
      return;
    }
    setEntryError(null);
    soundEngine.playSe('playOverflow');
    onDismissOutcome();
    onUpdateProfile(res.nextProfile);
  };

  const handleChallengeNextFloor = () => {
    if (!run) return;
    const floor = run.wins + 1;
    const oppId = run.opponentIds[run.wins];
    const opponent = getTowerOpponentById(oppId);
    if (!opponent) return;
    soundEngine.playSe('select');
    onDismissOutcome();
    onStartFloorBattle(opponent, run.deckCards, floor);
  };

  const handleRetireRun = () => {
    if (!run) return;
    const currentReward = getSpiralTowerReward(run.wins);
    const ok = window.confirm(
      `現在の到達報酬（${run.wins}勝：${currentReward.coins}コイン${
        currentReward.packs > 0 ? `＋ランダムパック${currentReward.packs}個` : ''
      }）を受け取って螺旋の塔を終了しますか？`
    );
    if (!ok) return;
    const res = retireSpiralTowerRun(profile);
    if (!res) return;
    onUpdateProfile(res.nextProfile);
    if (onOutcomeProduced) {
      onOutcomeProduced(res.outcome);
    }
  };

  const openRewardPackTheater = (startIndex = 0) => {
    setPackModalStartIndex(startIndex);
    setIsPackModalOpen(true);
  };

  const hasEnoughCoins = profile.coins >= SPIRAL_TOWER_ENTRY_FEE;
  const currentFloor = run ? run.wins + 1 : 1;
  const currentOpponent = run ? getTowerOpponentById(run.opponentIds[run.wins]) : undefined;
  const currentGuaranteedReward = run ? getSpiralTowerReward(run.wins) : null;
  const nextWinReward = run ? getSpiralTowerReward(run.wins + 1) : null;

  const isTerminalOutcome =
    recentOutcome !== null &&
    (recentOutcome.status === 'cleared' || recentOutcome.status === 'defeated');

  return (
    <div className="page-container spiral-tower-page">
      {/* HEADER BAR */}
      <div className="glass-panel tower-hero-header">
        <div>
          <div className="tower-kicker font-display">
            <Crown size={14} /> HIGH-STAKES EVENT // 本気NPC 5連戦・高報酬イベント
          </div>
          <h2 style={{ margin: '4px 0 6px', fontSize: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Flame size={22} color="#fbbf24" />
            螺旋の塔（全5層・本気NPC 5連戦ガントレット）
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1', lineHeight: 1.55 }}>
            参加費 <strong>{SPIRAL_TOWER_ENTRY_FEE}コイン</strong> で挑むハイリスク・ハイリターンの高報酬イベント！
            通常CPUアリーナより強力な<strong>本気構築（UR・SR満載）の6クラスNPC</strong>からランダムに選ばれる5体を撃破し、頂上制覇の豪華報酬を掴み取れ！
          </p>
        </div>

        <div className="tower-record-pills">
          <div className="tower-stat-chip">
            <Trophy size={15} color="#fde047" />
            <span>完全制覇</span>
            <strong style={{ color: '#fde047' }}>{profile.spiralTowerClears}回</strong>
          </div>
          <div className="tower-stat-chip">
            <Award size={15} color="#38bdf8" />
            <span>最高連勝</span>
            <strong style={{ color: '#38bdf8' }}>{profile.spiralTowerBestWins}勝</strong>
          </div>
          <span className="coin-pill">
            <Coins size={15} /> {profile.coins.toLocaleString()} コイン
          </span>
        </div>
      </div>

      {/* FLOOR CLEARED CELEBRATION TOAST */}
      {run && recentOutcome?.status === 'advanced' && (
        <div className="tower-advance-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle2 size={20} color="#34d399" />
            <div>
              <strong>
                第{recentOutcome.clearedFloor}層 突破！（現在 {recentOutcome.wins}連勝中）
              </strong>
              <div style={{ fontSize: 12, color: '#cbd5e1' }}>
                保証報酬が「{getSpiralTowerReward(recentOutcome.wins).coins}コイン
                {getSpiralTowerReward(recentOutcome.wins).packs > 0
                  ? ` ＋ ランダムパック${getSpiralTowerReward(recentOutcome.wins).packs}個`
                  : ''}
                」にランクアップ！ 次は第{recentOutcome.nextFloor}層です。
              </div>
            </div>
          </div>
          <button className="btn btn-sm" onClick={onDismissOutcome}>
            OK
          </button>
        </div>
      )}

      {/* MAIN BODY: EITHER ACTIVE CLIMB OR ENTRY SCREEN */}
      {run && currentOpponent && currentGuaranteedReward && nextWinReward ? (
        <div className="tower-active-grid">
          {/* LEFT: 5-FLOOR VERTICAL STEPPED TOWER VISUAL */}
          <div className="glass-panel tower-ladder-panel">
            <div className="tower-panel-title">
              <Sparkles size={16} color="#c084fc" />
              <span>螺旋の塔 進行状況（{run.wins} / {SPIRAL_TOWER_FLOORS} 勝）</span>
            </div>

            <div className="tower-floor-list">
              {[4, 3, 2, 1, 0].map((floorIdx) => {
                const floorNum = floorIdx + 1;
                const opp = getTowerOpponentById(run.opponentIds[floorIdx]);
                const oppMeta = opp ? COLOR_META[opp.accentColor] : COLOR_META.red;
                const winReward = getSpiralTowerReward(floorNum);
                const status: 'cleared' | 'current' | 'locked' =
                  floorIdx < run.wins
                    ? 'cleared'
                    : floorIdx === run.wins
                    ? 'current'
                    : 'locked';

                return (
                  <div
                    key={floorNum}
                    className={`tower-floor-step is-${status}`}
                    style={
                      status === 'current'
                        ? { borderColor: oppMeta.hex, boxShadow: `0 0 22px ${oppMeta.glow}` }
                        : undefined
                    }
                  >
                    <div className="tower-floor-badge font-display">
                      {floorNum === 5 ? '5F 頂上' : `${floorNum}F`}
                    </div>

                    <div className="tower-floor-body">
                      {status === 'cleared' && opp && (
                        <>
                          <div className="tower-floor-status cleared">
                            <CheckCircle2 size={13} /> 撃破済み
                          </div>
                          <div className="tower-floor-opp-name">
                            <span
                              className="tower-color-dot"
                              style={{ background: oppMeta.hex }}
                            />
                            {opp.name}
                          </div>
                        </>
                      )}

                      {status === 'current' && opp && (
                        <>
                          <div className="tower-floor-status current">
                            <Swords size={13} /> NEXT BATTLE
                          </div>
                          <div className="tower-floor-opp-name">
                            <span
                              className="tower-color-dot"
                              style={{ background: oppMeta.hex }}
                            />
                            {opp.name}
                            <span className="tower-floor-class-tag" style={{ color: oppMeta.hex }}>
                              {opp.title}
                            </span>
                          </div>
                        </>
                      )}

                      {status === 'locked' && (
                        <>
                          <div className="tower-floor-status locked">
                            <Lock size={12} /> 未到達
                          </div>
                          <div className="tower-floor-opp-name locked-text">
                            ？？？ （ランダムライバル）
                          </div>
                        </>
                      )}
                    </div>

                    <div className="tower-floor-reward-chip">
                      <span style={{ color: '#fde68a' }}>
                        <Coins size={12} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                        {winReward.coins.toLocaleString()}
                      </span>
                      {winReward.packs > 0 && (
                        <span style={{ color: '#c084fc', fontWeight: 800 }}>
                          +{winReward.packs}パック
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT: NEXT OPPONENT PREVIEW & ACTION PANEL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              className="glass-panel tower-next-opponent-card"
              style={{
                borderColor: COLOR_META[currentOpponent.accentColor].hex,
                boxShadow: `0 10px 30px rgba(0,0,0,0.45), inset 0 0 36px ${COLOR_META[
                  currentOpponent.accentColor
                ].glow.replace('0.55', '0.16')}`,
              }}
            >
              <div className="tower-next-header">
                <span className="tower-floor-pill font-display">
                  第{currentFloor}層 / 全{SPIRAL_TOWER_FLOORS}層
                  {currentFloor === 5 ? ' — FINAL FLOOR' : ''}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 900,
                    padding: '3px 9px',
                    borderRadius: 6,
                    background: 'rgba(15,23,42,0.85)',
                    color: COLOR_META[currentOpponent.accentColor].hex,
                    border: `1px solid ${COLOR_META[currentOpponent.accentColor].hex}`,
                  }}
                >
                  {currentOpponent.difficulty} // {currentOpponent.title}
                </span>
              </div>

              <h3 style={{ margin: '10px 0 6px', fontSize: 23 }}>{currentOpponent.name}</h3>
              <p style={{ margin: '0 0 16px', fontSize: 13.5, color: '#e2e8f0', lineHeight: 1.6 }}>
                {currentOpponent.description}
              </p>

              <div className="tower-locked-deck-row">
                <Shield size={14} color="#38bdf8" />
                <span>挑戦デッキ（固定）:</span>
                <strong>{run.deckName}</strong>
                <span style={{ color: '#94a3b8' }}>({run.deckCards.length}枚)</span>
              </div>

              {/* CURRENT GUARANTEED VS NEXT REWARD */}
              <div className="tower-reward-preview-grid">
                <div className="tower-reward-box">
                  <div className="tower-reward-box-label">
                    現在の保証報酬（{run.wins}勝）
                  </div>
                  <div className="tower-reward-box-val">
                    <Coins size={15} color="#fde047" /> {currentGuaranteedReward.coins.toLocaleString()} コイン
                    {currentGuaranteedReward.packs > 0 && (
                      <span className="tower-pack-pill">
                        <PackageOpen size={13} /> パック ×{currentGuaranteedReward.packs}
                      </span>
                    )}
                  </div>
                </div>

                <div className="tower-reward-box next-tier">
                  <div className="tower-reward-box-label">
                    第{currentFloor}層 勝利でランクアップ！（{run.wins + 1}勝）
                  </div>
                  <div className="tower-reward-box-val">
                    <Coins size={15} color="#fde047" /> {nextWinReward.coins.toLocaleString()} コイン
                    {nextWinReward.packs > 0 && (
                      <span className="tower-pack-pill highlight">
                        <PackageOpen size={13} /> パック ×{nextWinReward.packs}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
                <button
                  className="btn btn-gold tower-challenge-btn"
                  onClick={handleChallengeNextFloor}
                >
                  <Swords size={18} />
                  {run.wins > 0
                    ? `次の階層へ挑む（第${currentFloor}層に挑戦する）`
                    : `第${currentFloor}層に挑戦する`}
                </button>

                <button className="btn btn-sm tower-retire-btn" onClick={handleRetireRun}>
                  <Flag size={13} /> 挑戦をリタイアして現在報酬を受け取る
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ENTRY SCREEN */
        <div className="tower-entry-grid">
          {/* LEFT: ENTRY & RULES PANEL */}
          <div className="glass-panel tower-entry-panel">
            <div className="tower-panel-title">
              <Swords size={17} color="#fbbf24" />
              <span>螺旋の塔 エントリー</span>
            </div>

            <ul className="tower-rules-list">
              <li>
                <strong>参加費：</strong>
                <span style={{ color: '#fde68a', fontWeight: 800 }}>
                  {SPIRAL_TOWER_ENTRY_FEE} コイン
                </span>
                （挑戦開始時に消費）
              </li>
              <li>
                <strong>形式：</strong>
                1F → 2F → 3F → 4F → 5F頂上の<strong>本気NPC 5連戦</strong>。通常CPUアリーナより強力なフルパワー6クラスNPCからランダムに5体（重複なし）が選出されます。まずは通常アリーナ＆パック開封でデッキを強化して挑もう！
              </li>
              <li>
                <strong>敗退ルール：</strong>
                1度でも敗北するとその時点で<strong>敗退で中断</strong>となり、到達した勝利数に応じた報酬を獲得します。
              </li>
              <li>
                <strong>完全制覇報酬：</strong>
                5連勝達成で
                <strong style={{ color: '#fde047' }}> 1,200コイン ＋ ランダムパック4個</strong>
                （20枚）を即座に獲得！
              </li>
              <li>
                <strong>途中保存：</strong>
                登頂中の進行状況は自動保存されるため、ページを再読み込みしても続きから再開できます。
              </li>
            </ul>

            <div className="tower-deck-selector-box">
              <label
                htmlFor="tower-deck-select"
                style={{ fontSize: 12.5, color: '#cbd5e1', fontWeight: 800, display: 'block', marginBottom: 6 }}
              >
                挑戦に使用するデッキ（挑戦中は固定）
              </label>
              <select
                id="tower-deck-select"
                className="select-field"
                style={{ width: '100%' }}
                value={activeDeck?.id ?? ''}
                onChange={(e) => {
                  setEntryError(null);
                  onSelectDeck(e.target.value);
                }}
              >
                {profile.decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.cards.length}/40)
                  </option>
                ))}
              </select>

              {!deckValidation.valid && (
                <div className="tower-warning-msg">
                  ⚠ デッキが40枚ルールを満たしていません: {deckValidation.errors[0]}
                </div>
              )}
              {!hasEnoughCoins && (
                <div className="tower-warning-msg">
                  ⚠ コインが不足しています（必要: {SPIRAL_TOWER_ENTRY_FEE}コイン / 所持: {profile.coins}コイン）。通常CPUバトルやPvPでコインを集めよう！
                </div>
              )}
              {entryError && <div className="tower-warning-msg">⚠ {entryError}</div>}
            </div>

            <button
              className="btn btn-gold tower-challenge-btn"
              disabled={!hasEnoughCoins || !deckValidation.valid || !activeDeck}
              onClick={handleStartRun}
            >
              <Flame size={18} />
              {SPIRAL_TOWER_ENTRY_FEE} コインで螺旋の塔に挑む
            </button>
          </div>

          {/* RIGHT: FULL 0~5 WINS REWARD TABLE */}
          <div className="glass-panel tower-reward-table-panel">
            <div className="tower-panel-title">
              <Trophy size={17} color="#fde047" />
              <span>報酬テーブル（0勝〜5連勝）</span>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#94a3b8' }}>
              3勝以上で黒字転換！ ランダムパックは全ブースタープールから抽選されます（1パック={PACK_PRICE}コイン相当・5枚入り・R以上1枚確定）。
            </p>

            <div className="tower-reward-rows">
              {SPIRAL_TOWER_REWARDS.map((tier) => {
                const isProfit = tier.wins >= 3;
                const isGrand = tier.wins === 5;
                const totalValue = tier.coins + tier.packs * PACK_PRICE;
                const net = totalValue - SPIRAL_TOWER_ENTRY_FEE;

                return (
                  <div
                    key={tier.wins}
                    className={`tower-reward-row ${isGrand ? 'is-grand' : isProfit ? 'is-profit' : ''}`}
                  >
                    <div className="tower-reward-tier-label">
                      <span className="tower-tier-wins">{tier.label}</span>
                      <span className="tower-tier-sub">{tier.subLabel}</span>
                    </div>

                    <div className="tower-reward-tier-prizes">
                      <span className="tower-prize-coins">
                        <Coins size={14} color="#fde047" /> {tier.coins.toLocaleString()} コイン
                      </span>
                      <span
                        className={`tower-prize-packs ${tier.packs > 0 ? 'has-packs' : ''}`}
                      >
                        <PackageOpen size={13} /> パック {tier.packs}個
                      </span>
                    </div>

                    <div className="tower-reward-tier-meta">
                      {tier.highlight && (
                        <span className={`tower-tier-badge ${isGrand ? 'grand' : ''}`}>
                          {tier.highlight}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: net >= 0 ? '#34d399' : '#94a3b8',
                        }}
                      >
                        {net >= 0 ? `+${net.toLocaleString()}相当` : `${net.toLocaleString()}相当`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RESULT & INTERACTIVE REWARD PACK OPENING MODAL */}
      {isTerminalOutcome && recentOutcome && (
        <div className="modal-backdrop">
          <div
            className={`modal-card tower-result-modal ${
              recentOutcome.status === 'cleared' ? 'is-cleared' : 'is-defeated'
            }`}
          >
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 48, marginBottom: 4 }}>
                {recentOutcome.status === 'cleared' ? '👑' : '💀'}
              </div>
              <div
                className="font-display"
                style={{
                  fontSize: 12,
                  letterSpacing: '0.16em',
                  fontWeight: 900,
                  color: recentOutcome.status === 'cleared' ? '#fde047' : '#fb7185',
                }}
              >
                {recentOutcome.status === 'cleared'
                  ? 'SPIRAL TOWER CONQUERED!'
                  : recentOutcome.retired
                  ? 'SPIRAL TOWER RETIRED'
                  : 'SPIRAL TOWER RUN ENDED'}
              </div>
              <h2
                style={{
                  margin: '4px 0 6px',
                  fontSize: 28,
                  color: recentOutcome.status === 'cleared' ? '#fef08a' : '#f8fafc',
                }}
              >
                {recentOutcome.status === 'cleared'
                  ? '螺旋の塔 完全制覇！（5連勝）'
                  : recentOutcome.retired
                  ? `リタイア終了（${recentOutcome.wins}勝）`
                  : `第${recentOutcome.failedFloor}層で敗退（${recentOutcome.wins}勝）`}
              </h2>
              <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1' }}>
                {recentOutcome.status === 'cleared'
                  ? `全5層の強敵を撃破しました！（通算制覇 ${recentOutcome.totalClears}回目）`
                  : `最終到達勝数「${recentOutcome.wins}勝」の報酬を獲得しました。`}
              </p>
            </div>

            {/* EARNED REWARDS SUMMARY PILLS */}
            <div className="tower-result-prizes">
              <div className="tower-result-coin-pill">
                <Coins size={18} /> +{recentOutcome.rewardCoins.toLocaleString()} コイン獲得！
              </div>
              {recentOutcome.rewardPacks.length > 0 && (
                <div className="tower-result-pack-pill">
                  <PackageOpen size={18} /> ランダムパック {recentOutcome.rewardPacks.length}個獲得！（計
                  {recentOutcome.rewardPacks.length * 5}枚）
                </div>
              )}
            </div>

            {/* INTERACTIVE REWARD PACK OPENING STAGE */}
            {recentOutcome.rewardPacks.length > 0 && (
              <div className="tower-reward-packs-stage">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 14, color: '#fef08a' }}>
                    <Sparkles size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    {packsOpened
                      ? `報酬パック開封結果（全${recentOutcome.rewardPacks.length}パック）`
                      : `報酬パック（${recentOutcome.rewardPacks.length}個）を受け取りました！`}
                  </div>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={() => openRewardPackTheater(0)}
                  >
                    <Zap size={14} />
                    {packsOpened
                      ? 'パック開封演出をもう一度見る'
                      : `報酬パックを開封する（${recentOutcome.rewardPacks.length}パック）`}
                  </button>
                </div>

                {!packsOpened ? (
                  <>
                    <div className="tower-sealed-packs-grid">
                      {recentOutcome.rewardPacks.map((pack, pIdx) => (
                        <button
                          key={`${pack.packType}_${pIdx}`}
                          type="button"
                          className="tower-sealed-pack-card"
                          style={{
                            background: pack.gradient,
                            borderColor: pack.border,
                          }}
                          onClick={() => openRewardPackTheater(pIdx)}
                        >
                          <span
                            className="font-display"
                            style={{
                              fontSize: 10.5,
                              fontWeight: 900,
                              color: '#fef08a',
                              letterSpacing: '0.08em',
                            }}
                          >
                            PACK {pIdx + 1} / {recentOutcome.rewardPacks.length}
                          </span>
                          <PackageOpen size={28} color="#fde047" />
                          <span style={{ fontWeight: 900, fontSize: 13 }}>{pack.packName}</span>
                          <span style={{ fontSize: 10.5, color: '#e2e8f0' }}>
                            クリックで開封演出へ
                          </span>
                        </button>
                      ))}
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-gold"
                        style={{ padding: '10px 24px', fontSize: 14, fontWeight: 900 }}
                        onClick={() => openRewardPackTheater(0)}
                      >
                        <Sparkles size={16} /> まとめてパック開封演出を開始する（
                        {recentOutcome.rewardPacks.length}パック）
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="tower-pack-groups">
                    {recentOutcome.rewardPacks.map((pack, pIdx) => (
                      <div
                        key={`${pack.packType}_${pIdx}`}
                        className="tower-pack-group"
                        style={{ borderColor: pack.border }}
                      >
                        <div
                          className="tower-pack-group-header"
                          style={{ background: pack.gradient }}
                        >
                          <span className="font-display" style={{ fontSize: 11, fontWeight: 900 }}>
                            PACK {pIdx + 1} / {recentOutcome.rewardPacks.length}
                          </span>
                          <span style={{ fontWeight: 800, fontSize: 13 }}>{pack.packName}</span>
                        </div>

                        <div className="tower-pack-cards-row">
                          {pack.pulled.map((item, cIdx) => (
                            <div key={`${item.card.id}_${pIdx}_${cIdx}`}>
                              <CardView
                                card={item.card}
                                size="compact"
                                ownedBadge={`所持 ${item.newCount}`}
                                inspectRequest={{
                                  ownedCount: item.newCount,
                                  isNew: item.isNew,
                                }}
                              />
                              <div
                                style={{
                                  marginTop: 5,
                                  fontSize: 11,
                                  fontWeight: 900,
                                  textAlign: 'center',
                                  color: item.isNew ? '#fde047' : '#94a3b8',
                                }}
                              >
                                {item.isNew ? '★ NEW!' : `通算 ${item.newCount}枚目`}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
              <button className="btn btn-gold" onClick={onDismissOutcome}>
                螺旋の塔トップへ戻る
              </button>
            </div>
          </div>
        </div>
      )}

      {/* THEATRICAL PACK OPENING MODAL FOR SPIRAL TOWER REWARD PACKS */}
      {isTerminalOutcome &&
        recentOutcome &&
        isPackModalOpen &&
        recentOutcome.rewardPacks.length > 0 && (
          <PackOpeningModal
            key={`tower_packs_${recentOutcome.rewardPacks.length}_${packModalStartIndex}`}
            packs={recentOutcome.rewardPacks.map(
              (pack): OpeningPackItem => ({
                packType: pack.packType,
                packName: pack.packName,
                shortName: pack.shortName,
                subtitle: '螺旋の塔 報酬パック（5枚封入・5枚目 R 以上確定！）',
                gradient: pack.gradient,
                border: pack.border,
                pulled: pack.pulled,
              })
            )}
            contextLabel={
              recentOutcome.status === 'cleared'
                ? '螺旋の塔 完全制覇報酬'
                : '螺旋の塔 到達報酬'
            }
            initialPackIndex={packModalStartIndex}
            onClose={() => {
              setIsPackModalOpen(false);
              setPacksOpened(true);
            }}
          />
        )}
    </div>
  );
};
