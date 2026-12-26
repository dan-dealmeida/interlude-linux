//! Search YouTube and download tracks as MP3 straight into a chosen folder
//! using `yt-dlp` and `ffmpeg`.
//!
//! The chosen destination folder is saved in `youtube.json` in the app's data
//! folder, and automatically added to the library so downloaded tracks show up
//! and get analyzed right away.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::library::Library;

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Saved {
    #[serde(default)]
    folder: Option<String>,
}

fn config_path() -> Option<PathBuf> {
    crate::paths::data_dir().map(|d| d.join("youtube.json"))
}

fn load_saved() -> Saved {
    config_path()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_saved(saved: &Saved) -> Result<(), String> {
    let Some(p) = config_path() else {
        return Err("could not locate app data folder".into());
    };
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_vec_pretty(saved).map_err(|e| e.to_string())?;
    std::fs::write(p, json).map_err(|e| e.to_string())
}

fn default_folder(lib: &Library) -> Option<String> {
    if let Some(first) = lib.first_folder() {
        return Some(first);
    }
    crate::paths::music_dir().map(|d| d.join("Interlude").display().to_string())
}

/// Finds `bin` on PATH or in common macOS/Linux user install folders
/// (macOS `.app` bundles launched from Finder do not inherit Homebrew's PATH).
fn find_tool(bin: &str) -> Option<PathBuf> {
    let flag = if bin == "ffmpeg" { "-version" } else { "--version" };
    let works = |candidate: &Path| {
        Command::new(candidate)
            .arg(flag)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    };
    if works(Path::new(bin)) {
        return Some(PathBuf::from(bin));
    }
    let mut dirs: Vec<PathBuf> = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/opt/local/bin"),
    ];
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".local/bin"));
    }
    for dir in dirs {
        let p = dir.join(bin);
        if p.is_file() && works(&p) {
            return Some(p);
        }
    }
    None
}

