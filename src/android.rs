use crate::{
    model::*,
    store::{now, Result, Store},
};
use std::{
    process::Command,
    thread::sleep,
    time::{Duration, Instant},
};

fn adb(args: &[&str]) -> Result<String> {
    let out = Command::new("adb").arg("shell").args(args).output()?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned().into());
    }
    Ok(String::from_utf8(out.stdout)?)
}

fn launch_ms(output: &str) -> Option<f64> {
    let status = output.lines().any(|l| l.trim() == "Status: ok");
    if !status {
        return None;
    }
    output
        .lines()
        .find_map(|l| l.trim().strip_prefix("TotalTime:")?.trim().parse().ok())
}

fn pss_mb(output: &str) -> Option<f64> {
    output.lines().find_map(|line| {
        let line = line.trim();
        let rest = line
            .strip_prefix("TOTAL PSS:")
            .or_else(|| line.strip_prefix("TOTAL "))?;
        Some(
            rest.split_whitespace()
                .next()?
                .replace(',', "")
                .parse::<f64>()
                .ok()?
                / 1024.,
        )
    })
}

// gfxinfo retains a rolling window per surface. Count each intended vsync only once.
#[derive(Debug, PartialEq)]
struct Frame {
    start: u64,
    end: u64,
    deadline: Option<u64>,
}
fn frames(output: &str) -> Vec<Frame> {
    let mut cols = None;
    let mut result = vec![];
    for line in output.lines() {
        let line = line.trim();
        if line.starts_with("Flags,") {
            let at = |s| line.split(',').position(|k| k == s);
            cols = at("IntendedVsync")
                .zip(at("FrameCompleted"))
                .map(|(v, c)| (v, c, at("FrameDeadline")));
        } else if line == "---PROFILEDATA---" {
            cols = None;
        } else if let Some((vsync, completed, deadline)) = cols {
            let parts: Vec<_> = line.split(',').collect();
            let read = |i: usize| parts.get(i)?.parse::<u64>().ok();
            if let (Some(0), Some(v), Some(c)) = (read(0), read(vsync), read(completed)) {
                if c >= v && c < i64::MAX as u64 {
                    let due = deadline
                        .and_then(read)
                        .filter(|d| *d > v && d - v <= 1_000_000_000);
                    result.push(Frame {
                        start: v,
                        end: c,
                        deadline: due,
                    });
                }
            }
        }
    }
    result.sort_unstable_by_key(|f| (f.start, std::cmp::Reverse(f.end)));
    result.dedup_by_key(|f| f.start);
    result
}

