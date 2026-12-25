use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// Resolves GitHub CLI only from its standard per-machine installation
/// locations, never through PATH, so a planted executable cannot be launched.
fn locate_github_cli(program_files: Option<&Path>, program_files_x86: Option<&Path>) -> Option<PathBuf> {
    [program_files, program_files_x86]
        .into_iter()
        .flatten()
        .map(|root| root.join("GitHub CLI").join("gh.exe"))
        .find(|candidate| candidate.is_file())
}

fn github_cli_path() -> Option<PathBuf> {
    let program_files = std::env::var_os("ProgramFiles").map(PathBuf::from);
    let program_files_x86 = std::env::var_os("ProgramFiles(x86)").map(PathBuf::from);
    locate_github_cli(program_files.as_deref(), program_files_x86.as_deref())
}

pub fn try_star(repository: &str) -> Result<bool, String> {
    let Some(executable) = github_cli_path() else {
        return Ok(false);
    };
    let mut command = Command::new(executable);
    command.args(["api", "--hostname", "github.com", "--method", "PUT", &format!("user/starred/{repository}")])
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    match command.spawn() {
        Ok(child) => wait_for_cli(child, Duration::from_secs(12)),
        Err(_) => Ok(false),
    }
}

fn wait_for_cli(mut child: Child, timeout: Duration) -> Result<bool, String> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status.success()),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                if let Err(error) = child.kill() {
                    // The child can exit between the last probe and kill.
                    if child.try_wait().map_err(|error| error.to_string())?.is_none() {
                        return Err(error.to_string());
                    }
                }
                child.wait().map_err(|error| error.to_string())?;
                return Ok(false);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_process(args: &[&str]) -> Child {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        command.spawn().unwrap()
    }

    #[test]
    fn resolves_github_cli_only_from_standard_program_locations() {
        let temp = std::env::temp_dir().join(format!("cyberfiles-gh-locate-{}", std::process::id()));
        let root = temp.join("Program Files");
        let cli_dir = root.join("GitHub CLI");
        std::fs::create_dir_all(&cli_dir).unwrap();
        let executable = cli_dir.join("gh.exe");
        std::fs::write(&executable, b"stub").unwrap();
        assert_eq!(locate_github_cli(Some(&root), None), Some(executable.clone()));
        assert_eq!(locate_github_cli(None, Some(&root)), Some(executable));
        assert_eq!(locate_github_cli(None, None), None);
        let _ = std::fs::remove_dir_all(&temp);
    }

    #[test]
    fn successful_cli_is_confirmed() {
        assert!(wait_for_cli(test_process(&["--list"]), Duration::from_secs(5)).unwrap());
    }

    #[test]
    fn failed_cli_uses_fallback() {
        assert!(!wait_for_cli(test_process(&["--invalid-test-argument"]), Duration::from_secs(5)).unwrap());
    }

    #[test]
    fn timed_out_cli_is_terminated_and_reaped() {
        let module = module_path!().split_once("::").unwrap().1;
        let name = format!("{module}::delayed_cli");
        assert!(!wait_for_cli(test_process(&["--ignored", "--exact", &name]), Duration::from_millis(100)).unwrap());
    }

    #[test]
    #[ignore = "child process fixture for timeout test"]
    fn delayed_cli() { std::thread::sleep(Duration::from_secs(30)); }
}
