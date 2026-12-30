using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.ComponentModel;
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

    private static Action<int,string> Progress = delegate {};
    private static string Failure;
    [STAThread]
    private static int Main(string[] args)
    {
        if (Array.IndexOf(args,"--silent")>=0 || Array.IndexOf(args,"--help")>=0 ||
            Array.IndexOf(args,"/?")>=0 || (Array.IndexOf(args,"--wizard")<0 && Array.IndexOf(args,"--no-path")>=0 && Array.IndexOf(args,"--no-shortcut")>=0))
            return Install(args);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string destination=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"AegisDesktop","Core");
        int pos=Array.IndexOf(args,"--install-dir");
        if (pos>=0 && pos+1<args.Length) destination=args[pos+1];
        var form=new Form {Text="Aegis Desktop Setup",ClientSize=new Size(540,306),StartPosition=FormStartPosition.CenterScreen,
            MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog,BackColor=Color.White,
            Font=new Font("Segoe UI",10),AutoScaleMode=AutoScaleMode.Dpi};

        var title=new Label {Text="Install Aegis Desktop",Left=24,Top=20,Width=480,Height=42,Font=new Font("Segoe UI",18,FontStyle.Bold)};
        var hint=new Label {Text="Choose an installation folder. Close AEGIS before updating.",Left=26,Top=70,Width=500,Height=30};
        var folder=new TextBox {Text=destination,Left=27,Top=104,Width=383};
        var browse=new Button {Text="Browse…",Left=418,Top=102,Width=95,Height=29};
        if (pos>=0) {folder.ReadOnly=true;browse.Enabled=false;}
        var status=new Label {Left=26,Top=150,Width=488,Height=42};
        var bar=new ProgressBar {Left=27,Top=195,Width=484,Height=22,Style=ProgressBarStyle.Continuous};
        var next=new Button {Text="Install",Left=395,Top=248,Width=116,Height=34};
        var cancel=new Button {Text="Cancel",Left=276,Top=248,Width=106,Height=34};
        form.Controls.AddRange(new Control[]{title,hint,folder,browse,status,bar,next,cancel});
        Action refresh=delegate {
            bool update=File.Exists(Path.Combine(folder.Text,".aegis-install.json"));
            title.Text=update?"Update Aegis Desktop":"Install Aegis Desktop";
            next.Text=update?"Update":"Install";
            status.Text=update?"Your settings, downloaded models and sessions will be kept.":"Includes the desktop dashboard, command line tools and runtime.";
        };
        refresh();
        folder.TextChanged+=delegate {refresh();};
        browse.Click+=delegate {
            using (var d=new FolderBrowserDialog {SelectedPath=folder.Text,Description="Choose a dedicated AEGIS folder"})
                if(d.ShowDialog(form)==DialogResult.OK) folder.Text=d.SelectedPath;
        };
        bool running=false,finished=false;
        int result=2;
        form.FormClosing+=delegate(object sender,FormClosingEventArgs e){e.Cancel=running;};
        cancel.Click+=delegate {form.Close();};
        next.Click+=delegate {
            if(finished){form.Close();return;}
            if(!Path.IsPathRooted(folder.Text)){status.Text="Choose a full Windows folder path.";return;}
            string target=folder.Text;
            var options=new System.Collections.Generic.List<string>{"--install-dir",target};
            foreach(string arg in args) if(arg=="--no-path" || arg=="--no-shortcut") options.Add(arg);
            running=true;
            folder.Enabled=browse.Enabled=next.Enabled=cancel.Enabled=false;
            title.Text="Setting up AEGIS";
            hint.Text="Please keep this window open until setup finishes.";
            var worker=new BackgroundWorker {WorkerReportsProgress=true};
            Progress=(n,s)=>worker.ReportProgress(n,s);
            worker.ProgressChanged+=(s,e)=>{bar.Value=e.ProgressPercentage;status.Text=e.UserState+"  "+bar.Value+"%";};
            worker.DoWork+=(s,e)=>{e.Result=Install(options.ToArray());};
            worker.RunWorkerCompleted+=(s,e)=>{
                running=false;finished=true;
                result=e.Error==null?(int)e.Result:1;
                next.Enabled=true;next.Text="Finish";cancel.Visible=false;
                if(result==0){
                    bar.Value=100;title.Text="AEGIS is ready";
                    hint.Text="Open Aegis Desktop using the desktop shortcut.";
                    status.Text="Installation complete. Core starts when you open Desktop.";
                } else {
                    title.Text="Setup did not finish";
                    hint.Text="Close any running AEGIS processes and try again.";
                    status.Text="No further changes will be made.";
                    MessageBox.Show(form,e.Error==null?Failure:e.Error.Message,"Aegis Desktop Setup",MessageBoxButtons.OK,MessageBoxIcon.Error);
                }
            };
            worker.RunWorkerAsync();
        };
        Application.Run(form);
        return result;
    }

    private static int Install(string[] args)
    {
        string installDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"AegisDesktop","Core");
        bool noPath = true;
        bool noShortcut = false;
        string temporary = null;
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--silent": break;
                    case "--help":
                    case "/?":
                        Console.WriteLine("Usage: setup.exe [--install-dir PATH] [--no-path] [--no-shortcut]");
                        Console.WriteLine("Default installation: %LOCALAPPDATA%\\AegisDesktop\\Core");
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
            Progress(3,"Preparing files");
            string zip = Path.Combine(temporary, "payload.zip");
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(Payload))
            {
                if (source == null)
                    throw new InvalidDataException("The setup payload is missing.");
                using (FileStream output = File.Create(zip))
                    source.CopyTo(output);
            }
            string files = Path.Combine(temporary, "files");
            using(var archive=ZipFile.OpenRead(zip))
            {
                int count=0,previous=-1;
                foreach(var entry in archive.Entries)
                {
                    string file=Path.GetFullPath(Path.Combine(files,entry.FullName));
                    if(!file.StartsWith(files+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Invalid archive path.");
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    if(entry.Name.Length!=0) entry.ExtractToFile(file);
                    int n=5+50*(++count)/archive.Entries.Count;
                    if(n!=previous){Progress(n,"Extracting application files");previous=n;}
                }
            }
            Progress(56,"Checking installation folder");

            string powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
            string arguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "
                + QuotePath(Path.Combine(files, "install.ps1")) + " -PayloadRoot " + QuotePath(files);
            if (installDir != null)
                arguments += " -InstallDir " + QuotePath(installDir);
            if (noPath)
                arguments += " -NoPath";
            if (noShortcut)
                arguments += " -NoShortcut";

            using (Process installer = Process.Start(new ProcessStartInfo(powershell, arguments) { UseShellExecute = false, CreateNoWindow=true, RedirectStandardOutput=true, RedirectStandardError=true }))
            {
                var errors=installer.StandardError.ReadToEndAsync();
                string line;
                while((line=installer.StandardOutput.ReadLine())!=null) {
                    int n;
                    if(line.StartsWith("AEGIS_PROGRESS ") && Int32.TryParse(line.Substring(15),out n))
                        Progress(Math.Min(98,Math.Max(56,n)),n<94?"Installing components":"Verifying AEGIS");
                }
                installer.WaitForExit();
                if(installer.ExitCode!=0) throw new IOException("Installation failed. "+errors.Result.Trim());
                Progress(99,"Finishing setup");
                return 0;
            }
        }
        catch (Exception error)
        {
            Failure=error.Message;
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
