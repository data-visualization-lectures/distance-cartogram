const fs=require('fs');let h=fs.readFileSync('tpl.html','utf8');const r=f=>()=>fs.readFileSync(f,'utf8');
h=h.replace('/*JAPAN*/',r('japan3.json')).replace('/*OD*/',r('od.csv'));
fs.writeFileSync('index.html',h);console.log(h.length);