fn tool_available(bin: &str) -> bool {
    find_tool(bin).is_some()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeConfig {
    /// Explicitly configured destination folder, if any.
    folder: Option<String>,
    /// Fallback folder used when `folder` is unset.
    default_folder: Option<String>,
    yt_dlp: bool,
    ffmpeg: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeResult {
    id: String,
    title: String,
    channel: String,
    duration: Option<f64>,
    url: String,
    thumbnail: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeProgress {
    id: String,
    stage: String,
    percent: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeDownloadResult {
    path: String,
    folder: String,
    title: String,
}

#[tauri::command]
pub fn youtube_config(lib: State<'_, Library>) -> YoutubeConfig {
    let saved = load_saved();
    YoutubeConfig {
        folder: saved.folder,
        default_folder: default_folder(&lib),
        yt_dlp: tool_available("yt-dlp"),
        ffmpeg: tool_available("ffmpeg"),
    }
}

#[tauri::command]
pub fn set_youtube_folder(lib: State<'_, Library>, path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("folder path cannot be empty".into());
    }
    let dir = PathBuf::from(trimmed);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("could not create folder {}: {e}", dir.display()))?;
    let canonical = dir.display().to_string();
    save_saved(&Saved {
        folder: Some(canonical.clone()),
    })?;
    let _ = lib.ensure_folder(&dir);
    Ok(canonical)
}

fn looks_like_url(q: &str) -> bool {
    q.starts_with("http://")
        || q.starts_with("https://")
        || q.starts_with("www.youtube.com/")
        || q.starts_with("youtube.com/")
        || q.starts_with("youtu.be/")
        || q.starts_with("music.youtube.com/")
}

fn parse_result(line: &str) -> Option<YoutubeResult> {
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    let id = v.get("id")?.as_str()?.to_string();
    let title = v
        .get("title")
        .and_then(|x| x.as_str())
        .unwrap_or("Untitled")
        .to_string();
    let channel = v
        .get("channel")
        .or_else(|| v.get("uploader"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let duration = v.get("duration").and_then(|x| x.as_f64());
    let raw_url = v
        .get("webpage_url")
        .or_else(|| v.get("url"))
        .and_then(|x| x.as_str())
        .unwrap_or("");
    let url = if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
        raw_url.to_string()
    } else {
        format!("https://www.youtube.com/watch?v={id}")
    };
    let thumbnail = v
        .get("thumbnail")
        .and_then(|x| x.as_str())
        .or_else(|| {
            v.get("thumbnails")
                .and_then(|x| x.as_array())
                .and_then(|arr| arr.last())
                .and_then(|t| t.get("url"))
                .and_then(|u| u.as_str())
        })
        .map(|s| s.to_string());

    Some(YoutubeResult {
        id,
        title,
        channel,
        duration,
        url,
        thumbnail,
    })
}

#[tauri::command]
pub async fn youtube_search(query: String) -> Result<Vec<YoutubeResult>, String> {
    let q = query.trim().to_string();
    if q.is_empty() {
        return Ok(vec![]);
    }

    tauri::async_runtime::spawn_blocking(move || {
        let Some(yt_dlp) = find_tool("yt-dlp") else {
            return Err("yt-dlp is not installed. Install yt-dlp and ffmpeg to search and download from YouTube.".into());
        };

        let target = if looks_like_url(&q) {
            if q.starts_with("http://") || q.starts_with("https://") {
                q
            } else {
                format!("https://{q}")
            }
        } else {
            format!("ytsearch10:{q}")
        };

        let output = Command::new(&yt_dlp)
            .args([
                "--flat-playlist",
                "--dump-json",
                "--no-warnings",
                "--no-playlist",
                &target,
            ])
            .output()
            .map_err(|e| format!("failed to run yt-dlp: {e}"))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "YouTube search failed".into()
            } else {
                err
            });
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let results = stdout
            .lines()
            .filter(|l| !l.trim().is_empty())
            .filter_map(parse_result)
            .collect();
        Ok(results)
    })
    .await
    .map_err(|e| format!("search task failed: {e}"))?
}

fn emit_progress(app: &AppHandle, id: &str, stage: &str, percent: Option<f64>) {
    let _ = app.emit(
        "youtube-progress",
        YoutubeProgress {
            id: id.to_string(),
            stage: stage.to_string(),
            percent,
        },
    );
}

#[tauri::command]
pub async fn youtube_download(
    app: AppHandle,
    lib: State<'_, Library>,
    id: String,
    url: String,
    title: String,
    folder: Option<String>,
) -> Result<YoutubeDownloadResult, String> {
    let dest = folder
        .filter(|s| !s.trim().is_empty())
        .or_else(|| load_saved().folder)
        .or_else(|| default_folder(&lib))
        .ok_or_else(|| "no download folder configured".to_string())?;

    let dest_path = PathBuf::from(&dest);
    std::fs::create_dir_all(&dest_path)
        .map_err(|e| format!("could not create folder {}: {e}", dest_path.display()))?;

    let app_for_task = app.clone();
    let dest_for_task = dest_path.clone();
    let id_for_task = id.clone();
    let title_for_task = title.clone();

    let final_path = tauri::async_runtime::spawn_blocking(move || {
        let Some(yt_dlp) = find_tool("yt-dlp") else {
            return Err("yt-dlp is not installed.".into());
        };
        let Some(ffmpeg) = find_tool("ffmpeg") else {
            return Err("ffmpeg is not installed (needed to convert to MP3).".into());
        };

        emit_progress(&app_for_task, &id_for_task, "downloading", Some(0.0));

        let output_template = dest_for_task
            .join("%(title)s.%(ext)s")
            .display()
            .to_string();

        let mut cmd = Command::new(&yt_dlp);
        if let Some(ffmpeg_dir) = ffmpeg.parent().filter(|p| !p.as_os_str().is_empty()) {
            cmd.arg("--ffmpeg-location").arg(ffmpeg_dir);
        }
        let mut child = cmd
            .args([
                "-x",
                "--audio-format",
                "mp3",
                "--audio-quality",
                "0",
                "--embed-metadata",
                "--no-playlist",
                "--newline",
                "--progress-template",
                "download:INTERLUDE_PCT:%(progress._percent_str)s",
                "--print",
                "after_move:INTERLUDE_PATH:%(filepath)s",
                "-o",
                &output_template,
                &url,
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("failed to start yt-dlp: {e}"))?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "could not capture yt-dlp output".to_string())?;
        let stderr = child.stderr.take();

        let stderr_thread = std::thread::spawn(move || {
            let mut err_buf = String::new();
            if let Some(mut s) = stderr {
                let _ = std::io::Read::read_to_string(&mut s, &mut err_buf);
            }
            err_buf
        });

        let mut captured_path: Option<String> = None;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if let Some(pct_str) = trimmed.strip_prefix("INTERLUDE_PCT:") {
                let pct = pct_str
                    .trim()
                    .trim_end_matches('%')
                    .trim()
                    .parse::<f64>()
                    .ok();
                emit_progress(&app_for_task, &id_for_task, "downloading", pct);
            } else if let Some(path_str) = trimmed.strip_prefix("INTERLUDE_PATH:") {
                let p = path_str.trim();
                if !p.is_empty() {
                    captured_path = Some(p.to_string());
                }
            } else if trimmed.contains("[ExtractAudio]") || trimmed.contains("[Metadata]") {
                emit_progress(&app_for_task, &id_for_task, "converting", None);
            }
        }

        let status = child
            .wait()
            .map_err(|e| format!("failed waiting for yt-dlp: {e}"))?;
        let stderr_text = stderr_thread.join().unwrap_or_default();

        if !status.success() {
            emit_progress(&app_for_task, &id_for_task, "error", None);
            let msg = stderr_text
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("Download failed")
                .trim()
                .to_string();
            return Err(msg);
        }

        emit_progress(&app_for_task, &id_for_task, "done", Some(100.0));

        let path = captured_path.unwrap_or_else(|| {
            Path::new(&dest_for_task)
                .join(format!("{title_for_task}.mp3"))
                .display()
                .to_string()
        });
        Ok(path)
    })
    .await
    .map_err(|e| format!("download task failed: {e}"))??;

    // Make sure the download folder is in the Interlude library so the track
    // appears and gets analyzed immediately on refresh.
    let _ = lib.ensure_folder(&dest_path);

    Ok(YoutubeDownloadResult {
        path: final_path,
        folder: dest,
        title,
    })
}
