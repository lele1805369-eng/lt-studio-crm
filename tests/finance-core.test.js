// בדיקות ללוגיקת מודול הכנסות והוצאות (מחזורים, תשלומים חוזרים, יתרות, התראות). הרצה: node tests/finance-core.test.js
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync(process.argv[2]||require('path').join(__dirname,'..','index.html'),'utf8');
const m=html.match(/<script id="fin-core">([\s\S]*?)<\/script>/);eval(m[1]);
const F=globalThis.LTFin;let n=0;const t=(name,fn)=>{fn();n++;console.log('✓',name)};
const NOW='2026-01-01T00:00:00Z';
t('cycle boundaries 9→10',()=>{
 assert.equal(F.cycleKey('2026-02-09'),'2026-01');assert.equal(F.cycleKey('2026-02-10'),'2026-02');
 assert.equal(F.cycleKey('2026-01-05'),'2025-12');assert.deepEqual(F.cycleRange('2025-12'),{key:'2025-12',start:'2025-12-10',end:'2026-01-09'});
 assert.equal(F.shiftCycle('2026-12',1),'2027-01');assert.equal(F.shiftCycle('2026-01',-1),'2025-12');
 assert.equal(F.fmtRange('2026-01'),'10.01.2026');assert.equal(F.fmtNext('2026-12'),'10.01.2027');});
t('Jerusalem timezone date',()=>{
 assert.equal(F.todayIL(new Date('2026-02-09T21:30:00Z')),'2026-02-09'); // 23:30 IL (winter UTC+2)
 assert.equal(F.todayIL(new Date('2026-02-09T22:30:00Z')),'2026-02-10'); // 00:30 IL -> new cycle
 assert.equal(F.cycleKey(F.todayIL(new Date('2026-02-09T22:30:00Z'))),'2026-02');
 assert.equal(F.todayIL(new Date('2026-07-09T21:30:00Z')),'2026-07-10');}); // summer UTC+3
t('money in agorot',()=>{assert.equal(F.toAg('1,234.56'),123456);assert.equal(F.toAg(0.1)+F.toAg(0.2),30);assert.equal(F.money(123456),'₪1,234.56');assert.equal(F.money(300000),'₪3,000');});
t('occurrences monthly / clamp / weekly / yearly / end',()=>{
 assert.deepEqual(F.occurrences({freq:'m',day:31,start:'2026-01-01'},'2026-01-01','2026-04-30'),['2026-01-31','2026-02-28','2026-03-31','2026-04-30']);
 assert.deepEqual(F.occurrences({freq:'w',start:'2026-01-01'},'2026-01-10','2026-01-31'),['2026-01-15','2026-01-22','2026-01-29']);
 assert.deepEqual(F.occurrences({freq:'y',start:'2024-02-29'},'2025-01-01','2028-12-31'),['2025-02-28','2026-02-28','2027-02-28','2028-02-29']);
 assert.deepEqual(F.occurrences({freq:'m',day:10,start:'2026-01-01',end:'2026-03-01'},'2026-01-01','2026-12-31'),['2026-01-10','2026-02-10']);});
const rec=(o)=>Object.assign({id:'r1',kind:'inc',area:'social',name:'לקוחה א',amount:300000,freq:'m',day:10,start:'2026-01-10',active:true,genFrom:'2026-01-10'},o);
t('recurring: one per cycle, no duplicates, idempotent',()=>{
 let d=F.normalize({rec:[rec()]});
 d=F.sync(d,'2026-01-15',NOW);assert.equal(d.tx.length,1);assert.equal(d.tx[0].due,'2026-01-10');
 const same=F.sync(d,'2026-01-20',NOW);assert.strictEqual(same,d); // no change -> same object
 d=F.sync(d,'2026-02-09',NOW);assert.equal(d.tx.length,1);
 d=F.sync(d,'2026-02-10',NOW);assert.equal(d.tx.length,2);assert.equal(d.tx[1].due,'2026-02-10');
 d=F.sync(F.sync(d,'2026-02-11',NOW),'2026-02-11',NOW);assert.equal(d.tx.length,2);
 // simulated double generation attempt with reset genUntil -> recKey guard
 const d2=Object.assign({},d,{rec:d.rec.map(r=>Object.assign({},r,{genUntil:null}))});assert.equal(F.sync(d2,'2026-02-11',NOW).tx.length,2);
 // deleted occurrence is not regenerated
 const d3=Object.assign({},d,{tx:d.tx.slice(0,1)});assert.equal(F.sync(d3,'2026-02-20',NOW).tx.length,1);});
