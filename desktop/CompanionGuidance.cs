using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Media;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Web.Script.Serialization;

internal sealed partial class CompanionOverlay {
    // The microphone and spoken replies are separate preferences.
    internal string Narrator {get;private set;}
    readonly NumericVoice numericVoice=new NumericVoice();
    CancellationTokenSource localSpeech;
    SoundPlayer player;
    static bool ValidNarrator(string id){return id=="navigation"||id=="partner"||id=="female"||id=="male"||id=="supertonic-female"||id=="supertonic-male";}
    volatile bool narrating;
    volatile bool ignoreUtterance;
    DateTime answerUntil=DateTime.MinValue,quoteRequested=DateTime.MinValue;
    bool routeReadback,canReviewQuantity,receiptReadback,rideChat,readQuote,copilot,awaitingDetails,receiptFollowup;
    string placePrompt,heldPlacePrompt;
    string[] placeOptions;
    string receiptView,heldReceiptView,heardReceiptView,quantityPrompt,heldQuantityPrompt;
    string proposalId,heardProposal;
    void ShowProposalActions(bool confirming){
        pricesButton.Primary=confirming;pricesButton.Invalidate();
        pricesButton.Text=confirming?T("변경 적용","Apply change"):T("가격 보기","Prices");
        workButton.Text=confirming?T("취소","Cancel"):T("내 작업","My work");
    }
    internal string NavigationDestination {get{object value;return displayedMode!=null&&facts!=null&&facts.TryGetValue("destination",out value)?Convert.ToString(value):"";}}
    internal string NavigationText {get{return displayedMode!=null||DateTime.UtcNow<answerUntil?body.Text:"";}}
    bool CopilotRequest(string phrase,float confidence,string captured,string capturedReceipt=null){
        if(!copilot||confidence<.76f||String.IsNullOrWhiteSpace(phrase)||phrase.Length>160||(DateTime.UtcNow-received).TotalSeconds>10)return false;
        string q=Normal(phrase);
        bool? routeDecision=routeReadback?RouteReply(phrase):null;
        bool apply=Regex.IsMatch(q,"^(적용|적용해|적용해줘|확정|확정해|confirm|apply)$");
        bool affirmed=routeDecision==true||(receiptReadback&&Regex.IsMatch(q,"^(맞아|맞아요|맞습니다|정확해|correct|yes)$"));
        bool amend=receiptReadback&&Regex.IsMatch(phrase.Trim(),@"^(아니|정정|no\b|correction\b)",RegexOptions.IgnoreCase);
        if((affirmed||amend)&&(captured==null||captured!=proposalId||confidence<.85f)){
            Answer(T("현재 변경 내용을 확인하고 다시 말씀해 주세요.","Review the current readback and reply again."),true);return true;
        }
        apply=apply||affirmed;
        bool cancel=routeDecision==false||Regex.IsMatch(q,"^(취소|취소해|cancel)$");
        string request;
        bool numbered=Regex.IsMatch(q,@"(?:[0-9일이삼사오육칠팔구십]+|첫|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?:번째|번|째)(?:미션|계약)|(?:미션|계약)[0-9일이삼사오육칠팔구십]+번|(?:mission|contract)[0-9]+");
        bool numberedRemoval=numbered&&ContainsAny(q,"삭제","제외","빼","remove","exclude");
        bool undo=ContainsAny(q,"되돌","undo");
        if(amend){if(phrase.Length>158)return false;request="receipt-amend:"+captured+":"+phrase;}
        else if((numbered&&!ContainsAny(q,"삭제","제외","추가","빼줘","remove","exclude","add")||numberedRemoval||receiptFollowup)&&!apply&&!undo){
            if(confidence<.85f){Answer(T("계약 내용을 다시 말씀해 주세요.","Please repeat the receipt details."),true);return true;}
            if(receiptView==null||receiptView!=capturedReceipt){Answer(T("수신 목록을 확인하고 계약 번호를 다시 말씀해 주세요.","Check the receipt number and repeat your request."),true);return true;}
            request="receipt-say:"+receiptView+":"+phrase;
        }else if(apply||(cancel&&!(awaitingDetails&&captured==null))){
            if(confidence<.85f||captured==null||captured!=proposalId){Answer(T("확인할 변경안을 먼저 요청하세요.","Request a change to review first."),true);return true;}
            request="copilot-"+(apply?"apply:":"cancel:")+captured;
        }else{
            bool routeEdit=Regex.IsMatch(q,"(?:경로|항로)(?:를)?(?:짜|계산|만들|최적)|(?:경로|항로)에.+추가|(?:경로|항로)에추가|최적(?:경로|항로)|plan(?:a|the)?route|optimi[sz]e(?:the|my)?route|add.+to(?:the|my)?route");
            bool edit=routeEdit||IsNamedRouteList(phrase)||Regex.IsMatch(q,".+추가해(?:줘|주세요)$")||ContainsAny(q,"경로계산","운송시작","planroute","starthaul")||awaitingDetails||ContainsAny(q,"들러","경유","미션추가","계약추가","미션등록","계약등록","newmission","newcontract","createmission","createcontract","픽업지","배송지","넣어","빼줘","제외","팔자","만팔아","샀어","매입완료","매입했","bought","항로에도넣어","항로에추가","팔았","팔렸","판매계획","판매완료","추천","매입여유","무역출발","무역도착","tradedepart","tradearrive","되돌","먼저가","경로다시","항로다시","경로재계산","항로재계산","reroute","recalculateroute","stopat","addcontract","removecontract","plansale","sold","recommend","undo")
                ||Regex.IsMatch(q,@"^(?:거기서?)?[0-9]+(?:scu|에스씨유)?만$|^[0-9]+(?:scu|에스씨유)(?:단가|개당|at)[0-9]+|^(?:[1-6]|일|이|삼|사|오|육)번$")
                ||(ContainsAny(q,"미션","계약","mission","contract")&&ContainsAny(q,"추가","삭제","add","remove"));
            if(!edit)return false;
            string[] ordinals={"일번","이번","삼번","사번","오번","육번"};
            int index=Array.IndexOf(ordinals,q);if(index>=0)phrase=(index+1).ToString()+"번";
            request="copilot-say:"+phrase;
        }
        quoteRequested=DateTime.UtcNow;readQuote=true;send(request);return true;
    }
    string displayedMode,lastTask,lastReply,summaryLines="";
    Dictionary<string,object> facts;
    readonly Dictionary<string,string> queries=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);

    sealed class HelpCopy {
        public string[] examples {get;set;}
        public string[][] groups {get;set;}
        public string answer {get;set;}
    }
    sealed class HelpTopic {
        public string id {get;set;}
        public HelpCopy ko {get;set;}
        public HelpCopy en {get;set;}
    }
    readonly Dictionary<string,HelpCopy> help=new Dictionary<string,HelpCopy>();
    readonly Dictionary<string,string> goodNames=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    static string Normal(string s){return Regex.Replace(s.ToLowerInvariant(),@"[^\p{L}\p{N}]+","");}
    static bool ContainsAny(string phrase,params string[] words){
        return Array.Exists(words,word=>phrase.Contains(word));
    }
    string MatchHelp(string phrase){
        string best=null;int highest=0;
        foreach(var entry in help){
            int score=0;
            foreach(var group in entry.Value.groups){
                int longest=0;
                foreach(string word in group)if(phrase.Contains(word))longest=Math.Max(longest,word.Length);
                if(longest==0){score=0;break;}
                score+=100+longest;
            }
            if(score>highest){highest=score;best=entry.Key;}
        }
        return best;
    }
    void AddQuestion(string name,string command){
        foreach(var suffix in english?new[]{""," please"}:new[]{" 알려줘"," 띄워줘"," 알려 주세요"}){
            AddPhrase(name+suffix,command);
        }
    }
    void AddPhrase(string phrase,string command){
        string prior;
        queries[phrase]=queries.TryGetValue(phrase,out prior)&&prior!=command?"ambiguous":command;
    }
    static string QuestionKey(string text){
        string q=Regex.Replace(text.Trim().Normalize(System.Text.NormalizationForm.FormKC),@"^(?:잡담\s*[,，:]?\s*|(?:let[’']s chat|chat)\b[\s,，:]*)","",RegexOptions.IgnoreCase);
        return Regex.Replace(Normal(q),@"(?:알려주세요|알려줄래요?|알려조)$","알려줘");
    }
    static int EditCount(string a,string b){
        int[] prev=new int[b.Length+1],row=new int[b.Length+1];
        for(int j=0;j<=b.Length;j++)prev[j]=j;
        for(int i=1;i<=a.Length;i++){
            row[0]=i;
            for(int j=1;j<=b.Length;j++)row[j]=Math.Min(Math.Min(prev[j]+1,row[j-1]+1),prev[j-1]+(a[i-1]==b[j-1]?0:1));
            var temp=row;row=prev;prev=temp;
        }
        return prev[b.Length];
    }
    internal string ReadOnlyTopic(string text){
        string q=QuestionKey(text),winner;
        if(socialQuestions.TryGetValue(q,out winner))return winner;
        if(q.Length<5||q.Length>48||Regex.IsMatch(q,@"\d|하지마|지마|말아|말고|삭제|요청|완료|추가|취소|dont|donot|cancel|delete"))return null;
        int limit=q.Length>=10?2:1,best=limit+1;
        foreach(var entry in socialQuestions){
            if(Math.Abs(q.Length-entry.Key.Length)>limit)continue;
            int diff=EditCount(q,entry.Key);
            if(diff>limit)continue;
            if(diff<best){best=diff;winner=entry.Value;}
            else if(diff==best&&winner!=entry.Value)winner=null;
        }
        return winner;
    }
    readonly Dictionary<string,string> socialQuestions=new Dictionary<string,string>();
    void LoadQuestions(){
        var prompts=new List<FreeFlightRun.NavigationLine>();
        var questionFile=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data","navigation-questions.json");
        if(File.Exists(questionFile))prompts.AddRange(new JavaScriptSerializer().Deserialize<FreeFlightRun.NavigationLine[]>(File.ReadAllText(questionFile)));
        foreach(var line in prompts){
            foreach(var phrase in (english?line.enPrompts:line.koPrompts)??new string[0]){
                AddPhrase(phrase,line.kind);
                AddPhrase(T("잡담 ","chat ")+phrase,line.kind);
                socialQuestions[QuestionKey(phrase)]=line.kind;
            }
        }
        foreach(string phrase in english?new[]{"apply","cancel","recommend","undo","add contract","remove contract","new mission","yes","no","recalculate route"}:new[]{"어","엉","오케이","예스","그래","예","웅","넵","좋아요","적용해","맞아","맞아요","맞습니다","정정","취소","판매처를 항로에 추가","무역 출발","무역 도착","응","네","아니요","추천해줘","방금 변경 되돌려","받은 미션 추가","새 미션 등록","나 미션 추가 하고싶어","미션 추가해줘","미션 빼줘","미션 삭제해줘","경로 다시 짜줘","1번","2번","3번","4번","5번","6번"})AddPhrase(phrase,"copilot");
        foreach(var command in english?new[]{"chatter off","chatter on","dad joke","tell me a joke","one more","no thanks"}:new[]{"잡담 꺼","잡담 그만","잡담 켜","아재개그 해 줘","농담 하나 해 줘","하나 더"})AddPhrase(command,"chatter");
        AddPhrase(T("남은 경로 보여 줘","show remaining route"),"remainingRoute");
        AddPhrase(T("최종 목적지 어디야","what is my final destination"),"finalStop");
        AddPhrase(T("여기서 뭐 해","what do I do here"),"task");
        AddQuestion(T("다음 목적지","next destination"),"destination");
        AddQuestion(T("다음 작업","next task"),"task");
        AddQuestion(T("적재 수량","cargo quantity"),"load");
        AddQuestion(T("자본","cash balance"),"cash");
        AddQuestion(T("실현 손익","realized profit"),"profit");
        queries[T("다 실었는데 어디로 가","where do I go after loading")]="afterLoad";
        queries[T("다음 목적지는 어디야","where are we going")]="destination";
        queries[T("얼마나 실어야 해","how much should I load")]="load";
        queries[T("얼마나 실어야 돼","how much cargo")]="load";
        var helpFile=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data","companion-help.json");
        if(File.Exists(helpFile)){
            var topics=new JavaScriptSerializer().Deserialize<List<HelpTopic>>(File.ReadAllText(helpFile));
            foreach(var topic in topics){
                string key="help-"+topic.id;
                var copy=english?topic.en:topic.ko;
                help.Add(key,copy);
                foreach(string example in copy.examples)AddPhrase(example,key);
            }
        }
        var file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data","voice-goods.json");
        if(!File.Exists(file))return;
        var goods=new JavaScriptSerializer().Deserialize<List<Dictionary<string,object>>>(File.ReadAllText(file));
        foreach(var good in goods){
            string name=Regex.Replace(Convert.ToString(good[english?"en":"ko"]),@"[^\p{L}\p{N}]+"," ").Trim();
            if(name.Length==0)continue;
            string id=Convert.ToString(good["id"],CultureInfo.InvariantCulture);
            string alias=Normal(name),prior;
            goodNames[alias]=goodNames.TryGetValue(alias,out prior)&&prior!=id?"":id;
            AddQuestion(english?name+" buy price":name+" 매입가","quote-buy:"+id);
            AddQuestion(english?name+" sell price":name+" 판매가","quote-sell:"+id);
            AddPhrase(english?"where can I buy "+name:name+" 어디서 사","quote-buy:"+id);
            AddPhrase(english?"where can I sell "+name:name+" 어디서 팔아","quote-sell:"+id);

        }
    }
    void AddQueries(Choices choices){foreach(var phrase in queries.Keys)choices.Add(phrase);}

    internal void SetNarrator(string choice){
        StopNarration();
        Narrator=ValidNarrator(choice)?"navigation":"off";
        ShowPartner(linkedPartner);
        Save();
        ReportTalk(Narrator=="off"?T("음성 안내 꺼짐","Spoken guidance off"):T("음성 안내 켜짐","Spoken guidance on"));
    }
    internal void PreviewNarrator(){
        if(Narrator=="off")return;
        var clip=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",english?"en":"ko","quantum-start.wav");
        SpeakLocal(null,clip);
    }
    void StopNarration(){
        if(localSpeech!=null){localSpeech.Cancel();localSpeech=null;}
        if(player!=null){player.Stop();player=null;}
        narrating=false;
    }
    void Say(string text,bool opening=false,string flightCue=null){
        if(Narrator=="off"||Listening||String.IsNullOrEmpty(text))return;
        if(text=="퀀텀 이동을 시작합니다."||text=="Starting quantum travel.")PreviewNarrator();
        else ReadAnswer(text,new[]{RecordedAnswer(text)});
    }
    internal static int WaveMilliseconds(byte[] wav){
        if(wav.Length<44||Encoding.ASCII.GetString(wav,0,4)!="RIFF"||Encoding.ASCII.GetString(wav,8,4)!="WAVE")throw new InvalidDataException();
        int rate=0;
        for(int pos=12;pos<=wav.Length-8;){
            string chunk=Encoding.ASCII.GetString(wav,pos,4);
            int size=BitConverter.ToInt32(wav,pos+4);
            if(size<0||size>wav.Length-pos-8)break;
            if(chunk=="fmt "&&size>=16)rate=BitConverter.ToInt32(wav,pos+16);
            if(chunk=="data"&&size>0&&rate>0)return (int)Math.Ceiling(size*1000.0/rate);
            pos+=8+size+(size&1);
        }
        throw new InvalidDataException();
    }
    async Task PlayWave(byte[] bytes,CancellationToken token){
        token.ThrowIfCancellationRequested();
        int duration=WaveMilliseconds(bytes);
        using(var stream=new MemoryStream(bytes,false))
        using(var sound=new SoundPlayer(stream)){
            sound.Load();player=sound;ignoreUtterance=true;narrating=true;
            try{sound.Play();await Task.Delay(duration+60,token);}
            finally{if(player==sound){sound.Stop();player=null;}}
        }
    }
    void SpeakLocal(string text,string clip){SpeakRecordings(text,new[]{clip});}
    async void SpeakRecordings(string text,string[] clips){
        StopNarration();
        var request=new CancellationTokenSource();
        localSpeech=request;
        try{
            foreach(string clip in clips){
                request.Token.ThrowIfCancellationRequested();
                byte[] wave;
                if(clip.StartsWith("@",StringComparison.Ordinal)){
                    try{wave=await numericVoice.Render(clip,english,request.Token);}
                    catch(OperationCanceledException){throw;}
                    catch(Exception){
                        wave=RecordedNumberFallback(clip);
                        if(wave==null)throw;
                    }
                }else wave=File.ReadAllBytes(clip);
                request.Token.ThrowIfCancellationRequested();
                await PlayWave(wave,request.Token);
            }
        }catch(Exception){
            if(!request.IsCancellationRequested){
                ReportTalk(String.IsNullOrEmpty(text)
                    ? T("녹음 음성을 재생할 수 없습니다.","Could not play the recorded reply.")
                    : T("실시간 음성을 재생할 수 없습니다. 네비게이터를 다시 실행해 주세요.","Could not play the live reply. Restart Navigator and try again."));
            }
        }finally{
            if(localSpeech==request){localSpeech=null;player=null;narrating=false;}
            request.Dispose();
        }
    }
    internal Action<string> ReviewAnswerClip;
    internal Action<string> AnswerDisplayed;
    internal Func<string> LiveDestination,LiveShip,LiveShipLabel;
    internal Func<string,string,string> CatalogRecording;
    internal Func<string,string> PlaceRecording;
    static string RecordedAnswer(string text){
        using(var hash=System.Security.Cryptography.SHA256.Create()){
            var digest=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-","").ToLowerInvariant();
            return Path.Combine("answers",digest.Substring(0,24));
        }
    }
    void Answer(string text,bool aloud,string recording=null){
        body.Text=text;answerUntil=DateTime.UtcNow.AddSeconds(10);
        if(AnswerDisplayed!=null&&!String.IsNullOrWhiteSpace(text))AnswerDisplayed(text);
        if(TalkChanged!=null)TalkChanged();
        if(aloud)ReadAnswer(text,new[]{recording??RecordedAnswer(text)});
    }
    internal void InterruptReplyForFlight(){StopNarration();}
    internal void ReadAnswer(string text,string[] recordings){
        if(Narrator!="off"&&!Listening){
            string folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",english?"en":"ko");
            var clips=Array.ConvertAll(recordings,id=>String.IsNullOrWhiteSpace(id)?null:id.StartsWith("@",StringComparison.Ordinal)?id:Path.Combine(folder,id+".wav"));
            if(clips.Length==0||!Array.TrueForAll(clips,c=>c!=null&&(c.StartsWith("@",StringComparison.Ordinal)||File.Exists(c)))){
                if(String.IsNullOrWhiteSpace(text))return;
                var exact=Path.Combine(folder,RecordedAnswer(text)+".wav");
                if(File.Exists(exact))clips=new[]{exact};
                else{
                    var chunks=new List<string>();
                    for(int pos=0;pos<text.Length;){
                        int end=Math.Min(pos+350,text.Length);
                        if(end<text.Length){int split=text.LastIndexOfAny(new[]{' ','\n','.','?'},end-1,end-pos);if(split>pos)end=split+1;}
                        string chunk=text.Substring(pos,end-pos).Trim();pos=end;
                        if(chunk.Length>0)chunks.Add(NumericVoice.TextSlot(chunk));
                    }
                    clips=chunks.ToArray();if(clips.Length==0)return;
                }
            }
            if(!clips[0].StartsWith("@",StringComparison.Ordinal)&&!File.Exists(clips[0]))return;
            if(ReviewAnswerClip==null)SpeakRecordings(text,clips);else foreach(string path in clips)ReviewAnswerClip(path);
        }
    }
    string pendingGood,pendingSide,pendingAmount;
    DateTime clarifyUntil=DateTime.MinValue;
    void EndClarification(){
        pendingGood=pendingSide=pendingAmount=null;clarifyUntil=DateTime.MinValue;
    }
    void ClearGuidance(){
        pendingHintPair=pendingHintPlace=null;receiptHints=new string[0];
        cargoReadbackStep=null;
        EndClarification();
        if(displayedMode!=null)StopNarration();
        if(proposalId!=null)ShowProposalActions(false);routeReadback=receiptReadback=rideChat=copilot=awaitingDetails=receiptFollowup=false;canReviewQuantity=false;quantityPrompt=null;placePrompt=null;placeOptions=null;receiptView=null;proposalId=heardProposal=null;displayedMode=null;facts=null;lastTask=null;lastReply=null;
        quoteRequested=answerUntil=DateTime.MinValue;
    }
    void UpdateGuidance(Dictionary<string,object> display){
        object raw;
        var mode=Convert.ToString(display["mode"]);
        if(displayedMode!=mode)ClearGuidance();
        displayedMode=mode;
        copilot=display.TryGetValue("copilot",out raw)&&raw is bool&&(bool)raw;
        rideChat=copilot&&display.TryGetValue("rideChat",out raw)&&raw is bool&&(bool)raw;
        string nextView=display.TryGetValue("receiptView",out raw)?raw as string:null;
        if(receiptView!=nextView){pendingHintPair=pendingHintPlace=null;receiptView=nextView;Interlocked.Increment(ref contextVersion);}
        var hints=new List<string>();
        if(nextView!=null&&display.TryGetValue("receiptHints",out raw)&&raw is System.Collections.IEnumerable)
            foreach(object v in (System.Collections.IEnumerable)raw){
                string item=v as string;
                if(item!=null&&Regex.IsMatch(item,@"^[1-9][0-9]{0,2}\|[가-힣 ]{2,28}\|[가-힣 ]{2,28}$"))hints.Add(item);
                if(hints.Count==48)break;
            }
        if(!hints.TrueForAll(h=>Array.IndexOf(receiptHints,h)>=0)||hints.Count!=receiptHints.Length){
            receiptHints=hints.ToArray();pendingHintPair=pendingHintPlace=null;
        }
        receiptFollowup=copilot&&display.TryGetValue("receiptFollowup",out raw)&&raw is bool&&(bool)raw;
        var menu=receiptFollowup&&display.TryGetValue("placePrompt",out raw)?raw as Dictionary<string,object>:null;
        string placeId=menu!=null&&menu.TryGetValue("id",out raw)?raw as string:null;
        if(placePrompt!=placeId){
            placePrompt=null;placeOptions=null;
            var names=new List<string>();
            if(placeId!=null&&menu.TryGetValue("names",out raw)&&raw is System.Collections.IEnumerable)
                foreach(object n in (System.Collections.IEnumerable)raw)if(n is string)names.Add((string)n);
            if(names.Count>=2&&names.Count<=12){placePrompt=placeId;placeOptions=names.ToArray();}
        }
        canReviewQuantity=copilot&&display.TryGetValue("receiptReview",out raw)&&raw is bool&&(bool)raw;
        quantityPrompt=canReviewQuantity&&receiptFollowup&&display.TryGetValue("quantityPrompt",out raw)?raw as string:null;
        awaitingDetails=copilot&&display.TryGetValue("awaitingDetails",out raw)&&raw is bool&&(bool)raw;
        string nextProposal=copilot&&display.TryGetValue("proposal",out raw)?raw as string:null;
        receiptReadback=nextProposal!=null&&display.TryGetValue("receiptReadback",out raw)&&raw is bool&&(bool)raw;
        routeReadback=nextProposal!=null&&display.TryGetValue("routeReadback",out raw)&&raw is bool&&(bool)raw;
        if(routeReadback&&proposalId!=nextProposal&&Narrator!="off")SpeakLocal(null,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","free-flight",english?"en":"ko","route-confirm.wav"));
        if(proposalId!=nextProposal){cargoReadbackStep=null;Interlocked.Increment(ref contextVersion);ShowProposalActions(nextProposal!=null);}
        proposalId=nextProposal;
        facts=display.TryGetValue("guidance",out raw)?raw as Dictionary<string,object>:null;
        string task=facts!=null&&facts.TryGetValue("task",out raw)?Convert.ToString(raw):"";
        if(task!=lastTask){
            bool firstTask=String.IsNullOrEmpty(lastTask);
            lastTask=task;answerUntil=DateTime.MinValue;
            if(task.Length!=0)Say(task,firstTask,mode=="flight"?stepKind:null);
            else if(Narrator=="navigation")StopNarration();
        }
        var answer=display.TryGetValue("answer",out raw)?raw as Dictionary<string,object>:null;
        if(answer!=null&&Convert.ToString(answer["id"])!=lastReply){
            lastReply=Convert.ToString(answer["id"]);
            if((DateTime.UtcNow-quoteRequested).TotalSeconds<40){
                string copy=Convert.ToString(answer["text"]);
                object quotes;
                if(readQuote&&answer.TryGetValue("quotes",out quotes)){
                    Answer(copy,false);ReadAnswer(copy,MarketRecordings(quotes as System.Collections.IList));
                }else Answer(copy,readQuote);
            }
            quoteRequested=DateTime.MinValue;
        }
        if(proposalId!=null&&display.TryGetValue("proposalText",out raw))body.Text=Convert.ToString(raw)+"\n"+(routeReadback?T("말씀하신 거점들로 경로를 짤까요?","Shall I plan a route through those stops?"):receiptReadback?T("맞습니까?","Is that correct?"):T("적용할까요?","Apply this change?"));
        else if(DateTime.UtcNow>=answerUntil)body.Text=summaryLines;
    }
    static string SpokenAmount(string phrase,bool followup,out bool invalid){
        invalid=false;
        string unit=@"(?:scu|에스\s*씨\s*유|에스\s*시\s*유)";
        var m=Regex.Match(phrase,@"(?<![0-9.,-])([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*"+unit,RegexOptions.IgnoreCase);
        if(followup&&!m.Success)m=Regex.Match(phrase,@"^\s*([0-9]+)\s*(?:이요|요|이야)?\s*[.!?]?\s*$");
        if(m.Success){
            int value;
            if(Int32.TryParse(m.Groups[1].Value.Replace(",",""),out value)&&value>0&&value<1000000)return value.ToString(CultureInfo.InvariantCulture);
            invalid=true;return null;
        }
        var spelled=Regex.Match(phrase,@"([일이삼사오육칠팔구십백천만]+)\s*"+unit,RegexOptions.IgnoreCase);
        if(!spelled.Success&&followup)spelled=Regex.Match(phrase,@"^\s*([일이삼사오육칠팔구십백천만]+)\s*(?:이요|요)?[.!?]?\s*$");
        if(spelled.Success){
            int total=0,part=0,digit=0;
            foreach(char ch in spelled.Groups[1].Value){
                int n="일이삼사오육칠팔구".IndexOf(ch)+1;
                if(n>0){digit=n;continue;}
                if(ch=='만'){total+=Math.Max(1,part+digit)*10000;part=0;}
                else part+=Math.Max(1,digit)*(ch=='천'?1000:ch=='백'?100:10);
                digit=0;
            }
            int amount=total+part+digit;
            if(amount>0&&amount<1000000)return amount.ToString(CultureInfo.InvariantCulture);
        }
        invalid=Regex.IsMatch(phrase,unit,RegexOptions.IgnoreCase);
        return null;
    }
    string MarketQuestion(string phrase,string q){
        bool waiting=DateTime.UtcNow<clarifyUntil;
        bool buy=ContainsAny(q,"매입","구매","살수","사려","살만","사면","살까","어디서사","buy","purchase");
        bool sell=ContainsAny(q,"판매","팔수","팔아","팔면","팔까","팔지","팔만","팔려","팔고","팔곳","팔거","팔때","sell");
        if(!buy&&!sell&&!waiting&&!ContainsAny(q,"시세","가격","얼마에","quote","price"))return null;
        bool badAmount;string amount=SpokenAmount(phrase,waiting,out badAmount);
        string id=null;int length=0;
        foreach(var entry in goodNames){
            string name=entry.Key;
            if(!q.Contains(name)||name.Length<length)continue;
            // A one-character commodity such as 금 must not match 지금 or 자금.
            if(name.Length==1&&!Regex.IsMatch(phrase,@"(?<![가-힣])"+Regex.Escape(name)+@"(?=$|[\s0-9.,!?]|을|를|은|는|이|가|의|좀|어디|매입|판매|가격|시세)"))continue;
            if(name.Length==length&&entry.Value!=id)id="";
            else id=entry.Value;
            length=name.Length;
        }
        if(!waiting)EndClarification();
        if(id!=null)pendingGood=id;
        if(buy!=sell)pendingSide=buy?"buy":"sell";
        if(buy&&sell||waiting&&ContainsAny(q,"둘다","both"))pendingSide="both";
        if(amount!=null)pendingAmount=amount;
        string prompt=null;
        if(badAmount){pendingAmount="?";prompt=T("몇 SCU인지 숫자로 다시 말씀해 주십시오.","How many SCU? Please repeat the number.");}
        else if(String.IsNullOrEmpty(pendingGood))prompt=T("어떤 품목입니까? 예를 들어 티타늄이라고 말씀해 주십시오.","Which commodity? For example, titanium.");
        else if(pendingSide==null)prompt=T("매입처와 판매처 중 어느 쪽을 찾으십니까?","Are you looking to buy or to sell?");
        else if(pendingAmount=="?")prompt=T("거래할 수량은 몇 SCU입니까?","How many SCU are you trading?");
        if(prompt!=null){clarifyUntil=DateTime.UtcNow.AddSeconds(60);return "ask:"+prompt;}
        string command="quote-"+pendingSide+":"+pendingGood+(pendingAmount==null?"":":"+pendingAmount);
        EndClarification();return command;
    }
    string LookupQuestion(string phrase){
        string key;string q=Normal(phrase);
        if(DateTime.UtcNow<clarifyUntil&&ContainsAny(q,"질문취소","취소","됐어","그만","cancel","nevermind")){
            EndClarification();return "ask:"+T("질문을 취소했습니다.","Question cancelled.");
        }
        if(queries.TryGetValue(phrase,out key)){
            if(!key.StartsWith("quote-")||DateTime.UtcNow>=clarifyUntil){EndClarification();return key;}
        }
        if(Regex.IsMatch(q,@"^(?:(?:지금|내가|현재|우리|내|탄|타고있는|이)*(?:함선|배)(?:이름|기종)?(?:이|은|는)?(?:뭐야|뭐지|뭔가요|알려줘)|whatshipamiflying|whatis(?:my|our)ship)$"))return "shipName";
        if(Regex.IsMatch(q,@"^(?:(?:이번|다음|현재|운송할|배송할|실을)*(?:무슨화물|화물종류|화물이름|품목이름|품목명)(?:이야|이뭐야|알려줘|인가요)?|whatcargo(?:isthis|arewehauling)|cargonames)$"))return "cargoNames";
        if(ContainsAny(q,"남은경로","남은항로","remainingroute"))return "remainingRoute";
        if(ContainsAny(q,"최종목적지","finaldestination"))return "finalStop";
        if(ContainsAny(q,"여기서뭐해","여기서뭘해","whatdoidohere"))return "task";
        key=MatchHelp(q);
        if(key!=null){EndClarification();return key;}
        if(ContainsAny(q,"다실었","다싣고","적재후","적재끝","픽업끝","afterloading","finishedloading")&&ContainsAny(q,"어디","다음","where","next"))return "afterLoad";
        if(copilot||displayedMode=="personal"||displayedMode=="fleet"){
            key=MarketQuestion(phrase,q);
            if(key!=null)return key;
        }
        bool destination=ContainsAny(q,"목적지","어디로","어디가","어디야","어디에가","다음거점","다음배송지","destination","nextstop");
        bool load=ContainsAny(q,"얼마나실","얼마실","몇개실","몇개를실","몇에스씨유","적재량","적재수량","배송수량","몇scu","화물수량","howmuchcargo","howmuchshouldiload");
        destination=destination||Regex.IsMatch(q,@"^(?:(?:우리|그럼|거기|다음은|목적지는)?어디(?:냐|니|예요|에요|인가요|죠|인가|야|로가(?:요)?))[?!.]*$");
        if(destination&&load)return "task";
        if(load)return "load";
        if(destination)return "destination";
        if(ContainsAny(q,"다음작업","다음단계뭐","뭐해야","뭘해야","nexttask"))return "task";
        if(ContainsAny(q,"자본","잔액","잔고","cashbalance"))return "cash";
        if(ContainsAny(q,"손익","실현수익","실제수익","realizedprofit"))return "profit";
        return null;
    }
    bool Query(string phrase,float confidence,string knownKey=null){
        if(confidence<.62f)return false;
        string key=knownKey??LookupQuestion(phrase);
        if(key==null)return false;
        bool aloud=!phrase.EndsWith("띄워줘",StringComparison.Ordinal);
        if(key=="shipName"){
            string ship=LiveShip==null?null:LiveShip();
            if(!String.IsNullOrWhiteSpace(ship))Answer((LiveShipLabel==null?null:LiveShipLabel())??ship,aloud,CatalogRecording==null?null:CatalogRecording("ship",ship));
            else Answer(T("현재 화면에서 확인할 수 있는 정보가 없습니다.","That information is unavailable in this view."),aloud);
            return true;
        }
        if(key=="cargoNames"){
            object cargo;
            var names=new List<string>();
            if((DateTime.UtcNow-received).TotalSeconds<=10&&nav!=null&&nav.TryGetValue("cargo",out cargo)&&cargo is System.Collections.IEnumerable){
                foreach(var row in (System.Collections.IEnumerable)cargo){
                    var entry=row as Dictionary<string,object>;
                    object label;
                    if(entry==null||!entry.TryGetValue("item",out label))continue;
                    string item=Convert.ToString(label);
                    if(!String.IsNullOrWhiteSpace(item)&&!names.Contains(item))names.Add(item);
                }
            }
            if(names.Count==0)Answer(T("현재 화면에서 확인할 수 있는 정보가 없습니다.","That information is unavailable in this view."),aloud);
            else{
                string list=String.Join(", ",names.ToArray());Answer(list,false);
                if(aloud)ReadAnswer(list,names.ConvertAll(n=>CatalogRecording==null?null:CatalogRecording("goods",n)).ToArray());
            }
            return true;
        }
        if(key=="destination"){
            string place=LiveDestination==null?null:LiveDestination();
            if(String.IsNullOrWhiteSpace(place)&&(DateTime.UtcNow-received).TotalSeconds<=10)place=Destination;
            if(String.IsNullOrWhiteSpace(place))Answer(T("아직 확인된 목적지가 없습니다.","No destination has been confirmed yet."),aloud,"reply-no-destination");
            else {
                string named=PlaceRecording==null?null:PlaceRecording(place);
                bool ruin=String.Equals(Path.GetFileName(named),"3169a5438c577b60",StringComparison.OrdinalIgnoreCase);
                string label=ruin?T("루인 정거장","Ruin Station"):place;
                string destinationReply=T("다음 목적지는 "+label+"입니다.","Your next destination is "+label+".");
                Answer(destinationReply,false);
                if(aloud)ReadAnswer(destinationReply,ruin?new[]{"destination-ruin"}:english?new[]{"destination-prefix",named}:new[]{"destination-prefix",named,"destination-suffix"});
            }
            return true;
        }
        if(key.StartsWith("ask:")){Answer(key.Substring(4),aloud);return true;}
        HelpCopy copy;
        if(help.TryGetValue(key,out copy)){Answer(copy.answer,aloud);return true;}
        if(key=="quote-side"||key=="ambiguous"){
            Answer(T("품목과 매입 또는 판매를 함께 말해 주십시오. 예를 들어 금 어디서 팔아라고 물어보십시오.","Include an item and whether you are buying or selling, for example where can I sell gold."),aloud);
            return true;
        }
        if((DateTime.UtcNow-received).TotalSeconds>10){Answer(T("연결된 화면의 최신 정보가 없습니다.","No current connected view."),aloud);return true;}
        if(key.StartsWith("quote-")&&(copilot||displayedMode=="personal"||displayedMode=="fleet")){
            if((DateTime.UtcNow-quoteRequested).TotalSeconds<1)return true;
            quoteRequested=DateTime.UtcNow;readQuote=aloud;send(key);return true;
        }
        object value;
        if(key=="remainingRoute"||key=="finalStop"){
            var stops=nav!=null&&nav.TryGetValue("route",out value)?value as System.Collections.IEnumerable:null;
            var names=new List<string>();
            if(stops!=null)foreach(object stop in stops)names.Add(Convert.ToString(stop));
            if(names.Count==0){Answer(T("확인된 미션 경로가 없습니다.","No confirmed mission route."),aloud);return true;}
            if(key=="finalStop")names=new List<string>{names[names.Count-1]};
            string routeText=(key=="finalStop"?T("최종 목적지 · ","Final destination · "):"")+String.Join(" → ",names.ToArray());
            Answer(routeText,false);
            if(aloud)ReadAnswer(routeText,names.ConvertAll(n=>PlaceRecording==null?null:PlaceRecording(n)).ToArray());
            return true;
        }
        string reply=facts!=null&&facts.TryGetValue(key,out value)?Convert.ToString(value):"";
        if(String.IsNullOrWhiteSpace(reply))reply=T("현재 화면에서 확인할 수 있는 정보가 없습니다.","That information is unavailable in this view.");
        if(key=="load"&&aloud){
            var quantities=Regex.Matches(reply,@"(?<![\d.,])(?<n>\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,10}(?:\.\d{1,2})?)\s*SCU\b",RegexOptions.IgnoreCase);
            decimal qty;
            if(quantities.Count==1&&Decimal.TryParse(quantities[0].Groups["n"].Value,NumberStyles.Number,CultureInfo.InvariantCulture,out qty)){
                Answer(reply,false);ReadAnswer(reply,new[]{NumericVoice.Slot("scu",qty)});return true;
            }
        }
        Answer(reply,aloud);return true;
    }
}
