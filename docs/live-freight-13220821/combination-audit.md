# 수락 계약의 운송 조합 재현

빌드 13220821의 수락 표본 37종을 대상으로 같은 품목을 같은 수거지에서 같은 배송지로 보내는 SCU를 합쳤다. 주문 슬롯 순서나 계약 정의가 달라도 작업이 같으면 한 번만 센다. 후보가 두 곳 남은 수락 기록은 두 곳을 모두 허용한다. 각 주문의 정수 SCU 범위를 독립적으로 조합했다. 개별 조합의 서버 제시 여부와 발생 확률은 관측되지 않았다.

| 설치 자료에 적용한 조건 | 서로 다른 운송 조합 | 수락 139건 중 기록된 조건 전부와 양립 | 모든 작업과 수량이 확정된 24건 중 일치 |
| --- | ---: | ---: | ---: |
| 확인된 40개 지도 거점, 직접 태그 | 687,211,540 | 138 | 23 |
| 같은 40개 지도 거점, 상위 태그 포함 | 687,211,617 | 139 | 24 |

처음 수락 135건에서는 상위 태그를 적용한 135건이 양립했고 그중 23건은 전체 물량까지 일치했다. 이후 수락한 네 건 모두 앞서 확인한 37종에 속하며 한 건에서 모든 물량이 확인됐다. 같은 생성 규칙과 거점 인덱스를 사용하므로 두 시점의 이론 조합 수는 같다.

차이는 오리슨에서 유기물 64 SCU씩을 스타라이트와 패치 시티에 배달하는 실측 한 건이다. 두 정거장의 하위 태그에서 상위 휴게 정거장 태그까지 적용하면 실제 조합이 들어온다. 지도에 배치된 40개 거점을 대상으로 계산했고, 다른 거점까지 포함한 서버 전체 조합 수는 확인되지 않았다.

부분 기록도 장소·품목·SCU를 함께 검사했다. 수거·배송 슬롯에 대응되는 미션 마커와 DataBank 마커, 배송지별 총량, 창고·호스트와 거점 배제 규칙에서 복원한 게이트웨이를 적용했다. 숫자가 없는 수량은 허용 구간에서 움직일 수 있다. 적어도 한 가지 조합이 남으면 양립으로 집계한다.

[정의별 계산표](accepted-client-combinations.tsv)의 `location_assignments`는 이름 있는 주문 슬롯에 위치 **레코드**를 배정한 수다. `world_index_distinct_workloads_with_ancestor_tags`는 실제 지도 배치와 대조한 거점만 쓴 뒤 중복 운송 작업을 합친 수다. [상세 규칙과 검산 결과](accepted-client-rules.json)에 두 태그 해석과 교차 정의 중복 제거 결과가 담겨 있다. [게시판 후보 839종에 대한 계산표](board-client-combinations.tsv)에서 빈칸은 수량·거리 제약 등으로 계산을 끝내지 못한 항목이다. 직접 태그 계산으로 후보 레코드가 0개인 행도 있다.

## 개발 환경에서 다시 계산하기

저장소 루트에서 Node 26.13과 StarBreaker CLI 0.3.2를 사용했다. 아래 `$private`는 플레이어 원본과 분리된 분석 출력 폴더, `$public`은 집계 결과를 쓸 폴더다. 경로가 다른 경우 처음 세 줄을 설치 위치에 맞춘다.

```powershell
$sbc = 'C:\tools\starbreaker.exe'
$live = 'C:\Program Files\Roberts Space Industries\StarCitizen\LIVE'
$private = Join-Path $env:TEMP 'stam-combination-study'
$public = Join-Path $private 'tables'
$records = Join-Path $private 'records'
$locations = Join-Path $private 'locations'
$evidence = Join-Path $private 'evidence.json'
node scripts/audit-live-freight.mjs $sbc $live $private --save-combination-records $records
& $sbc dcb extract --p4k (Join-Path $live 'Data.p4k') --filter 'libs/foundry/records/missiondata/pu_locations/**' --format json --output $locations
node scripts/audit-live-availability.mjs $evidence $live $public
node scripts/audit-live-combinations.mjs $evidence $records $locations $public docs/live-freight-13220821/pyro-placements.tsv docs/live-freight-13220821/placed-mission-locations.tsv
node --test tests/live-combinations.test.mjs
```

같은 빌드의 개인 저장 로그가 달라지면 수락 표본에 해당하는 정의와 검증 횟수도 달라진다. 공개한 두 배치 표에는 게임 빌드·거점 템플릿·지도 ID가 있어 다른 빌드와 혼용하면 분석기가 중단된다.
