// src-tauri/src/commands/system_commands.rs
use crate::core::system::{get_monitor_snapshot, MonitorSnapshot};

#[tauri::command]
pub async fn read_monitor_snapshot() -> Result<MonitorSnapshot, String> {
    tauri::async_runtime::spawn_blocking(get_monitor_snapshot)
        .await
        .map_err(|error| format!("No se pudo leer el monitor: {error}"))?
}