//! The window of macOS to choose a folder, alone. The one of the dialog plugin
//! hangs from the window of the Agent and brings it back.
use std::cell::Cell;
use std::path::PathBuf;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSModalResponse, NSModalResponseOK, NSOpenPanel};
use objc2_foundation::NSString;

/// Opens it in front of what the person has, and goes on. `answer` is called once.
pub fn open(title: &str, answer: impl FnOnce(Option<PathBuf>) + 'static) {
    let Some(here) = MainThreadMarker::new() else { return answer(None) };
    #[allow(deprecated)] // The new way does not come to the front from the background.
    NSApplication::sharedApplication(here).activateIgnoringOtherApps(true);

    let panel = NSOpenPanel::openPanel(here);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setMessage(Some(&NSString::from_str(title)));
    let (chosen, answer) = (panel.clone(), Cell::new(Some(answer)));
    panel.beginWithCompletionHandler(&RcBlock::new(move |response: NSModalResponse| {
        let folder = (response == NSModalResponseOK).then(|| chosen.URL()).flatten().and_then(|url| url.path()).map(|path| PathBuf::from(path.to_string()));
        if let Some(answer) = answer.take() {
            answer(folder);
        }
    }));
}
