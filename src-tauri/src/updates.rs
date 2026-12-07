//! Self-update from TaskFlow's GitHub releases (tauri-plugin-updater).
//!
//! The release publishes `latest.json` plus the NSIS installer signed with the owner's update key;
//! the plugin refuses anything whose signature doesn't match the public key in tauri.conf.json.
//! The frontend decides *when* (see src/features/updates); this module keeps the downloaded
//! installer and runs it:
//! - "Restart to update" → install and reopen TaskFlow,
//! - quitting with an update downloaded → install without reopening (see `desktop::app_exit`).

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

/// Debug builds never update themselves: a dev build would otherwise replace the installed app.
const ENABLED: bool = !cfg!(debug_assertions);

#[derive(Default)]
pub struct UpdateState(Mutex<Pending>);

#[derive(Default)]
struct Pending {
    update: Option<Update>,
    /// The verified installer, once downloaded.
    bytes: Option<Vec<u8>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    notes: Option<String>,
    downloaded: bool,
}

fn lock(state: &UpdateState) -> Result<std::sync::MutexGuard<'_, Pending>, String> {
    state
        .0
        .lock()
        .map_err(|_| "update state poisoned".to_string())
}

/// Asks GitHub for a newer release. `None` = up to date (or a debug build).
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, UpdateState>,
) -> Result<Option<UpdateInfo>, String> {
    if !ENABLED {
        return Ok(None);
    }
    let found = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let mut pending = lock(&state)?;
    let Some(update) = found else {
        *pending = Pending::default();
        return Ok(None);
    };
    let same = pending
        .update
        .as_ref()
        .is_some_and(|u| u.version == update.version);
    if !same {
        pending.bytes = None;
    }
    let info = UpdateInfo {
        version: update.version.clone(),
        notes: update.body.clone(),
        downloaded: pending.bytes.is_some(),
    };
    pending.update = Some(update);
    Ok(Some(info))
}

/// Downloads (and verifies) the update found by `update_check`.
#[tauri::command]
pub async fn update_download(state: State<'_, UpdateState>) -> Result<(), String> {
    let update = lock(&state)?
        .update
        .clone()
        .ok_or("no update to download")?;
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    let mut pending = lock(&state)?;
    if pending
        .update
        .as_ref()
        .is_some_and(|u| u.version == update.version)
    {
        pending.bytes = Some(bytes);
    }
    Ok(())
}

/// Installs the downloaded update and reopens TaskFlow. Call only after flushing edits.
#[tauri::command]
pub fn update_install(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    match install_pending(&app, &state, true)? {
        true => Ok(()),
        false => Err("no update downloaded".into()),
    }
}

/// Runs the downloaded installer, if any. On Windows this exits the process (the installer
/// replaces the app). Returns false when nothing was downloaded.
pub fn install_pending(
    app: &AppHandle,
    state: &UpdateState,
    restart: bool,
) -> Result<bool, String> {
    let (update, bytes) = {
        let mut pending = lock(state)?;
        match (pending.update.take(), pending.bytes.take()) {
            (Some(u), Some(b)) => (u, b),
            (u, b) => {
                pending.update = u;
                pending.bytes = b;
                return Ok(false);
            }
        }
    };
    // The process ends without Tauri's normal exit: save what the exit would have saved.
    let _ = app.save_window_state(StateFlags::all() & !StateFlags::VISIBLE);
    let _ = app.remove_tray_by_id(crate::desktop::TRAY_ID);
    update
        .restart_after_install(restart)
        .install(bytes)
        .map_err(|e| e.to_string())?;
    Ok(true)
}
