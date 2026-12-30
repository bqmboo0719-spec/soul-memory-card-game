# BGM Audio Assets (`public/audio/`)

Drop studio-quality BGM tracks (e.g. Suno-generated `.mp3`, `.ogg`, `.wav`, or `.m4a`) into this directory and register them in `src/assets/bgmTracks.ts`.

## Recommended Drop-In Filenames

| Mode | File Path | Registry Key (`src/assets/bgmTracks.ts`) |
| --- | --- | --- |
| Home / Lobby | `public/audio/home.mp3` | `lobby: '/audio/home.mp3'` |
| Standard Battle | `public/audio/battle.mp3` | `battle: '/audio/battle.mp3'` |
| Spiral Tower Battle | `public/audio/tower.mp3` | `tower: '/audio/tower.mp3'` |

## Enabling a Track

1. Place your audio file in `public/audio/` (for example, `public/audio/home.mp3`).
2. Uncomment or add the matching line in `src/assets/bgmTracks.ts`:

```ts
export const BGM_AUDIO_FILES: BgmTrackFileMap = {
  lobby: '/audio/home.mp3',
  battle: '/audio/battle.mp3',
  tower: '/audio/tower.mp3',
};
```

3. Any mode left unregistered—or any file that fails to load—automatically falls back to the built-in procedural Web Audio BGM.
