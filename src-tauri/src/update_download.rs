use base64::{engine::general_purpose::STANDARD, Engine as _};
use minisign_verify::{PublicKey, Signature};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{ipc::Channel, Manager, Resource, ResourceId, State, Webview};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::Update;

type AbortDownload = Box<dyn Fn() + Send>;

/// Portable archives are normally a few tens of megabytes; the cap bounds a
/// misbehaving or malicious server before it can fill the download directory.
const MAX_PORTABLE_ARCHIVE_BYTES: u64 = 500 * 1024 * 1024;
const TAURI_CONFIG: &str = include_str!("../tauri.conf.json");

fn portable_download_within_limit(downloaded: u64, chunk_len: usize, total: Option<u64>) -> bool {
    let next = downloaded.saturating_add(chunk_len as u64);
    next <= MAX_PORTABLE_ARCHIVE_BYTES && total.is_none_or(|total| total <= MAX_PORTABLE_ARCHIVE_BYTES)
}

/* The updater public key is the same minisign key the installer updater verifies
   with, decoded once from the embedded Tauri config. */
fn updater_public_key() -> Result<PublicKey, String> {
    let config: serde_json::Value =
        serde_json::from_str(TAURI_CONFIG).map_err(|error| format!("Invalid Tauri config: {error}"))?;
    let encoded = config
        .pointer("/plugins/updater/pubkey")
        .and_then(|value| value.as_str())
        .filter(|value| !value.is_empty())
        .ok_or("The updater public key is not configured")?;
    let decoded = STANDARD
        .decode(encoded)
        .map_err(|error| format!("Invalid updater public key: {error}"))?;
    let public_key_text = String::from_utf8(decoded)
        .map_err(|error| format!("Invalid updater public key: {error}"))?;
    PublicKey::decode(&public_key_text).map_err(|error| format!("Invalid updater public key: {error}"))
}

/* Tauri's signer writes its minisign signature base64-encoded in the .sig file,
   carrying the version in the signed trusted comment. */
fn decode_portable_signature(encoded: &str, expected_version: &str) -> Result<Signature, String> {
    let decoded = STANDARD
        .decode(encoded.trim())
        .map_err(|error| format!("Invalid portable update signature: {error}"))?;
    let signature_text = String::from_utf8(decoded)
        .map_err(|error| format!("Invalid portable update signature: {error}"))?;
    let signature = Signature::decode(&signature_text)
        .map_err(|error| format!("Invalid portable update signature: {error}"))?;
    let signed_version = signature
        .trusted_comment()
        .split('\t')
        .find_map(|part| part.strip_prefix("version:"))
        .ok_or("The portable update signature does not name a version")?;
    if signed_version != expected_version {
        return Err(format!(
            "The portable update signature is for version {signed_version}, not {expected_version}"
        ));
    }
    Ok(signature)
}

