using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;

[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]
[assembly: AssemblyProduct("AEGIS")]
[assembly: AssemblyTitle("AEGIS 1.0.0 Windows Setup")]

internal static class Setup
{
    private const string Payload = "AEGIS.Setup.Payload.zip";

    private static string QuotePath(string path)
    {
        int trailingSlashes = path.Length - path.TrimEnd('\\').Length;
        return "\"" + path + new string('\\', trailingSlashes) + "\"";
    }

    private static int Main(string[] args)
    {
        string installDir = null;
        bool noPath = false;
        bool noShortcut = false;
        string temporary = null;
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--help":
                    case "/?":
                        Console.WriteLine("Usage: setup.exe [--install-dir PATH] [--no-path] [--no-shortcut]");
                        Console.WriteLine("Default installation: %LOCALAPPDATA%\\AEGIS\\app");
                        Console.WriteLine("AEGIS 1.0.0 includes Node.js and embedded Python.");
                        return 0;
                    case "--install-dir":
                        if (++i == args.Length)
                            throw new ArgumentException("--install-dir requires a directory.");
                        installDir = Path.GetFullPath(args[i]);
                        break;
                    case "--no-path":
                        noPath = true;
                        break;
                    case "--no-shortcut":
                        noShortcut = true;
                        break;
                    default:
                        throw new ArgumentException("Unknown setup option: " + args[i]);
                }
            }

            if (!Environment.Is64BitOperatingSystem)
                throw new PlatformNotSupportedException("AEGIS setup requires 64-bit Windows.");

            string stagingRoot = Path.GetTempPath();
            if (stagingRoot.Length > 85)
                stagingRoot = installDir == null
                    ? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                    : Path.GetDirectoryName(installDir);
            if (String.IsNullOrEmpty(stagingRoot) || stagingRoot.Length > 112 ||
                (installDir != null && installDir.Length > 132))
                throw new IOException("Use a shorter local installation path, for example --install-dir D:\\AEGIS.");
            temporary = Path.Combine(stagingRoot, "ag-" + Guid.NewGuid().ToString("N").Substring(0, 16));
            Directory.CreateDirectory(temporary);
            string zip = Path.Combine(temporary, "payload.zip");
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(Payload))
            {
                if (source == null)
                    throw new InvalidDataException("The setup payload is missing.");
                using (FileStream output = File.Create(zip))
                    source.CopyTo(output);
            }
            string files = Path.Combine(temporary, "files");
            ZipFile.ExtractToDirectory(zip, files);

            string powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
            string arguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "
                + QuotePath(Path.Combine(files, "install.ps1")) + " -PayloadRoot " + QuotePath(files);
            if (installDir != null)
                arguments += " -InstallDir " + QuotePath(installDir);
            if (noPath)
                arguments += " -NoPath";
            if (noShortcut)
                arguments += " -NoShortcut";

            using (Process installer = Process.Start(new ProcessStartInfo(powershell, arguments) { UseShellExecute = false }))
            {
                installer.WaitForExit();
                return installer.ExitCode;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("AEGIS setup failed: " + error.Message);
            return 1;
        }
        finally
        {
            if (temporary != null)
            {
                try { Directory.Delete(temporary, true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }
}
