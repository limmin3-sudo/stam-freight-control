# 수락한 계약의 거점과 경로 검증

LIVE 4.10.0, CL 13220821의 화물 관련 정의 2,516종을 조사했다. 계약창 표시 조건을 통과한 839종은 모두 `ObjectiveHandler_Hauling.haulingOrders`를 가지며, 모든 주문에서 수거 변수와 배송 변수를 찾았다. 363종은 두 곳 이상에서 수거하거나 배송한다. `hideMarkers`는 839종 모두 꺼져 있다. 개인별 평판, 서버가 선택한 거점, 플레이어가 실제로 어느 마커까지 받았는지는 수락 인스턴스의 관측이 필요하다.

## 거점과 지도 마커를 연결하는 기준

- 원본 주문의 `pickUpLocation`과 `dropOffLocation`이 가리키는 목표 속성에서 `missionVariableName`을 읽었다. 하나의 목표에서 여러 행이 같은 변수를 쓰면 해당 거점 마커 하나를 공유할 수 있다. 예를 들어 `45df5785-3b88-409f-80d8-e029c23b35d4`의 4개 수거 행은 변수 1, 2, 2, 2에 연결된다. 같은 정의·품목·순서·수량 경계를 대조한 행에만 위치를 배정한다.
- 수락 인스턴스에서 온 `pickup_<목표 UUID>_<행 번호>`, `dropoff_<목표 UUID>_<행 번호>`를 각 변수에 연결한다. 다른 계약의 마커는 별도로 처리한다. 서로 다른 변수가 같은 장소를 가리킬 수도 있어서 지도상의 고유 장소 개수로 미확인 변수를 대체하지 않는다.
- 전체 2,516종 중 모든 주문에서 양쪽 변수를 찾은 정의는 1,540종, 하나 이상의 주문에 한쪽 참조만 남은 정의는 587종, 직접 주문 행이 없는 정의는 389종이다. STAM이 배포하는 필수 거점 표에는 정의 1,299종이 들어간다. 관련 브로커·하위 계약 별칭까지 합쳐 ID 2,028개, 서로 다른 목표 배치는 939개다. 출시 제한, 여러 운송 단계, 미확인 주문 유형, 인덱스를 바꾸는 변형, 실제로 요구되는 거점이 달라질 수 있는 주문 수 제한은 보수적으로 처리한다. 주문 수 상한이 있어도 모든 주문이 같은 수거·배송 변수 한 쌍을 쓰면 그 한 쌍을 사용할 수 있다.
- 계약창 후보 중 154종은 운송과 별도인 `ObjectiveHandler_Local` 단계도 포함한다. 보존된 같은 빌드 로그 17개에서 화물 정의에 연결한 단계 마커는 수거 261줄, 배송 193줄, 역할 없는 UUID 3줄이었다. 플레이어 DataBank 추가 기록은 수거 468줄, 배송 321줄, 역할 없는 UUID 3줄이었다. 단계 마커와 DataBank는 같은 관측을 중복 기록할 수 있다. 각 채널의 역할 없는 3줄 중 2줄에서 같은 미션·목표의 알림은 ‘복귀하세요’였고 나머지 1줄에는 대응 알림이 없었다. 이 UUID만으로 운송 거점을 정하지 않는다. 명시적 주문이 없는 구형 정의 312종은 `PU_MultiStopDelivery.xml`이라는 모듈을 참조한다. 이 이름은 설치된 P4K의 파일 인덱스에서 별도 XML로 발견되지 않았다.

## 언어별 목표 문구

196종은 배송용 `delivery_pickup_short/long`, `delivery_dropoff_short/long`을 사용하고, 643종은 운송용 `hauling_collect_objective`, `hauling_deliver_resource_objective`를 사용한다. 현재 빌드의 영문 `global.ini`와 PC에 설치된 한국어 번역본에서 수거지·목적지 토큰의 위치를 확인했다. 아래는 실제 텍스트 틀에 검사용 값을 대입한 예다.

