import type {Locale} from './navigation';
import {placeName,hasPlace,navigablePlace,shipmentScu,shipmentUnit} from './mission-trial';
import type {Job,Shipment} from './mission-trial';
import {PortSearch} from './PortSearch';

export type BoxCounts=NonNullable<Shipment['boxes']>;
export function BoxInputs({boxes=[],onChange}:{boxes?:BoxCounts;onChange:(boxes:BoxCounts)=>void}){
  return <>{[1,2,4,8,16,24,32].map(size=><label key={size}>{size} SCU<input type="number" min="0" max="10000"
    value={boxes.find(b=>b.size===size)?.count||''} onChange={e=>{
      const count=Number(e.target.value);
      const next=boxes.filter(b=>b.size!==size);
      if(Number.isSafeInteger(count)&&count>0)next.push({size,count});
      onChange(next);
    }}/></label>)}</>;
}

const boxTotal=(row:Shipment)=>(row.boxes||[]).reduce((sum,b)=>sum+b.size*b.count,0);
export function invalidCargo(form:Job, n:0|1, quantityOptional:(row:Shipment)=>boolean){
  return !form.shipments.length || Object.entries(form.reservations||{}).some(([place,total])=>{
    const rows=form.shipments.filter(row=>row.to===place);
    const known=rows.reduce((sum,row)=>sum+row.scu,0),unknown=rows.filter(row=>!row.scu).length;
    return !rows.length || !Number.isSafeInteger(total) || total<1 || (unknown?total<known+unknown:total!==known);
  }) || form.shipments.some(row=>!hasPlace(row.from) || !hasPlace(row.to) || row.from===row.to || !row.cargo[n].trim() || !Number.isSafeInteger(row.scu) || row.scu<0 || (shipmentScu(row)<1 && !row.parcelContents && !quantityOptional(row)) || !!row.boxes?.length && boxTotal(row)!==row.scu);
}

export function DeliveryTotalFields({form,setForm,locale}:Pick<Props,'form'|'setForm'|'locale'>){
  const en=locale==='en';
  const destinations=[...new Set(form.shipments.map(row=>row.to).filter(Boolean))].filter(place=>Object.hasOwn(form.reservations||{},place)||form.shipments.filter(row=>row.to===place).length>1);
  return <>{destinations.map(place=><label key={place}>{placeName(place,en?1:0)} · {en?'Delivery total':'배송 총량'} {shipmentUnit(form.shipments.filter(row=>row.to===place),en)}
    <input type="number" min="1" step="1" value={form.reservations?.[place]??''} onChange={event=>{
      const totals={...form.reservations};if(event.target.value)totals[place]=Number(event.target.value);else delete totals[place];
      setForm({...form,reservations:totals});
    }}/>
    <small>{en?'Pickup shares remain unknown. This total is reserved once.':'픽업별 수량은 미확인으로 두고, 이 총량을 한 번만 예약합니다.'}</small>
  </label>)}</>;
}

// Keep the original missing fields visible while the pilot fills them in.
export function ReceiptGaps({form,source,setForm,locale}:{form:Job;source:Job;setForm:(j:Job)=>void;locale:Locale}){
  const en=locale==='en',n=en?1:0;
  return <>{form.shipments.map((row,i)=>{
    const prior=source.shipments.find(s=>s.id===row.id);
    const goods=!prior?.cargo[n]?.trim(),from=!navigablePlace(prior?.from||''),to=!navigablePlace(prior?.to||'');
    const quantity=(!prior||!shipmentScu(prior))&&!source.reservations?.[prior?.to||''];
    if(!goods&&!from&&!to&&!quantity)return null;
    const update=(patch:Partial<Shipment>)=>setForm({...form,shipments:form.shipments.map(s=>s.id===row.id?{...s,...patch}:s)});
    const chooseStop=(side:'from'|'to',label:string)=>{
      const choices=[...new Set(source.shipments.map(s=>s[side]).filter(id=>navigablePlace(id)&&id!==row[side==='from'?'to':'from']))];
      const observed=(side==='from'?prior?.pickupFacility:prior?.deliveryFacility)?.[n];
      return <div>{observed&&<small>{en?'Game log':'게임 로그'} · {observed}</small>}<PortSearch locale={locale} label={label} value={row[side]} onSelect={id=>update({[side]:id,[side==='from'?'pickupFacility':'deliveryFacility']:undefined})}/>
        {choices.map(id=><button type="button" key={id} aria-pressed={row[side]===id} onClick={()=>update({[side]:id,[side==='from'?'pickupFacility':'deliveryFacility']:undefined})}>{placeName(id,n)}</button>)}</div>;
    };
    return <fieldset key={row.id}><legend>{i+1}. {prior?.cargo[n]||(en?'Cargo':'화물')} {prior&&shipmentScu(prior)?`· ${shipmentScu(prior)} ${shipmentUnit([prior],en,shipmentScu(prior))}`:''}</legend>
      <small>{placeName(row.from,n)} → {placeName(row.to,n)}</small>
      {from&&chooseStop('from',en?'Pickup':'픽업지')}
      {to&&chooseStop('to',en?'Delivery':'배송지')}
      {goods&&<label>{en?'Cargo':'화물 종류'}<input maxLength={70} value={row.cargo[n]} onChange={e=>update({cargo:[e.target.value,e.target.value]})}/></label>}
      {quantity&&<label>{(en?'Quantity':'수량')+' ('+shipmentUnit([row],en)+')'}<input type="number" min="1" max="10000" value={row.scu||''} onChange={e=>update({scu:Number(e.target.value)})}/></label>}
    </fieldset>;
  })}</>;
}

