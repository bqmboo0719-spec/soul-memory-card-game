import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  Gamepad2,
  Home,
  Monitor,
  Music,
  Play,
  Settings,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getBgmTrackCredits } from '../assets/bgmTracks';
import { soundEngine } from '../audio/sound';
import {
  DEFAULT_PLAYER_NAME,
  GameSettings,
  GraphicsQuality,
  sanitizePlayerName,
} from '../store/settings';

interface GraphicsQualityOption {
  value: GraphicsQuality;
  label: string;
  tag?: string;
  description: string;
}

export const GRAPHICS_QUALITY_OPTIONS: readonly GraphicsQualityOption[] = [
  {
    value: 'ultra',
    label: '最高',
    tag: 'ULTRA',
    description:
      '最高（Ultra）：最高精細カード描画＋多層ライティング・ホログラム光沢・環境パーティクル・重厚ガラス質感・全エフェクト最大演出',
  },
  {
    value: 'high',
    label: '高',
    tag: 'おすすめ',
    description:
      '高（High / おすすめ・標準）：高精細ネイティブカード描画＋クリアなガラス質感・なめらか演出',
  },
  {
    value: 'medium',
    label: '中',
    description:
      '中（Medium）：鮮明なカード描画を維持しつつ、背景粒子やブラーを軽量化',
  },
  {
    value: 'low',
    label: '低',
    tag: '省電力',
    description:
      '低（Low / 軽量省電力）：ブラー・粒子・発光影をオフにして動作軽快＆バッテリー節約',
  },
];

export interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onDeleteAccount: () => void;
  onReturnToTitle?: () => void;
  isOnTitleScreen?: boolean;
  onClose: () => void;
  initialConfirmDelete?: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onDeleteAccount,
  onReturnToTitle,
  isOnTitleScreen = false,
  onClose,
  initialConfirmDelete = false,
}) => {
  const [nameInput, setNameInput] = useState(settings.playerName);
  const [nameSaved, setNameSaved] = useState(false);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(initialConfirmDelete);
  const [deleteAgreed, setDeleteAgreed] = useState(false);

  useEffect(() => {
    setNameInput(settings.playerName);
  }, [settings.playerName]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDeleteStep) {
          setConfirmDeleteStep(false);
          setDeleteAgreed(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteStep, onClose]);

  useEffect(() => {
    if (!nameSaved || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => setNameSaved(false), 2000);
    return () => window.clearTimeout(timer);
  }, [nameSaved]);

  const handleSavePlayerName = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = sanitizePlayerName(nameInput, DEFAULT_PLAYER_NAME);
    setNameInput(cleaned);
    onUpdateSettings({ playerName: cleaned });
    setNameSaved(true);
  };

  const handleBgmVolumeChange = (val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    soundEngine.setBgmVolume(clamped / 100);
    onUpdateSettings({ bgmVolume: clamped });
  };

  const handleSeVolumeChange = (val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    soundEngine.setSeVolume(clamped / 100);
    onUpdateSettings({ seVolume: clamped });
  };

  const handleToggleBgmMute = () => {
    const nextMuted = !settings.bgmMuted;
    soundEngine.setBgmMuted(nextMuted);
    onUpdateSettings({ bgmMuted: nextMuted });
  };

  const handleToggleSeMute = () => {
    const nextMuted = !settings.seMuted;
    soundEngine.setSeMuted(nextMuted);
    onUpdateSettings({ seMuted: nextMuted });
  };

  const handleTestSe = () => {
    if (settings.seMuted) {
      soundEngine.setSeMuted(false);
      onUpdateSettings({ seMuted: false });
      return;
    }
    soundEngine.playUiClick();
  };

  const handleConfirmDeleteAccount = () => {
    if (!deleteAgreed) return;
    onDeleteAccount();
  };

  const activeQualityOption =
    GRAPHICS_QUALITY_OPTIONS.find((opt) => opt.value === settings.graphicsQuality) ??
    GRAPHICS_QUALITY_OPTIONS[1];
  const bgmCredits = getBgmTrackCredits();

  return (
    <div
      className="modal-backdrop settings-modal-backdrop"
      data-testid="settings-modal"
      role="dialog"
      aria-modal="true"
      aria-label="ゲーム設定"
      onClick={onClose}
    >
      <div
        className="modal-card settings-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header-bar settings-modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={20} color="#38bdf8" />
              設定メニュー
            </h2>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
              音量・ゲーム表示・アカウントデータの管理ができます
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="設定メニューを閉じる"
            onClick={onClose}
          >
            <X size={14} /> 閉じる
          </button>
        </div>

        <div className="settings-sections-scroll">
          {/* 1. SOUND SETTINGS */}
          <section className="settings-section" aria-label="サウンド設定">
            <h3 className="settings-section-title">
              <Volume2 size={16} color="#38bdf8" />
              🔊 サウンド設定
            </h3>

            {/* BGM Volume */}
            <div className="settings-row settings-slider-row">
              <div className="settings-row-info">
                <div className="settings-row-label">
                  <Music size={14} color="#7dd3fc" />
                  <span>BGM 音量</span>
                </div>
                <div className="settings-row-desc">
                  ホーム・通常バトル・螺旋の塔のBGM音量を調整します
                </div>
              </div>
              <div className="settings-volume-controls">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.bgmVolume}
                  aria-label="BGM 音量"
                  data-testid="settings-bgm-slider"
                  className="settings-range"
                  onChange={(e) => handleBgmVolumeChange(Number(e.target.value))}
                />
                <span className="settings-volume-value font-display" data-testid="settings-bgm-value">
                  {settings.bgmVolume}%
                </span>
                <button
                  type="button"
                  className={`audio-toggle-btn ${settings.bgmMuted ? 'muted' : 'active'}`}
                  data-testid="settings-bgm-mute-btn"
                  onClick={handleToggleBgmMute}
                >
                  {settings.bgmMuted ? 'OFF' : 'ON'}
                </button>
              </div>
            </div>

            {/* SE Volume */}
            <div className="settings-row settings-slider-row">
              <div className="settings-row-info">
                <div className="settings-row-label">
                  {settings.seMuted ? (
                    <VolumeX size={14} color="#94a3b8" />
                  ) : (
                    <Volume2 size={14} color="#34d399" />
                  )}
                  <span>効果音（SE）音量</span>
                </div>
                <div className="settings-row-desc">
                  カードプレイ・攻撃・パック開封・ボタン操作の効果音量を調整します
                </div>
              </div>
              <div className="settings-volume-controls">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.seVolume}
                  aria-label="効果音（SE）音量"
                  data-testid="settings-se-slider"
                  className="settings-range"
                  onChange={(e) => handleSeVolumeChange(Number(e.target.value))}
                />
                <span className="settings-volume-value font-display" data-testid="settings-se-value">
                  {settings.seVolume}%
                </span>
                <button
                  type="button"
                  data-no-ui-se="true"
                  className={`audio-toggle-btn ${settings.seMuted ? 'muted' : 'active'}`}
                  data-testid="settings-se-mute-btn"
                  onClick={handleToggleSeMute}
                >
                  {settings.seMuted ? 'OFF' : 'ON'}
                </button>
                <button
                  type="button"
                  data-no-ui-se="true"
                  className="btn btn-sm settings-test-se-btn"
                  data-testid="settings-se-test-btn"
                  onClick={handleTestSe}
                >
                  <Play size={12} /> テスト再生
                </button>
              </div>
            </div>
          </section>

          {/* 2. GAMEPLAY & DISPLAY SETTINGS */}
          <section className="settings-section" aria-label="ゲーム・表示設定">
            <h3 className="settings-section-title">
              <Gamepad2 size={16} color="#a78bfa" />
              🎮 ゲーム・表示設定
            </h3>

            {/* Graphics Quality 4-Tier Segmented Selector */}
            <div className="settings-row settings-graphics-row" data-testid="settings-graphics-row">
              <div className="settings-graphics-top">
                <div className="settings-row-info">
                  <div className="settings-row-label">
                    <Monitor size={14} color="#38bdf8" />
                    <span>グラフィック画質</span>
                    {settings.graphicsQuality === 'ultra' && (
                      <span className="settings-quality-live-pill is-ultra font-display">
                        <Sparkles size={11} /> ULTRA MAX
                      </span>
                    )}
                  </div>
                  <div className="settings-row-desc">
                    変更は即座に反映されます。端末スペックや好みに合わせて4段階から選択できます
                  </div>
                </div>

                <div
                  className="settings-quality-segmented"
                  role="group"
                  aria-label="グラフィック画質"
                  data-testid="settings-graphics-quality-group"
                >
                  {GRAPHICS_QUALITY_OPTIONS.map((opt) => {
                    const isActive = settings.graphicsQuality === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={isActive}
                        data-testid={`settings-graphics-quality-${opt.value}`}
                        data-quality-tier={opt.value}
                        className={`settings-quality-btn is-tier-${opt.value} ${
                          isActive ? 'is-active' : ''
                        }`}
                        onClick={() => onUpdateSettings({ graphicsQuality: opt.value })}
                      >
                        <span className="settings-quality-btn-label">{opt.label}</span>
                        {opt.tag && (
                          <span className="settings-quality-btn-tag">{opt.tag}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`settings-quality-helper is-tier-${activeQualityOption.value}`}
                data-testid="settings-graphics-quality-desc"
              >
                {activeQualityOption.description}
              </div>
            </div>

            {/* Player Name */}
            <form className="settings-row settings-name-row" onSubmit={handleSavePlayerName}>
              <div className="settings-row-info">
                <label htmlFor="settings-player-name-input" className="settings-row-label">
                  <User size={14} color="#c4b5fd" />
                  <span>プレイヤー名</span>
                </label>
                <div className="settings-row-desc">
                  CPUバトル・オンラインPvPロビーで表示される名前（最大20文字）
                </div>
              </div>
              <div className="settings-name-controls">
                <input
                  id="settings-player-name-input"
                  type="text"
                  className="input-field settings-name-input"
                  data-testid="settings-player-name-input"
                  value={nameInput}
                  maxLength={20}
                  placeholder={DEFAULT_PLAYER_NAME}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (nameSaved) setNameSaved(false);
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  data-testid="settings-player-name-save-btn"
                >
                  保存
                </button>
                {nameSaved && (
                  <span className="settings-saved-badge" data-testid="settings-name-saved">
                    <Check size={13} /> 保存済
                  </span>
                )}
              </div>
            </form>

            {/* Turn End Confirmation Toggle */}
            <div className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-label">ターン終了時の確認ダイアログ</div>
                <div className="settings-row-desc">
                  攻撃可能なユニットや未実行のソウルチャージが残っている際に確認ポップアップを表示します
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.confirmTurnEnd}
                aria-label="ターン終了時の確認ダイアログ"
                data-testid="settings-confirm-turn-end-toggle"
                className={`settings-switch ${settings.confirmTurnEnd ? 'is-on' : 'is-off'}`}
                onClick={() => onUpdateSettings({ confirmTurnEnd: !settings.confirmTurnEnd })}
              >
                <span className="settings-switch-thumb" />
                <span className="settings-switch-text">
                  {settings.confirmTurnEnd ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Reduced Motion Toggle */}
            <div className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-label">演出の軽量化（モーション軽減）</div>
                <div className="settings-row-desc">
                  背景パーティクルやカードの光沢・点滅アニメーションを抑えて快適に動作させます
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.reducedMotion}
                aria-label="演出の軽量化（モーション軽減）"
                data-testid="settings-reduced-motion-toggle"
                className={`settings-switch ${settings.reducedMotion ? 'is-on' : 'is-off'}`}
                onClick={() => onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
              >
                <span className="settings-switch-thumb" />
                <span className="settings-switch-text">
                  {settings.reducedMotion ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </section>

          {/* 3. SYSTEM & DATA MANAGEMENT */}
          <section className="settings-section" aria-label="システム・データ管理">
            <h3 className="settings-section-title">
              <Database size={16} color="#fbbf24" />
              🗂️ システム・データ管理
            </h3>

            {/* Return to Title Screen (when not already on Title Screen) */}
            {!isOnTitleScreen && onReturnToTitle && (
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-label">タイトル画面へ戻る</div>
                  <div className="settings-row-desc">
                    現在の画面を終了してゲームのタイトル画面へ戻ります（データは保持されます）
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="settings-return-title-btn"
                  onClick={onReturnToTitle}
                >
                  <Home size={14} /> タイトル画面へ戻る
                </button>
              </div>
            )}

            {/* Account Deletion Danger Zone (Strict 2-Step Confirmation) */}
            <div className="settings-danger-zone" data-testid="settings-danger-zone">
              {!confirmDeleteStep ? (
                <div className="settings-danger-initial">
                  <div className="settings-row-info">
                    <div className="settings-danger-title">
                      <AlertTriangle size={15} color="#fb7185" />
                      <span>アカウントデータ削除（初期化）</span>
                    </div>
                    <div className="settings-row-desc">
                      この端末に保存されている全てのプレイデータを削除し、新規アカウントとして最初からやり直します。
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    data-testid="settings-delete-account-btn"
                    onClick={() => {
                      setConfirmDeleteStep(true);
                      setDeleteAgreed(false);
                    }}
                  >
                    <Trash2 size={14} /> アカウントを削除する
                  </button>
                </div>
              ) : (
                <div
                  className="settings-delete-confirm-box"
                  data-testid="settings-delete-confirm-box"
                >
                  <div className="settings-delete-confirm-head">
                    <AlertTriangle size={18} color="#fb7185" />
                    <strong>本当にアカウントデータを完全に削除しますか？</strong>
                  </div>
                  <p className="settings-delete-confirm-note">
                    この操作は<strong>取り消せません</strong>。以下のデータがすべて永久に削除され、初期状態に戻ります：
                  </p>
                  <ul className="settings-delete-list">
                    <li>所持カード・図鑑コレクション（スターター構成へリセット）</li>
                    <li>作成したカスタムデッキ</li>
                    <li>所持コイン・無料パックチケット</li>
                    <li>螺旋の塔の進行状況・クリア記録</li>
                    <li>オンラインPvPレート・戦績履歴</li>
                    <li>チュートリアル進捗・プレゼント受取履歴・各種設定</li>
                  </ul>

                  <label className="settings-delete-checkbox-label">
                    <input
                      type="checkbox"
                      checked={deleteAgreed}
                      data-testid="settings-delete-agree-checkbox"
                      onChange={(e) => setDeleteAgreed(e.target.checked)}
                    />
                    <span>上記の内容を理解し、全データを削除することに同意します</span>
                  </label>

                  <div className="settings-delete-confirm-actions">
                    <button
                      type="button"
                      className="btn"
                      data-testid="settings-delete-cancel-btn"
                      onClick={() => {
                        setConfirmDeleteStep(false);
                        setDeleteAgreed(false);
                      }}
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      data-testid="settings-delete-final-btn"
                      disabled={!deleteAgreed}
                      onClick={handleConfirmDeleteAccount}
                    >
                      <Trash2 size={14} /> 完全に削除して初期化する
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 4. SUBTLE SOUND CREDITS FOOTER */}
          {bgmCredits.length > 0 && (
            <footer
              className="settings-credits-box"
              data-testid="settings-sound-credits"
              aria-label="サウンドクレジット"
            >
              <div className="settings-credits-title">
                <Music size={12} color="#94a3b8" />
                <span>サウンドクレジット</span>
              </div>
              <ul className="settings-credits-list">
                {bgmCredits.map((entry) => (
                  <li
                    key={entry.mode}
                    className="settings-credits-item"
                    data-testid={`settings-sound-credit-${entry.mode}`}
                  >
                    <span className="settings-credits-track">{entry.trackLabel}</span>
                    <span className="settings-credits-author">{entry.credit}</span>
                  </li>
                ))}
              </ul>
            </footer>
          )}
        </div>
      </div>
    </div>
  );
};
