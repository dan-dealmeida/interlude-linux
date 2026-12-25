// The UI's only door to the engine. In the desktop app it calls the Rust
// side through Tauri; in a plain browser (`npm run dev` without Tauri) it
// falls back to a simulated engine so the UI can be designed and tested
// without building the Rust app.

import { createMockBackend } from './mock.js';

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * @typedef {{ loaded: boolean, playing: boolean, position: number, duration: number,
 *             cue: number, rate: number, speed: number, bpm: number,
 *             key: { tonic: number, minor: boolean } | null, keylock: boolean, synced?: boolean,
 *             generation: number, peak: number, hotCues: (number | null)[],
 *             loopIn: number | null, loopOut: number | null, looping: boolean,
 *             loopBeats: number, slip?: boolean, slipPosition?: number | null, filter?: number,
 *             fx?: { kind: 'echo' | 'reverb' | 'flanger' | 'phaser', on: boolean, level: number, beats: number } }} DeckState
 * @typedef {{ active: boolean, seconds: number, path: string | null, droppedSeconds: number, error: string | null }} RecordingStatus
 * @typedef {{ state: 'connected', device: string, sampleRate: number }
 *         | { state: 'lost', device: string, fallback: string | null }
 *         | { state: 'none' }} AudioStatus
 * @typedef {{ decks: DeckState[], deckPeaks: number[], masterPeak: number[], limiting?: number,
 *             mixer?: { crossfader: number, cueMix: number, masterDb: number, quantize?: boolean },
 *             audio?: AudioStatus, recording?: RecordingStatus }} EngineState
 * @typedef {{ title: string, path: string, duration: number, sampleRate: number,
 *             binsPerSec: number, binCount: number,
 *             beatgrid: Beatgrid | null, gridLocked?: boolean }} TrackInfo
 * @typedef {{ bpm: number, firstBeat: number }} Beatgrid
 * @typedef {{ duration: number | null, bpm: number | null,
 *             key: { tonic: number, minor: boolean } | null, failed: boolean, outdated?: boolean }} TrackAnalysis
 * @typedef {{ path: string, title: string, artist: string, album: string, genre: string,
 *             folder: string, format: string, missing: boolean,
 *             analysis: TrackAnalysis | null }} LibraryTrack
 * @typedef {{ id: number, name: string, count: number }} Playlist
 * @typedef {{ start: number, count: number }} HistorySession
 * @typedef {{ kind: 'rekordbox' | 'serato', path: string }} ImportSource
 * @typedef {{ tracks: number, missing: number, withCues: number, hotCues: number, loops: number,
 *             grids: number, playlists: { name: string, count: number }[], folders: string[] }} ImportPreview
 * @typedef {{ cues: boolean, grids: boolean, playlists: boolean }} ImportOptions
 * @typedef {{ tracks: number, cues: number, grids: number, playlists: number, kept: number }} ImportSummary
 * @typedef {{ group: string, key: string, kind: 'button' | 'knob' | 'knob14' | 'encoder' | 'encoder64' | 'pitchbend',
 *             status: number, number: number, description: string }} Binding
 * @typedef {{ folder: string | null, defaultFolder: string | null, ytDlp: boolean, ffmpeg: boolean }} YoutubeConfig
 * @typedef {{ id: string, title: string, channel: string, duration: number | null, url: string, thumbnail: string | null }} YoutubeResult
 * @typedef {{ id: string, stage: 'downloading' | 'converting' | 'done' | 'error', percent: number | null }} YoutubeProgress
 * @typedef {{ path: string, folder: string, title: string }} YoutubeDownloadResult
 */

