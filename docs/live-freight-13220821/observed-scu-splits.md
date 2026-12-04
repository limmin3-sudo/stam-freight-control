# 경로가 확인된 수락 건의 거점별 SCU

LIVE CL 13220821의 수락 139건 중 경로가 계산되고 일부 주문 수량이 비었던 104건을 대조했다. 표에는 원본 계정·세션·수락 인스턴스 ID 대신 재생 결과의 일련번호를 썼다.

| 수량 근거 | 계약 수 | 추가로 필요한 관측 |
| --- | ---: | --- |
| 어느 거점에도 SCU 목표가 없음 | 70 | 거점·품목별 목표 수량 |
| 배송지의 합계만 있음 | 30 | 각 수거지의 몫. 합계가 있으면 마지막 한 곳은 나머지로 결정된다. |
| 일부 배송지의 목표만 있음 | 4 | 수량이 비어 있는 배송지의 목표 또는 계약 전체 합계와 남은 한 곳 |

원래 비어 있던 주문에서 합계와 수량 범위만으로 추가 확정한 수량은 0개이며, 모든 주문이 새로 채워진 계약은 0건이다.

각 행은 마지막 활동 시점의 웹 카드와 같은 순서로 출발지, 배송지, 품목, SCU를 표시한다. 단일 숫자는 해당 주문의 확인된 수량이고 범위는 게임 정의의 주문별 정수 구간이다. 가능한 배분 수는 확인된 주문과 배송 합계를 고정한 뒤 이 구간에서 계산했다. 이는 보존된 조건으로 구별할 수 없는 경우의 수이며 서버의 난수 분포는 이 계산의 입력에 없다.

