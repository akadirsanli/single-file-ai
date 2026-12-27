// kernel (core/dist/core.js) + skills.js together: does the hook really work?
const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');const {chromium}=require('playwright');
(async()=>{
 const K=path.join(__dirname,'..','..');
 const html='<!doctype html><meta charset=utf-8><body><script>'+fs.readFileSync(K+'/core/dist/core.js','utf8')+'</script><script>'+fs.readFileSync(K+'/skills/skills.js','utf8')+'</script><script>'+fs.readFileSync(K+'/skills/mock.js','utf8')+'</script><script>window.YZ&&YZ._son&&YZ._son();</script>';
 const f=K+'/skills/test/out/cekirdek-entegrasyon.html';fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,html);
 const b=await chromium.launch();const p=await b.newPage();const err=[];p.on('pageerror',e=>err.push(String(e)));p.on('console',m=>{if(m.type()!=='log')err.push(m.type()+': '+m.text())});
 await p.goto(pathToFileURL(f).href);
 const r=await p.evaluate(async()=>{
   const o={};
   await Promise.race([YZ.hazir,new Promise(c=>setTimeout(c,5000))]);
   o.moduller=YZ.moduller; o.surum=YZ.surum; o.bos=!!YZ.benzerlik._yzBos; o.gomBos=!!YZ.gom._yzBos;
   try{await YZ.esle(['a'],['b'])}catch(e){o.motorsuz=e.message}
   const m=YZ.beceri.sahteMotor(); YZ.ekle('sahte',{gom:m.gom,cikar:m.llm.cikar});
   o.esle=await YZ.esle(['kira ödemesi'],['maaş','kira ödeme']);
   const t=YZ.beceri.ornekHatlar()['banka-islem']; const s=await YZ.hat(t).calistir(t.ornekGirdi);
   o.kuyruk=s.map(x=>x.kuyruk); o.ekler=YZ.durum().ekler; o.globaller=Object.keys(window).filter(k=>/^YZ|yz/.test(k));
   return o;});
 console.log(JSON.stringify(r,null,1));console.log('errors',err);await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
