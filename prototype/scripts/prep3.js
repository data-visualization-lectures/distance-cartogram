const fs=require('fs');const topo=require('topojson-client');const ts=require('topojson-simplify');
const d3=require('d3-geo');
const proj=d3.geoAzimuthalEqualArea().center([138.5,36-18/60]).rotate([-138.5,-36+18/60]).scale(1700).translate([2500,-1930]);
let t=require('./node_modules/jpn-atlas/japan/japan.json');
t=ts.presimplify(t);t=ts.simplify(t,0.15);
const inv=c=>{const q=proj.invert(c);return[+q[0].toFixed(3),+q[1].toFixed(3)]};
const land=topo.merge(t,t.objects.prefectures.geometries);
const area=r=>{let a=0;for(let i=0;i<r.length-1;i++)a+=r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1];return Math.abs(a/2)};
const rings=[];for(const p of land.coordinates){const r=p[0];if(area(r)<1.2)continue;rings.push(r.map(inv))}
const borders=topo.mesh(t,t.objects.prefectures,(a,b)=>a!==b).coordinates.map(l=>l.map(inv)).filter(l=>l.length>1);
fs.writeFileSync('japan3.json',JSON.stringify({rings,borders}));
console.log(rings.length,fs.statSync('japan3.json').size,Math.min(...rings.flat().map(c=>c[1])));
const od=require('./tokyo_od.json');
const C=`北海道:道央:43.064:141.347 青森:青森:40.824:140.740 岩手:岩手:39.704:141.153 宮城:宮城:38.269:140.872 秋田:秋田:39.719:140.102 山形:山形:38.240:140.364 福島:福島:37.750:140.468 茨城:茨城:36.342:140.447 栃木:栃木:36.566:139.884 群馬:群馬:36.391:139.061 新潟:新潟:37.902:139.023 富山:富山:36.695:137.211 石川:石川:36.594:136.626 福井:福井:36.065:136.222 山梨:山梨:35.664:138.568 長野:長野:36.651:138.181 岐阜:岐阜:35.391:136.722 静岡:静岡:34.977:138.383 愛知:愛知:35.180:136.907 三重:三重:34.730:136.509 滋賀:滋賀:35.005:135.869 京都:京都:35.021:135.756 大阪:大阪:34.686:135.520 兵庫:兵庫:34.691:135.183 奈良:奈良:34.685:135.833 和歌山:和歌山:34.226:135.168 鳥取:鳥取:35.504:134.238 島根:島根:35.472:133.051 岡山:岡山:34.662:133.935 広島:広島:34.397:132.460 山口:山口:34.186:131.471 徳島:徳島:34.066:134.559 香川:香川:34.340:134.043 愛媛:愛媛:33.842:132.766 高知:高知:33.560:133.531 福岡:福岡:33.607:130.418 佐賀:佐賀:33.249:130.299 長崎:長崎:32.745:129.874 熊本:熊本:32.790:130.742 大分:大分:33.238:131.613 宮崎:宮崎:31.911:131.424 鹿児島:鹿児島:31.560:130.558 沖縄:沖縄:26.212:127.681`.split(' ').map(s=>s.split(':'));
const num=v=>typeof v==='number'?v:null;
let csv='名前,緯度,経度,鉄道か航空の速い方,鉄道,航空,乗用車等\n東京,35.690,139.692,0,0,0,0\n';
for(const[n,z,la,lo]of C){const r=num(od['鉄道'][z]),a=num(od['航空'][z]),c=num(od['乗用車等'][z]);
  const m=r==null?a:a==null?r:Math.min(r,a);csv+=[n,la,lo,m??'',r??'',a??'',c??''].join(',')+'\n'}
fs.writeFileSync('sample.csv',csv.trim());console.log(csv.split('\n').length, csv.split('\n').slice(0,4).join(' | '), csv.split('\n')[44]);
