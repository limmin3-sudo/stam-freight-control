# STAM 네비게이션 1.6.32 클라우드 인수인계

Windows 앱 버전은 `desktop/version.json`, 사용자에게 보여 줄 한·영 내역은 `data/desktop-release-history.json`, 다운로드와 업데이트의 공개 주소·해시는 `data/desktop-release.json`에 있다. 웹은 `apps/control-room`에서 빌드한다.

## 이어서 작업하기

1. GitHub의 `main`을 체크아웃한다. `npm ci --prefix apps/control-room` 후 `npm run dev:control-room`으로 웹을 실행한다.
2. `npm test`, `npm run test:control-room`, `npm run build:control-room`으로 서버·웹을 확인한다. `python tools/navigation-voice/check.py`는 두 언어의 이름과 개그 녹음 누락을 검사한다.
3. Windows 패키지는 GitHub Actions의 **Windows desktop package**에서 만든다. 새 앱 버전과 두 언어의 변경 내용을 함께 올린다. **Connect verified Windows release to the site**를 `main`에서 실행하고 Windows 빌드 실행 번호를 입력한다. GitHub가 공개 ZIP 검사 완료를 기다려 파일 크기와 해시를 확인하고, 다운로드 정보를 `main`에 저장한 뒤 Pages 배포와 공개 주소 확인까지 수행한다. 집 PC를 켜 둘 필요가 없다.

## 주요 파일

- 첫 화면과 포스터는 `OpeningFilm.tsx`, `NavigationPremiere.tsx`, `NavigationQuickStart.tsx`, `opening-motion.ts`, `navigation-premiere.css`. 자세한 안내는 서비스센터 `UserManual.tsx`의 navigation 항목이다.
- 오버레이 음성·텍스트 요청은 `desktop/CompanionOverlay.cs`, `NavigationRouteReplies.cs`, `CompanionGuidance.cs`에서 처리한다. 장소 검색은 `FlightChart.cs`에서 `free-flight-atlas.mjs`로 보낸다. 경로 변경 제안과 승인은 기존 관제콘솔의 `CopilotStation.tsx`와 연결된다.
- 원본 WAV, 이름 카탈로그, 한·영 개그, 음성 생성 스크립트와 기준 음원은 저장소에 들어 있다. 재생과 빌드에 제작용 모델은 필요하지 않다. 새 녹음 생성 시 `tools/navigation-voice/render.py --help`에서 모델 경로와 인자를 확인한다.
- 게임 이미지 출처와 이용 조건은 사이트 최하단의 저작권·사진 출처에서 확인한다. 갤럭시의 RSI 공식 이미지, T00dled00의 루인 정거장, Jonrellim의 ARGO RAFT 조종석, Hasgaha의 세라핌 정거장은 각기 다른 장면이다. Wiki 스크린샷의 CC BY-SA 4.0 조건과 게임 IP 권리는 앱 소스의 MIT 라이선스와 별개다.

## 비행 검수

가스라이트 → 터미너스 → 루인 순으로 각 구간의 출발과 도착을 한 번씩 확인한다. 위치를 수신해야 접근 방송과 격납고 요청이 동작한다. 20km 진입 후 방송은 약 15km로 안내하며, 7km 자동 호출은 앱의 **네비게이션 → 비행 계획 → 격납고 자동 호출**에서 켜거나 끈다. 끈 상태에서도 접근 안내는 재생된다. 위치를 처음 연결할 때 게임 콘솔에서 `r_DisplayInfo 3`을 입력하고 닫은 뒤, STAM의 내 위치가 갱신되는지 확인한다. 시작부터 끝까지 게임에서 재현한 결과와 자동 시험 결과는 구분한다. 세라핌 접근, 게이트웨이 착륙, 항성계 통과는 다음 실제 비행에서 다시 점검할 항목이다.
