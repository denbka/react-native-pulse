use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sigstore_trust_root::{SigstoreInstance, TrustedRoot};
use sigstore_types::Bundle;
use sigstore_verify::{VerificationPolicy, Verifier};
use std::{collections::BTreeMap, fs, path::Path, time::Duration};

use super::Result;

const REPO: &str = "https://github.com/madreir/react-native-pulse";
const INDEX: &str = "latest.json";
const SIGNATURE: &str = "latest.sigstore.json";
const LIMIT: u64 = 64 * 1024 * 1024;
const ASSETS: [&str; 4] = [
    "Pulse-RN-macOS-arm64.zip",
    "Pulse-RN-macOS-x64.zip",
    "Pulse-RN-Windows-x64.zip",
    "Pulse-RN-Linux-x64.tar.gz",
];

#[derive(Deserialize)]
struct Manifest {
    version: String,
    files: BTreeMap<String, Asset>,
}

#[derive(Deserialize)]
struct Asset {
    size: u64,
    sha256: String,
}

impl Asset {
    fn verify(&self, bytes: &[u8]) -> Result<()> {
        if self.size == 0
            || self.size > LIMIT
            || bytes.len() as u64 != self.size
            || hex::encode(Sha256::digest(bytes)) != self.sha256
        {
            return Err("Update size or checksum mismatch".into());
        }
        Ok(())
    }
}

fn parse(raw: &[u8]) -> Result<(Version, Manifest)> {
    let manifest: Manifest = serde_json::from_slice(raw)?;
    let version = Version::parse(&manifest.version)?;
    if !version.pre.is_empty() || !version.build.is_empty() {
        return Err("Expected a stable version".into());
    }
    Ok((version, manifest))
}

pub(super) fn asset_name(os: &str, arch: &str) -> Result<&'static str> {
    match (os, arch) {
        ("macos", "aarch64") => Ok(ASSETS[0]),
        ("macos", "x86_64") => Ok(ASSETS[1]),
        ("windows", "x86_64") => Ok(ASSETS[2]),
        ("linux", "x86_64") => Ok(ASSETS[3]),
        _ => Err("Unsupported update target".into()),
    }
}

fn verify_signature(raw: &[u8], signature: &[u8], git_ref: &str) -> Result<()> {
    let bundle = Bundle::from_json(std::str::from_utf8(signature)?)?;
    let root = TrustedRoot::from_embedded(SigstoreInstance::PublicGood)?;
    let policy = VerificationPolicy::new(
        format!("{REPO}/.github/workflows/release.yml@{git_ref}"),
        "https://token.actions.githubusercontent.com",
    );
    Verifier::new(&root)?.verify(raw, &bundle, &policy)?;
    Ok(())
}

pub(super) struct Download {
    pub version: Version,
    pub bytes: Vec<u8>,
}

fn fetch(url: &str, limit: u64) -> Result<Vec<u8>> {
    let timeout = if limit > 1024 * 1024 { 120 } else { 20 };
    let config = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(4)
        .timeout_global(Some(Duration::from_secs(timeout)))
        .build();
    let mut response = ureq::Agent::new_with_config(config).get(url).call()?;
    if response.status() != 200 {
        return Err("Unexpected GitHub response".into());
    }
    Ok(response
        .body_mut()
        .with_config()
        .limit(limit)
        .read_to_vec()?)
}

pub(super) fn check(
    current: &Version,
    cache: &Path,
    downloading: impl FnOnce(),
) -> Result<Option<Download>> {
    let raw = fetch(
        &format!("{REPO}/releases/latest/download/{INDEX}"),
        16 * 1024,
    )?;
    let (version, manifest) = parse(&raw)?;
    if version <= *current {
        return Ok(None);
    }
    // Never follow an asset URL from the manifest. Pin the version, filename,
    // publisher workflow and tag together, including during a concurrent release.
    let base = format!("{REPO}/releases/download/v{version}");
    let signature = fetch(&format!("{base}/{SIGNATURE}"), 256 * 1024)?;
    verify_signature(&raw, &signature, &format!("refs/tags/v{version}"))?;
    let name = asset_name(std::env::consts::OS, std::env::consts::ARCH)?;
    let asset = manifest.files.get(name).ok_or("Missing platform package")?;
    if !(1..=LIMIT).contains(&asset.size) {
        return Err("Invalid update size".into());
    }
    if fs::metadata(cache).is_ok_and(|info| info.len() == asset.size) {
        if let Ok(bytes) = fs::read(cache) {
            if asset.verify(&bytes).is_ok() {
                return Ok(Some(Download { version, bytes }));
            }
        }
    }
    downloading();
    let bytes = fetch(&format!("{base}/{name}"), asset.size + 1)?;
    asset.verify(&bytes)?;
    // Cache is optional. Recheck against the signed digest on every reuse.
    if let Some(dir) = cache.parent() {
        if let Ok(mut staged) =
            fs::create_dir_all(dir).and_then(|_| tempfile::NamedTempFile::new_in(dir))
        {
            use std::io::Write;
            if staged.write_all(&bytes).is_ok() {
                let _ = staged.persist(cache);
            }
        }
    }
    Ok(Some(Download { version, bytes }))
}

// CI runs this read-only check with the actual Linux app before publishing.
// The app's install path always requires a tag and a strictly newer version.
pub fn verify_directory(dir: &Path, main_build: bool) -> Result<()> {
    let raw = fs::read(dir.join(INDEX))?;
    let (version, manifest) = parse(&raw)?;
    if version.to_string() != env!("CARGO_PKG_VERSION") {
        return Err("Unexpected release version".into());
    }
    let tag = format!("refs/tags/v{version}");
    let git_ref = if main_build { "refs/heads/main" } else { &tag };
    verify_signature(&raw, &fs::read(dir.join(SIGNATURE))?, git_ref)?;
    for name in ASSETS {
        manifest
            .files
            .get(name)
            .ok_or("Missing required package")?
            .verify(&fs::read(dir.join(name))?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_release_and_target_selection() {
        let version =
            |s: &str| parse(format!(r#"{{"version":"{s}","files":{{}}}}"#).as_bytes()).map(|x| x.0);
        assert!(version("0.10.0").unwrap() > version("0.9.9").unwrap());
        for v in [
            "0.4.1-rc.1",
            "1.2.3+build",
            "../latest",
            "v2",
            "0.5.0/other",
        ] {
            assert!(version(v).is_err());
        }
        assert_eq!(
            asset_name("macos", "aarch64").unwrap(),
            "Pulse-RN-macOS-arm64.zip"
        );
        assert_eq!(
            asset_name("macos", "x86_64").unwrap(),
            "Pulse-RN-macOS-x64.zip"
        );
        assert_eq!(
            asset_name("windows", "x86_64").unwrap(),
            "Pulse-RN-Windows-x64.zip"
        );
        assert_eq!(
            asset_name("linux", "x86_64").unwrap(),
            "Pulse-RN-Linux-x64.tar.gz"
        );
        assert!(asset_name("linux", "aarch64").is_err());
    }

    #[test]
    fn reject_corruption_wrong_length_and_missing_signature() {
        let asset = Asset {
            size: 3,
            sha256: hex::encode(Sha256::digest(b"abc")),
        };
        asset.verify(b"abc").unwrap();
        assert!(asset.verify(b"bad").is_err());
        assert!(asset.verify(b"a").is_err());
        assert!(verify_signature(b"{}", b"{}", "refs/tags/v1.0.0").is_err());
    }
}
