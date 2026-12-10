// secrets.mjs — where the importer keeps its two secrets, per operating system. Never in a plain file.
//   Mac:     the Keychain, through the `security` tool, the value on its stdin (writeSecretMac).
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

// Stores a secret: the Keychain on a Mac, a DPAPI file on Windows. Used by setup-login.mjs and by the
// two setup-*keychain.sh scripts, which run in the owner's own window. On a Mac the value goes to
// `security -i` on stdin, never on a command line, so `ps` and Activity Monitor never show it.
export function writeSecret(service, text) {
  if (process.platform === "darwin") return writeSecretMac(service, text);
  if (process.platform === "win32") return writeSecretWin(service, text);
  throw new Error("This importer runs on a Mac or on Windows.");
}

// `security -i` reads one command per line, a line of at most about 4,000 bytes, and prints the part
// of a longer line it could not parse. So the value is quoted, a line break or an over-long value is
// refused before anything runs, every output of `security` is dropped (only its exit code is passed
// on), and the value is read back to prove the Keychain kept it exactly.
export function writeSecretMac(service, text) {
  const q = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  if (/[\r\n\0]/.test(text)) throw new Error(`${service} has a line break, so it was not stored`);
  const line = `add-generic-password -U -s ${q(service)} -a owner -w ${q(text)}\n`;
  if (Buffer.byteLength(line, "utf8") > 4000) throw new Error(`${service} is too long to store in the Keychain, so it was not stored`);
  try {
    execFileSync("security", ["-i"], { input: line, stdio: ["pipe", "ignore", "ignore"] });
  } catch (e) {
    throw new Error(`the Keychain refused to store ${service} (security exit ${e?.status ?? "?"})`);
  }
  if (readSecret(service) !== text) throw new Error(`the Keychain did not keep ${service} as typed`);
  return service;
}

// Windows only, for tests and for re-running setup from code. The Windows setup windows (setup-windows.ps1,
// setup-bank-windows.ps1) encrypt in their own process and start no child process with the value.
export function writeSecretWin(service, text) {
  const file = winSecretPath(service);
  const ps = "Add-Type -AssemblyName System.Security; New-Item -ItemType Directory -Force -Path (Split-Path -LiteralPath $env:HZ_BLOB) | Out-Null; " +
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[IO.File]::WriteAllBytes($env:HZ_BLOB,[Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))";
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
    { input: Buffer.from(text, "utf8").toString("base64"), env: { ...process.env, HZ_BLOB: file }, stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  return file;
}
