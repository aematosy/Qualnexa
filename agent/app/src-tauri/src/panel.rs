//! The window of macOS to choose a folder, alone. The one of the dialog plugin
//! hangs from the window of the Agent and brings it back.
use std::cell::{Cell, RefCell};
use std::path::PathBuf;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSApplication, NSModalPanelWindowLevel, NSModalResponse, NSModalResponseOK, NSOpenPanel, NSWindowCollectionBehavior};
use objc2_foundation::NSString;

thread_local! {
    /// The one that is open. Only the main thread touches it.
    static OPEN: RefCell<Option<Retained<NSOpenPanel>>> = const { RefCell::new(None) };
}

/// In front of the browser, also when macOS does not let the Agent be the active app.
fn to_front(panel: &NSOpenPanel, here: MainThreadMarker) {
    #[allow(deprecated)] // The new way does not come to the front from the background.
    NSApplication::sharedApplication(here).activateIgnoringOtherApps(true);
    panel.setLevel(NSModalPanelWindowLevel);
    panel.orderFrontRegardless();
}

/// Opens it and goes on. `answer` is called once.
pub fn open(title: &str, answer: impl FnOnce(Option<PathBuf>) + 'static) {
    let Some(here) = MainThreadMarker::new() else { return answer(None) };
    let panel = NSOpenPanel::openPanel(here);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setMessage(Some(&NSString::from_str(title)));
    // On the desktop where the person is, also over a browser that fills the screen.
    panel.setCollectionBehavior(NSWindowCollectionBehavior::MoveToActiveSpace | NSWindowCollectionBehavior::FullScreenAuxiliary);
    let (chosen, answer) = (panel.clone(), Cell::new(Some(answer)));
    panel.beginWithCompletionHandler(&RcBlock::new(move |response: NSModalResponse| {
        OPEN.take();
        let folder = (response == NSModalResponseOK).then(|| chosen.URL()).flatten().and_then(|url| url.path()).map(|path| PathBuf::from(path.to_string()));
        if let Some(answer) = answer.take() {
            answer(folder);
        }
    }));
    to_front(&panel, here);
    OPEN.set(Some(panel));
}

/// Shows again the one that is open.
pub fn show() {
    if let (Some(here), Some(panel)) = (MainThreadMarker::new(), OPEN.with_borrow(Clone::clone)) {
        to_front(&panel, here);
    }
}

/// Makes sure that the open one takes the clicks. The Agent can be the active app
/// and its window not have the focus: macOS then ignores a request for it, and
/// the person had to go to another window and come back.
pub fn focus() {
    let (Some(here), Some(panel)) = (MainThreadMarker::new(), OPEN.with_borrow(Clone::clone)) else { return };
    if !NSApplication::sharedApplication(here).isActive() {
        to_front(&panel, here);
        panel.makeKeyAndOrderFront(None);
        return;
    }
    // Also when it seems to have it: another process of macOS draws what it shows, and has to learn it.
    if panel.isKeyWindow() {
        panel.resignKeyWindow();
    }
    panel.becomeKeyWindow();
}

/// Closes the one that is open: nobody waits for it.
pub fn close() {
    if let Some(panel) = OPEN.with_borrow(Clone::clone) {
        // SAFETY: it takes no sender, and this is the main thread, the only one with a panel.
        unsafe { panel.cancel(None) };
    }
}

/// The app that was in front goes back there: the person goes on in the browser.
pub fn give_back() {
    if let Some(here) = MainThreadMarker::new() {
        let app = NSApplication::sharedApplication(here);
        app.hide(None);
        app.unhideWithoutActivation();
    }
}
