import { scenarios, beginnerQuantity, ledgers } from './question-scenarios.js';

export const kinds=['短文読解','短い文章題','情報の比較','条件選択','二段階の計算','情報の取捨選択','複数条件','原因と結果','推論','総合読解'];
export const categories=['文章内容の理解','条件の理解','行動・出来事の順序','数量・比較','状況判断'];

const note=(passage,prompt,options,explanation)=>({passage,prompt,options,correct:options[0],explanation});
const before=(task)=>`「${task}」の前`;
const sequence=(...steps)=>steps.join(' → ');
const numbers=(correct,...candidates)=>[...new Set([correct,...candidates,correct+2,correct+3,correct+4])].slice(0,4).map(String);

const comprehension=[
  s=>note(s.fact,'何が ありましたか？',[s.fact,s.misreadA,s.misreadB,`「${s.first}」の しらせが きました`],`文に「${s.fact}」と あります。`),
  s=>note(`${s.fact}。そこで、係は「${s.action}」ことにしました。`,'係は何をすることにしましたか？',[s.action,s.wrongA,s.wrongB,s.wrongC],'「そこで」の後が、係の決めたことです。'),
  s=>note(`朝の記録には「${s.misreadA}」、昼の記録には「${s.fact}」とあります。`,'朝にだけ書いてあるのは？',[s.misreadA,s.fact,s.misreadB,'朝も昼も同じ内容'],'二つの時刻の記録を分けて読みます。'),
  s=>note(`確認済みの報告：「${s.fact}」。うわさ：「${s.misreadA}」「${s.misreadB}」。`,'確認された事実だけを伝える文は？',[s.fact,s.misreadA,s.misreadB,`${s.fact}。うわさも事実です`],'確認済みの欄にある事実だけを伝えます。'),
  s=>note(`報告には「${s.cause}、${s.fact}」とあり、係は「${s.action}」ことを決めました。`,'この報告の「原因」と「対応」の組み合わせは？',[
    sequence(s.cause,s.action),sequence(s.fact,s.action),sequence(s.cause,s.wrongA),sequence(s.action,s.cause)
  ],'「ため」は原因を示し、係が決めた行動が対応です。'),
  s=>note(`係は「${s.fact}」という知らせを聞き、「${s.action}」と決めました。掲示板の古い欄には「${s.misreadB}」とあります。`,'判断の理由を説明するとき、優先して引くべき情報は？',[s.fact,s.misreadB,s.misreadA,s.wrongB],'判断の直前に届いた知らせが行動の理由です。'),
  s=>note(`朝の報告は「${s.misreadA}」でしたが、昼に取り消されました。夕方は「${s.fact}」が確認され、係は「${s.action}」と決めました。`,'引き継ぎに残すべき二つの情報は？',[
    sequence(s.fact,s.action),sequence(s.misreadA,s.action),sequence(s.misreadA,s.fact),sequence(s.fact,s.misreadB)
  ],'取り消された報告を除き、確認された事実と対応を残します。'),
  s=>note(`「${s.fact}」のは、${s.cause}です。その結果、係は「${s.action}」ことにしました。`,'出来事の直接の原因として書かれているのは？',[s.cause,s.fact,s.action,s.misreadB],'「ため」と書かれた部分が原因です。'),
  s=>note(`記録の原因の欄は空白です。「${s.fact}」と「${s.action}」だけが、目撃と対応として記録されています。`,'この記録から確かに言えることは？',[
    `「${s.fact}」ことは記録されている`,`「${s.cause}」のが確定した`,s.misreadA,'対応はまだ記録されていない'
  ],'原因が書かれていないので、目撃と対応だけが確かです。'),
  s=>note(`確定した記録：「${s.fact}」。原因の候補：「${s.cause}」（まだ未確認）。決定済みの対応：「${s.action}」。`,'この三つの情報を区別した報告はどれですか？',[
    `「${s.fact}」のを確認。原因は調査中。対応は「${s.action}」。`,
    `「${s.cause}」のが確定。対応はまだ未定。`,
    `「${s.action}」のを目撃。何が起きたかは不明。`,
    `「${s.misreadA}」のを確認。原因は調査中。`
  ],'確認済みの事実、未確認の原因、決定済みの対応を混同しません。')
];

