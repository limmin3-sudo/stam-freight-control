# LIVE 13220821 운송 계약 목록

설치된 LIVE의 `Data.p4k`에서 `Data/Game2.dcb`를 읽었다. [전체 정의 2,516종](definitions.tsv)에는 계약 ID, 브로커 ID, 영문 표시 규칙, 의뢰인, 주문별 수거·배송 변수, 품목, 수량 원본과 단위, 검증된 고정 SCU 및 출처가 있다. 숫자가 비어 있는 행은 게임 파일에서 확인한 항목까지만 담았다.

| 게임 데이터 연결 방식 | 정의 수 | 관련 레코드의 출시 제한 플래그가 모두 꺼진 수 |
| --- | ---: | ---: |
| 일반 템플릿 계약 | 1,270 | 925 |
| 입문 템플릿 계약 | 5 | 4 |
| 생성기에 연결된 구형 브로커 계약 | 419 | 386 |
| 생성기 연결을 확인하지 못한 독립 브로커 레코드 | 822 | 700 |
| 합계 | 2,516 | 2,015 |

빌드 전체의 `ContractGenerator` 113개, `ContractTemplate` 497개, `MissionBrokerEntry` 2,584개를 조사했다. 운송 주문이 직접 기록된 정의는 2,127종이고, 배송·운송·courier 표시 타입으로 포함된 정의는 344종이다. 41종은 명시적 배송 모듈로 연결된다. 보물찾기 배송 4종은 수거·배송·품목 변수가 모두 있다. 이런 구형·복합 계약의 인스턴스별 품목과 SCU는 검증된 행만 확정한다. 물건을 요구하는 채광·용병·거래 계약도 운송 주문이 있으면 포함한다. 승객 수송이나 호위 전용 비컨, 화물선을 표적으로 삼는 현상금 계약은 이 화물 목록의 범위 밖이다. 참조하는 정의가 없는 운송 주문 템플릿 114개는 로컬 보고서에 별도로 표시한다. 독립 레코드가 현행 서버의 계약창에 실제로 뜨는지는 개별 수락 증거가 필요하다.

`definition_id`는 반복 사용되는 계약 정의를 뜻한다. `broker_record_id`는 구형 브로커 레코드 자체를 식별한다. 두 값이 연결되는 419종은 한 행씩만 담았다. `cargo_orders`의 `objective`는 주문을 책임지는 목표 토큰이다. 목표에 대입되는 수거·배송 변수에는 후보 추출 규칙이 적용될 수 있다. `min/max`는 원본 그대로이며, `unit=items`는 물품 개수다. `fixedScu`에는 정의에서 검증된 고정 SCU만 싣고 `fixedSource`에 대응 필드를 명시한다. `prefilled_crate_orders`는 같은 빌드의 미션 아이템, 용기 점유량·용량, 충전 비율, 고정 개수를 모두 확인한 47종의 `[품목, 고정 SCU, 수거 변수, 배송 변수]`이다. `title_template`에는 현지화 문자열의 미결정 토큰이 남을 수 있다.

원본 `maxSCU=0`은 표에 그대로 남긴다. 이 값만 보고 고정 수량을 만들지 않는다. 같은 빌드의 동일 품목·행·경계에서 양수 `minSCU`와 `fixedQuantity`까지 일치하면 그 수량과 근거를 기록한다. `MissionItem`의 `minAmount`·`maxAmount`는 개수다. 고정 적재 상자의 SCU를 계산할 때는 빌드에 포함된 물품 선택 규칙과 실제 용기 점유량·충전 상태도 확인한다.

## 수락 사례 검증

현재 빌드 표식이 있는 보존 로그 16개(`Game.log` 포함)의 수락·본인 참여 147건을 조사했다. 그중 운송 135건, 서로 다른 계약 정의 37종을 확인했다. 같은 계약 인스턴스의 후속 이벤트는 최초 수락 카드에 합쳤다. 각 수락 건에 대해 오프라인 웹 카드에 상한 추정치를 사용하지 않고 경로 계산을 실행했다.

| 확인 시점 | 웹에서 경로 계산 성공 | 거점 확인 필요 | 모든 화물 행의 수거지·배송지·품목·정확한 SCU 확인 |
| --- | ---: | ---: | ---: |
| 수락 후 2초까지 | 104 | 31 | 20 |
| 종료·본인 이탈 전 마지막 활성 증거까지 | 112 | 23 | 23 |

2개 시점의 270회 검증에서 로컬 Chrome의 카드·계산 버튼 결과를 대조했다. 경로가 잡혀도 수거지별 분량은 비어 있을 수 있다. 계산 결과의 첫 방문에는 계산기가 사용하는 출발 거점이 포함된다. 이 검증은 실시간 플레이 기록을 소급 재생한 것으로, 새 계약을 게임 서버에서 직접 수락한 실험은 수행하지 않았다.

