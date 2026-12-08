// secrets.mjs — where the importer keeps its two secrets, per operating system. Never in a plain file.
//   Mac:     the Keychain, through the `security` tool (setup-keychain.sh writes them).
//   Windows: one DPAPI file per secret in %APPDATA%\hotzaot, encrypted to this Windows user on this
//            computer (setup-windows.ps1 writes them). Read back through the built-in PowerShell, with
//            the file path in an environment variable and the value as base64 on stdout, so no secret
//            and no Hebrew path ever sits on a command line.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const winSecretPath = (service) =>
  join(process.env.APPDATA || join(process.env.USERPROFILE || "", "AppData", "Roaming"), "hotzaot", `${service}.dpapi`);

// Returns the stored text, or null when there is no such secret.
export function readSecret(service) {
  if (process.platform === "darwin") {
    let raw;
    try {
      raw = execFileSync("security", ["find-generic-password", "-s", service, "-a", "owner", "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch { return null; }
    // `security` prints the value as hex when it holds non-ASCII characters.
    if (/^[0-9a-f]+$/i.test(raw) && raw.length % 2 === 0 && !raw.startsWith("{")) raw = Buffer.from(raw, "hex").toString("utf8");
    return raw;
  }
  if (process.platform === "win32") {
    const file = winSecretPath(service);
    if (!existsSync(file)) return null;
    const ps = "Add-Type -AssemblyName System.Security; [Console]::Out.Write([Convert]::ToBase64String(" +
      "[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($env:HZ_BLOB),$null,'CurrentUser')))";
    const b64 = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
      { encoding: "utf8", env: { ...process.env, HZ_BLOB: file }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
    return Buffer.from(b64, "base64").toString("utf8");
  }
  return null;
}

// Whether a secret is stored, without reading it (no prompt, no PowerShell decrypt).
export function hasSecret(service) {
  if (process.platform === "darwin") {
    try { execFileSync("security", ["find-generic-password", "-s", service, "-a", "owner"], { stdio: "ignore" }); return true; } catch { return false; }
  }
  if (process.platform === "win32") return existsSync(winSecretPath(service));
  return false;
}

// Stores a secret: the Keychain on a Mac, a DPAPI file on Windows. Used by setup-login.mjs, which
// runs in the owner's own window. On a Mac the value is passed to `security` as an argument, as the
// first setup scripts did; it is never written to a file or printed.
export function writeSecret(service, text) {
  if (process.platform === "darwin") {
    // Node's error for a failed command quotes the whole command line, the secret with it: never pass
    // that on, only the exit code.
    try {
      execFileSync("security", ["add-generic-password", "-U", "-s", service, "-a", "owner", "-w", text], { stdio: "ignore" });
    } catch (e) {
      throw new Error(`the Keychain refused to store ${service} (security exit ${e?.status ?? "?"})`);
    }
    return service;
  }
  if (process.platform === "win32") return writeSecretWin(service, text);
  throw new Error("This importer runs on a Mac or on Windows.");
}

// Windows only, for tests and for re-running setup from code. Mac setup stays setup-keychain.sh.
export function writeSecretWin(service, text) {
  const file = winSecretPath(service);
  const ps = "Add-Type -AssemblyName System.Security; New-Item -ItemType Directory -Force -Path (Split-Path -LiteralPath $env:HZ_BLOB) | Out-Null; " +
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[IO.File]::WriteAllBytes($env:HZ_BLOB,[Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))";
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
    { input: Buffer.from(text, "utf8").toString("base64"), env: { ...process.env, HZ_BLOB: file }, stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  return file;
}