const conditions=[
  s=>note(`「${s.condition}」だけ、${s.last}ことができます。`,'いつ できますか？',[s.condition,'すぐに','どんな ときでも','あした だけ'],'「だけ」の前が、必要なときです。'),
  s=>note(`${s.last}のは「${s.condition}」です。今はまだ、その条件を満たしていません。`,'今はどうしますか？',['条件を満たすまで待つ',s.last,s.wrongA,s.wrongB],'まだ条件を満たしていないので、先に進みません。'),
  s=>note(`一組は「${s.condition}」だけで進めます。二組はさらに旗が必要です。`,'条件が多いのはどの組？',['二組','一組','同じ','どちらも条件なし'],'二組には旗の条件が一つ加わります。'),
  s=>note(`${s.last}には「${s.condition}」であることと、係の許可の両方が必要です。`,'どれなら進めますか？',['条件を満たし、係も許可した','条件を満たしたが、係は許可していない','条件を満たさず、係だけが許可した','どちらも満たさない'],'どちらの条件も必要です。'),
  s=>note(`予備を借りるには、${s.itemA}が${s.a}以上あることが必要です。初めは${s.a+1}あり、先に2つ使います。`,'使った後に予備を借りられますか？',['借りられない。条件より1つ少ない','借りられる。条件と同じ','借りられる。条件より1つ多い','使う数が不明なので分からない'],`${s.a+1}から2を引くと${s.a-1}です。`),
  s=>note(`${s.last}ことを許す条件は「${s.condition}」です。旗の色は青で、係は二人います。`,'進めるか判断するのに必要な情報は？',[`「${s.condition}」かどうか`,'旗の色','係の人数','旗の色と係の人数'],'旗の色と係の人数は条件に入っていません。'),
  s=>note(`${s.last}には「${s.condition}」と許可が必要です。ただし中止の札が出ていたら、両方そろっても進めません。`,'進めるのは？',['条件を満たす・許可あり・中止札なし','条件を満たす・許可あり・中止札あり','条件を満たす・許可なし・中止札なし','条件を満たさない・許可あり・中止札なし'],'中止の札は許可より優先されます。'),
  s=>note(`「${s.condition}」だったので、係は${s.last}ことを認めました。`,'係が認めた理由は？',[s.condition,s.last,s.misreadA,'時間がわからなかったから'],'「だったので」の前が、許可した理由です。'),
  s=>note(`決まりでは「${s.condition}」でなければ、${s.last}ことはできません。記録には「予定どおり実施した」とあります。`,'決まりを守ったとすると、何が分かりますか？',[`「${s.condition}」という条件を満たした`,'条件は満たさなかった','実施せずに終了した','決まりが取り消された'],'実施するには条件が必要なので、条件を満たしたと考えられます。'),
  s=>note(`${s.last}には通常、係の許可と「${s.condition}」の確認が必要です。確認ができない日は責任者の立ち会いで代用できます。今日は確認ができず、係は許可しました。`,'さらに必要なことは？',['責任者の立ち会い','旗を変える','許可を取り消す','何も必要ない'],'確認できない場合だけ、立ち会いで確認の条件を代用できます。')
];