| 수락 건 | 주문별 근거 (SCU) | 확인된 공동 배송 합계 (SCU) | 가능한 배분 수 | 추가 확정 주문 |
| --- | --- | --- | ---: | ---: |
| R004 | Jackson's Swap → Sunset Mesa · Hydrogen 6–32 | — | 27 | 0 |
| R005 | Jackson's Swap → Sunset Mesa · Processed Food 6–32 | — | 27 | 0 |
| R007 | Sacren's Plot → Chawla's Beach · Hydrogen 6–32 | — | 27 | 0 |
| R009 | Sacren's Plot → Gaslight · Carbon 6–32 | — | 27 | 0 |
| R011 | Sacren's Plot → Chawla's Beach · Hydrogen 6–32 | — | 27 | 0 |
| R012 | Gaslight → Chawla's Beach · Waste 6–32 | — | 27 | 0 |
| R014 | Sacren's Plot → Gaslight · Aluminum 6–32 | — | 27 | 0 |
| R016 | Sacren's Plot → Chawla's Beach · Hydrogen 6–32 | — | 27 | 0 |
| R017 | Gaslight → Chawla's Beach · Waste 6–32 | — | 27 | 0 |
| R018 | Sacren's Plot → Gaslight · Aluminum 6–32 | — | 27 | 0 |
| R019 | Sacren's Plot → Gaslight · Carbon 6–32 | — | 27 | 0 |
| R021 | Sacren's Plot → Chawla's Beach · Processed Food 6–32 | — | 27 | 0 |
| R022 | Gaslight → Chawla's Beach · Waste 6–32 | — | 27 | 0 |
| R023 | Sacren's Plot → Gaslight · Carbon 6–32 | — | 27 | 0 |
| R026 | Sacren's Plot → Chawla's Beach · Processed Food 6–32 | — | 27 | 0 |
| R027 | Gaslight → Chawla's Beach · Waste 6–32 | — | 27 | 0 |
| R028 | Sacren's Plot → Gaslight · Aluminum 6–32 | — | 27 | 0 |
| R029 | Sacren's Plot → Gaslight · Carbon 6–32 | — | 27 | 0 |
| R031 | Bueno Ravine → Sacren's Plot · Aluminum 6–32 | — | 27 | 0 |
| R032 | Bueno Ravine → Sacren's Plot · Carbon 6–32 | — | 27 | 0 |
| R034 | Sacren's Plot → Chawla's Beach · Processed Food 6–32 | — | 27 | 0 |
| R036 | Bueno Ravine → Jackson's Swap · Quartz 6–32 | — | 27 | 0 |
| R037 | Bueno Ravine → Jackson's Swap · Aluminum 6–32 | — | 27 | 0 |
| R038 | Bueno Ravine → Jackson's Swap · Copper 6–32 | — | 27 | 0 |
| R040 | Jackson's Swap → Checkmate · Copper 6–32 | — | 27 | 0 |
| R042 | Rod's Fuel 'N Supplies → Ruin Station · Carbon 16–116<br>Gaslight → Ruin Station · Carbon 16–116<br>Starlight Service Station → Ruin Station · Carbon 16–116 | Ruin Station 132 | 3,655 | 0 |
| R043 | Rat's Nest → Ruin Station · Potassium 16–116<br>Endgame → Ruin Station · Potassium 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Potassium 16–116 | Ruin Station 151 | 5,442 | 0 |
| R044 | Rod's Fuel 'N Supplies → Ruin Station · Carbon 16–116<br>Endgame → Ruin Station · Carbon 16–116<br>Megumi Refueling → Ruin Station · Carbon 16–116 | Ruin Station 246 | 5,347 | 0 |
| R049 | Ruin Station → Starlight Service Station · Waste 50–350 | — | 301 | 0 |
| R050 | Patch City → Ruin Station · Carbon 16–116<br>Orbituary → Ruin Station · Carbon 16–116<br>Stanton Gateway → Ruin Station · Carbon 16–116 | Ruin Station 260 | 4,005 | 0 |
| R051 | Stanton Gateway → Ruin Station · Carbon 25–175<br>Nyx Gateway → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R052 | Ruin Station → Orbituary · Waste 50–350 | — | 301 | 0 |
| R053 | Endgame → Sunset Mesa · Processed Food 1–8<br>Endgame → Chawla's Beach · Processed Food 1–8<br>Endgame → Canard View · Processed Food 2–8<br>Endgame → Shepherd's Rest · Processed Food 2–8 | — | 3,136 | 0 |
| R054 | Orbituary → Last Landings · Hydrogen 1–8<br>Orbituary → Seer's Canyon · Hydrogen 1–8<br>Orbituary → Fallow Field · Hydrogen 2–8<br>Orbituary → Ashland · Hydrogen 2–8 | — | 3,136 | 0 |
| R055 | Megumi Refueling → Sacren's Plot · Agricultural Supplies 1–8<br>Megumi Refueling → Shepherd's Rest · Agricultural Supplies 1–8<br>Megumi Refueling → Canard View · Agricultural Supplies 2–8<br>Megumi Refueling → Jackson's Swap · Agricultural Supplies 2–8 | — | 3,136 | 0 |
| R057 | Patch City → Ruin Station · Potassium 25–175<br>Orbituary → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R058 | Nyx Gateway → Ruin Station · Carbon 16–116<br>Stanton Gateway → Ruin Station · Carbon 16–116<br>Dudley & Daughters → Ruin Station · Carbon 16–116 | Ruin Station 255 | 4,465 | 0 |
| R059 | Checkmate → Ruin Station · Potassium 16–116<br>Dudley & Daughters → Ruin Station · Potassium 16–116<br>Stanton Gateway → Ruin Station · Potassium 16–116 | — | 1,030,301 | 0 |
| R060 | Endgame → Ruin Station · Potassium 16–116<br>Nyx Gateway → Ruin Station · Potassium 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Potassium 16–116 | Ruin Station 266 | 3,486 | 0 |
| R061 | Orbituary → Ruin Station · Carbon 16–116<br>Rat's Nest → Ruin Station · Carbon 16–116<br>Gaslight → Ruin Station · Carbon 16–116 | Ruin Station 247 | 5,250 | 0 |
| R062 | Starlight Service Station → Ruin Station · Carbon 25–175<br>Stanton Gateway → Ruin Station · Carbon 25–175 | Ruin Station 159 | 110 | 0 |
| R063 | Dudley & Daughters → Ruin Station · Carbon 25–175<br>Orbituary → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R064 | Stanton Gateway → Ruin Station · Potassium 25–175<br>Rat's Nest → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R065 | Ruin Station → Endgame · Waste 16–116<br>Ruin Station → Stanton Gateway · Waste 16–116<br>Ruin Station → Dudley & Daughters · Waste 16–116 | — | 1,030,301 | 0 |
| R066 | Ruin Station → Patch City · Waste 25–175<br>Ruin Station → Stanton Gateway · Waste 25–175 | — | 22,801 | 0 |
| R067 | Ruin Station → Rat's Nest · Waste 25–175<br>Ruin Station → Starlight Service Station · Waste 25–175 | — | 22,801 | 0 |
| R068 | Checkmate → Ruin Station · Carbon 25–175<br>Gaslight → Ruin Station · Carbon 25–175 | Ruin Station 186 | 137 | 0 |
| R069 | Rod's Fuel 'N Supplies → Ruin Station · Carbon 25–175<br>Starlight Service Station → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R070 | Dudley & Daughters → Ruin Station · Potassium 25–175<br>Starlight Service Station → Ruin Station · Potassium 25–175 | Ruin Station 87 | 38 | 0 |
| R071 | Orbituary → Ruin Station · Potassium 25–175<br>Endgame → Ruin Station · Potassium 25–175 | Ruin Station 207 | 144 | 0 |
| R075 | Dudley & Daughters → Ruin Station · Potassium 25–175<br>Patch City → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R076 | Gaslight → Ruin Station · Potassium 25–175<br>Rod's Fuel 'N Supplies → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R077 | Ruin Station → Dudley & Daughters · Waste 25–175<br>Ruin Station → Gaslight · Waste 25–175 | — | 22,801 | 0 |
| R079 | Ruin Station → Starlight Service Station · Waste 50–350 | — | 301 | 0 |
| R081 | Sacren's Plot → Chawla's Beach · Hydrogen 6–32 | — | 27 | 0 |
| R082 | Gaslight → Chawla's Beach · Waste 6–32 | — | 27 | 0 |
| R083 | Sacren's Plot → Gaslight · Aluminum 6–32 | — | 27 | 0 |
| R084 | Sacren's Plot → Gaslight · Carbon 6–32 | — | 27 | 0 |
| R085 | Gaslight → Ruin Station · Carbon 16–116<br>Orbituary → Ruin Station · Carbon 16–116<br>Endgame → Ruin Station · Carbon 16–116 | Ruin Station 220 | 7,167 | 0 |
| R088 | Endgame → Ruin Station · Carbon 25–175<br>Rod's Fuel 'N Supplies → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R089 | Rod's Fuel 'N Supplies → Ruin Station · Carbon 25–175<br>Megumi Refueling → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R090 | Rod's Fuel 'N Supplies → Ruin Station · Potassium 25–175<br>Dudley & Daughters → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R092 | Megumi Refueling → Ruin Station · Carbon 16–116<br>Patch City → Ruin Station · Carbon 16–116<br>Endgame → Ruin Station · Carbon 16–116 | Ruin Station 252 | 4,753 | 0 |
| R093 | Orbituary → Ruin Station · Potassium 25–175<br>Nyx Gateway → Ruin Station · Potassium 25–175 | — | 22,801 | 0 |
| R094 | Megumi Refueling → Ruin Station · Carbon 25–175<br>Nyx Gateway → Ruin Station · Carbon 25–175 | Ruin Station 241 | 110 | 0 |
| R095 | Ruin Station → Patch City · Waste 16–116<br>Ruin Station → Endgame · Waste 16–116<br>Ruin Station → Gaslight · Waste 16–116 | — | 1,030,301 | 0 |
| R096 | Ruin Station → Rat's Nest · Waste 25–175<br>Ruin Station → Megumi Refueling · Waste 25–175 | — | 22,801 | 0 |
| R097 | Checkmate → Ruin Station · Potassium 16–116<br>Orbituary → Ruin Station · Potassium 16–116<br>Dudley & Daughters → Ruin Station · Potassium 16–116 | Ruin Station 248 | 5,151 | 0 |
| R098 | Stanton Gateway → Ruin Station · Carbon 16–116<br>Patch City → Ruin Station · Carbon 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Carbon 16–116 | — | 1,030,301 | 0 |
| R099 | Rod's Fuel 'N Supplies → Ruin Station · Carbon 25–175<br>Patch City → Ruin Station · Carbon 25–175 | Ruin Station 81 | 32 | 0 |
| R100 | Ruin Station → Patch City · Waste 153<br>Ruin Station → Stanton Gateway · Waste 25–175 | — | 151 | 0 |
| R102 | Orbituary → Ruin Station · Potassium 16–116<br>Patch City → Ruin Station · Potassium 16–116<br>Checkmate → Ruin Station · Potassium 16–116 | Ruin Station 122 | 2,850 | 0 |
| R103 | Rod's Fuel 'N Supplies → Ruin Station · Potassium 25–175<br>Patch City → Ruin Station · Potassium 25–175 | Ruin Station 195 | 146 | 0 |
| R104 | Checkmate → Ruin Station · Carbon 16–116<br>Patch City → Ruin Station · Carbon 16–116<br>Endgame → Ruin Station · Carbon 16–116 | Ruin Station 106 | 1,770 | 0 |
| R105 | Endgame → Ruin Station · Carbon 25–175<br>Stanton Gateway → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R106 | Checkmate → Ruin Station · Potassium 16–116<br>Endgame → Ruin Station · Potassium 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Potassium 16–116 | — | 1,030,301 | 0 |
| R107 | Endgame → Ruin Station · Carbon 16–116<br>Checkmate → Ruin Station · Carbon 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Carbon 16–116 | Ruin Station 241 | 5,802 | 0 |
| R108 | Endgame → Ruin Station · Carbon 16–116<br>Stanton Gateway → Ruin Station · Carbon 16–116<br>Nyx Gateway → Ruin Station · Carbon 16–116 | Ruin Station 176 | 7,167 | 0 |
| R109 | Nyx Gateway → Ruin Station · Carbon 16–116<br>Rat's Nest → Ruin Station · Carbon 16–116<br>Stanton Gateway → Ruin Station · Carbon 16–116 | Ruin Station 199 | 7,650 | 0 |
| R110 | Ruin Station → Megumi Refueling · Waste 152<br>Ruin Station → Rat's Nest · Waste 25–175 | — | 151 | 0 |
| R111 | Stanton Gateway → Ruin Station · Carbon 25–175<br>Endgame → Ruin Station · Carbon 25–175 | Ruin Station 264 | 87 | 0 |
| R112 | Endgame → Ruin Station · Potassium 16–116<br>Rat's Nest → Ruin Station · Potassium 16–116<br>Patch City → Ruin Station · Potassium 16–116 | Ruin Station 230 | 6,627 | 0 |
| R113 | Checkmate → Ruin Station · Potassium 25–175<br>Dudley & Daughters → Ruin Station · Potassium 25–175 | Ruin Station 109 | 60 | 0 |
| R114 | Dudley & Daughters → Ruin Station · Potassium 16–116<br>Megumi Refueling → Ruin Station · Potassium 16–116<br>Stanton Gateway → Ruin Station · Potassium 16–116 | Ruin Station 198 | 7,651 | 0 |
| R115 | Stanton Gateway → Ruin Station · Carbon 25–175<br>Patch City → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R116 | Ruin Station → Stanton Gateway · Waste 25<br>Ruin Station → Megumi Refueling · Waste 16–116<br>Ruin Station → Starlight Service Station · Waste 96 | — | 101 | 0 |
| R117 | Starlight Service Station → Ruin Station · Carbon 16–116<br>Rod's Fuel 'N Supplies → Ruin Station · Carbon 16–116<br>Patch City → Ruin Station · Carbon 16–116 | Ruin Station 180 | 7,327 | 0 |
| R118 | Ruin Station → Megumi Refueling · Waste 71<br>Ruin Station → Rat's Nest · Waste 20<br>Ruin Station → Dudley & Daughters · Waste 16–116 | — | 101 | 0 |
| R119 | Checkmate → Ruin Station · Potassium 16–116<br>Dudley & Daughters → Ruin Station · Potassium 16–116<br>Patch City → Ruin Station · Potassium 16–116 | Ruin Station 84 | 703 | 0 |
| R120 | Stanton Gateway → Ruin Station · Carbon 25–175<br>Dudley & Daughters → Ruin Station · Carbon 25–175 | — | 22,801 | 0 |
| R121 | Gaslight → Ruin Station · Carbon 16–116<br>Stanton Gateway → Ruin Station · Carbon 16–116<br>Starlight Service Station → Ruin Station · Carbon 16–116 | — | 1,030,301 | 0 |
| R122 | Orbituary → Ruin Station · Potassium 16–116<br>Gaslight → Ruin Station · Potassium 16–116<br>Starlight Service Station → Ruin Station · Potassium 16–116 | — | 1,030,301 | 0 |
| R123 | Ruin Station → Checkmate · Waste 16–116<br>Ruin Station → Starlight Service Station · Waste 16–116<br>Ruin Station → Orbituary · Waste 16–116 | — | 1,030,301 | 0 |
| R124 | Gaslight → Ruin Station · Carbon 25–175<br>Starlight Service Station → Ruin Station · Carbon 25–175 | Ruin Station 183 | 134 | 0 |
| R125 | Gaslight → Ruin Station · Potassium 25–175<br>Dudley & Daughters → Ruin Station · Potassium 25–175 | Ruin Station 202 | 149 | 0 |
| R129 | Gaslight → Ruin Station · Potassium 400–600 | — | 201 | 0 |
| R130 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |
| R131 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |
| R133 | Gaslight → Ruin Station · Potassium 400–600 | — | 201 | 0 |
| R134 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |
| R135 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |
| R137 | Gaslight → Ruin Station · Potassium 400–600 | — | 201 | 0 |
| R138 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |
| R139 | Gaslight → Ruin Station · Carbon 400–600 | — | 201 | 0 |

재현하려면 같은 빌드의 저장 로그로 생성한 로컬 evidence.json과 저장소의 accepted-client-rules.json을 사용한다.

```text
node scripts/audit-live-scu-splits.mjs <evidence.json> docs/live-freight-13220821/accepted-client-rules.json <output.md>
```
