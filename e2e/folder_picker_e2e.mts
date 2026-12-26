/**
 * Opens the real window to choose a folder, accepts it as a person would and
 * checks what it gives. Only for a CI machine: it moves the keyboard.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { pickFolder } from "../backend/src/runner/folder-picker.js";

if (!process.env.CI) throw new Error("This uses the keyboard: it only works in a CI machine.");
const windows = process.platform === "win32";
const folder = join(realpathSync.native(mkdtempSync(join(tmpdir(), "qualnexa-"))), "Mis pruebas ñ");
mkdirSync(folder);

const powershell = (script: string) => spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" });
/** Accepts (1) or closes (2) the window, like its buttons do. */
const WINDOW = (button: 1 | 2) => `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr w); [DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr w, uint m, System.IntPtr a, System.IntPtr b);'
$w = [Q.W]::FindWindow([NullString]::Value, 'Choose the folder of your tests for Qualnexa')
if ($w -eq [System.IntPtr]::Zero -or -not [Q.W]::IsWindowVisible($w)) { exit 1 }
Start-Sleep 2
[Q.W]::PostMessage($w, 0x111, [System.IntPtr]${button}, [System.IntPtr]::Zero) | Out-Null`;

async function press(accept: boolean): Promise<void> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await sleep(2_000);
    if (windows) {
      if (powershell(WINDOW(accept ? 1 : 2)).status === 0) return;
    } else {
      execFileSync("screencapture", ["-x", join(process.env.RUNNER_TEMP ?? tmpdir(), `window-${accept}.png`)]);
      const done = spawnSync("osascript", ["-e", `tell application "System Events" to key code ${accept ? 36 : 53}`], { encoding: "utf8" });
      if (done.status !== 0) console.log(done.stderr);
      return;
    }
  }
  console.log("The window did not appear.");
}

const until = AbortSignal.timeout(60_000);
const [chosen] = await Promise.all([pickFolder(until, folder), press(true)]);
console.log("Accepted:", chosen);
const [closed] = await Promise.all([pickFolder(AbortSignal.timeout(60_000), folder), press(false)]);
console.log("Closed:", closed);
if (!chosen || basename(chosen).normalize() !== basename(folder).normalize() || closed !== undefined || until.aborted) process.exit(1);
console.log("All good");