const actions=s=>[s.first,s.second,s.third,s.last];
const order=[
  s=>note(`まず ${s.first}。つぎに ${s.second}。`,'はじめに することは？',actions(s),'「まず」の後が、はじめにすることです。'),
  s=>note(`${s.first}、それから${s.second}。さいごに${s.third}。`,'最後にすることは？',[s.third,s.first,s.second,s.last],'「さいごに」の後を読みます。'),
  s=>note(`順に、${sequence(...actions(s))}。一組は2番目、二組は3番目を受け持ちます。`,'二組が一組より後にすることは？',[s.third,s.second,s.first,s.last],'3番目は2番目の次です。'),
  s=>note(`${s.third}には「${s.second}」が先に終わっていることが必要です。`,'決まりを守っている順は？',[
    sequence(s.second,s.third),sequence(s.third,s.second),sequence(s.first,s.third),sequence(s.last,s.third)
  ],'必要な作業を先に終えます。'),
  s=>note(`計画の順は ${sequence(...actions(s))} です。1番目と2番目を入れかえ、そのあと最後の作業を取りやめます。`,'できあがった順番は？',[
    sequence(s.second,s.first,s.third),sequence(s.first,s.second,s.third),sequence(s.second,s.first,s.last),sequence(s.second,s.third,s.first)
  ],'初めの二つを入れかえ、4番目を消します。'),
  s=>note(`記録は ${sequence(...actions(s))} です。担当者の名前や使った道具の数も記録されています。`,`「${s.third}」のすぐ前を知るため、見るべきなのは？`,[
    sequence(s.second,s.third),'担当者の名前','道具の数',sequence(s.third,s.last)
  ],'すぐ前を知るには、手順の並びを見ます。'),
  s=>note(`${before(s.third)}に${s.second}。その前に${s.first}。全部終わってから${s.last}。`,'すべての順を守る計画は？',[
    sequence(...actions(s)),sequence(s.first,s.third,s.second,s.last),sequence(s.second,s.first,s.third,s.last),sequence(s.first,s.second,s.last,s.third)
  ],'前後関係を一つずつつなげます。'),
  s=>note(`${s.first}ことに時間がかかり、その直後に予定していた「${s.second}」の開始が遅れました。その後「${s.third}」まで終えました。`,'最初の遅れの影響を直接受けた作業は？',[s.second,s.first,s.third,s.last],'直後に予定されていた作業の開始が遅れました。'),
  s=>note(`${s.first}ことは終わっています。${s.last}の記録もあります。ただし「${s.third}」の記録はありません。最後に進むには、そこが終わっているはずです。`,'記録の抜けとして最も考えられるのは？',[s.third,s.first,s.last,s.wrongA],'最後の前提である作業の記録が抜けています。'),
  s=>note(`元の順は ${sequence(...actions(s))}。ただし先頭の作業は済み、3番目は承認待ちです。承認が無い間、2番目だけ進められます。`,'今始められる作業と承認後の順番は？',[
    sequence(s.second,s.third,s.last),sequence(s.first,s.second,s.last),sequence(s.third,s.second,s.last),sequence(s.second,s.last,s.third)
  ],'済んだ作業を省き、承認待ちの作業より先に2番目を進めます。')
];

