using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal sealed partial class BridgeWindow {
    readonly DeckButton appUpdate = new DeckButton();
    readonly Label updateResult = new Label();
    bool updating;
    void AddUpdateControls(FlowLayoutPanel row,TableLayoutPanel mast){
        appUpdate.Dock = DockStyle.Fill;
        appUpdate.Margin = new Padding(4,14,2,14);
        appUpdate.Click += async (s,e)=>await RunUpdate();
        mast.Controls.Add(appUpdate,4,0);
        updateResult.TextChanged+=(s,e)=>{hints.SetToolTip(appUpdate,updateResult.Text);if(!settingsPage.Visible&&appUpdate.Visible&&updateResult.Text.Length>0)hints.Show(updateResult.Text,appUpdate,0,appUpdate.Height,3600);};
        updateResult.AutoSize = true;
        updateResult.ForeColor = DeckTheme.Gilt;
        updateResult.Margin = new Padding(2,12,0,0);
        row.Controls.Add(updateResult);
    }
    async System.Threading.Tasks.Task RunUpdate(){
        if(updating)return;
        updating=true;appUpdate.Enabled=false;
        updateResult.Text=T("새 버전 확인 중…","Checking for updates…");
        try{
            string source=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"STAM-Update.exe");
            // Execute a copy so the release can replace its own updater.
            string cache=Path.Combine(Path.GetTempPath(),"STAM-update-tools");
            Directory.CreateDirectory(cache);
            foreach(string stale in Directory.GetFiles(cache,"STAM-Update-*.exe")){
                if(File.GetLastWriteTimeUtc(stale)>DateTime.UtcNow.AddDays(-1))continue;
                try{File.Delete(stale);}catch(IOException){}catch(UnauthorizedAccessException){}
            }
            string worker=Path.Combine(cache,"STAM-Update-"+Guid.NewGuid().ToString("N")+".exe");
            File.Copy(source,worker);
            var info=new ProcessStartInfo(worker,Process.GetCurrentProcess().Id+" "+(english?"en":"ko")){
                CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true};
            using(var helper=Process.Start(info)){
                for(;;){
                    string line=await helper.StandardOutput.ReadLineAsync();
                    if(IsDisposed||quitting)return;
                    if(line=="CURRENT"){updateResult.Text=T("최신 버전입니다.","You’re up to date.");return;}
                    if(line=="READY"){
                        updateResult.Text=T("적용 후 다시 시작합니다.","Applying and restarting…");
                        helper.StandardInput.WriteLine("APPLY");helper.StandardInput.Flush();Quit();return;
                    }
                    if(line=="VERIFY")updateResult.Text=T("파일 확인 및 준비 중…","Checking and preparing files…");
                    else if(line!=null&&line.StartsWith("DOWNLOAD "))updateResult.Text=T("다운로드 ","Downloading ")+line.Substring(9)+"%";
                    else throw new IOException(line);
                }
            }
        }catch(Exception){
            if(!IsDisposed)updateResult.Text=T("업데이트 실패 · 다시 시도하세요.","Update failed. Try again.");
        }finally{updating=false;if(!IsDisposed)appUpdate.Enabled=true;}
    }
}
