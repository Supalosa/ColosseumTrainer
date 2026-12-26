// Windows entry point for the local JVM build. Keep startup errors visible
// when launched from Explorer.
using System;
using System.Diagnostics;
using System.IO;

class Fortis
{
    static int Main(string[] args)
    {
        try
        {
            foreach (string arg in args)
                if (arg != "--benchmark" && arg != "--lite" && arg != "--uncapped")
                    throw new ArgumentException("Usage: Fortis.exe [--lite] [--benchmark [--uncapped]]");

            Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
            var start = new ProcessStartInfo("node.exe", "native/launch.cjs " + string.Join(" ", args));
            start.UseShellExecute = false;
            start.EnvironmentVariables["RUNELITE_REPO"] = Path.GetFullPath("out/desktop");
            using (var worker = Process.Start(start))
            {
                worker.WaitForExit();
                if (worker.ExitCode == 0) return 0;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
        }
        if (args.Length == 0 && !Console.IsInputRedirected)
        {
            Console.WriteLine("Check that Node.js and Java are installed. Press Enter to close.");
            Console.ReadLine();
        }
        return 1;
    }
}