const quantity=[
  (_,i)=>{
    const q=beginnerQuantity[i];
    const options=[q.answer,...[0,1,2,3,4,5].filter(value=>value!==q.answer)].slice(0,4).map(String);
    return note(q.passage,q.prompt,options,q.explanation);
  },
  (_,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const result=compute();
    return note(text,ask,numbers(result,result-1,result+1,0),why);
  },
  (_,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 一組は${value+1}、二組は${value}、三組は${value-1}と答えました。`,
      `「${ask}」の答えが合っているのは？`,['二組','一組','三組','どの組も合っていない'],why);
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 係は「${ask}」の答えを書き、確認した札を付けて「${s.last}」よう求めています。`,
      'そのまま係に出せる記録は？',[
        `${value}・確認の札あり`,`${value}・確認の札なし`,`${value+1}・確認の札あり`,`${value-1}・確認の札なし`
      ],`${why} 答えが合い、確認の札があることも必要です。`);
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 一組と二組で別々に同じ作業をします。係は両方の「${ask}」の答えを足して記録します。`,
      '係が記録する合計は？',numbers(value*2,value,value*2+1,value*2-1),
      `${why} 同じ数を二組分足します。`);
  },
  (s,i)=>{
    const {text,ask,why}=ledgers[i];
    return note(`${text} 掲示板には「${s.misreadB}」という別のお知らせもあります。`,
      `「${ask}」を解くとき、どの読み方が必要ですか？`,[
        why,`「${s.misreadB}」だけを読む。`,`「${s.wrongC}」と仮定する。`, '掲示板の知らせの数を数える。'
      ],'聞かれている数量の意味と、その求め方に必要な情報を選びます。');
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 「${ask}」の答えを報告します。数を書き、確認者を入れ、中止の札が出た報告ははずします。`,
      '集計に入れる報告は？',[
        `${value}・確認者あり・有効`,`${value}・確認者あり・中止`,`${value}・確認者なし・有効`,`${value+1}・確認者あり・有効`
      ],`${why} 数のほか、確認者と報告が有効かも確かめます。`);
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const result=compute();
    return note(`${text} 係は「${ask}」と聞き、答えを記録しました。`,
      '記録の数と理由の組み合わせは？',[
        `${result} ／ ${why}`,`${result+1} ／ ${why}`,`${result} ／ ${s.cause}`,`${result+2} ／ ${s.misreadA}`
      ],why);
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 「${ask}」の答えを表から写したところ、実際より1大きくなりました。`,
      '写された数と本来の数は？',[
        `${value+1} → ${value}`,`${value-1} → ${value}`,`${value} → ${value+1}`,`${value+1} → ${value+2}`
      ],`${why} 写した数だけが本来より1大きいです。`);
  },
  (s,i)=>{
    const {text,ask,compute,why}=ledgers[i];
    const value=compute();
    return note(`${text} 同じ計画を午前と午後に実施します。各回の「${ask}」の答えは同じです。責任者は両方の合計と、別枠の予備2つを記録します。ただし午後が中止なら午後の分は記録しません。`,
      '午後が中止の場合と実施された場合の、予備込みの数は？',[
        `${value+2}・${2*value+2}`,`${value}・${2*value}`,`${2*value+2}・${value+2}`,`${value+2}・${2*value+3}`
      ],`${why} 一回分または二回分に、予備を一度だけ足します。`);
  }
];

const judgment=[
  s=>note(`${s.fact}。係は「${s.action}」と言いました。`,'どう しますか？',[s.action,s.wrongA,s.wrongB,s.wrongC],'係が言った行動を選びます。'),
  s=>note(`${s.fact}。困ったときは係に知らせます。`,'最初にどんな知らせを伝えますか？',[s.fact,s.misreadA,s.misreadB,'何も変わっていません'],'いま分かったことを知らせます。'),
  s=>note(`一組は「${s.action}」、二組は「${s.wrongA}」を提案しました。安全の目安には「${s.action}」と書いてあります。`,'目安に合うのは？',['一組の提案','二組の提案','両方の提案','どちらも合わない'],'二つの案を目安と比べます。'),
  s=>note(`${s.fact}。「${s.action}」ことができますが、その前に「${s.first}」が必要です。`,'どの計画なら条件を守れますか？',[
    sequence(s.first,s.action),sequence(s.action,s.first),sequence(s.wrongB,s.action),sequence(s.wrongC,s.wrongA)
  ],'必要な準備を済ませてから行動します。'),
  s=>note(`${s.fact}。対応には人が3人必要です。2人いたところへ${s.a}人が来て、そのうち1人は別の仕事に向かいました。`,'残った人数と次の判断は？',[
    `${s.a+1}人で${s.a>=2?'対応できる':'まだ対応できない'}`,`${s.a+2}人で対応できる`,`${s.a-1}人でしか対応できない`,'人が来るまで誰も対応できない'
  ],`2人に${s.a}人を足して1人を引くと${s.a+1}人です。3人以上かを確認します。`),
  s=>note(`今の問題は「${s.fact}」ことです。掲示板には去年の情報「${s.misreadB}」もあります。対応の手引きには「${s.action}」とあります。`,'次の行動を決める材料としてもっとも適切なのは？',[
    sequence(s.fact,s.action),sequence(s.misreadB,s.wrongC),sequence(s.misreadA,s.wrongB),'掲示板の古さだけ'
  ],'今の問題と、それに対応する手引きを使います。'),
  s=>note(`${s.fact}。係は「${s.action}」ことを指示しました。始める前に仲間に知らせ、終わった後にも報告する必要があります。`,'すべて守った計画は？',[
    sequence('知らせる',s.action,'報告する'),sequence(s.action,'知らせる','報告する'),sequence('知らせる',s.wrongA,'報告する'),sequence('報告する',s.action,'知らせる')
  ],'指示された行動と、前後の連絡の両方を守ります。'),
  s=>note(`${s.cause}、${s.fact}。同じ状況のときは「${s.action}」と記録にあります。`,'同じ問題が起きた直後の対応は？',[s.action,s.wrongA,s.wrongB,s.wrongC],'同じ状況への対応として記録されたものを選びます。'),
  s=>note(`${s.fact}と言う人がいますが、見た人は一人だけです。係は確認が済むまで「${s.action}」よう求めています。`,'他の人に伝えるなら、どの言い方が適切ですか？',[
    `まだ確認中です。今は「${s.action}」という指示です`,`「${s.fact}」のは確定です`,`「${s.misreadB}」ことも確かです`,'確認は不要で、指示もありません'
  ],'目撃が未確認であることと、実際に出た指示を分けます。'),
  s=>note(`${s.fact}。本来は「${s.action}」が必要ですが、担当がまだ戻らず一人ではできません。代わりに「${s.first}」は今でき、担当は後で戻ります。`,'今と後の対応の組み合わせは？',[
    sequence(s.first,s.action),sequence(s.action,s.first),sequence(s.wrongA,s.action),sequence(s.first,s.wrongC)
  ],'一人でできる確認を先に行い、担当と一緒に必要な対応をします。')
];

const builders=[comprehension,conditions,order,quantity,judgment];
export const bank=Array.from({length:10},(_,index)=>builders.flatMap((levels,category)=>
  scenarios.map((scene,i)=>({
    ...levels[index](scene,i), id:`lv${index+1}-${category+1}-${String(i+1).padStart(2,'0')}`,
    level:index+1, category:categories[category], kind:categories[category], scenario:scene.title
  }))
));

export function newQuestionHistory() {
  return {seen:{},last:null,review:{}};
}

export function generateQuestion(level,history=newQuestionHistory(),random=Math.random) {
  const questions=bank[level-1];
  const used=history.seen[level] ??= [];
  if (used.length>=questions.length) used.length=0;
  const seen=new Set(used);
  const unseen=questions.filter(q=>!seen.has(q.id));
  const counts=Object.fromEntries(categories.map(kind=>[kind,0]));
  unseen.forEach(q=>counts[q.category]++);
  const remaining=unseen.length-1;
  // Select only categories that still admit a full interleaving of the deck.
  const diverse=unseen.filter(q=>q.category!==history.last?.category && categories.every(kind=>
    kind===q.category ? counts[kind]-1<=Math.floor(remaining/2) : counts[kind]<=Math.ceil(remaining/2)));
  const pool=diverse.length ? diverse : unseen;
  const review=history.review[level] ??= [];
  const due=review.findIndex(item=>item.id!==history.last?.id && pool.some(q=>q.category===item.category && q.scenario!==item.scenario));
  const eligible=due<0 ? pool : pool.filter(q=>q.category===review[due].category && q.scenario!==review[due].scenario);
  if (due>=0) review.splice(due,1);
  const differentScene=eligible.filter(q=>q.scenario!==history.last?.scenario);
  const draw=differentScene.length?differentScene:eligible;
  const question=draw[Math.floor(random()*draw.length)];
  const options=[...question.options];
  for (let i=options.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [options[i],options[j]]=[options[j],options[i]];
  }
  used.push(question.id);
  const {id,category,scenario}=question;
  history.last={id,category,scenario};
  return {...question,options};
}

export function queueReview(history,question) {
  if (!question.id) return; // A question already open in an older save can still be answered.
  const review=history.review[question.level] ??= [];
  if (!review.some(item=>item.category===question.category)) {
    const {id,category,scenario}=question;
    review.push({id,category,scenario});
  }
}
