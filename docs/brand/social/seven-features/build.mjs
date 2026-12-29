// 7 feature posts, one poster series (29 Dec 2026). Run: node build.mjs
import { chromium } from '/Users/admin/Documents/GoodCash-id-step/node_modules/playwright-core/index.mjs';
const A='M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const B='M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';
const glyph=(t,c,extra='')=>`<div class="glyph ${extra}" style="color:${c}">${t}</div>`;
const P=[
 {id:'1-wrapped',bg:'#7145d2',fg:'#fff',sub:'#ece6ff',d1:'#9d82f0',d2:'#bcaef9',h:'Your 2026<br>is ready.',s:'Open yours by 7 January.',art:glyph('20<br>26','#fff','two')},
 {id:'2-cash-out',bg:'#1c1434',fg:'#fff',sub:'#d9d2f5',d1:'#5b39a9',d2:'#7145d2',h:'G$ to naira,<br>in your bank.',s:'Cash out to any Nigerian bank.',art:`<svg class="naira" viewBox="0 0 100 100"><path d="M16 4h20l28 52V4h20v92H64L36 44v52H16Z" fill="#bcaef9"/><path d="M4 32h92v12H4zM4 55h92v12H4z" fill="#bcaef9"/></svg>`},
 {id:'3-claim',bg:'#ebe8fe',fg:'#1c1434',sub:'#443c5e',d1:'#9d82f0',d2:'#7145d2',h:'Free G$,<br>every day.',s:'Verified with GoodDollar? Claim yours in GoodCash.',art:`<div class="sun"><span>G$</span></div>`},
 {id:'4-add',bg:'#f5f4fd',fg:'#1c1434',sub:'#5c5670',d1:'#bcaef9',d2:'#9d82f0',h:'Add G$<br>with naira.',s:'Pay from your own bank account.',art:`<div class="plus"></div>`},
 {id:'5-send',bg:'#bcaef9',fg:'#1c1434',sub:'#2e2550',d1:'#8463e8',d2:'#7145d2',h:'Send G$<br>to a @name.',s:'No long wallet address to copy.',art:glyph('@','#fff','at')},
 {id:'6-target',bg:'#1c1434',fg:'#fff',sub:'#d9d2f5',d1:'#5b39a9',d2:'#5b39a9',h:'Set a savings<br>target.',s:'Rent, school fees, a phone. Watch your G$ get there.',art:'',hill:true},
 {id:'7-share',bg:'#5b39a9',fg:'#fff',sub:'#e4dff5',d1:'#9d82f0',d2:'#bcaef9',h:'Got paid?<br>Share it.',s:'Post your cash out and collect badges as you go.',art:`<div class="paid"><svg viewBox="0 0 24 24"><path d="M4.5 12.8l4.8 4.7L19.5 7" fill="none" stroke="#0b6b3f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Paid</div>`},
];
const page=(p,sq)=>{const W=sq?1080:1600,H=sq?1080:900,dh=sq?230:230;
const hill=p.hill?`<svg class="hill" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${sq
 ?`<path d="M0 960 C220 960 330 920 470 840 S690 670 800 650 S980 710 1080 760 L1080 1080 L0 1080Z" fill="#8463e8"/><path d="M0 1000 C260 990 420 960 600 900 S900 820 1080 850 L1080 1080 L0 1080Z" fill="#bcaef9"/><path d="M800 656V515" stroke="#fff" stroke-width="10" stroke-linecap="round"/><path d="M804 515h120l-34 38 34 38H804Z" fill="#fff"/>`
 :`<path d="M0 800 C300 800 560 790 760 690 S1060 370 1210 345 S1450 440 1600 520 L1600 900 L0 900Z" fill="#8463e8"/><path d="M0 830 C360 820 640 800 900 740 S1380 640 1600 690 L1600 900 L0 900Z" fill="#bcaef9"/><path d="M1210 352V170" stroke="#fff" stroke-width="12" stroke-linecap="round"/><path d="M1215 170h160l-44 50 44 50H1215Z" fill="#fff"/>`}</svg>`:'';
return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=block"><style>
*{box-sizing:border-box;margin:0}html,body{width:${W}px;height:${H}px;overflow:hidden}body{position:relative;background:${p.bg};color:${p.fg};font-family:Manrope,sans-serif}
.top{position:absolute;left:${sq?72:96}px;top:${sq?62:72}px;font-size:${sq?42:44}px;font-weight:800;letter-spacing:-.03em;z-index:5}
.txt{position:absolute;left:${sq?72:96}px;top:${sq?146:206}px;width:${sq?936:800}px;z-index:5}
h1{font-size:${sq?112:116}px;line-height:1.02;letter-spacing:-.04em;font-weight:800}
.s{font-size:${sq?34:36}px;line-height:1.38;font-weight:600;color:${p.sub};margin-top:${sq?22:30}px;width:${sq?860:620}px}
.url{position:absolute;left:${sq?72:96}px;bottom:${sq?58:62}px;background:${p.d2==='#7145d2'?'#fff':'#7145d2'};color:${p.d2==='#7145d2'?'#5b39a9':'#fff'};font-weight:700;font-size:34px;padding:18px 36px;border-radius:999px;z-index:6}
.dune{position:absolute;left:0;width:100%;bottom:0;z-index:3}.hill{position:absolute;inset:0;z-index:3}
.glyph{position:absolute;font-weight:800;line-height:.8;letter-spacing:-.06em;z-index:2;text-align:center;${sq?'left:0;right:0;top:500px;font-size:560px':'left:900px;width:640px;top:150px;font-size:760px'}}
.glyph.two{${sq?'top:462px;font-size:300px':'top:112px;font-size:390px'}}.glyph.at{${sq?'top:455px;font-size:500px':'top:130px;font-size:660px'}}
.sun{position:absolute;z-index:2;border-radius:50%;background:#7145d2;color:#fff;display:flex;justify-content:center;font-weight:800;letter-spacing:-.05em;line-height:1;${sq?'width:560px;height:560px;left:260px;top:470px;font-size:230px;padding-top:120px':'width:680px;height:680px;left:860px;top:150px;font-size:280px;padding-top:170px'}}
.plus{position:absolute;z-index:2;${sq?'width:460px;height:460px;left:310px;top:480px':'width:600px;height:600px;left:910px;top:140px'};}.plus:before,.plus:after{content:'';position:absolute;background:#7145d2;border-radius:999px}.plus:before{left:0;right:0;top:39%;height:22%}.plus:after{top:0;bottom:0;left:39%;width:22%}
.naira{position:absolute;z-index:2;${sq?'width:480px;height:480px;left:300px;top:480px':'width:590px;height:590px;left:900px;top:150px'}}
.paid{position:absolute;z-index:2;display:flex;align-items:center;background:#d9f9e8;color:#0b6b3f;font-weight:800;letter-spacing:-.04em;line-height:1;border-radius:999px;${sq?'left:170px;top:530px;font-size:210px;padding:46px 80px 54px 60px;gap:24px':'left:850px;top:310px;font-size:172px;padding:40px 66px 46px 50px;gap:22px'};transform:rotate(-7deg)}.paid svg{width:.95em;height:.95em}
</style><div class="top">GoodCash</div><div class="txt"><h1>${p.h}</h1><p class="s">${p.s}</p></div>${p.art}${p.hill?hill:`<svg class="dune" style="height:${dh+60}px" viewBox="0 0 780 200" preserveAspectRatio="none"><path d="${A}" fill="${p.d1}"/></svg><svg class="dune" style="height:${dh-25}px" viewBox="0 0 780 200" preserveAspectRatio="none"><path d="${B}" fill="${p.d2}"/></svg>`}<div class="url">goodcash.xyz</div>`;};
const b=await chromium.launch({channel:'chrome'});
for(const p of P)for(const sq of [false,true]){const [w,h]=sq?[1080,1080]:[1600,900];const g=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:2});
 await g.setContent(page(p,sq),{waitUntil:'networkidle'});await g.evaluate(()=>document.fonts.ready);
 const ok=await g.evaluate(()=>document.fonts.check('800 40px Manrope','G$@')&&[...document.fonts].some(f=>f.status==='loaded'));
 await g.screenshot({path:`goodcash-${p.id}-${w}x${h}.png`});if(!ok)console.log('FONT?',p.id);await g.close();}
await b.close();
