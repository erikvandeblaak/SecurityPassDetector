//! Live monitoring: a file watcher on the agent data directories. Events are debounced and coalesced;
//! a Quick Scan (changed files only) runs at most once per debounce window, never in parallel with
//! another scan. A file watcher observes what was already written — it is not a preventive control.

use crate::{ScanOptions, run_scan_blocking};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Default, Clone)]
pub struct Stats {
    pub events: u64,
    pub scans: u64,
    pub last_scan: Option<String>,
    pub last_error: Option<String>,
}

pub struct Monitor {
    stop: Arc<AtomicBool>,
    watched: Vec<PathBuf>,
    events: Arc<AtomicU64>,
    stats: Arc<Mutex<Stats>>,
    _watcher: RecommendedWatcher,
}

impl Monitor {
    pub fn start(app: AppHandle, dirs: Vec<PathBuf>, debounce_ms: u64) -> notify::Result<Self> {
        // Bounded channel: a burst of events can never grow memory without limit (backpressure:
        // excess events are dropped, a pending rescan already covers them).
        let (tx, rx) = mpsc::sync_channel::<()>(1024);
        let events = Arc::new(AtomicU64::new(0));
        let ev = events.clone();
        let mut watcher =
            notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
                if let Ok(e) = res
                    && matches!(
                        e.kind,
                        notify::EventKind::Create(_)
                            | notify::EventKind::Modify(_)
                            | notify::EventKind::Remove(_)
                    )
                {
                    ev.fetch_add(1, Ordering::Relaxed);
                    let _ = tx.try_send(());
                }
            })?;
        for d in &dirs {
            watcher.watch(d, RecursiveMode::Recursive)?;
        }
        let stop = Arc::new(AtomicBool::new(false));
        let stats = Arc::new(Mutex::new(Stats::default()));
        let (s2, st2, ev2) = (stop.clone(), stats.clone(), events.clone());
        let _ = std::thread::Builder::new()
            .name("spd-monitor".into())
            .spawn(move || {
                let debounce = Duration::from_millis(debounce_ms);
                let mut pending: Option<Instant> = None;
                loop {
                    if s2.load(Ordering::Relaxed) {
                        return;
                    }
                    match rx.recv_timeout(Duration::from_millis(250)) {
                        Ok(()) => {
                            pending.get_or_insert_with(Instant::now);
                        }
                        Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                    if let Some(t) = pending
                        && t.elapsed() >= debounce
                    {
                        pending = None;
                        // Drain coalesced events.
                        while rx.try_recv().is_ok() {}
                        let opts = ScanOptions {
                            mode: "quick".into(),
                            agents: vec![],
                            areas: vec![],
                            include_optional: false,
                            project: None,
                            categories: vec![],
                            custom_paths: vec![],
                            threads: 2,
                        };
                        let res = run_scan_blocking(&app, &opts, true);
                        let mut s = match st2.lock() {
                            Ok(s) => s,
                            Err(p) => p.into_inner(),
                        };
                        s.events = ev2.load(Ordering::Relaxed);
                        match res {
                            Ok(done) => {
                                s.scans += 1;
                                s.last_scan = Some(spd_core::time::now_iso());
                                s.last_error = None;
                                let _ = app.emit(
                                    "monitor://scan",
                                    &done_payload(&s, done.files_scanned, done.new_high_risk),
                                );
                            }
                            // A manual scan is running: try again after the next debounce window.
                            Err(e) if e.contains("already running") => {
                                pending = Some(Instant::now())
                            }
                            Err(e) => s.last_error = Some(e),
                        }
                    }
                }
            });
        Ok(Monitor {
            stop,
            watched: dirs,
            events,
            stats,
            _watcher: watcher,
        })
    }

    pub fn stop(self) {
        self.stop.store(true, Ordering::Relaxed);
    }

    pub fn watched(&self) -> &[PathBuf] {
        &self.watched
    }

    pub fn stats(&self) -> Stats {
        let mut s = match self.stats.lock() {
            Ok(s) => s.clone(),
            Err(p) => p.into_inner().clone(),
        };
        s.events = self.events.load(Ordering::Relaxed);
        s
    }
}

fn done_payload(s: &Stats, files: u64, new_high: usize) -> serde_json::Value {
    serde_json::json!({"scans": s.scans, "lastScan": s.last_scan, "filesScanned": files, "newHighRisk": new_high})
}