| 목표 알림 | 해석되는 값 |
| --- | --- |
| 수소 수거 · 위치: Port Bravo | 수소를 Port Bravo에서 수거 |
| 수소를 Port Charlie로 배송하세요. | 수소를 Port Charlie로 배송 |
| 납품: 2/7 SCU · 화물: 수소 · 목적지: Port Charlie. | Port Charlie에 배정된 총량 7 SCU |
| Drop Off Hydrogen At Port Charlie | 수소를 Port Charlie로 배송 |

알림이 같은 계약의 수거·배송 역할 및 주문 번호와 일치하고 장소명이 하나로 식별되면, 해당 작업의 거점을 갱신한다. 알림에 남은 `~mission(...)` 토큰은 실제 장소나 상품으로 접수하지 않는다.

## 전체 후보의 합성 수락 재생

[839종별 방문 결과](board-route-intake.tsv)는 설치 빌드의 계약 정의 ID, 실제 운송 목표 ID, 주문 행과 거점 변수에 **테스트 주소를 주입한 결과**다. 서버 제시 기록, 해당 계약에서 생성 가능한 주소 조합 수, 실제 비행 경로와는 구분한다. 각 채널에서 수락 → 로컬 로그 파서 → 웹 계약 카드 → 오퍼레이터의 경로 계산(`calculateFlight`)을 실행한다. 수량이나 실제 배정지는 주입하지 않는다.

| 역할 | 주입한 주소 |
| --- | --- |
| P1, P2, P3, P4 | Shubin Mining Facility SM0-10, SM0-13, SM0-18, SM0-22 |
| D1, D2, D3, D4, D5 | Port Tressler, Rayari Anvik Research Outpost, Rayari Deltana Research Outpost, Rayari Kaltag Research Outpost, Rayari Cantwell Research Outpost |

각 주소는 패키지 위치 자료의 부모 좌표계에서 하나의 거점으로 일치한다. 모든 주문 행에 마커가 오는 경우와 각 수거·배송 변수의 첫 행에만 마커가 오는 경우를 `CLocalMissionPhaseMarker::CreateMarker`, `CObjectiveMarkerComponent::AddToPlayerDataBank` 양쪽에서 독립 재생한다. 카드 한 장, 수락 인스턴스 ID 일치, 양쪽 거점 집합, 각 화물의 수거 후 배송 순서를 검사한다. DataBank 단독 재생에서는 별도 단계 이벤트가 계약 정의 ID만 식별하고 좌표나 수거·배송 역할을 제공하지 않는다. 입력을 반복해도 결과 파일은 결정적이다.

3,356개 정상 사례가 통과했다. 누락 대조에서는 알루미늄 계약 `05b77939-c3b0-4c2e-bb7e-77379f548ea6`의 두 번째 배송 변수에 해당하는 마커를 모두 생략했다. 첫 수거지·배송지가 확인되어도 둘째 배송지를 확정할 근거가 없으므로, 두 채널 모두 전체 경로를 확정할 수 없다.

프로젝트 루트에서 기존 LIVE 분석기가 만든 같은 빌드의 `evidence.json`, 전체 DataCore 타입 내보내기 폴더, 공개 후보·수량 표를 사용한다.

```powershell
node scripts/build-live-freight-types.mjs C:\temp\stam-private-freight\evidence.json data/live-freight-types.json C:\temp\stam-private-freight\complete-types docs/live-freight-13220821/quantity-rules.tsv
node --experimental-strip-types scripts/qa-board-route-intake.mjs C:\temp\stam-private-freight\evidence.json docs/live-freight-13220821/availability-candidates.tsv docs/live-freight-13220821/board-route-intake.tsv
node --test tests/all-hauling-receipts.test.mjs tests/freight-classification.test.mjs
```
