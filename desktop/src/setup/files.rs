use super::project::Result;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::path::Path;

pub const NAMES: [&str; 4] = ["index.js", "index.d.ts", "agent.js", "agent.d.ts"];
pub type Contents = [Vec<u8>; 4];
const LIMIT: u64 = 1024 * 1024;

pub fn exists(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        _ => Err("io"),
    }
}

pub fn read(path: &Path) -> Result<Vec<u8>> {
    let meta = path.symlink_metadata().map_err(|_| "io")?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err("unsupported");
    }
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) > 1 {
        return Err("unsupported");
    }
    let mut data = Vec::new();
    File::open(path)
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut data))
        .map_err(|_| "io")?;
    if data.len() as u64 > LIMIT {
        return Err("unsupported");
    }
    Ok(data)
}

pub fn contents(dir: &Path) -> Result<Option<Contents>> {
    if !exists(dir)? {
        return Ok(None);
    }
    if !dir.symlink_metadata().is_ok_and(|m| m.is_dir())
        || fs::read_dir(dir)
            .map_err(|_| "io")?
            .take(NAMES.len() + 1)
            .count()
            != NAMES.len()
    {
        return Err("modified");
    }
    let mut files = Contents::default();
    for (name, bytes) in NAMES.iter().zip(&mut files) {
        *bytes = read(&dir.join(name)).map_err(|_| "modified")?;
    }
    Ok(Some(files))
}

// Never recursively remove a project directory. Even while rolling back,
// leave unexpected files and files edited by a second process untouched.
fn clean(dir: &Path, files: &Contents) -> Result<()> {
    if !dir.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        return Err("modified");
    }
    for (name, data) in NAMES.iter().zip(files) {
        let path = dir.join(name);
        if exists(&path)? {
            if read(&path)? != *data {
                return Err("modified");
            }
            fs::remove_file(path).map_err(|_| "io")?;
        }
    }
    fs::remove_dir(dir).map_err(|_| "io")
}

fn write(dir: &Path, files: &Contents) -> Result<()> {
    fs::create_dir(dir).map_err(|_| "stale")?;
    for (name, bytes) in NAMES.iter().zip(files) {
        let path = dir.join(name);
        let result = File::create_new(&path).and_then(|mut f| {
            f.write_all(bytes)?;
            f.sync_all()
        });
        if result.is_err() {
            return match clean(dir, files) {
                Ok(()) => Err("io"),
                Err(_) => Err("recovery"),
            };
        }
    }
    Ok(())
}

pub fn replace(
    entry: &Path,
    original: &[u8],
    next: &[u8],
    dir: &Path,
    old: Option<&Contents>,
    new: Option<&Contents>,
) -> Result<()> {
    let root = entry.parent().ok_or("entry")?;
    let replacement = if next == original {
        None
    } else {
        let perms = entry.symlink_metadata().map_err(|_| "io")?.permissions();
        if perms.readonly() {
            return Err("io");
        }
        let mut file = tempfile::NamedTempFile::new_in(root).map_err(|_| "io")?;
        file.write_all(next)
            .and_then(|_| file.as_file().set_permissions(perms))
            .and_then(|_| file.as_file().sync_all())
            .map_err(|_| "io")?;
        Some(file)
    };
    if read(entry)? != original || contents(dir)?.as_ref() != old {
        return Err("stale");
    }
    transaction(dir, old, new, || {
        if read(entry)? != original {
            return Err("stale");
        }
        if let Some(file) = replacement {
            file.persist(entry).map_err(|_| "io")?;
        }
        Ok(())
    })
}

fn transaction(
    dir: &Path,
    old: Option<&Contents>,
    new: Option<&Contents>,
    commit_entry: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let root = dir.parent().ok_or("entry")?;
    let backup = if let Some(files) = old {
        // Keep ownership of any interrupted backup outside TempDir's recursive destructor.
        let temp = tempfile::Builder::new()
            .prefix(".pulse-rn-backup-")
            .tempdir_in(root)
            .map_err(|_| "io")?
            .keep();
        let path = temp.join("pulse-rn");
        if fs::rename(dir, &path).is_err() {
            let _ = fs::remove_dir(&temp);
            return Err("io");
        }
        if !matches!(contents(&path), Ok(Some(ref found)) if found == files) {
            fs::rename(&path, dir).map_err(|_| "recovery")?;
            let _ = fs::remove_dir(&temp);
            return Err("stale");
        }
        Some((temp, path, files))
    } else {
        None
    };
    let mut installed = false;
    let result = (|| {
        if let Some(files) = new {
            write(dir, files)?;
            installed = true;
        }
        if contents(dir)?.as_ref() != new {
            return Err("stale");
        }
        commit_entry()
    })();
    if result.is_err() && installed {
        clean(dir, new.unwrap()).map_err(|_| "recovery")?;
    }
    if let Some((temp, path, files)) = backup {
        if result.is_ok() {
            clean(&path, files).map_err(|_| "recovery")?;
        } else {
            if exists(dir)? {
                return Err("recovery");
            }
            fs::rename(path, dir).map_err(|_| "recovery")?;
        }
        fs::remove_dir(temp).map_err(|_| "recovery")?;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_entry_write_restores_exact_directory_in_all_three_operations() {
        let project = tempfile::tempdir().unwrap();
        let dir = project.path().join("pulse-rn");
        let old = NAMES.map(|s| s.as_bytes().to_vec());
        let new = NAMES.map(|s| s.to_uppercase().into_bytes());
        for (before, after) in [
            (None, Some(&new)),
            (Some(&old), Some(&new)),
            (Some(&old), None),
        ] {
            if let Some(data) = before {
                write(&dir, data).unwrap();
            }
            let result = transaction(&dir, before, after, || {
                assert_eq!(contents(&dir).unwrap().as_ref(), after);
                Err("io")
            });
            assert_eq!(result, Err("io"));
            assert_eq!(contents(&dir).unwrap().as_ref(), before);
            if let Some(data) = before {
                clean(&dir, data).unwrap();
            }
            assert_eq!(fs::read_dir(project.path()).unwrap().count(), 0);
        }
    }
}