async function createTauriBackend() {
  const { invoke } = await import('@tauri-apps/api/core');
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { listen } = await import('@tauri-apps/api/event');
  return {
    /** @param {Record<string, any>} cmd */
    control: (cmd) => invoke('control', { cmd }),
    /** @returns {Promise<EngineState>} */
    state: () => invoke('state'),
    /** @returns {Promise<string>} */
    outputName: () => invoke('output_name'),
    /** Starts recording the master output. @returns {Promise<string>} the file's path */
    startRecording: () => invoke('start_recording'),
    /** @returns {Promise<RecordingStatus>} */
    stopRecording: () => invoke('stop_recording'),
    /** Stops waiting for a disconnected audio device and uses the system default. */
    useDefaultOutput: () => invoke('use_default_output'),
    /** Output devices plugged in, and the saved choice (null for automatic). @returns {Promise<{ devices: string[], choice: string | null, pcMaster: boolean }>} */
    audioOutputs: () => invoke('audio_outputs'),
    /** Plays the master through `device` (null for automatic) and remembers it. @returns {Promise<string>} the device now playing */
    setAudioOutput: (device) => invoke('set_audio_output', { device }),
    /** Mirrors the master mix to the PC's default audio output alongside a controller. @returns {Promise<string | null>} */
    setPcMaster: (enabled) => invoke('set_pc_master', { enabled }),
    /** Puts a file in a sampler slot. @returns {Promise<number>} its length in seconds */
    loadSample: (slot, path) => invoke('load_sample', { slot, path }),
    /** The sounds that ship with the app, in slot order. @returns {Promise<{ path: string, title: string }[]>} */
    defaultSamples: () => invoke('default_samples'),
    /** @returns {Promise<TrackInfo>} */
    /** With `autoGain`, the deck plays the track at the common loudness, under the trim. */
    loadTrack: (deck, path, autoGain = true) => invoke('load_track', { deck, path, autoGain }),
    /** Decodes the track selected in the library ahead, so loading it is instant. */
    preloadTrack: (path) => invoke('preload_track', { path }),
    /** Waveform bytes of what a deck plays with the stems in `mask` on. @returns {Promise<Uint8Array>} */
    stemsWaveform: async (deck, mask) => new Uint8Array(await invoke('stems_waveform', { deck, mask })),
    /** The Stems settings page. */
    stemsInfo: () => invoke('stems_info'),
    /** @param {{ mode?: import('./stemsmodel.js').StemsMode, cacheGb?: number }} change */
    setStems: (change) => invoke('set_stems', change),
    clearStemsCache: () => invoke('clear_stems_cache'),
    /** A deck's stems are being used: its Stems tab was opened. */
    useStems: (deck) => invoke('use_stems', { deck }),
    /** How the model download is doing. @returns {Promise<import('./stemsmodel.js').StemsModel>} */
    stemsModel: () => invoke('stems_model'),
    /**
     * Every change to it, and its progress a few times a second.
     * @param {(m: import('./stemsmodel.js').StemsModel) => void} fn
     * @returns {Promise<() => void>} unlisten
     */
    onStemsModel: (fn) => listen('stems-model', (e) => fn(e.payload)),
    /** The first launch is over with: the model may download by itself. @returns {Promise<import('./stemsmodel.js').StemsModel>} */
    stemsSetupDone: () => invoke('stems_setup_done'),
    /** Downloads it because the user asked, or tries again now. @returns {Promise<import('./stemsmodel.js').StemsModel>} */
    downloadStemsModel: () => invoke('download_stems_model'),
    /** Stops, until the user asks again. @returns {Promise<import('./stemsmodel.js').StemsModel>} */
    cancelStemsModel: () => invoke('cancel_stems_model'),
    /** Deletes it, or what's in of it. @returns {Promise<import('./stemsmodel.js').StemsModel>} */
    removeStemsModel: () => invoke('remove_stems_model'),
    /**
     * Fixes the beatgrid of a deck's track by hand (saved, and kept from
     * analysis), or with null goes back to the detected one.
     * @returns {Promise<{ beatgrid: Beatgrid | null, gridLocked: boolean }>}
     */
    setBeatgrid: (deck, grid) => invoke('set_beatgrid', { deck, grid }),
    /** @returns {Promise<Uint8Array>} */
    waveform: async (deck) => new Uint8Array(await invoke('waveform', { deck })),
    /** @returns {Promise<string[]>} */
    libraryFolders: () => invoke('library_folders'),
    addFolder: (path) => invoke('add_folder', { path }),
    removeFolder: (path) => invoke('remove_folder', { path }),
    /** @returns {Promise<LibraryTrack[]>} */
    libraryTracks: (folder) => invoke('library_tracks', { folder: folder ?? null }),
    /** @returns {Promise<Playlist[]>} */
    playlists: () => invoke('playlists'),
    /** @returns {Promise<number>} the new playlist's id */
    createPlaylist: (name, paths = []) => invoke('create_playlist', { name, paths }),
    renamePlaylist: (id, name) => invoke('rename_playlist', { id, name }),
    deletePlaylist: (id) => invoke('delete_playlist', { id }),
    /** @returns {Promise<LibraryTrack[]>} in playlist order */
    playlistTracks: (id) => invoke('playlist_tracks', { id }),
    addToPlaylist: (id, paths) => invoke('add_to_playlist', { id, paths }),
    /** Replaces a playlist's tracks, in order. */
    setPlaylistTracks: (id, paths) => invoke('set_playlist_tracks', { id, paths }),
    /** @returns {Promise<HistorySession[]>} newest first */
    historySessions: () => invoke('history_sessions'),
    /** @returns {Promise<LibraryTrack[]>} in the order they were played */
    sessionTracks: (start) => invoke('session_tracks', { start }),
    /**
     * A track has been on air long enough to go into History.
     * @param {(path: string) => void} fn
     * @returns {Promise<() => void>} unlisten
     */
    onLibraryPlayed: (fn) => listen('library-played', (e) => fn(e.payload)),
    /** Rekordbox XML exports found in the usual places, newest first.
     * @returns {Promise<{ source: ImportSource, modified: number }[]>} */
    importSources: () => invoke('import_sources'),
    /** What importing `source` would bring over. Changes nothing. @returns {Promise<ImportPreview>} */
    importPreview: (source) => invoke('import_preview', { source }),
    /** @returns {Promise<ImportSummary>} */
    importRun: (source, options, folders) => invoke('import_run', { source, options, folders }),
    /** @param {(e: { done: number, total: number }) => void} fn @returns {Promise<() => void>} */
    onImportProgress: (fn) => listen('import-progress', (e) => fn(e.payload)),
    /** @returns {Promise<string | null>} */
    pickRekordboxXml: async () => {
      const picked = await open({ multiple: false, title: 'Choose your Rekordbox XML export', filters: [{ name: 'Rekordbox XML', extensions: ['xml'] }] });
      return typeof picked === 'string' ? picked : null;
    },
    /** A _Serato_ folder, chosen by hand. @returns {Promise<string | null>} */
    pickSeratoFolder: async () => {
      const picked = await open({ directory: true, multiple: false, title: 'Choose the _Serato_ folder' });
      return typeof picked === 'string' ? picked : null;
    },
    /**
     * A track's length, BPM and key, as the background analyzer finds them.
     * @param {(e: TrackAnalysis & { path: string }) => void} fn
     * @returns {Promise<() => void>} unlisten
     */
    onLibraryAnalysis: (fn) => listen('library-analysis', (e) => fn(e.payload)),
    /**
     * Beat This! found the grid of a track on a deck, a few seconds after
     * it loaded. The deck already uses it.
     * @param {(e: { deck: number, path: string, beatgrid: Beatgrid }) => void} fn
     * @returns {Promise<() => void>} unlisten
     */
    onDeckBeatgrid: (fn) => listen('deck-beatgrid', (e) => fn(e.payload)),
    /**
     * Library actions from a hardware controller (browse knob, load buttons).
     * @param {(e: { type: 'browse', delta: number } | { type: 'load', deck: number } | { type: 'loadSample', slot: number }) => void} fn
     * @returns {Promise<() => void>} unlisten
     */
    onController: (fn) => listen('controller', (e) => fn(e.payload)),
    /**
     * Connected controllers and their mappings, every MIDI input, and the
     * inputs with a learned mapping.
     * @returns {Promise<{ connected: { port: string, mapping: string, learned: boolean }[], ports: string[], learned: string[] }>}
     */
    controllers: () => invoke('controllers'),
    /** MIDI learn: listen to every input for the next control moved. */
    midiLearnStart: () => invoke('midi_learn_start'),
    /** @returns {Promise<[string, Binding] | null>} the port and the control, once one is moved */
    midiLearnPoll: () => invoke('midi_learn_poll'),
    midiLearnStop: () => invoke('midi_learn_stop'),
    /** @returns {Promise<Binding[]>} */
    learnedMapping: (port) => invoke('learned_mapping', { port }),
    /** Saves (or with no bindings, deletes) the learned mapping for a port, and reconnects. @returns {Promise<string>} the file */
    saveLearnedMapping: (port, bindings) => invoke('save_learned_mapping', { port, bindings }),
    /** @returns {Promise<string[]>} the MIDI controllers there's a mapping for */
    controllerModels: () => invoke('controller_models'),
    /** While paused, connected controllers drive nothing (MIDI learn still hears them). */
    controllersPause: (paused) => invoke('controllers_pause', { paused }),
    /** @returns {Promise<string>} */
    appVersion: async () => (await import('@tauri-apps/api/app')).getVersion(),
    /** Opens a web page in the default browser. */
    openUrl: async (url) => (await import('@tauri-apps/plugin-opener')).openUrl(url),
    /** @returns {Promise<string | null>} */
    pickFolder: async () => {
      const picked = await open({ directory: true, multiple: false, title: 'Add a music folder' });
      return typeof picked === 'string' ? picked : null;
    },
    /** @returns {Promise<string | null>} an audio file for a sampler slot */
    pickSample: async () => {
      const picked = await open({
        multiple: false,
        title: 'Choose a sound for the sampler',
        filters: [{ name: 'Audio', extensions: ['wav', 'aiff', 'aif', 'mp3', 'flac', 'ogg', 'm4a', 'aac'] }],
      });
      return typeof picked === 'string' ? picked : null;
    },
    /** @returns {Promise<YoutubeConfig>} */
    youtubeConfig: () => invoke('youtube_config'),
    /** @returns {Promise<string>} */
    setYoutubeFolder: (path) => invoke('set_youtube_folder', { path }),
    /** @returns {Promise<YoutubeResult[]>} */
    youtubeSearch: (query) => invoke('youtube_search', { query }),
    /** @returns {Promise<YoutubeDownloadResult>} */
    youtubeDownload: (id, url, title, folder = null) => invoke('youtube_download', { id, url, title, folder }),
    /** @param {(e: YoutubeProgress) => void} fn @returns {Promise<() => void>} */
    onYoutubeProgress: (fn) => listen('youtube-progress', (e) => fn(e.payload)),
    /** @returns {Promise<string | null>} */
    pickYoutubeFolder: async () => {
      const picked = await open({ directory: true, multiple: false, title: 'Choose YouTube download folder' });
      return typeof picked === 'string' ? picked : null;
    },
  };
}

export const backend = inTauri ? await createTauriBackend() : createMockBackend();
