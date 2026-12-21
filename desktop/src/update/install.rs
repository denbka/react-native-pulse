use super::{release::Download, Result};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

/// Only packaged installations can be replaced. In particular a cargo run
/// from the source checkout must never overwrite a developer's build.
pub(super) fn destination() -> Option<PathBuf> {
    let exe = env::current_exe().ok()?.canonicalize().ok()?;
    #[cfg(target_os = "macos")]
    {
        let bundle = exe.parent()?.parent()?.parent()?;
        if bundle.extension()? == "app"
            && exe == bundle.join("Contents/MacOS/PulseRN")
            && bundle
                .join("Contents/Resources/Toolkit/agent/index.js")
                .is_file()
        {
            return Some(bundle.to_owned());
        }
    }
    #[cfg(not(target_os = "macos"))]
    if exe.file_name()? == EXECUTABLE && exe.parent()?.join("agent/index.js").is_file() {
        return Some(exe);
    }
    None
}

#[cfg(target_os = "macos")]
const EXECUTABLE: &str = "Pulse RN.app";
#[cfg(target_os = "windows")]
const EXECUTABLE: &str = "Pulse RN.exe";
#[cfg(target_os = "linux")]
const EXECUTABLE: &str = "pulse-rn-desktop";

fn extract(dir: &Path, update: &Download) -> Result<PathBuf> {
    let archive = dir.join("update");
    fs::write(&archive, &update.bytes)?;
    #[cfg(target_os = "windows")]
    let tar = PathBuf::from(env::var_os("SystemRoot").ok_or("Missing SystemRoot")?)
        .join("System32/tar.exe");
    #[cfg(not(target_os = "windows"))]
    let tar = "/usr/bin/tar";
    let member = format!("Pulse RN/{EXECUTABLE}");
    let status = Command::new(tar)
        .env_remove("TAR_OPTIONS")
        .current_dir(dir)
        .args(["-xf", "update", &member])
        .status()?;
    if !status.success() {
        return Err("Could not unpack the update".into());
    }
    let staged = dir.join(member);
    if staged.is_symlink() || !staged.canonicalize()?.starts_with(dir.canonicalize()?) {
        return Err("Invalid update path".into());
    }
    #[cfg(target_os = "macos")]
    {
        let plist = staged.join("Contents/Info.plist");
        for (key, expected) in [
            ("CFBundleIdentifier", "com.denbka.pulse-rn"),
            ("CFBundleShortVersionString", &update.version.to_string()),
        ] {
            let value = Command::new("/usr/bin/plutil")
                .args(["-extract", key, "raw"])
                .arg(&plist)
                .output()?;
            if !value.status.success() || std::str::from_utf8(&value.stdout)?.trim() != expected {
                return Err("Unexpected application bundle".into());
            }
        }
        if !Command::new("/usr/bin/codesign")
            .args(["--verify", "--deep", "--strict"])
            .arg(&staged)
            .status()?
            .success()
        {
            return Err("The Mac application signature is invalid".into());
        }
    }
    #[cfg(not(target_os = "macos"))]
    if !staged.is_file() || staged.metadata()?.len() == 0 {
        return Err("Missing desktop executable".into());
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&staged, fs::Permissions::from_mode(0o755))?;
    }
    Ok(staged)
}

#[cfg(target_os = "macos")]
fn replace(staged: &Path, dest: &Path) -> Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let from = CString::new(staged.as_os_str().as_bytes())?;
    let to = CString::new(dest.as_os_str().as_bytes())?;
    // SAFETY: both NUL-terminated paths live through this call. RENAME_SWAP
    // exchanges the bundles atomically, leaving the old one in the tempdir.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_SWAP) } != 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn replace(staged: &Path, dest: &Path) -> Result<()> {
    fs::rename(staged, dest)?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn replace(staged: &Path, dest: &Path) -> Result<()> {
    // Windows keeps running executables locked. Keep a recoverable copy until
    // self-replace has installed the new file and arranged for delayed cleanup.
    let backup = staged.with_file_name("previous.exe");
    fs::copy(dest, &backup)?;
    if let Err(err) = self_replace::self_replace(staged) {
        if !dest.exists() {
            fs::rename(backup, dest)?;
        }
        return Err(err.into());
    }
    Ok(())
}

pub(super) fn install(update: &Download, dest: &Path) -> Result<()> {
    let parent = dest.parent().ok_or("Missing installation folder")?;
    let dir = tempfile::Builder::new()
        .prefix(".pulse-install-")
        .tempdir_in(parent)?;
    let staged = extract(dir.path(), update)?;
    replace(&staged, dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires a packaged desktop archive in dist"]
    fn extract_packaged_desktop() {
        let name = super::super::release::asset_name(env::consts::OS, env::consts::ARCH).unwrap();
        let download = Download {
            version: env!("CARGO_PKG_VERSION").parse().unwrap(),
            bytes: fs::read(Path::new("../dist").join(name)).unwrap(),
        };
        let dir = tempfile::tempdir().unwrap();
        let staged = extract(dir.path(), &download).unwrap();
        #[cfg(target_os = "macos")]
        let staged = staged.join("Contents/MacOS/PulseRN");
        assert!(staged.is_file() && staged.metadata().unwrap().len() > 0);
    }

    #[test]
    fn invalid_download_leaves_current_installation_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(EXECUTABLE);
        fs::write(&path, "original").unwrap();
        let download = Download {
            version: "1.0.0".parse().unwrap(),
            bytes: b"bad archive".to_vec(),
        };
        assert!(extract(dir.path(), &download).is_err());
        assert_eq!(fs::read(path).unwrap(), b"original");
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn replace_preserves_neighboring_files() {
        let dir = tempfile::tempdir().unwrap();
        let staged = dir.path().join("new");
        let installed = dir.path().join("existing");
        fs::write(&installed, "old").unwrap();
        fs::write(&staged, "new").unwrap();
        fs::write(dir.path().join("pulse.sqlite"), "data").unwrap();
        replace(&staged, &installed).unwrap();
        assert_eq!(fs::read(installed).unwrap(), b"new");
        assert_eq!(fs::read(dir.path().join("pulse.sqlite")).unwrap(), b"data");
    }
}
