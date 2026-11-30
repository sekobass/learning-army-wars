const key='chiryaku-wars-v1';
const fresh=()=>({level:1,progress:null,answers:[],clears:[],retries:{}});

export function load(storage=localStorage) {
  try {
    const raw=storage.getItem(key);
    return {data:raw ? {...fresh(),...JSON.parse(raw)} : fresh(), error:false};
  } catch {
    return {data:fresh(),error:true};
  }
}

export function save(data,storage=localStorage) {
  try {
    storage.setItem(key,JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function summary(rows) {
  const count=rows.length;
  const correct=rows.filter(row=>row.correct).length;
  return {count,correct,rate:count ? Math.round(correct/count*100) : null};
}

export function csv(data) {
  const headings=['日時','レベル','問題の種類','文章','質問','選択回答','正解','結果','回答時間（秒）'];
  const safe=value=>{
    const text=String(value ?? '');
    const protectedText=/^[=+@\-\t\r]/u.test(text) ? "'"+text : text;
    return '"'+protectedText.replaceAll('"','""')+'"';
  };
  const answers=data.answers.map(r=>[r.date,r.level,r.kind,r.passage,r.prompt,r.selection,r.correctAnswer,r.correct?'正解':'不正解',(r.elapsed/1000).toFixed(2)]);
  const clears=data.clears.map(r=>[r.date,r.level,'ステージクリア','','','','',r.stage,'']);
  return '\uFEFF'+[headings,...answers,...clears].map(row=>row.map(safe).join(',')).join('\r\n');
}
