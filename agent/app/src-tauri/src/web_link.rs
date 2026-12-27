//! `qualnexa://connect?request=…&browser=…`, the button of the web. Anyone can
//! write one: it only asks the usual Qualnexa for the permission that someone
//! of the team still has to give there.
use std::path::Path;
use std::process::Command;

use url::Url;

/// The browsers that the web can name, and how macOS calls them.
const BROWSERS: [(&str, &str); 4] =
    [("chrome", "com.google.Chrome"), ("edge", "com.microsoft.edgemac"), ("firefox", "org.mozilla.firefox"), ("safari", "com.apple.Safari")];

#[derive(Debug, Default, PartialEq)]
pub struct Asked {
    /// With it, the page that asked finds the request and shows it itself.
    pub request: Option<String>,
    pub browser: Option<&'static str>,
}

pub fn read(url: &Url) -> Option<Asked> {
    if url.scheme() != "qualnexa" || url.host_str() != Some("connect") {
        return None;
    }
    let value = |name: &str| url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
    Some(Asked {
        request: value("request").filter(|id| (20..=64).contains(&id.len()) && id.chars().all(|letter| letter.is_ascii_alphanumeric() || letter == '-')),
        browser: value("browser").and_then(|name| BROWSERS.iter().find(|(known, _)| *known == name)).map(|(name, _)| *name),
    })
}

/// Opens it in the browser where the person uses Qualnexa, or in the one of the system.
pub fn open(address: &str, remembered: &Path) -> bool {
    let name = std::fs::read_to_string(remembered).unwrap_or_default();
    let Some((_, id)) = BROWSERS.iter().find(|(known, _)| *known == name) else { return false };
    Command::new("/usr/bin/open").args(["-b", id, address]).status().is_ok_and(|status| status.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_request_and_a_known_browser_are_read() {
        let of = |text: &str| read(&Url::parse(text).unwrap());
        let id = "3f0c5a52-7d3f-4f0e-9d53-0d6f7a3b1c11";
        assert_eq!(of(&format!("qualnexa://connect?request={id}&browser=chrome&server=https://evil.test")), Some(Asked { request: Some(id.into()), browser: Some("chrome") }));
        assert_eq!(of("qualnexa://connect?request=../../x&browser=com.evil.App"), Some(Asked::default()));
        assert_eq!(of("qualnexa://connect"), Some(Asked::default()));
        assert_eq!(of("qualnexa://other"), None);
    }
}