type Props={form:Job;locale:Locale;setForm:(job:Job)=>void;quantityOptional:(row:Shipment)=>boolean;cargoOnly?:boolean;autoFocus?:boolean};
export function ContractFields({form,locale,setForm,quantityOptional,cargoOnly=false,autoFocus=true}:Props){
  const n=locale==='ko'?0:1;
  const t=(ko:string,en:string)=>locale==='en'?en:ko;
  const where=(place:string)=>placeName(place,n);
  const updateRow=(id:string,patch:Partial<Shipment>)=>setForm({...form,shipments:form.shipments.map(row=>row.id===id?{...row,...patch}:row)});
  return <>
        <label>{t('계약명','Contract name')}<input readOnly={cargoOnly} autoFocus={autoFocus&&!cargoOnly} maxLength={70} value={form.title[n]} onChange={e=>setForm({...form,title:[e.target.value,e.target.value]})}/></label>
        <label>{t('보상','Reward')} · aUEC<input readOnly={cargoOnly} min="0" max="999999999" type="number" placeholder={t('미확인','Unknown')} value={form.rewardUnknown?'':form.pay} onChange={e=>setForm({...form,pay:Number(e.target.value),rewardUnknown:e.target.value===''})}/></label>
        {form.shipments.map((row,i)=><fieldset key={row.id}><legend>{t('운송 항목','Shipment')} {i+1}</legend>
          <label>{t('화물명','Cargo')}<input readOnly={cargoOnly} required maxLength={70} value={row.cargo[n]} onChange={e=>updateRow(row.id,{cargo:[e.target.value,e.target.value]})}/></label>
          {row.parcelContents?<p>{t('지급 시 소포 내용물','Parcel contents at issue')} · {shipmentScu(row)} SCU</p>:<label>{shipmentUnit([row],!!n)}<input placeholder={t('미확인','Unknown')} required={!quantityOptional(row)} min="1" max="10000" type="number" value={row.scu||''} onChange={e=>updateRow(row.id,{scu:Number(e.target.value)})}/></label>}
          {cargoOnly?<p className="shipment-ports">{where(row.from)} → {where(row.to)}</p>:<>
          <PortSearch locale={locale} label={t('픽업','Pickup')} value={row.from} onSelect={id=>updateRow(row.id,{from:id})}/>
          <PortSearch locale={locale} label={t('배송','Delivery')} value={row.to} onSelect={id=>updateRow(row.id,{to:id})}/></>}
          {!row.parcelContents&&<details><summary>{t('상자 규격 · 개수','Container sizes and counts')}</summary>
            <BoxInputs boxes={row.boxes} onChange={boxes=>updateRow(row.id,{boxes})}/></details>}
          {!!row.boxes?.length && boxTotal(row)!==row.scu &&
            <span role="status">{t('상자 합계와 화물 수량을 맞춰 주세요.','Box total must match cargo quantity.')} ({boxTotal(row)} / {row.scu} SCU)</span>}
          {row.from===row.to&&<span>{t('픽업지와 다른 배송지를 선택하세요.','Choose a different delivery port.')}</span>}
          {!cargoOnly&&form.shipments.length>1&&<button type="button" onClick={()=>setForm({...form,shipments:form.shipments.filter(s=>s.id!==row.id)})}>{t('항목 빼기','Remove shipment')}</button>}
        </fieldset>)}
  </>;
}