한 실제 계약에서는 오리슨에서 수거한 함선 탄약 32, 수소 32, 의료 물자 20 SCU가 Chawla’s Beach와 Sunset Mesa에 각각 같은 수량으로 배송됐다. 목표의 0번과 3번 마커에 `HaulingOrderForDropoff1`, `HaulingOrderForDropoff2`의 세 행씩을 연결했다. 다른 실제 계약에서는 Brio’s Breaker Yard와 Rayari Deltana Research Outpost에서 질소 12, 유기물 6, Ranta Dung 7 SCU씩을 수거해 Sacren’s Plot으로 배송했다.

## 로컬 보고서 재현

### 화면 없이 확인한 위치 데이터

LIVE 빌드 `13220821`의 `Game.log`와 같은 빌드의 백업 15개에서 이동 흔적을 확인했다. `ZonePos`가 있는 `CObjectiveMarkerComponent::AddToPlayerDataBank` 1,236건은 계약 목표 마커에 좌표를 붙인다. 플레이어의 이동을 연속해서 기록한 월드 좌표는 이 표본에서 찾지 못했다.

12월 3일 실제 비행의 UTC 기록은 다음과 같다. 3861줄의 `Calculate Route`는 출발지 파이로 게이트웨이와 목적지 `NewBabbage_LOC`를 기록했다. 4090줄의 `OnQuantumDriveArrived`는 11:10:51.035에 도착했다고만 기록했다. 4181줄의 `RequestLocationInventory`에서 11:11:29.564에 `Stanton4_NewBabbage` 창고가 확인됐다. STAM은 마지막 창고 조회 또는 항로 계산 출발지에 출처·시각을 붙인다. 목표 선택과 도착 알림은 화물 작업을 완료시키지 않는다.

설치된 `Bin64/StarCitizen.exe`의 `sc/game/telemetry/v1/api.proto`와 `types.proto` 메시지 정의도 읽었다. `GameTelemetryService.TelemetryStream`의 `VehicleFlightInstruments`에는 `speed`, `altitude`, `radar_altitude`, `vertical_speed_indicator`, `heading`이 있다. `FeedbackAxes.x/y/z`는 각각 `AxisFeedback`이고 저항과 감쇠를 담는다. 이 스트림의 메시지에는 함선 또는 플레이어의 월드 위치 벡터가 없다. 실행 중 스트림 수신·퀀텀 궤적은 검증하지 않았다. 게임의 `/showlocation`은 명령을 입력한 시점의 좌표를 클립보드로 보내는 수단이다. [VerseGuide Desktop 사용 설명](https://verseguide.com/tools/desktop)

### 운송 보고서 생성

개발 검증에는 Node 26.13과 StarBreaker CLI 0.3.2를 사용했다. 저장소 루트에서 아래 명령을 실행하면 설치 파일을 읽고 지정한 출력 폴더에 개인 보고서를 쓴다. 플레이 시 네비게이터의 일반 로그 연결은 이 명령을 요구하지 않는다.

```powershell
node scripts/audit-live-freight.mjs 'C:\tools\starbreaker.exe' 'C:\Program Files\Roberts Space Industries\StarCitizen\LIVE' 'C:\temp\stam-private-freight'
```

- `index.html`을 로컬 브라우저에서 열면 계약 정의와 수락 표본을 검색할 수 있다. 카드의 품목 행마다 거점·수량 출처가 있고, 목표별 이벤트 종류·로그 파일·줄 번호를 펼쳐볼 수 있다. 분량이 비는 경우 배송지 전체 합계와 각 수거지의 미확인 분량을 따로 표시한다.
- `receipt-rows.tsv`에는 두 시점의 품목별 값, 출처, 방문 순서가 있다. 빈칸과 `unknown`은 미확인 값이다. `definitions.tsv`는 개인 표본 번호로 연결되는 목록이고, `evidence.json`에는 생성·보상 조건과 후보 태그를 포함한 근거가 있다.
- `public-definitions.tsv`에는 배송 활동·로그 줄·플레이어 및 세션 식별자가 없다. 이 디렉터리의 공개 TSV는 이 파일을 사용했다.
- 적재 상자 보완표를 새 빌드에서 갱신할 때는 `scripts/build-live-crate-orders.mjs`에 타입별 계약 내보내기 폴더, MissionItem 레코드 스트림, 검증 대상 1 SCU 물품의 EntityClassDefinition 스트림, 영문 global.ini, 빌드 매니페스트, 출력 경로를 차례로 전달한다. 마지막 인수로 한국어 global.ini를 넣으면 실제 게임의 물품 이름도 가져온다.
- 필드별 출처는 인스턴스의 마커, HUD 목표 알림, 제목을 각각 제거한 뒤 같은 웹 카드 투영을 반복해 판정한다. 같은 행·품목·필드값을 재현한 입력 조합을 표시한다. `static`은 관측된 정의 ID와 동봉된 참조 데이터만으로 재현된 값이다. 화면 캡처에서 수동 추정한 수량은 집계에 포함하지 않았다. 선택 인수로 해당 재생의 브라우저 체크포인트 JSON을 주면 ID와 시점이 맞고 결과가 일치할 때만 브라우저 검증으로 표시한다.