t('recurring: skipped months -> catches up each cycle, separate records',()=>{
 let d=F.sync(F.normalize({rec:[rec()]}),'2026-01-15',NOW);d=F.sync(d,'2026-04-12',NOW);
 assert.deepEqual(d.tx.map(x=>x.due),['2026-01-10','2026-02-10','2026-03-10','2026-04-10']);
 assert.equal(new Set(d.tx.map(x=>x.id)).size,4);});
t('recurring: amount change affects future only',()=>{
 let d=F.sync(F.normalize({rec:[rec()]}),'2026-01-15',NOW);
 d.tx[0].payments=[{id:'p',date:'2026-01-10',amount:300000}];
 d=F.updateRec(d,Object.assign({},d.rec[0],{amount:350000}),'2026-01-20',true,NOW);
 assert.equal(d.tx[0].amount,300000);assert.equal(d.rec[0].hist.length,1);
 d=F.sync(d,'2026-02-10',NOW);assert.equal(d.tx[1].amount,350000);
 // open future occurrence updated only when applyOpen
 let e=F.sync(F.normalize({rec:[rec({day:25})]}),'2026-01-15',NOW);assert.equal(e.tx[0].due,'2026-01-25');
 assert.equal(F.updateRec(e,Object.assign({},e.rec[0],{amount:1}),'2026-01-15',false,NOW).tx[0].amount,300000);
 assert.equal(F.updateRec(e,Object.assign({},e.rec[0],{amount:1}),'2026-01-15',true,NOW).tx[0].amount,1);});
t('recurring: pause skips paused period; end date stops',()=>{
 let d=F.sync(F.normalize({rec:[rec()]}),'2026-01-15',NOW);
 d=F.updateRec(d,Object.assign({},d.rec[0],{active:false}),'2026-01-20',false,NOW);
 d=F.sync(d,'2026-03-15',NOW);assert.equal(d.tx.length,1);
 d=F.updateRec(d,Object.assign({},d.rec[0],{active:true}),'2026-03-15',false,NOW);
 d=F.sync(d,'2026-03-15',NOW);assert.equal(d.tx.length,1); // 10.03 already passed before resume
 d=F.sync(d,'2026-04-10',NOW);assert.equal(d.tx.length,2);
 d=F.updateRec(d,Object.assign({},d.rec[0],{end:'2026-04-30'}),'2026-04-11',false,NOW);
 d=F.sync(d,'2026-06-10',NOW);assert.equal(d.tx.length,2);});
t('statuses: expected/partial/paid/late/cancelled',()=>{
 const x={amount:1000,due:'2026-01-20',payments:[]};
 assert.equal(F.statusOf(x,'2026-01-15'),'expected');
 assert.equal(F.statusOf(Object.assign({},x,{payments:[{date:'2026-01-15',amount:400}]}),'2026-01-15'),'partial');
 assert.equal(F.statusOf(Object.assign({},x,{payments:[{date:'2026-01-15',amount:400}]}),'2026-01-21'),'late');
 assert.equal(F.statusOf(Object.assign({},x,{payments:[{date:'2026-01-15',amount:1000}]}),'2026-01-25'),'paid');
 assert.equal(F.statusOf(Object.assign({},x,{cancelled:true}),'2026-01-25'),'cancelled');
 assert.equal(F.statusOf({amount:0,due:'2026-01-20',payments:[]},'2026-01-15'),'expected');
 assert.equal(F.remainingOf(Object.assign({},x,{payments:[{date:'2026-01-15',amount:400}]})),600);});
