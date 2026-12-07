const terms:Record<string,string>={'항성계 · 더블클릭':'System · Double-click','항성':'Star','행성':'Planet','위성':'Moon','정거장':'Station','시설':'Facility','착륙 도시':'City','지상 거점':'Outpost','관심 지점':'Point of interest','소행성 기지':'Asteroid base','소행성':'Asteroid','항법 지점':'Nav point','점프 포인트':'Jump point'};
export function chartTerm(value:string,english:boolean){return english?(terms[value]??value):value;}
