'use strict';
const $=id=>document.getElementById(id);
let quiz=null, identity=null, attempt=null, answers=Object.create(null), busy=false, pending=null;
const STORAGE_KEY='quiz-v3-pending:'+String(window.QUIZ_API);
const letters=['A','B','C','D'];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const MAX_TRIES=5;
const randomWait=(low,high)=>Math.round(low+Math.random()*(high-low));
function transient(err){return err.retryable===true||/Server sedang sibuk|Layanan belum dapat memproses/i.test(err.message||'');}
function temporary(msg){const err=new Error(msg);err.retryable=true;return err;}
async function apiRetry(payload,notify,initialMax){
  await pause(randomWait(0,initialMax));
  for(let n=1;n<=MAX_TRIES;n++){
    notify(n,0);
    try{return await api(payload);}
    catch(err){
      if(!transient(err)||n===MAX_TRIES)throw err;
      const delay=randomWait(1000*2**(n-1),3500*2**(n-1));
      notify(n,delay);await pause(delay);
    }
  }
}

function notice(msg=''){ $('notice').textContent=msg; $('notice').hidden=!msg; }
function show(id){['intro','quiz','result'].forEach(x=>$(x).hidden=x!==id); document.body.classList.toggle('completed',id==='result');$('hero').hidden=id==='intro';window.scrollTo(0,0);}
function uuid(){return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=crypto.getRandomValues(new Uint8Array(1))[0]&15;return (c==='x'?r:(r&3)|8).toString(16);});}
async function api(payload){
  const url=window.QUIZ_API;
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url||'')) throw new Error('Admin belum mengatur URL Web App pada config.js.');
  const ctrl=new AbortController(); const timer=setTimeout(()=>ctrl.abort(),60000);
  try{
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(payload),redirect:'follow',credentials:'omit',signal:ctrl.signal});
    if(!res.ok){const msg='Server tidak dapat diakses (HTTP '+res.status+').';throw (res.status===429||res.status===408||res.status>=500)?temporary(msg):new Error(msg);}
    let data;try{data=await res.json();}catch(_){throw temporary('Respons server belum valid. Periksa akses Anyone dan URL /exec.');}
    if(!data.ok){const err=new Error(data.error||'Permintaan gagal.');err.code=data.code;throw err;}
    return data;
  }catch(err){if(err.name==='AbortError')throw temporary('Waktu respons habis. Coba kembali.');if(err instanceof TypeError)throw temporary('Koneksi gagal. Periksa internet atau pengaturan deployment Google Apps Script.');throw err;}finally{clearTimeout(timer);}
}
function update(){const n=Object.keys(answers).length,t=quiz.questions.length;$('progress').max=t;$('progress').value=n;$('progress-text').textContent=`${n} / ${t}`;$('remaining').textContent=n===t?'Semua soal sudah dijawab. Anda dapat mengirim jawaban.':`${t-n} soal belum dijawab.`;$('submit-btn').disabled=busy||n!==t;}
function render(){
  $('hero-title').textContent=quiz.title;$('hero-desc').textContent=quiz.description||'Pilih jawaban yang paling tepat.';
  $('participant').textContent=identity.name+' · '+identity.school;$('instructions').textContent=`${quiz.questions.length} soal · Batas ketuntasan ${quiz.pass}`;
  const container=$('questions');container.replaceChildren();
  quiz.questions.forEach((q,i)=>{
    const fs=document.createElement('fieldset');fs.className='panel';const legend=document.createElement('legend');const num=document.createElement('span');num.className='question-number';num.textContent=(i+1)+'. ';legend.append(num,document.createTextNode(q.text));fs.append(legend);
    q.options.forEach((opt,j)=>{const label=document.createElement('label');label.className='choice';const inp=document.createElement('input');inp.type='radio';inp.name='question-'+i;inp.value=letters[j];inp.required=true;inp.addEventListener('change',()=>{answers[q.id]=inp.value;update();});const text=document.createElement('span');const prefix=document.createElement('b');prefix.textContent=letters[j]+'.';text.append(prefix,document.createTextNode(' '+opt));label.append(inp,text);fs.append(label);});container.append(fs);
  });update();
}
function lockAnswers(locked){$('questions').querySelectorAll('input').forEach(x=>x.disabled=locked);}
$('start-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;notice();const name=$('name').value.trim(),school=$('school').value.trim(),access='' ;if(name.length<2||school.length<2){notice('Nama dan asal sekolah wajib diisi.');return;}
  busy=true;$('start-btn').disabled=true;$('start-btn').textContent='Memuat soal…';
  try{const data=await apiRetry({action:'quiz',name,school,access},(n,delay)=>{$('start-btn').textContent=delay?'Server sibuk / koneksi terganggu. Mencoba lagi…':`Memuat soal… (${n}/${MAX_TRIES})`;},5000);quiz=data.quiz;if(!quiz.questions.every(q=>letters.includes(q.key)))throw new Error('Backend belum menggunakan versi 3 atau kunci soal tidak valid.');identity={name,school,access};attempt=uuid();answers=Object.create(null);pending=null;render();show('quiz');}
  catch(err){notice(err.message);}finally{busy=false;$('start-btn').disabled=false;$('start-btn').textContent='Mulai Pre-Test →';if(quiz)update();}
});
function grade(quiz,answers){
  const total=quiz.questions.length;
  const correct=quiz.questions.filter(q=>answers[q.id]===q.key).length;
  const score=Math.round(correct/total*10000)/100;
  return {correct,wrong:total-correct,total,score,status:score>=quiz.pass?'TUNTAS':'BELUM TUNTAS'};
}
function stash(){
  // Simpan hanya hasil yang belum dikonfirmasi, bukan seluruh jawaban.
  for(const type of ['sessionStorage','localStorage']){
    try{window[type].setItem(STORAGE_KEY,JSON.stringify(pending));}catch(_){}
  }
}
function clearStash(){
  for(const type of ['sessionStorage','localStorage']){
    try{const old=JSON.parse(window[type].getItem(STORAGE_KEY)||'null');if(!old||old.attempt===pending?.attempt)window[type].removeItem(STORAGE_KEY);}catch(_){}
  }
}
function restoreStash(){
  for(const type of ['sessionStorage','localStorage']){
    try{const old=JSON.parse(window[type].getItem(STORAGE_KEY)||'null');if(old&&old.action==='submit'&&old.attempt&&old.result&&typeof old.result.score==='number')return old;}catch(_){}
  }
  return null;
}
function displayResult(p){
  const r=p.result;
  $('hero-title').textContent=p.title;$('result-name').textContent=p.name+' · '+p.school;
  $('score').textContent=r.score.toLocaleString('id-ID');$('correct').textContent=r.correct;$('wrong').textContent=r.wrong;$('total').textContent=r.total;
  $('status').textContent=r.status;$('status').classList.toggle('not-pass',r.status!=='TUNTAS');
  $('result-msg').textContent=`Batas ketuntasan: ${p.pass}. Nilai dihitung otomatis pada perangkat Anda.`;
  $('print-btn').disabled=true;$('retry-btn').hidden=true;notice();show('result');$('result').focus();
}
function saveStatus(msg,kind){const el=$('save-status');el.textContent=msg;el.className='saved '+kind;}
async function sendResult(){
  if(busy||!pending)return;
  busy=true;$('retry-btn').hidden=true;saveStatus('Nilai sudah dihitung. Sedang menyimpan hasil ke database…','pending');
  try{
    const data=await apiRetry(pending,(n,delay)=>{
      if(delay)saveStatus(`Nilai sudah dihitung. Koneksi terganggu atau server sibuk. Mencoba kembali dalam sekitar ${Math.ceil(delay/1000)} detik… Jangan tutup halaman.`,'pending');
      else saveStatus(`Nilai sudah dihitung. Menyimpan hasil (${n}/${MAX_TRIES})…`,'pending');
    },8000);
    if(!data.result||data.result.score!==pending.result.score||data.result.correct!==pending.result.correct)throw new Error('Konfirmasi nilai tidak sesuai. Hubungi panitia.');
    clearStash();pending=null;saveStatus('✓ Hasil telah tersimpan di database panitia.','');$('print-btn').disabled=false;
  }catch(err){
    if(err.code==='ALREADY_COMPLETED'){
      clearStash();pending=null;saveStatus('Hasil ini tidak disimpan: identitas sudah tercatat pada sesi ini. Nilai di atas bukan hasil resmi.','failed');
    }else{saveStatus('Penyimpanan belum terkonfirmasi: '+err.message+' Jangan kerjakan ulang. Tekan Kirim ulang hasil atau hubungi panitia. Simpan tangkapan layar hasil.','failed');$('retry-btn').hidden=false;}
  }finally{busy=false;}
}
$('quiz-form').addEventListener('submit',e=>{
  e.preventDefault();if(busy||pending||!quiz||Object.keys(answers).length!==quiz.questions.length)return;
  if(!window.confirm('Selesaikan kuis sekarang? Jawaban akan dikunci dan nilai langsung ditampilkan.'))return;
  pending={action:'submit',attempt,version:quiz.version,...identity,result:grade(quiz,answers),title:quiz.title,pass:quiz.pass};
  stash();lockAnswers(true);displayResult(pending);sendResult();
});
$('retry-btn').addEventListener('click',sendResult);
window.addEventListener('online',()=>{if(pending&&!busy&&!$('retry-btn').hidden)sendResult();});
function reset(){quiz=null;identity=null;attempt=null;pending=null;answers=Object.create(null);$('start-form').reset();$('questions').replaceChildren();$('submit-btn').textContent='Selesai & lihat nilai';$('hero-title').textContent='Pre-Test Pelatihan Guru';$('hero-desc').textContent='PjBL dan PhET · Guru tingkat SMP';notice();show('intro');}
$('restart-btn').addEventListener('click',()=>{if(busy)return;if(window.confirm(pending?'Pengiriman sebelumnya belum terkonfirmasi dan mungkin sudah tersimpan. Kembali ke awal?':'Jawaban yang belum dikirim akan hilang. Kembali ke awal?'))reset();});
$('print-btn').addEventListener('click',()=>window.print());

show('intro');

// Pemulihan hasil belum terkonfirmasi pada browser/perangkat yang sama.
const old=restoreStash();
if(old){pending=old;displayResult(old);sendResult();}
