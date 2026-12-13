using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class PrismaLauncher
{
    [STAThread]
    private static void Main()
    {
        string directory = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(directory, "desktop", "launch.mjs");
        var startInfo = new ProcessStartInfo
        {
            FileName = Path.Combine(directory, "node", "node.exe"),
            Arguments = "\"" + script + "\"",
            WorkingDirectory = directory,
            CreateNoWindow = true,
            UseShellExecute = false
        };
        startInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        startInfo.EnvironmentVariables.Remove("NODE_PATH");

        try
        {
            using (new Mutex(false, @"Local\PRISMA-Desktop-Active"))
            using (Process launcher = Process.Start(startInfo))
            {
                launcher.WaitForExit();
                if (launcher.ExitCode == 0) return;
            }
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // Report the launch failure without exposing the runtime environment.
        }
        MessageBox.Show(
            "Réessaie dans quelques instants. Si le problème persiste, redémarre le PC, puis rouvre PRISMA.",
            "PRISMA n’a pas pu démarrer", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}
