# STAM 네비게이션 음성 인계

완성된 WAV는 `desktop/voices/free-flight/{ko,en}`에 있습니다. 앱, 웹 콘솔, 패키지를 빌드하는 데 음성 모델이나 집 PC는 필요하지 않습니다.

- `data/navigation-names.json`이 함선·거점·물품의 식별자와 한국어·영어 발음을 결정합니다. 파일 경로는 `{언어}/names/{clip}.wav`입니다.
- `desktop/voices/navigation-chatter-ko.json`과 `navigation-chatter-en.json`에 언어별 대본이 각각 100개 있습니다. 녹음은 `{언어}/chatter/{id}.wav`입니다. 출처와 라이선스는 같은 폴더의 `navigation-chatter-LICENSE.txt`에 있습니다.
- 접근·격납고·퀀텀·점프는 전용 음성을 우선 사용합니다. 실시간 가격과 수량은 앱에 포함된 Supertonic 3가 로컬에서 읽습니다.
- `python tools/navigation-voice/check.py`는 모델 없이 이름과 개그의 누락, 손상, 무음 및 녹음 형식을 검사합니다.

## 새 이름이나 대본 녹음

Windows에서 Python 3.12, PyTorch와 torchaudio 2.8.0, qwen-tts 0.1.1, transformers 4.57.3, soundfile, scipy, numpy, psutil을 사용합니다. GPU에서는 CUDA용 PyTorch를 설치합니다. 제작에 사용하는 모델은 Qwen3-TTS-12Hz-1.7B-Base이고 기준 음색과 발화는 `references`와 `render.py`에 들어 있습니다.

```powershell
python tools/navigation-voice/render.py --model D:/models/Qwen3-TTS-12Hz-1.7B-Base --device cuda --batch 8 --threads 2
python tools/navigation-voice/check.py
```

제작기는 기존 PCM 파일을 확인한 다음 빠진 항목부터 재개합니다. 변경된 대본을 같은 ID로 다시 녹음할 때는 기존 WAV를 먼저 별도 보관합니다. `--review`에 로컬 검수본 폴더를 주면 완성된 묶음마다 음성과 검수본 매니페스트를 갱신합니다. 공개 설치 파일은 `desktop/build-windows.ps1`, 배포는 `.github/workflows/desktop-package.yml`에서 만듭니다.
