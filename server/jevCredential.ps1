# Reads the current Windows user's TypeSafe JEV API key from Credential Manager.
# The key goes to stdout for the parent Node process to read in memory; it is
# never passed as an argument or written to a file. Not found: empty output.
$ErrorActionPreference = 'Stop'
if ($env:RESUME_PROTOCOL_JEV_CREDENTIAL_HELPER -ne '1') { exit 2 }
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LoomiCredential {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Credential {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public long LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob;
    public uint Persist; public uint AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  [DllImport("Advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("Advapi32.dll")]
  static extern void CredFree(IntPtr credential);
  public static string Read(string target) {
    IntPtr pointer;
    if (!CredReadW(target, 1, 0, out pointer)) {
      int code = Marshal.GetLastWin32Error();
      if (code == 1168) return null;
      throw new System.ComponentModel.Win32Exception(code);
    }
    try {
      Credential credential = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
      byte[] blob = new byte[credential.CredentialBlobSize];
      Marshal.Copy(credential.CredentialBlob, blob, 0, blob.Length);
      return System.Text.Encoding.UTF8.GetString(blob);
    } finally { CredFree(pointer); }
  }
}
'@
  $key = [LoomiCredential]::Read('JEV_TypeSafe_API_Key')
  if ($key) {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    [Console]::Out.Write($key.Trim())
  }
  exit 0
} catch { exit 3 }
