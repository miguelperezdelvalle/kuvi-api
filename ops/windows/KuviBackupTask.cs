using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;

// Compile as a Windows GUI executable: no console is allocated for the task host.
internal static class KuviBackupTask
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 1) return 64;
        string script;
        bool test = false;
        int timeout = 19 * 60 * 1000;
        switch (args[0])
        {
            case "pull": script = "Invoke-KuviBackupPull.ps1"; break;
            case "nas-pull": script = "Invoke-KuviBackupNasPull.ps1"; break;
            case "watch": script = "Invoke-KuviBackupWatch.ps1"; timeout = 4 * 60 * 1000; break;
            case "test-notification": script = "Invoke-KuviBackupWatch.ps1"; test = true; timeout = 60000; break;
            default: return 64;
        }
        string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        DateTime started = DateTime.UtcNow;
        int code = 70;
        try
        {
            string file = Path.Combine(root, script);
            if (!File.Exists(file)) { code = 78; return code; }
            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell\\v1.0\\powershell.exe");
            info.Arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -File \"" + file + "\"" + (test ? " -TestNotification" : "");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.RedirectStandardInput = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            using (Process process = Process.Start(info))
            {
                process.StandardInput.Close();
                Task output = process.StandardOutput.BaseStream.CopyToAsync(Stream.Null);
                Task error = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
                if (!process.WaitForExit(timeout))
                {
                    process.Kill();
                    process.WaitForExit(5000);
                    code = 124;
                }
                else code = process.ExitCode;
                Task.WaitAll(new Task[] { output, error }, 5000);
            }
            return code;
        }
        catch { code = 70; return code; }
        finally
        {
            // Only technical metadata; child output and credentials are never logged.
            try
            {
                string target = Path.Combine(root, "task-runner-" + args[0] + ".json");
                string temporary = Path.Combine(root, ".runner-" + Guid.NewGuid().ToString("N") + ".part");
                string json = "{\"task\":\"" + args[0] + "\",\"startedAt\":\"" + started.ToString("o") + "\",\"finishedAt\":\"" + DateTime.UtcNow.ToString("o") + "\",\"exitCode\":" + code + "}";
                File.WriteAllText(temporary, json, new UTF8Encoding(false));
                if (File.Exists(target)) File.Replace(temporary, target, null);
                else File.Move(temporary, target);
            }
            catch { /* Task Scheduler still receives the original exit code. */ }
        }
    }
}
