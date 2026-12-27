//! What a terminal of this person has and a program opened with a click does not:
//! where Java, Node.js or Maven are, when they were installed with Homebrew, nvm or SDKMAN.
#[cfg(unix)]
const NAMES: [&str; 2] = ["PATH", "JAVA_HOME"];

#[cfg(windows)]
pub fn environment() -> Vec<(&'static str, String)> {
    // The one of the system is the same for every program.
    Vec::new()
}

/// Asked once to the shell of the person. Without an answer, what the Agent has.
#[cfg(unix)]
pub fn environment() -> Vec<(&'static str, String)> {
    use std::sync::OnceLock;
    static ASKED: OnceLock<Vec<(&'static str, String)>> = OnceLock::new();
    ASKED.get_or_init(|| std::env::var("SHELL").ok().and_then(|shell| ask(&shell)).unwrap_or_default()).clone()
}

#[cfg(unix)]
fn ask(shell: &str) -> Option<Vec<(&'static str, String)>> {
    use std::io::Read;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::sync::mpsc::channel;
    use std::time::Duration;

    const MARK: &str = "__qualnexa__";
    let script = NAMES.map(|name| format!(r#"printf '%s' "{MARK}${name}""#)).join("; ") + &format!("; printf {MARK}");
    // A session of its own: an interactive shell would take the terminal, if there is one.
    let mut child = Command::new(shell).args(["-ilc", &script]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).process_group(0).spawn().ok()?;
    let mut output = child.stdout.take()?;
    let (sender, answer) = channel();
    std::thread::spawn(move || {
        // What it starts may keep the output open: the last mark is the end.
        let (mut said, mut part) = (Vec::new(), [0; 4096]);
        while let Ok(size @ 1..) = output.read(&mut part) {
            said.extend_from_slice(&part[..size]);
            if String::from_utf8_lossy(&said).matches(MARK).count() > NAMES.len() {
                break;
            }
        }
        let _ = sender.send(String::from_utf8_lossy(&said).into_owned());
    });
    let said = answer.recv_timeout(Duration::from_secs(8));
    let _ = child.kill();
    let _ = child.wait();
    let said = said.ok()?;
    let mut values = said.split(MARK).skip(1);
    let found: Vec<_> = NAMES.into_iter().zip(&mut values).map(|(name, value)| (name, value.to_owned())).filter(|(_, value)| !value.is_empty()).collect();
    // Cut half way, nothing of it is trusted.
    values.next().map(|_| found)
}

#[cfg(all(test, unix))]
mod tests {
    use super::ask;

    #[test]
    fn the_shell_says_where_the_tools_are() {
        let found = ask("/bin/sh").unwrap();
        assert!(found.iter().any(|(name, value)| *name == "PATH" && value.contains("/bin")), "{found:?}");
        assert!(ask("/nowhere/shell").is_none());
        assert!(ask("/usr/bin/true").is_none());
    }
}
