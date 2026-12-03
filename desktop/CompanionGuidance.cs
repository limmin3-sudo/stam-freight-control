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
    SpeechSynthesizer narrator;
    CancellationTokenSource localSpeech;
    SoundPlayer player;
    static readonly HttpClient defaultLocalTts=new HttpClient(new HttpClientHandler {UseProxy=false,AllowAutoRedirect=false}) {
        BaseAddress=new Uri("http://127.0.0.1:7788/"),Timeout=TimeSpan.FromSeconds(18),MaxResponseContentBufferSize=8*1024*1024
    };
    HttpClient localTts=defaultLocalTts;
    static bool ValidNarrator(string id){return id=="partner"||id=="female"||id=="male"||id=="supertonic-female"||id=="supertonic-male";}
    bool FemaleVoice {get{return Narrator=="partner"?linkedPartner!="navigator":Narrator=="female"||Narrator=="supertonic-female";}}
    volatile bool narrating;
    volatile bool ignoreUtterance;
    DateTime answerUntil=DateTime.MinValue,quoteRequested=DateTime.MinValue;
    bool canReviewQuantity,receiptReadback,rideChat,readQuote,copilot,awaitingDetails,receiptFollowup;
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
        bool apply=Regex.IsMatch(q,"^(적용|적용해|적용해줘|확정|확정해|confirm|apply)$");
        bool affirmed=receiptReadback&&Regex.IsMatch(q,"^(맞아|맞아요|맞습니다|정확해|correct|yes)$");
        bool amend=receiptReadback&&Regex.IsMatch(phrase.Trim(),@"^(아니|정정|no\b|correction\b)",RegexOptions.IgnoreCase);
        if((affirmed||amend)&&(captured==null||captured!=proposalId||confidence<.85f)){
            Answer(T("현재 변경 내용을 확인하고 다시 말씀해 주세요.","Review the current readback and reply again."),true);return true;
        }
        apply=apply||affirmed;
        bool cancel=Regex.IsMatch(q,"^(취소|취소해|cancel)$");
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
            bool edit=ContainsAny(q,"경로계산","운송시작","planroute","starthaul")||awaitingDetails||ContainsAny(q,"들러","경유","미션추가","계약추가","미션등록","계약등록","newmission","newcontract","createmission","createcontract","픽업지","배송지","넣어","빼줘","제외","팔자","만팔아","샀어","매입완료","매입했","bought","항로에도넣어","항로에추가","팔았","팔렸","판매계획","판매완료","추천","매입여유","무역출발","무역도착","tradedepart","tradearrive","되돌","먼저가","경로다시","항로다시","경로재계산","항로재계산","reroute","recalculateroute","stopat","addcontract","removecontract","plansale","sold","recommend","undo")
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
    void LoadQuestions(){
        foreach(string phrase in english?new[]{"apply","cancel","recommend","undo","add contract","remove contract","new mission","yes","no","recalculate route"}:new[]{"적용해","맞아","맞아요","맞습니다","정정","취소","판매처를 항로에 추가","무역 출발","무역 도착","응","네","아니요","추천해줘","방금 변경 되돌려","받은 미션 추가","새 미션 등록","나 미션 추가 하고싶어","미션 추가해줘","미션 빼줘","미션 삭제해줘","경로 다시 짜줘","1번","2번","3번","4번","5번","6번"})AddPhrase(phrase,"copilot");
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
        Narrator=ValidNarrator(choice)?choice:"off";
        ShowPartner(linkedPartner);
        Save();
        ReportTalk(Narrator=="off"?T("음성 안내 꺼짐","Spoken guidance off"):T("음성 안내 켜짐","Spoken guidance on"));
    }
    internal void PreviewNarrator(){
        if(Narrator=="off"){ReportTalk(T("먼저 음성 안내 목소리를 선택하세요.","Choose a guidance voice first."));return;}
        if(!english&&Narrator=="partner"){
            Say(MixedNames?"다음 목적지는 Lorville입니다. Gold 8 SCU를 적재해 주십시오.":"다음 목적지는 로어빌입니다. 금 8 SCU를 적재해 주십시오.",false,"pickup");return;
        }
        if(!english&&Narrator.StartsWith("supertonic-")){
            PreviewSample();return;
        }
        Say(T("다음 목적지는 로어빌입니다. 금 8 SCU를 적재해 주십시오.","Your next destination is Lorville. Load eight SCU of gold."),true);
    }
    async void PreviewSample(){
        StopNarration();
        var request=new CancellationTokenSource();
        localSpeech=request;
        try{
            var filename=FemaleVoice?"partner-female-ko.wav":"partner-male-ko.wav";
            using(var sound=new SoundPlayer(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices",filename))){
                player=sound;ignoreUtterance=true;narrating=true;
                await Task.Run(()=>{if(!request.IsCancellationRequested)sound.PlaySync();});
            }
        }catch(Exception e){if(!request.IsCancellationRequested)ReportTalk(e.Message);}
        finally{if(localSpeech==request){localSpeech=null;player=null;narrating=false;}request.Dispose();}
    }
    void StopNarration(){
        if(localSpeech!=null){localSpeech.Cancel();localSpeech=null;}
        if(player!=null){player.Stop();player=null;}
        if(narrator!=null){try{narrator.SpeakAsyncCancelAll();}catch(InvalidOperationException){}narrator.Dispose();narrator=null;}
        narrating=false;
    }
    static string Friendly(string text,bool opening=false){
        if(text=="운송이 끝났습니다.")return "해냈다! 이번 운송 끝이에요.";
        bool newRoute=opening&&text.StartsWith("다음 목적지는 ",StringComparison.Ordinal);
        text=text.Replace("다음 목적지는 ","다음은 ").Replace("다음 무역 목적지는 ","다음 거래처는 ");
        text=Regex.Replace(text,@"(SCU)(?:를)? 적재해 주십시오\.","$1, 싣고 가요!");
        text=Regex.Replace(text,@"(SCU)(?:를)? 배송해 주십시오\.","$1, 여기서 내려요.");
        text=Regex.Replace(text,@"(\S)입니다\.",m=>{
            char c=m.Groups[1].Value[0];
            bool consonant=c>='가'&&c<='힣'&&(c-'가')%28!=0;
            return c+(consonant?"이에요.":"예요.");
        });
        text=text.Replace("출발해 주십시오.","출발해요!").Replace("점프해 주십시오.","점프해요!")
          .Replace("도착했습니다.","도착했어요!").Replace("취소했습니다.","취소했어요.").Replace("끝났습니다.","끝났어요.")
          .Replace("찾으십니까?","찾고 있어요?").Replace("입니까?","인가요?")
          .Replace("말씀해 주십시오.","말해 줄래요?").Replace("고르십시오.","골라 주세요.").Replace("펼치십시오.","펼쳐 주세요.")
          .Replace("물어보십시오.","물어봐 주세요.").Replace("누르십시오.","눌러 주세요.").Replace("주십시오.","주세요.")
          .Replace("하십시오.","해 주세요.").Replace("합니다.","해요.").Replace("됩니다.","돼요.")
          .Replace("있습니다.","있어요.").Replace("없습니다.","없어요.");
        return newRoute?"앗, 찾았다! "+text:text;
    }
    readonly string recordingFolder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","desktop","voices","flight-ko");
    Dictionary<string,Dictionary<string,string>> recordings;
    string PartnerRecording(string cue){
        if(cue==null)return null;
        if(recordings==null){
            var index=Path.Combine(recordingFolder,english?"index-en.json":MixedNames?"index-mix.json":"index.json");
            try{recordings=new JavaScriptSerializer().Deserialize<Dictionary<string,Dictionary<string,string>>>(File.ReadAllText(index));}
            catch(IOException){/* Older or incomplete installation: read the line locally. */}
            catch(ArgumentException){/* Invalid catalogue: keep live guidance available. */}
            if(recordings==null)recordings=new Dictionary<string,Dictionary<string,string>>();
        }
        Dictionary<string,string> roles;
        string name;
        if(!recordings.TryGetValue(cue,out roles)||roles==null||!roles.TryGetValue(FemaleVoice?"operator":"navigator",out name)||name==null||!Regex.IsMatch(name,@"^[a-f0-9]{16}\.wav$"))return null;
        var path=Path.Combine(recordingFolder,name);
        return File.Exists(path)?path:null;
    }
    sealed class SpokenDictionary {
        public Dictionary<string,string> places {get;set;}
        public Dictionary<string,string> goods {get;set;}
    }
    Regex spokenNamePattern;
    Dictionary<string,string> spokenNames;
    string SpokenGameNames(string text){
        if(spokenNames==null){
            spokenNames=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            string file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app","data","stam-korean.json");
            try{
                var dict=new JavaScriptSerializer().Deserialize<SpokenDictionary>(File.ReadAllText(file));
                foreach(var group in new[]{dict.places,dict.goods})foreach(var item in group){
                    string from=english||MixedNames?item.Value:item.Key,to=english||MixedNames?item.Key:item.Value;
                    if(!String.IsNullOrWhiteSpace(from)&&!String.IsNullOrWhiteSpace(to)&&from!=to)spokenNames[from]=to;
                }
                var names=new List<string>(spokenNames.Keys);
                names.Sort((a,b)=>b.Length.CompareTo(a.Length));
                if(names.Count>0)spokenNamePattern=new Regex(@"(?<![\p{L}\d])(?:"+String.Join("|",names.ConvertAll(Regex.Escape))+@")(?=(?:으로|에서|까지|부터|이라고|라고|에는|으로는|입니다|이에요|예요|에|의|은|는|이|가|을|를|와|과|로|도|만)?(?![\p{L}\d]))",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
            }catch(IOException){}catch(ArgumentException){}
        }
        return spokenNamePattern==null?text:spokenNamePattern.Replace(text,m=>spokenNames[m.Value]);
    }
    void Say(string text,bool opening=false,string flightCue=null){
        if(Narrator=="off"||Listening||String.IsNullOrEmpty(text))return;
        string clip=null;
        if(Narrator=="partner"){
            clip=PartnerRecording(text);
            if(clip!=null){SpeakLocal(null,clip);return;}
            clip=PartnerRecording(flightCue);
        }
        text=SpokenGameNames(text);
        if(FemaleVoice&&!english)text=Friendly(text,Narrator!="partner"&&opening);
        if(!english)text=text.Replace("? SCU","수량 미확인").Replace("SCU","에스씨유").Replace("aUEC","에이유이씨");
        if(Narrator=="partner"||Narrator.StartsWith("supertonic-")){SpeakLocal(text,clip);return;}
        SpeakWindows(text);
    }
    void SpeakWindows(string text){
        try{
            if(narrator==null){
                narrator=new SpeechSynthesizer();
                var gender=FemaleVoice?VoiceGender.Female:VoiceGender.Male;
                VoiceInfo voice=null;
                foreach(var v in narrator.GetInstalledVoices()){
                    if(!v.Enabled||v.VoiceInfo.Culture.TwoLetterISOLanguageName!=(english?"en":"ko"))continue;
                    if(voice==null)voice=v.VoiceInfo;
                    if(v.VoiceInfo.Gender==gender){voice=v.VoiceInfo;break;}
                }
                if(voice==null)throw new InvalidOperationException(T("Windows 한국어 읽기 음성을 설치하세요.","Install an English Windows text-to-speech voice."));
                narrator.SelectVoice(voice.Name);
                narrator.SetOutputToDefaultAudioDevice();
                narrator.Rate=FemaleVoice?1:-1;
                var owner=narrator;
                narrator.StateChanged+=(sender,e)=>{if(narrator==owner)narrating=e.State!=SynthesizerState.Ready;};
            }
            narrator.SpeakAsyncCancelAll();
            ignoreUtterance=true;narrating=true;
            narrator.SpeakAsync(text);
        }catch(Exception){
            StopNarration();
            ReportTalk(T("Windows의 한국어 읽기 음성을 확인해 주세요.","Check that an English Windows text-to-speech voice is installed."));
        }
    }
    // Keep the one-semitone lift identical to the bundled Korean preview. Adjust
    // both PCM rates; the sample data and its block alignment stay unchanged.
    static void RaiseKoreanVoice(byte[] wav){
        for(int pos=12;pos<=wav.Length-8;){
            int size=BitConverter.ToInt32(wav,pos+4);
            if(size<0||size>wav.Length-pos-8)return;
            if(size>=16&&Encoding.ASCII.GetString(wav,pos,4)=="fmt "){
                if(BitConverter.ToUInt16(wav,pos+8)!=1)return;
                int rate=BitConverter.ToInt32(wav,pos+12);
                int block=BitConverter.ToUInt16(wav,pos+20);
                if(rate<8000||rate>192000||block<1||block>32)return;
                int brighter=(int)Math.Round(rate*Math.Pow(2,1.0/12));
                Buffer.BlockCopy(BitConverter.GetBytes(brighter),0,wav,pos+12,4);
                Buffer.BlockCopy(BitConverter.GetBytes(brighter*block),0,wav,pos+16,4);
                return;
            }
            pos+=8+size+(size&1);
        }
    }
    async Task<byte[]> LocalWave(string text,bool female,CancellationToken token){
        bool character=female&&!english;
        var payload=new JavaScriptSerializer().Serialize(new {
            text=text,voice=character?"F2":female?"F1":"M1",
            lang=english?"en":"ko",speed=character?1.07:female?1.08:0.97
        });
        using(var content=new StringContent(payload,Encoding.UTF8,"application/json"))
        using(var response=await localTts.PostAsync("v1/tts",content,token)){
            response.EnsureSuccessStatusCode();
            var bytes=await response.Content.ReadAsByteArrayAsync();
            if(character)RaiseKoreanVoice(bytes);
            return bytes;
        }
    }
    // Start and stop on the UI thread so a superseded cue cannot start late.
    static int WaveMilliseconds(byte[] wav){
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
    async void SpeakLocal(string text,string clip){
        StopNarration();
        var request=new CancellationTokenSource();
        localSpeech=request;
        try{
            // Render the live detail while the short partner introduction plays.
            var intro=clip==null?Task.CompletedTask:PlayWave(File.ReadAllBytes(clip),request.Token);
            if(text==null){await intro;return;}
            var detail=LocalWave(text,FemaleVoice,request.Token);
            await Task.WhenAll(intro,detail);
            await PlayWave(await detail,request.Token);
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
    void Answer(string text,bool aloud){
        body.Text=text;answerUntil=DateTime.UtcNow.AddSeconds(10);
        if(TalkChanged!=null)TalkChanged();
        if(aloud)Say(text);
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
        if(proposalId!=null)ShowProposalActions(false);receiptReadback=rideChat=copilot=awaitingDetails=receiptFollowup=false;canReviewQuantity=false;quantityPrompt=null;placePrompt=null;placeOptions=null;receiptView=null;proposalId=heardProposal=null;displayedMode=null;facts=null;lastTask=null;lastReply=null;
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
        if(proposalId!=nextProposal){cargoReadbackStep=null;Interlocked.Increment(ref contextVersion);ShowProposalActions(nextProposal!=null);}
        proposalId=nextProposal;
        facts=display.TryGetValue("guidance",out raw)?raw as Dictionary<string,object>:null;
        string task=facts!=null&&facts.TryGetValue("task",out raw)?Convert.ToString(raw):"";
        if(task!=lastTask){
            bool firstTask=String.IsNullOrEmpty(lastTask);
            lastTask=task;answerUntil=DateTime.MinValue;
            if(task.Length!=0)Say(task,firstTask,mode=="flight"?stepKind:null);
            else if(Narrator=="partner")StopNarration();
        }
        var answer=display.TryGetValue("answer",out raw)?raw as Dictionary<string,object>:null;
        if(answer!=null&&Convert.ToString(answer["id"])!=lastReply){
            lastReply=Convert.ToString(answer["id"]);
            if((DateTime.UtcNow-quoteRequested).TotalSeconds<40)Answer(Convert.ToString(answer["text"]),readQuote);
            quoteRequested=DateTime.MinValue;
        }
        if(proposalId!=null&&display.TryGetValue("proposalText",out raw))body.Text=Convert.ToString(raw)+"\n"+(receiptReadback?T("맞습니까?","Is that correct?"):T("적용할까요?","Apply this change?"));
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
        bool sell=ContainsAny(q,"판매","팔수","팔아","팔면","팔까","팔지","팔만","팔려","팔고","팔곳","팔거","sell");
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
        else if(buy)pendingSide=null;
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
        key=MatchHelp(q);
        if(key!=null){EndClarification();return key;}
        if(ContainsAny(q,"다실었","다싣고","적재후","적재끝","픽업끝","afterloading","finishedloading")&&ContainsAny(q,"어디","다음","where","next"))return "afterLoad";
        if(copilot||displayedMode=="personal"||displayedMode=="fleet"){
            key=MarketQuestion(phrase,q);
            if(key!=null)return key;
        }
        bool destination=ContainsAny(q,"목적지","어디로","어디가","어디야","어디에가","다음거점","다음배송지","destination","nextstop");
        bool load=ContainsAny(q,"얼마나실","얼마실","몇개실","몇개를실","몇에스씨유","적재량","적재수량","배송수량","몇scu","화물수량","howmuchcargo","howmuchshouldiload");
        if(destination&&load)return "task";
        if(load)return "load";
        if(destination)return "destination";
        if(ContainsAny(q,"다음작업","다음단계뭐","뭐해야","뭘해야","nexttask"))return "task";
        if(ContainsAny(q,"자본","잔액","잔고","cashbalance"))return "cash";
        if(ContainsAny(q,"손익","실현수익","실제수익","realizedprofit"))return "profit";
        return null;
    }
    bool Query(string phrase,float confidence){
        if(confidence<.62f)return false;
        string key=LookupQuestion(phrase);
        if(key==null)return false;
        bool aloud=!phrase.EndsWith("띄워줘",StringComparison.Ordinal);
        if(key.StartsWith("ask:")){Answer(key.Substring(4),aloud);return true;}
        HelpCopy copy;
        if(help.TryGetValue(key,out copy)){Answer(copy.answer,aloud);return true;}
        if(key=="quote-side"||key=="ambiguous"){
            Answer(T("품목과 매입 또는 판매를 함께 말해 주십시오. 예를 들어 금 어디서 팔아라고 물어보십시오.","Include an item and whether you are buying or selling, for example where can I sell gold."),aloud);
            return true;
        }
        if((DateTime.UtcNow-received).TotalSeconds>10){Answer(T("연결된 화면의 최신 정보가 없습니다.","No current connected view."),aloud);return true;}
        if(key.StartsWith("quote-")&&(copilot||displayedMode=="personal"||displayedMode=="fleet")){
            if((DateTime.UtcNow-quoteRequested).TotalSeconds<40)return true;
            quoteRequested=DateTime.UtcNow;readQuote=aloud;send(key);return true;
        }
        object value;
        string reply=facts!=null&&facts.TryGetValue(key,out value)?Convert.ToString(value):"";
        if(String.IsNullOrWhiteSpace(reply))reply=T("현재 화면에서 확인할 수 있는 정보가 없습니다.","That information is unavailable in this view.");
        Answer(reply,aloud);return true;
    }
}