#[derive(Default)]
pub struct UpdateDownload(Mutex<Option<AbortDownload>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

enum VerifiedPackage {
    Installer { update: Box<Update>, bytes: Vec<u8> },
    Portable(PathBuf),
}

impl Resource for VerifiedPackage {}

#[tauri::command]
pub async fn download_update_package(
    webview: Webview,
    state: State<'_, UpdateDownload>,
    update_rid: ResourceId,
    progress: Channel<Progress>,
) -> Result<Option<ResourceId>, String> {
    let mut update = (*webview
        .resources_table()
        .get::<Update>(update_rid)
        .map_err(|error| error.to_string())?)
    .clone();
    update.timeout = Some(Duration::from_secs(300));

    let portable_dir = if super::is_portable_build() {
        Some(
            webview
                .path()
                .download_dir()
                .map_err(|error| error.to_string())?
                .join("CyberFiles"),
        )
    } else {
        None
    };
    let task = {
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        if active.is_some() {
            return Err("An update download is already active".into());
        }
        let started = progress.clone();
        let task = tauri::async_runtime::spawn(async move {
            if let Some(directory) = portable_dir {
                return download_portable(&update.version, &directory, &progress).await;
            }
            let mut downloaded = 0;
            let bytes = update
                .download(
                    |chunk, total| {
                        downloaded += chunk as u64;
                        let _ = progress.send(Progress { downloaded, total });
                    },
                    || {},
                )
                .await
                .map_err(|error| error.to_string())?;
            Ok(VerifiedPackage::Installer {
                update: Box::new(update),
                bytes,
            })
        });
        let abort = task.inner().abort_handle();
        *active = Some(Box::new(move || abort.abort()));
        let _ = started.send(Progress {
            downloaded: 0,
            total: None,
        });
        task
    };

    let result = task.await;
    *state.0.lock().map_err(|error| error.to_string())? = None;
    match result {
        Ok(Ok(package)) => Ok(Some(webview.resources_table().add(package))),
        Ok(Err(error)) => Err(error.to_string()),
        Err(error) if matches!(&error, tauri::Error::JoinError(inner) if inner.is_cancelled()) => {
            Ok(None)
        }
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn cancel_update_download(state: State<'_, UpdateDownload>) -> Result<(), String> {
    if let Some(abort) = state.0.lock().map_err(|error| error.to_string())?.as_ref() {
        abort();
    }
    Ok(())
}

#[tauri::command]
pub async fn apply_update_package(webview: Webview, package_rid: ResourceId) -> Result<(), String> {
    let package = webview
        .resources_table()
        .get::<VerifiedPackage>(package_rid)
        .map_err(|error| error.to_string())?;
    match package.as_ref() {
        VerifiedPackage::Installer { update, bytes } => {
            update
                .as_ref()
                .clone()
                .restart_after_install(true)
                .install(bytes)
                .map_err(|error| error.to_string())?;
            let _ = webview.resources_table().close(package_rid);
            Ok(())
        }
        VerifiedPackage::Portable(path) => webview
            .opener()
            .reveal_item_in_dir(path)
            .map_err(|error| error.to_string()),
    }
}

struct PartialArchive(PathBuf);

impl Drop for PartialArchive {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

async fn download_portable(
    version: &str,
    directory: &Path,
    progress: &Channel<Progress>,
) -> Result<VerifiedPackage, String> {
    if version.is_empty()
        || !version
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".-+".contains(&byte))
    {
        return Err("Invalid portable update version".into());
    }

    let base = format!("https://github.com/CyberGems/CyberFiles/releases/download/v{version}");
    let filename = format!("CyberFiles_{version}_x64-portable.zip");
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|error| error.to_string())?;
    let checksums = client
        .get(format!("{base}/SHA256SUMS.txt"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| error.to_string())?
        .text()
        .await
        .map_err(|error| error.to_string())?;
    let expected = archive_checksum(&checksums, &filename)
        .ok_or("The release does not publish the portable archive checksum")?;
    let signature_text = client
        .get(format!("{base}/{filename}.sig"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("Could not download the portable update signature: {error}"))?
        .text()
        .await
        .map_err(|error| format!("Could not read the portable update signature: {error}"))?;
    let public_key = updater_public_key()?;
    let signature = decode_portable_signature(&signature_text, version)?;
    let mut signature_verifier = public_key
        .verify_stream(&signature)
        .map_err(|error| format!("Could not verify the portable update signature: {error}"))?;

    fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    let destination = directory.join(&filename);
    let partial_path = directory.join(format!(".{filename}.{}.download", std::process::id()));
    // Only this process and a single active download can own its staging file.
    let partial;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&partial_path)
        .map_err(|error| error.to_string())?;
    // The file must be closed before the guard removes it on Windows.
    partial = PartialArchive(partial_path);
    let mut response = client
        .get(format!("{base}/{filename}"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| error.to_string())?;
    let total = response.content_length();
    if total.is_some_and(|total| total > MAX_PORTABLE_ARCHIVE_BYTES) {
        return Err("The portable update package exceeds the download limit".into());
    }
    let mut hash = Sha256::new();
    let mut downloaded = 0;
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        if !portable_download_within_limit(downloaded, chunk.len(), None) {
            return Err("The portable update package exceeds the download limit".into());
        }
        file.write_all(&chunk).map_err(|error| error.to_string())?;
        hash.update(&chunk);
        signature_verifier.update(&chunk);
        downloaded += chunk.len() as u64;
        let _ = progress.send(Progress { downloaded, total });
    }
    file.flush().map_err(|error| error.to_string())?;
    drop(file);
    if !format!("{:x}", hash.finalize()).eq_ignore_ascii_case(expected) {
        return Err("The portable archive checksum does not match".into());
    }
    signature_verifier
        .finalize()
        .map_err(|error| format!("The portable update signature does not match: {error}"))?;
    fs::rename(&partial.0, &destination).map_err(|error| error.to_string())?;
    Ok(VerifiedPackage::Portable(destination))
}

fn archive_checksum<'a>(manifest: &'a str, filename: &str) -> Option<&'a str> {
    manifest.lines().find_map(|line| {
        let (hash, path) = line.split_once(char::is_whitespace)?;
        (path.trim_start_matches([' ', '\t', '*']) == filename
            && hash.len() == 64
            && hash.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then_some(hash)
    })
}

#[cfg(test)]
mod tests {
    use super::{
        archive_checksum, decode_portable_signature, portable_download_within_limit, updater_public_key,
        MAX_PORTABLE_ARCHIVE_BYTES,
    };
    use minisign_verify::PublicKey;

    const TEST_PUBLIC_KEY_TEXT: &str = "untrusted comment: minisign public key: 42776A5AF732AED4\nRWTUrjL3Wmp3QriT74la0PqJXiWR6Aqr+XN2/yOqXLGsh+B0Ty4yoy3r\n";
    const TEST_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUVXJqTDNXbXAzUWcwL2FNTENTN05TM2RJcm40VVJ5MEppRUZmYk84Y2dLQkI5U2VaYkxhOGtBY0dZYS9ROWVlSENLRHJRSDRvTlpMSVA2V3NCbkUvU01YTzNzeFhUSlFVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MjYzNTMxCWZpbGU6ZGF0YS5iaW4JdmVyc2lvbjowLjE1LjAKbW1Na1U1TWF4WWNkVkxoR01reCsyUkdRZ1dFREdZNFNVQ2ZCcUNWVHg1RVdYL1VUSE1FTDJDcU9FN1lOZXRiSzJXVDFwZXMxdnBkdmNjUFV2MlQxRHc9PQo=";

    #[test]
    fn portable_download_cap_applies_to_header_and_streamed_bytes() {
        assert!(portable_download_within_limit(0, 1024, Some(2048)));
        assert!(!portable_download_within_limit(0, 1024, Some(MAX_PORTABLE_ARCHIVE_BYTES + 1)));
        assert!(portable_download_within_limit(MAX_PORTABLE_ARCHIVE_BYTES, 0, None));
        assert!(!portable_download_within_limit(MAX_PORTABLE_ARCHIVE_BYTES, 1, None));
        assert!(!portable_download_within_limit(u64::MAX, 1, None));
    }

    #[test]
    fn portable_update_signature_requires_a_matching_signed_version_and_data() {
        let public_key = PublicKey::decode(TEST_PUBLIC_KEY_TEXT).expect("fixture public key");
        let data = b"portable-fixture-data";
        let signature = decode_portable_signature(TEST_SIGNATURE, "0.15.0").expect("fixture signature");
        public_key.verify(data, &signature, false).expect("fixture signature verifies");
        let mut stream = public_key.verify_stream(&signature).expect("fixture stream verifies");
        stream.update(data);
        stream.finalize().expect("fixture stream finalizes");
        let mut tampered = public_key.verify_stream(&signature).expect("tampered stream starts");
        tampered.update(b"tampered");
        assert!(tampered.finalize().is_err());
        assert!(public_key.verify(b"tampered", &signature, false).is_err());
        assert!(decode_portable_signature(TEST_SIGNATURE, "0.16.0").is_err());
        assert!(decode_portable_signature("not base64", "0.15.0").is_err());
    }

    #[test]
    fn embedded_updater_public_key_decodes() {
        let key = updater_public_key().expect("the configured updater public key is a valid minisign key");
        let signature = decode_portable_signature(TEST_SIGNATURE, "0.15.0").expect("fixture signature");
        assert!(key.verify(b"portable-fixture-data", &signature, false).is_err());
    }

    #[test]
    fn uses_only_the_checksum_for_the_portable_archive() {
        let hash = "a".repeat(64);
        let archive = "CyberFiles_1.2.3_x64-portable.zip";
        let manifest = format!(
            "{}  CyberFiles_1.2.3_x64-setup.exe\r\n{hash}  {archive}\r\n",
            "b".repeat(64)
        );
        assert_eq!(archive_checksum(&manifest, archive), Some(hash.as_str()));
        assert_eq!(archive_checksum(&manifest, "another.zip"), None);
        assert_eq!(
            archive_checksum(&format!("invalid  {archive}"), archive),
            None
        );
    }
}