const tx=(o)=>Object.assign({id:F.uid('t'),kind:'inc',area:'social',name:'x',amount:0,due:'2026-01-15',payments:[],cancelled:false},o);
t('balances: projected vs actual, partial, carry-over counted once',()=>{
 const d=F.normalize({open:{'2026-01':1000000},tx:[
  tx({id:'a',amount:300000,due:'2026-01-10',payments:[{id:'p1',date:'2026-01-10',amount:300000}]}), // received
  tx({id:'b',amount:200000,due:'2026-01-20',payments:[{id:'p2',date:'2026-01-18',amount:50000}]}),  // partial
  tx({id:'c',area:'music',amount:150000,due:'2026-02-05'}),                                          // pending
  tx({id:'e',kind:'exp',area:'biz',amount:40000,due:'2026-01-12',payments:[{id:'p3',date:'2026-01-12',amount:40000}]}),
  tx({id:'f',kind:'exp',area:'personal',amount:100000,due:'2026-02-01'}),
  tx({id:'z',amount:999,due:'2026-01-25',cancelled:true})]});
 let s=F.summarize(d,'2026-01','2026-01-25');
 assert.equal(s.inc.all.total,650000);assert.equal(s.inc.all.received,350000);assert.equal(s.inc.all.late,150000);assert.equal(s.inc.all.pending,150000);
 assert.equal(s.inc.social.total,500000);assert.equal(s.inc.music.total,150000);
 assert.equal(s.exp.all.total,140000);assert.equal(s.exp.all.received,40000);assert.equal(s.exp.biz.total,40000);assert.equal(s.exp.personal.total,100000);
 assert.equal(s.actual,1000000+350000-40000);
 assert.equal(s.projected,1000000+650000-140000); // = opening + all expected income - all expected expenses
 // next cycle: b is carried (150000 open), opening auto = previous actual; c/f still open (late)
 s=F.summarize(d,'2026-02','2026-02-12');
 assert.equal(s.opening,1310000);assert.equal(s.openingManual,false);
 assert.equal(s.carry.inc.count,2);assert.equal(s.carry.inc.amount,300000);assert.equal(s.inc.all.total,0);
 // late payment for b arrives in Feb: counted in Feb cash once, January history unchanged
 d.tx[1].payments.push({id:'p4',date:'2026-02-12',amount:150000});
 const jan=F.summarize(d,'2026-01','2026-02-12');assert.equal(jan.inc.all.received,350000);assert.equal(jan.actual,1310000);
 s=F.summarize(d,'2026-02','2026-02-12');assert.equal(s.cashIn,150000);assert.equal(s.carry.inc.amount,150000);
 assert.equal(s.projected,1310000+150000+150000-100000);
 assert.equal(F.cycles(d,'2026-02-12').join(),'2026-02,2026-01');});
t('alerts: upcoming / due / late / received / cycle / carry, read state',()=>{
 const d=F.normalize({settings:{lead:3},read:{'late:l':true},tx:[
  tx({id:'u',amount:100,due:'2026-02-13'}),tx({id:'n',amount:100,due:'2026-02-11'}),tx({id:'l',amount:100,due:'2026-02-01'}),
  tx({id:'far',amount:100,due:'2026-02-20'}),tx({id:'r',amount:100,due:'2026-02-10',payments:[{id:'pp',date:'2026-02-10',amount:100}]}),
  tx({id:'g',kind:'exp',area:'biz',recId:'x',amount:100,due:'2026-02-15',createdAt:'2026-02-10T05:00:00Z'})]});
 const a=F.alerts(d,'2026-02-11');const ids=a.map(x=>x.id);
 ['up:u','due:n','late:l','rcv:pp','gen:g','cyc:2026-02','sum:2026-01','carry:2026-02'].forEach(i=>assert(ids.includes(i),i));
 assert(!ids.includes('up:far'));assert.equal(a.find(x=>x.id==='late:l').read,true);assert.equal(a[a.length-1].id,'late:l');});
