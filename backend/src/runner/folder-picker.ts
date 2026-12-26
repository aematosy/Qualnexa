import { spawn } from "node:child_process";

const TITLE = "Choose the folder of your tests for Qualnexa";
/** Nobody is in front of the computer. */
export const PICK_MS = 5 * 60_000;

/** This system cannot open one, or it failed: not that the person closed it. */
export class NoPickerError extends Error {}

interface Picker {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

const MAC = `on run argv
  tell me to activate
  if (count of argv) > 1 then
    try
      set startIn to (POSIX file (item 2 of argv)) as alias
      return POSIX path of (choose folder with prompt (item 1 of argv) default location startIn)
    on error number n
      if n is -128 then error number -128
    end try
  end if
  return POSIX path of (choose folder with prompt (item 1 of argv))
end run`;

/**
 * The window of the Explorer: the one of .NET Framework is an old tree. It
 * needs an owner that is on top, because Windows opens those of a background
 * program behind the rest.
 */
const WINDOWS = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class FolderWindow {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid id, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }

  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void GetResult(out IShellItem item);
  }

  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
  class FileOpenDialog { }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, out IShellItem item);

  const int Cancelled = unchecked((int)0x800704C7);

  public static string Choose(string title, string startIn) {
    using (Form owner = new Form()) {
      owner.FormBorderStyle = FormBorderStyle.None;
      owner.ShowInTaskbar = false;
      owner.StartPosition = FormStartPosition.CenterScreen;
      owner.Size = new Size(1, 1);
      owner.Opacity = 0;
      owner.TopMost = true;
      owner.Show();
      owner.Activate();

      IFileDialog dialog = (IFileDialog)new FileOpenDialog();
      uint options;
      dialog.GetOptions(out options);
      dialog.SetOptions(options | 0x20 | 0x40);
      dialog.SetTitle(title);
      if (!String.IsNullOrEmpty(startIn) && System.IO.Directory.Exists(startIn)) {
        Guid id = typeof(IShellItem).GUID;
        IShellItem folder;
        SHCreateItemFromParsingName(startIn, IntPtr.Zero, ref id, out folder);
        dialog.SetFolder(folder);
      }
      int result = dialog.Show(owner.Handle);
      if (result == Cancelled) return null;
      Marshal.ThrowExceptionForHR(result);
      IShellItem chosen;
      string path;
      dialog.GetResult(out chosen);
      chosen.GetDisplayName(0x80058000, out path);
      return path;
    }
  }
}
'@
$chosen = [FolderWindow]::Choose($env:QUALNEXA_PICK_TITLE, $env:QUALNEXA_PICK_START)
if ($null -eq $chosen) { exit 3 }
[Console]::Out.Write($chosen)
`;

/** What opens the window on each system, best first. */
export function pickersFor(platform: NodeJS.Platform, startIn?: string): Picker[] {
  switch (platform) {
    case "darwin": return [{ command: "/usr/bin/osascript", args: ["-e", MAC, TITLE, ...(startIn ? [startIn] : [])] }];
    case "win32": return [{
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(WINDOWS, "utf16le").toString("base64")],
      env: { QUALNEXA_PICK_TITLE: TITLE, QUALNEXA_PICK_START: startIn ?? "" },
    }];
    default: return [
      { command: "zenity", args: ["--file-selection", "--directory", `--title=${TITLE}`, ...(startIn ? [`--filename=${startIn}/`] : [])] },
      { command: "kdialog", args: ["--title", TITLE, "--getexistingdirectory", startIn ?? "."] },
    ];
  }
}

/** `undefined`: closed without choosing. Any other end that gives no folder is a failure. */
export function outcomeOf(platform: NodeJS.Platform, code: number | null, output: string, error: string): string | undefined {
  // What it writes ends in a line of its own; the folder may end in a space.
  const path = output.replace(/\r?\n$/, "");
  if (code === 0 && path) return path.length > 1 && platform !== "win32" ? path.replace(/\/$/, "") : path;
  const closed = platform === "win32" ? code === 3 : platform === "darwin" ? error.includes("-128") : code === 1 && !/display/i.test(error);
  if (closed) return undefined;
  throw new NoPickerError(error.trim().split("\n")[0]?.slice(0, 300) || "The window to choose a folder could not be opened.");
}

function open(picker: Picker, signal: AbortSignal): Promise<{ code: number | null; output: string; error: string } | undefined> {
  return new Promise((resolve, reject) => {
    const child = spawn(picker.command, picker.args, { env: { ...process.env, ...picker.env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, signal });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => errors.push(chunk));
    child.once("error", (error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") resolve(undefined); else reject(error); });
    child.once("close", (code) => resolve({ code, output: Buffer.concat(output).toString("utf8"), error: Buffer.concat(errors).toString("utf8") }));
  });
}

/** Opens the window of this system to choose a folder. `undefined` when it was closed, or nobody answered. */
export async function pickFolder(signal: AbortSignal, startIn?: string): Promise<string | undefined> {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(PICK_MS)]);
  for (const picker of pickersFor(process.platform, startIn)) {
    try {
      const done = await open(picker, limit);
      if (done) return outcomeOf(process.platform, done.code, done.output, done.error);
    } catch (error) {
      if (limit.aborted) return undefined;
      throw error;
    }
  }
  throw new NoPickerError("This system has no window to choose folders (zenity or kdialog).");
}
