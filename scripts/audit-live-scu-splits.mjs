// Compare a frozen, anonymised receipt projection with the same build's order ranges.
import fs from 'node:fs';
import {withDeliveryTotal} from '../integration/inbox-core.mjs';

const [reportFile, rulesFile, outputFile] = process.argv.slice(2);
if (!outputFile) throw Error('Usage: node scripts/audit-live-scu-splits.mjs evidence.json accepted-client-rules.json output.md');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const audit = read(reportFile), rules = read(rulesFile);
if (String(audit.scope.build) !== String(rules.build)) throw Error('Game builds differ');
const definitions = new Map(rules.definitions.map(rule => [rule.definition, rule]));
const canonical = name => name.toLowerCase().replace(/^resourcetype\./, '').replace(/[^a-z0-9]/g, '');

// Count labelled integer order allocations. The previous row of counts covers
// all earlier orders. A sliding sum includes each possible value exactly once.
function allocations(ranges, total) {
  if (total == null) return ranges.reduce((count, [low, high]) => count * BigInt(high-low+1), 1n);
  let ways = Array(total+1).fill(0n);
  ways[0] = 1n;
  for (const [low, high] of ranges) {
    const next = Array(total+1).fill(0n);
    let window = 0n;
    for(let sum=low; sum<=total; sum++) {
      window += ways[sum-low];
      if(sum>high) window -= ways[sum-high-1];
      next[sum] = window;
    }
    ways = next;
  }
  return ways[total];
}

const partial = audit.receipts.filter(r => r.lastActive.status==='planned' && r.lastActive.rows.some(o => o.values[3]==null));
const counts = {unobserved:0, aggregate:0, someRows:0, recoveredRows:0, recoveredCards:0};
const table = [];
for (const {sample,definition,lastActive} of partial) {
  const orders = definitions.get(definition)?.orders;
  if (orders?.length!==lastActive.rows.length || !/^R\d+$/.test(sample)) throw Error('Unmatched order set in '+sample);
  const rows = lastActive.rows.map(({values:[from,to,item,quantity]}, i) => {
    const order = orders[i], [min,max] = order.quantity;
    if (!from || !to || canonical(order.cargo)!==canonical(item) || !Number.isSafeInteger(min) ||
        !Number.isSafeInteger(max) || min<1 || max<min || max>10000 ||
        (quantity!=null && (!Number.isSafeInteger(quantity) || quantity<min || quantity>max))) throw Error('Unmatched order in '+sample);
    return {pickupId:from, dropoffId:to, commodity:item, scu:quantity, _quantityBounds:{unit:'SCU',min,max}};
  });
  const totals = new Map(lastActive.reserved);
  if (totals.size!==lastActive.reserved.length || [...totals.keys()].some(site=>!rows.some(row=>row.dropoffId===site))) throw Error('Unmatched total in '+sample);
  let possibilities = 1n, draft = {cargo:rows};
  for (const [site, members] of Map.groupBy(rows, row=>row.dropoffId)) {
    const ranges = members.map(row => row.scu==null ? [row._quantityBounds.min,row._quantityBounds.max] : [row.scu,row.scu]);
    const total = totals.get(site);
    possibilities *= allocations(ranges,total);
    if (total!=null) draft=withDeliveryTotal(draft,site,total);
  }
  if (!possibilities) throw Error('Inconsistent evidence in '+sample);
  const newRows = draft.cargo.filter((row,i)=>rows[i].scu==null && row.scu!=null).length;
  counts.recoveredRows += newRows;
  if (draft.cargo.every(row=>row.scu!=null)) counts.recoveredCards++;
  if (totals.size) counts.aggregate++;
  else if (rows.some(row=>row.scu!=null)) counts.someRows++;
  else counts.unobserved++;
  const labelled = rows.map(row => {
    const {min,max} = row._quantityBounds;
    return row.pickupId+' → '+row.dropoffId+' · '+row.commodity+' '+(row.scu==null?min+'–'+max:row.scu);
  }).join('<br>');
  const observed = [...totals].map(([site,n])=>site+' '+n).join(', ') || '—';
  table.push('| '+[sample,labelled,observed,possibilities.toLocaleString('en-US'),newRows].join(' | ')+' |');
}

const lines = [
  '# 경로가 확인된 수락 건의 거점별 SCU', '',
  'LIVE CL '+rules.build+'의 수락 '+audit.receipts.length+'건 중 경로가 계산되고 일부 주문 수량이 비었던 '+partial.length+'건을 대조했다. 표에는 원본 계정·세션·수락 인스턴스 ID 대신 재생 결과의 일련번호를 썼다.', '',
  '| 수량 근거 | 계약 수 | 추가로 필요한 관측 |',
  '| --- | ---: | --- |',
  '| 어느 거점에도 SCU 목표가 없음 | '+counts.unobserved+' | 거점·품목별 목표 수량 |',
  '| 배송지의 합계만 있음 | '+counts.aggregate+' | 각 수거지의 몫. 합계가 있으면 마지막 한 곳은 나머지로 결정된다. |',
  '| 일부 배송지의 목표만 있음 | '+counts.someRows+' | 수량이 비어 있는 배송지의 목표 또는 계약 전체 합계와 남은 한 곳 |', '',
  '원래 비어 있던 주문에서 합계와 수량 범위만으로 추가 확정한 수량은 '+counts.recoveredRows+'개이며, 모든 주문이 새로 채워진 계약은 '+counts.recoveredCards+'건이다.', '',
  '각 행은 마지막 활동 시점의 웹 카드와 같은 순서로 출발지, 배송지, 품목, SCU를 표시한다. 단일 숫자는 해당 주문의 확인된 수량이고 범위는 게임 정의의 주문별 정수 구간이다. 가능한 배분 수는 확인된 주문과 배송 합계를 고정한 뒤 이 구간에서 계산했다. 이는 보존된 조건으로 구별할 수 없는 경우의 수이며 서버의 난수 분포는 이 계산의 입력에 없다.', '',
  '| 수락 건 | 주문별 근거 (SCU) | 확인된 공동 배송 합계 (SCU) | 가능한 배분 수 | 추가 확정 주문 |',
  '| --- | --- | --- | ---: | ---: |',
  ...table, '',
  '재현하려면 같은 빌드의 저장 로그로 생성한 로컬 evidence.json과 저장소의 accepted-client-rules.json을 사용한다.', '',
  '```text',
  'node scripts/audit-live-scu-splits.mjs <evidence.json> docs/live-freight-13220821/accepted-client-rules.json <output.md>',
  '```', '',
];
fs.writeFileSync(outputFile,lines.join('\n'));
console.log({receipts:partial.length,...counts});
