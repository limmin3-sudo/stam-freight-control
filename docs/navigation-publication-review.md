# STAM 공개 전 확인 사항 · 2026-12-08

## 게임 입력

현재 Windows 앱은 지원 정거장 7km 안에서 조건을 확인한 뒤 게임의 착륙 요청 키 입력을 보낼 수 있다. `desktop/LandingCall.cs`의 `SendInput` 호출과 `desktop/HudAutomation.cs`의 콘솔 열기·입력·닫기 절차를 확인했다. 로그를 읽거나 방송하는 코드와 별도다. 실제 비행·교역을 모두 자동화하는 기능은 이 검토의 대상이 아니다.

[RSI 약관 IV](https://robertsspaceindustries.com/en/tos/)에는 자동·매크로 소프트웨어 사용 및 배포에 관한 제한이 있다. [타 팬 도구](https://github.com/Chadarius/StarCitizenVoiceAtk/blob/main/CHANGELOG.md)에는 플레이어가 명령해 ATC에 연락하는 기능이 있다. 거리만으로 작동하는 STAM의 자동 호출이나 프로그램 배포에 대한 개별 승인은 확인하지 못했다. 약관상 불확실성과 실제 제재·법적 책임 성립은 구분한다. 권리자에게 확인할 때는 한 번의 요청이라는 점, 게임 상태에 따른 발동 조건, 게임 콘솔 입력 여부를 함께 설명한다.

## 계정과 개인정보

운영자 임민우(limmin0903), 이메일 limmin0903@naver.com, Discord 민우(`0903_._`). 운영자 확정 기준은 계정 탈퇴 시 계정·개인 운항 삭제, 피드백 처리 종료 시 첨부·연락처와 함께 삭제다. 현재 운영자가 접수해 직접 처리한다. 개인정보 처리방침은 첫 화면, 라운지와 작은 화면 안내에서 접근할 수 있다.

- 피드백을 마치면 Firestore의 해당 `feedback` 문서(본문·선택 이미지·연락처·진단 포함)를 삭제한다. 접수 내용을 복사한 메일·파일이 있으면 함께 처리한다.
- 탈퇴 요청은 비밀번호를 요청하지 않고 본인을 확인한다. 새 동기화를 차단하고 UID에 연결된 사용자 문서와 모든 하위 컬렉션, 별도 사용자명 매핑, 작성자별 시장 게시물·관측, 공동 운항의 채팅·초대·거래 자료 및 연결된 문의를 점검한다. 다른 사용자의 기록을 무차별 삭제하지 않는다. Firebase 인증 계정 삭제만으로 Firestore 문서가 지워지지 않는다. 삭제 후 동일 UID와 사용자명으로 남아 있는 자료를 확인한다. 브라우저에 남은 기록의 삭제 방법을 요청자에게 안내한다.
- 실제 운영 Firebase의 Firestore locationId, 접근 가능한 관리자, 백업·복구 보관, 선택형 외부 AI 서버의 운영 여부·리전·로그 보존은 콘솔에서 확인해야 한다. [Firebase의 인증·데이터 위치](https://firebase.google.com/support/privacy), [개인정보 보호법 제30조](https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1006185717), [국외 이전 제28조의8](https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1029332483). 서비스별 정보와 적용 근거에 맞춰 국외 이전 고지·동의 등을 점검한다.
- 만 14세 미만 이용자의 개인정보 처리를 동의에 근거해 제공할 경우 법정대리인 동의 및 확인 절차를 별도로 검토한다. 운영 계정 자료를 실제로 삭제하는 실험이나 전체 Git 이력에 대한 비밀정보 감사는 시행하지 않았다.

## 자료와 배포

- 루인, RAFT 조종석, 세라핌 파일 각각의 원본 페이지에서 저작자와 CC BY-SA 4.0 표시를 확인했다. 웹 하단 저작권 페이지에 원본 링크·저작자·수정 및 동일조건 표시를 제공한다. 갤럭시는 RSI 공식 이미지이며 같은 CC 라이선스로 표시하지 않는다. [RSI 팬 정책](https://support.robertsspaceindustries.com/hc/en-us/articles/360006895793-Star-Citizen-Fankit-and-Fandom-FAQ)은 보기 쉬운 비공식 표시와 공식 사이트 링크를 요구한다. 팬 사이트 사용과 별도 Windows 패키지 재배포 범위를 구분한다.
- 운영자는 한국어·영어 기준 음색을 직접 합성했다고 확인했다. 로컬 제작 스크립트에서도 VoiceDesign으로 음색을 생성하며 앱에는 완성 녹음과 동적 낭독용 Supertonic 3 모델이 들어간다. Qwen 모델은 Apache-2.0, Supertonic 모델은 OpenRAIL-M이다. Supertonic 라이선스는 패키지 조립 시 해시를 확인해 동봉한다. 한국어와 영어 개그 자료의 두 원본 저장소와 MIT 고지는 `desktop/voices/navigation-chatter-LICENSE.txt`에 있다. 정적 웹 빌드는 폰트 고지를 묶고 Windows 조립기는 폰트와 음성 모델의 라이선스를 복사한다.
- UEX의 [API 조건](https://uexcorp.space/about/terms)과 SCMDB의 [공개 자료](https://github.com/KrovaxCode/SCMDB_DATA)를 게임 IP 및 앱 코드 라이선스와 구분한다. 출처 표기만으로 제3자 스냅샷 전체나 모든 배포 매체에 대한 재배포 허가가 생기지는 않는다.
- 현재 추적 파일의 파일명과 대표 비밀키 패턴 일부를 검사했다. 실제 운영 접근 통제, 전체 이력, 개별 이미지 전체, 모든 국가의 법률 또는 제재 가능성까지 보증하는 검토는 아니다.