pub fn run(args: &[String], path: &str) -> Result<()> {
    if !(2..=3).contains(&args.len()) {
        return Err("Usage: pulse-rn android PACKAGE BUILD [SECONDS]".into());
    }
    let pkg = &args[0];
    if pkg.is_empty()
        || !pkg
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_'))
    {
        return Err("Invalid Android package".into());
    }
    let seconds: u64 = args.get(2).map_or(Ok(60), |s| s.parse())?;
    if !(1..=3600).contains(&seconds) {
        return Err("Duration must be between 1 and 3600 seconds".into());
    }
    let device = adb(&["getprop", "ro.product.model"])?.trim().to_owned();
    let session = Session {
        id: format!("android-{}", now()),
        build: args[1].clone(),
        device,
        source: Source::Android,
    };
    if !session.valid() {
        return Err("Invalid build name or device".into());
    }
    let mut store = Store::open(path)?;
    println!("Force-stopping and starting {pkg} on {}…", session.device);
    let output = adb(&[
        "am",
        "start",
        "-W",
        "-S",
        "-a",
        "android.intent.action.MAIN",
        "-c",
        "android.intent.category.LAUNCHER",
        "-p",
        pkg,
    ])?;
    let Some(ms) = launch_ms(&output) else {
        return Err(format!("Launch failed: {output}").into());
    };
    let record = |s: &mut Store, at, data| {
        s.insert(&Batch {
            session: session.clone(),
            events: vec![Event { at, data }],
        })
    };
    record(
        &mut store,
        0,
        Data::Startup {
            ms,
            kind: "Android TotalTime".into(),
        },
    )?;
    println!("{} · launch {ms} ms", session.id);
    let gfx = || adb(&["dumpsys", "gfxinfo", pkg, "framestats"]).map(|output| frames(&output));
    let mut last = gfx()?.last().map(|f| f.start).unwrap_or_default();
    let started = Instant::now();
    let mut prev = started;
    let mut captured = false;
    for sec in 1..=seconds {
        let target = started + Duration::from_secs(sec);
        sleep(target.saturating_duration_since(Instant::now()));
        let current = gfx()?;
        let now = Instant::now();
        let fresh: Vec<_> = current.iter().filter(|f| f.start > last).collect();
        let count = fresh.len();
        let elapsed = now.duration_since(prev).as_secs_f64();
        let fps = if last > 0 && count > 0 && elapsed > 0.0 {
            Some(count as f64 / elapsed)
        } else {
            None
        };
        if let Some(ts) = current.last() {
            last = ts.start
        }
        prev = now;
        let memory = pss_mb(&adb(&["dumpsys", "meminfo", pkg])?);
        if memory.is_some() || fps.is_some() {
            let at = started.elapsed().as_millis() as u64;
            let mut events = vec![Event {
                at,
                data: Data::Sample { memory, fps },
            }];
            let mut metric = |name: &str, value: f64, unit: &str| {
                events.push(Event {
                    at,
                    data: Data::Metric {
                        plugin: "Android HWUI".into(),
                        name: name.into(),
                        value,
                        unit: unit.into(),
                    },
                })
            };
            if let Some(slowest) = fresh.iter().map(|f| f.end - f.start).max() {
                metric("Max frame", slowest as f64 / 1e6, "ms");
                metric("Completed", count as f64, "frames");
                if fresh.iter().all(|f| f.deadline.is_some()) {
                    let missed = fresh.iter().filter(|f| f.end > f.deadline.unwrap()).count();
                    metric("Missed deadline", missed as f64, "frames");
                }
            }
            store.insert(&Batch {
                session: session.clone(),
                events,
            })?;
            captured = true;
            println!("{sec}s · PSS {memory:.1?} MiB · UI {fps:.1?} frames/s");
        }
    }
    if !captured {
        return Err("Launch recorded, but no memory or frame samples were available".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguishes_launch_time_from_wait_time() {
        assert_eq!(
            launch_ms("Status: ok\nTotalTime: 987\nWaitTime: 1090\n"),
            Some(987.)
        );
        assert_eq!(launch_ms("Status: timeout\nTotalTime: 90"), None);
    }
    #[test]
    fn reads_pss_in_kib_from_android_formats() {
        assert_eq!(
            pss_mb("    TOTAL PSS:   102400 TOTAL RSS: 91000"),
            Some(100.)
        );
        assert_eq!(pss_mb(" TOTAL   32,768 234 95"), Some(32.));
    }
    #[test]
    fn parses_real_frame_deadline() {
        let data = "Flags,IntendedVsync,FrameDeadline,FrameCompleted,\n0,100,150,180,";
        assert_eq!(
            frames(data),
            vec![Frame {
                start: 100,
                end: 180,
                deadline: Some(150)
            }]
        );
    }
    #[test]
    fn counts_only_distinct_completed_frames() {
        assert_eq!(frames("---PROFILEDATA---\nFlags,FrameTimelineVsyncId,IntendedVsync,Vsync,FrameCompleted,\n0,5,111,113,126,\n0,6,111,114,127,\n1,7,210,212,230,\n0,8,309,312,0,\n---PROFILEDATA---"),vec![Frame{start:111,end:127,deadline:None}]);
    }
}
