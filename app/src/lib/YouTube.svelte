<script>
  import { onMount } from 'svelte';
  import { backend } from './backend.js';
  import { announce } from './announce.svelte.js';
  import { tip } from './tooltip.svelte.js';

  /**
   * Search YouTube and save tracks as MP3 directly into the configured folder.
   * @type {{ onclose: () => void, ondownloaded?: (res: import('./backend.js').YoutubeDownloadResult) => void, onreveal?: (path: string) => void }}
   */
  let { onclose, ondownloaded, onreveal } = $props();

  let root = $state(/** @type {HTMLElement | null} */ (null));
  let searchInput = $state(/** @type {HTMLInputElement | null} */ (null));

  /** @type {import('./backend.js').YoutubeConfig | null} */
  let config = $state(null);
  let query = $state('');
  let searching = $state(false);
  let searched = $state(false);
  let searchError = $state('');
  /** @type {import('./backend.js').YoutubeResult[]} */
  let results = $state([]);

  /**
   * Per-video download status, keyed by video id.
   * @type {Record<string, { stage: 'downloading' | 'converting' | 'done' | 'error', percent: number | null, path?: string, error?: string }>}
   */
  let jobs = $state({});

  const activeFolder = $derived(config?.folder || config?.defaultFolder || '');
  const missingTools = $derived(
    config
      ? [config.ytDlp ? null : 'yt-dlp', config.ffmpeg ? null : 'ffmpeg'].filter(Boolean)
      : [],
  );

  const fmtDuration = (secs) => {
    if (secs == null || !Number.isFinite(secs)) return '';
    const s = Math.round(secs);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  const shortPath = (p) => {
    if (!p) return 'Not set';
    return p.replace(/^\/home\/[^/]+/, '~').replace(/^\/Users\/[^/]+/, '~');
  };

  async function chooseFolder() {
    try {
      const picked = await backend.pickYoutubeFolder();
      if (!picked) return;
      const saved = await backend.setYoutubeFolder(picked);
      if (config) config = { ...config, folder: saved };
      announce(`YouTube download folder set to ${shortPath(saved)}`);
    } catch (e) {
      searchError = String(e);
    }
  }

  async function doSearch(e) {
    e?.preventDefault();
    const q = query.trim();
    if (!q || searching) return;
    searching = true;
    searchError = '';
    try {
      results = await backend.youtubeSearch(q);
      searched = true;
      announce(results.length ? `Found ${results.length} results` : 'No results found');
    } catch (err) {
      searchError = String(err);
      results = [];
      searched = true;
    } finally {
      searching = false;
    }
  }

  /** @param {import('./backend.js').YoutubeResult} item */
  async function download(item) {
    const existing = jobs[item.id];
    if (existing && (existing.stage === 'downloading' || existing.stage === 'converting')) return;

    jobs = { ...jobs, [item.id]: { stage: 'downloading', percent: 0 } };
    try {
      const res = await backend.youtubeDownload(item.id, item.url, item.title, activeFolder || null);
      jobs = { ...jobs, [item.id]: { stage: 'done', percent: 100, path: res.path } };
      announce(`Downloaded ${item.title}`);
      ondownloaded?.(res);
    } catch (err) {
      jobs = { ...jobs, [item.id]: { stage: 'error', percent: null, error: String(err) } };
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }

  onMount(() => {
    const back = document.activeElement;
    searchInput?.focus();
    backend.youtubeConfig().then((c) => (config = c)).catch((e) => (searchError = String(e)));
    const off = backend.onYoutubeProgress?.((p) => {
      const cur = jobs[p.id];
      if (!cur) return;
      jobs = {
        ...jobs,
        [p.id]: {
          ...cur,
          stage: p.stage,
          percent: p.percent ?? cur.percent,
        },
      };
    });
    return () => {
      off?.then((fn) => fn());
      /** @type {HTMLElement} */ (back)?.focus?.();
    };
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="backdrop"
  role="presentation"
  onpointerdown={(e) => { if (e.target === e.currentTarget) onclose(); }}
  onkeydown={onKey}
>
  <div class="card" role="dialog" aria-modal="true" aria-labelledby="yt-title" tabindex="-1" bind:this={root}>
    <div class="head">
      <div>
        <h2 id="yt-title">Add from YouTube</h2>
        <p class="sub">Search a track or paste a link — it converts to MP3 and lands straight in your folder.</p>
      </div>
      <button class="close" onclick={onclose} aria-label="Close">
        <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" /></svg>
      </button>
    </div>

    <div class="folder-bar">
      <span class="folder-label">Save to</span>
      <span class="folder-path" use:tip={() => activeFolder || 'Choose a folder for MP3 downloads'}>
        {shortPath(activeFolder)}
      </span>
      <button class="btn sm" onclick={chooseFolder}>Change…</button>
    </div>

    {#if missingTools.length}
      <div class="warn" role="alert">
        Missing required {missingTools.length === 1 ? 'tool' : 'tools'}: <code>{missingTools.join(', ')}</code>.
        Install {missingTools.length === 1 ? 'it' : 'them'} and reopen this window to download MP3s.
      </div>
    {/if}

    <form class="search-form" onsubmit={doSearch}>
      <label class="search-box">
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></svg>
        <input
          bind:this={searchInput}
          type="search"
          bind:value={query}
          placeholder="Search song, artist, or paste a YouTube URL…"
          aria-label="Search YouTube"
          spellcheck="false"
          disabled={searching}
        />
      </label>
      <button class="btn sm primary" type="submit" disabled={searching || !query.trim() || !config?.ytDlp}>
        {searching ? 'Searching…' : 'Search'}
      </button>
    </form>

    {#if searchError}
      <p class="error" role="alert">{searchError}</p>
    {/if}

    <div class="results">
      {#if searching}
        <div class="empty">Searching YouTube…</div>
      {:else if !searched}
        <div class="empty">Type a track name or paste a YouTube link above to get started.</div>
      {:else if !results.length}
        <div class="empty">No results found for “{query.trim()}”.</div>
      {:else}
        {#each results as item (item.id)}
          {@const job = jobs[item.id]}
          {@const busy = job?.stage === 'downloading' || job?.stage === 'converting'}
          <div class="row" class:done={job?.stage === 'done'}>
            <div class="thumb">
              {#if item.thumbnail}
                <img src={item.thumbnail} alt="" loading="lazy" />
              {:else}
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 12V4.5l7-1.5v7.5" /><circle cx="4.5" cy="12" r="1.5" /><circle cx="11.5" cy="10.5" r="1.5" /></svg>
              {/if}
            </div>
            <div class="meta">
              <div class="title" title={item.title}>{item.title}</div>
              <div class="info">
                {#if item.channel}<span>{item.channel}</span>{/if}
                {#if item.channel && item.duration != null}<span class="dot">·</span>{/if}
                {#if item.duration != null}<span class="num">{fmtDuration(item.duration)}</span>{/if}
              </div>
              {#if job?.stage === 'downloading'}
                <div class="bar"><i style:width="{Math.max(4, Math.min(100, job.percent ?? 0))}%"></i></div>
              {:else if job?.stage === 'converting'}
                <div class="bar"><i class="indeterminate"></i></div>
              {:else if job?.stage === 'error' && job.error}
                <div class="row-err">{job.error}</div>
              {/if}
            </div>
            <div class="act">
              {#if job?.stage === 'done'}
                <span class="badge">Added</span>
                {#if onreveal && job.path}
                  <button
                    class="btn sm"
                    onclick={() => { onreveal(job.path); onclose(); }}
                  >Show</button>
                {/if}
              {:else if busy}
                <button class="btn sm" disabled>
                  {job.stage === 'converting'
                    ? 'Converting…'
                    : job.percent != null
                      ? `${Math.round(job.percent)}%`
                      : 'Downloading…'}
                </button>
              {:else}
                <button
                  class="btn sm"
                  disabled={missingTools.length > 0}
                  onclick={() => download(item)}
                >{job?.stage === 'error' ? 'Retry' : 'Download MP3'}</button>
              {/if}
            </div>
          </div>
        {/each}
      {/if}
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 45;
    display: grid;
    place-items: center;
    padding: 24px;
    background: rgb(5 5 6 / 0.72);
    backdrop-filter: blur(6px);
    animation: fade 0.16s ease-out;
  }
  .card {
    width: min(640px, 100%);
    max-height: min(660px, calc(100vh - 48px));
    display: flex;
    flex-direction: column;
    padding: 24px 28px 24px;
    border-radius: 14px;
    background: #121214;
    box-shadow: inset 0 0 0 1px var(--line-2), 0 24px 80px rgb(0 0 0 / 0.5);
    animation: rise 0.2s ease-out;
    outline: none;
  }
  @keyframes fade {
    from { opacity: 0; }
  }
  @keyframes rise {
    from { opacity: 0; transform: translateY(8px) scale(0.99); }
  }
  @media (prefers-reduced-motion: reduce) {
    .backdrop, .card { animation: none; }
  }
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
  }
  h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--fg);
  }
  .sub {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--fg-3);
  }
  .close {
    flex: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--fg-3);
  }
  .close:hover {
    background: var(--raise);
    color: var(--fg);
  }
  .close svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .folder-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    margin-bottom: 14px;
    border-radius: 8px;
    background: var(--raise);
    font-size: 12px;
  }
  .folder-label {
    color: var(--fg-3);
    flex: none;
  }
  .folder-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fg-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11.5px;
  }
  .warn {
    padding: 10px 12px;
    margin-bottom: 14px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--kill) 14%, transparent);
    color: var(--fg);
    font-size: 12px;
    line-height: 1.45;
  }
  .warn code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .search-form {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
  }
  .search-box {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    background: var(--raise);
    box-shadow: inset 0 0 0 1px var(--line-2);
  }
  .search-box:focus-within {
    box-shadow: inset 0 0 0 1px var(--fg-3);
  }
  .search-box svg {
    flex: none;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--fg-3);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .search-box input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    color: var(--fg);
    font: inherit;
    font-size: 13px;
    outline: none;
  }
  .search-box input::placeholder {
    color: var(--fg-3);
  }
  .btn.primary {
    background: var(--fg);
    color: var(--bg);
    box-shadow: none;
    height: 32px;
    padding: 0 14px;
  }
  .btn.primary:hover:not(:disabled) {
    background: #fff;
    color: var(--bg);
    box-shadow: none;
  }
  .error {
    margin: 0 0 12px;
    color: var(--kill);
    font-size: 12px;
  }
  .results {
    flex: 1;
    min-height: 200px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 -4px;
    padding: 0 4px;
  }
  .empty {
    margin: auto;
    padding: 40px 16px;
    text-align: center;
    font-size: 13px;
    color: var(--fg-3);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border-radius: 8px;
    background: transparent;
    transition: background-color 0.12s;
  }
  .row:hover {
    background: var(--raise);
  }
  .thumb {
    flex: none;
    width: 56px;
    height: 36px;
    border-radius: 5px;
    overflow: hidden;
    background: var(--raise);
    display: grid;
    place-items: center;
    color: var(--fg-3);
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .thumb svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .meta {
    flex: 1;
    min-width: 0;
  }
  .title {
    font-size: 13px;
    color: var(--fg);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .info {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
    font-size: 11.5px;
    color: var(--fg-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    opacity: 0.6;
  }
  .bar {
    height: 3px;
    margin-top: 6px;
    border-radius: 2px;
    background: var(--line-2);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--fg);
    border-radius: 2px;
    transition: width 0.2s ease-out;
  }
  .bar i.indeterminate {
    width: 45%;
    animation: slide 1.1s ease-in-out infinite;
  }
  @keyframes slide {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(320%); }
  }
  .row-err {
    margin-top: 4px;
    font-size: 11px;
    color: var(--kill);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .act {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .badge {
    font-size: 11.5px;
    color: var(--go);
    padding: 0 4px;
  }
</style>