t('income outlook: owed now vs each upcoming 10th, no double counting',()=>{
 const d=F.sync(F.normalize({rec:[rec({id:'R',amount:300000,day:10,start:'2026-12-10',genFrom:'2026-12-10'})],tx:[
  tx({id:'late1',amount:100000,due:'2026-12-01'}),tx({id:'part',amount:200000,due:'2026-12-05',payments:[{id:'q',date:'2026-12-05',amount:50000}]}),
  tx({id:'mid',amount:70000,due:'2026-12-20'}),tx({id:'jan25',amount:40000,due:'2027-01-25'}),tx({id:'far',amount:10000,due:'2027-06-01'}),
  tx({id:'paid',amount:999,due:'2026-12-18',payments:[{id:'z',date:'2026-12-17',amount:999}]}),tx({id:'cx',amount:5,due:'2026-12-18',cancelled:true}),
  tx({id:'e',kind:'exp',area:'biz',amount:777,due:'2026-12-20'})]}),'2026-12-17',NOW);
 const o=F.incomeOutlook(d,'2026-12-17',3);
 // owed now: late1 100,000 + remaining of partial 150,000 + Dec retainer (10.12, unpaid) 300,000
 assert.equal(o.late.amount,550000);assert.equal(o.late.items.length,3);
 assert.deepEqual(o.points.map(p=>p.date),['2027-01-10','2027-02-10','2027-03-10']);
 assert.equal(o.points[0].amount,70000+300000);assert.equal(o.points[0].projected,300000); // 20.12 one-off + Jan retainer (projected)
 assert.equal(o.points[1].amount,40000+300000);assert.equal(o.points[2].amount,300000);
 assert.equal(o.later.amount,10000);
 // after the January retainer is generated it is counted once (real, not projected)
 const d2=F.sync(d,'2027-01-10',NOW),o2=F.incomeOutlook(d2,'2027-01-10',3);
 assert.equal(o2.points[0].date,'2027-01-10');assert.equal(o2.points[0].amount,300000);assert.equal(o2.points[0].projected,0);
 assert.equal(o2.late.amount,550000+70000);});
t('future periods include fixed items as forecast, counted once',()=>{
 let d=F.sync(F.normalize({rec:[rec({id:'X',kind:'exp',area:'biz',amount:25000,day:10,start:'2026-12-10',genFrom:'2026-12-10'}),rec({id:'Y',kind:'exp',area:'personal',amount:220900,day:10,start:'2026-12-10',end:'2027-02-10',genFrom:'2026-12-10'})]}),'2026-12-18',NOW);
 assert.equal(d.tx.length,2);
 const v=F.virtualTx(d,'2026-12-18','2027-03-09');assert.deepEqual(v.map(x=>x.recId+x.due).sort(),['X2027-01-10','X2027-02-10','Y2027-01-10','Y2027-02-10']);
 assert.equal(F.summarize(d,'2027-01','2026-12-18').exp.all.total,245900);assert.equal(F.summarize(d,'2027-02','2026-12-18').exp.all.total,245900);
 assert.equal(F.summarize(d,'2027-03','2026-12-18').exp.all.total,25000); // Max ended
 assert.equal(F.summarize(d,'2026-12','2026-12-18').exp.all.total,245900); // current period: real records only
 const d2=F.sync(d,'2027-01-10',NOW);assert.equal(F.virtualTx(d2,'2027-01-10','2027-02-09').length,0);assert.equal(F.summarize(d2,'2027-01','2027-01-10').exp.all.total,245900);});
t('normalize tolerates bad data',()=>{assert.deepEqual(F.normalize(null).tx,[]);assert.equal(F.normalize({tx:[{id:1}],settings:{lead:5}}).tx.length,0);});
console.log(n+' tests passed');
