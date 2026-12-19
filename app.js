const el = id => document.getElementById(id);
const fmt = n => n===null ? "—" : new Intl.NumberFormat("ru",{maximumFractionDigits:4}).format(n);
const roleNames = ["Начальный", "Промежуточный", "Конечный"];
let chain = copy(examples.over);
let selected = 3;
let view = 0;
let saved = null;
let margin = 0;

function renderResults() {
  const result = evaluate(chain,margin);
  const pdvBad = result.pdv!==null && result.pdv>limits.pdv;
  const pvvBad = result.pvv!==null && result.pvv>limits.pvv;
  const reasons = [...result.issues.map(x=>x.text)];
  if(pdvBad) reasons.push(`PDV превышает предел на ${fmt(result.pdv-limits.pdv)} бит. инт.`);
  if(pvvBad) reasons.push(`PVV превышает предел на ${fmt(result.pvv-limits.pvv)} бит. инт.`);
  el("results").innerHTML = `<div class="stats">
    <article class="panel metric ${pdvBad?"bad":""}"><span>PDV · круговая задержка</span><strong>${fmt(result.pdv)}</strong><small>Предел ${limits.pdv} бит. инт.</small></article>
    <article class="panel metric ${pvvBad?"bad":""}"><span>PVV · сокращение интервала</span><strong>${fmt(result.pvv)}</strong><small>Предел ${limits.pvv} бит. инт.</small></article>
    <article class="panel metric ${result.ok?"good":"bad"}"><span>Модель 2</span><strong>${result.ok?"Схема проходит":"Схема не проходит"}</strong><small>${result.ok?"Оба направления укладываются в пределы":reasons.join(" ")}</small></article></div>`;
  el("topology").querySelectorAll(".wire").forEach((item,i)=>{
    const segmentIssue = result.issues.some(issue=>issue.i===i);
    item.classList.toggle("issue",segmentIssue);
    item.classList.toggle("failed-path",pdvBad||pvvBad);
    item.querySelector(".meters").textContent=fmt(Number.isFinite(chain[i].meters)?chain[i].meters:null)+" м";
  });
  el("calculation").innerHTML = `<div class="direction"><button data-view="0" aria-pressed="${view===0}">ПК A → ПК B</button><button data-view="1" aria-pressed="${view===1}">ПК B → ПК A</button></div>
    <table><thead><tr><th>Сегмент</th><th>Позиция</th><th>Длина, м</th><th>База</th><th>Коэфф.</th><th>SDV</th><th>SVV</th></tr></thead><tbody>
    ${result.routes[view].rows.map(r=>`<tr><th>S${r.i+1} · ${chain[r.i].type}</th><td>${roleNames[r.role]}</td><td>${fmt(Number.isFinite(chain[r.i].meters)?chain[r.i].meters:null)}</td><td>${fmt(r.base)}</td><td>${fmt(r.rate)}</td><td>${fmt(r.delay)}</td><td>${fmt(r.shrink)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><th colspan="5">Итого · с запасом PDV ${margin}</th><td>${fmt(result.routes[view].pdv)}</td><td>${fmt(result.routes[view].pvv)}</td></tr></tfoot></table>`;
  el("comparison").innerHTML = saved ? `<table><thead><tr><th>Показатель</th><th>До</th><th>Сейчас</th><th>Разница</th></tr></thead><tbody>${["pdv","pvv"].map(k=>`<tr><th>${k.toUpperCase()}</th><td>${fmt(saved[k])}</td><td>${fmt(result[k])}</td><td>${fmt(result[k]===null||saved[k]===null?null:precise(result[k]-saved[k]))}</td></tr>`).join("")}</tbody></table>` : "<p class='empty'>Нажмите «Запомнить „до“», чтобы начать сравнение.</p>";
  renderChart();
}

function renderChart() {
  const s = chain[selected];
  const maximum = media[s.type].max;
  el("chart-note").textContent = `Сегмент S${selected+1} · ${s.type} · максимум PDV по двум направлениям`;
  const values = Array.from({length:21},(_,i)=>{
    const candidate=copy(chain);
    candidate[selected].meters=maximum*Math.max(i,.001)/20;
    return evaluate(candidate,margin).pdv;
  });
  if(values.some(v=>v===null)){ el("chart").textContent="График появится после исправления параметров.";return; }
  const low=Math.floor((Math.min(...values,limits.pdv)-5)/10)*10;
  const high=Math.ceil((Math.max(...values,limits.pdv)+5)/10)*10;
  const x = t=>46+444*t;
  const y = v=>154-(v-low)/(high-low)*124;
  const path = values.map((v,i)=>`${i?"L":"M"}${x(i/20)},${y(v)}`).join(" ");
  const lines = [low,(low+high)/2,high].map(v=>`<path d="M46 ${y(v)} H490" class="grid"/><text x="40" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`).join("");
  el("chart").innerHTML = `<svg viewBox="0 0 510 190" role="img" aria-label="График PDV от длины кабеля">
    <text x="46" y="16">PDV, бит. инт.</text>${lines}
    <path d="M46 ${y(limits.pdv)} H490" class="limit"/><text x="486" y="${y(limits.pdv)-5}" text-anchor="end">Предел ${limits.pdv}</text>
    <path d="${path}" class="curve"/>
    <text x="46" y="174">0</text><text x="268" y="174" text-anchor="middle">${fmt(maximum/2)}</text><text x="490" y="174" text-anchor="end">${fmt(maximum)} м</text></svg>`;
}

function renderEditor() {
  const s=chain[selected];
  el("editor").innerHTML=`<label>Сегмент S${selected+1}<select id="type">${Object.keys(media).map(t=>`<option value="${t}" ${s.type===t?"selected":""}>${t}</option>`).join("")}</select></label>
    <label>Длина, м<input id="length" type="number" step="any" min="0.01" value="${Number.isFinite(s.meters)?s.meters:""}"></label>
    <label>Запас PDV<select id="margin"><option value="0" ${margin===0?"selected":""}>0 бит. инт.</option><option value="5" ${margin===5?"selected":""}>5 бит. инт.</option></select></label>
    <button id="add" ${chain.length>=20?"disabled":""}>+ Сегмент</button><button id="remove" ${chain.length<=2?"disabled":""}>Удалить</button>`;
}

function renderAll() {
  el("topology").innerHTML = '<div class="device endpoint">ПК A</div>'+chain.map((s,i)=>`<button class="wire" data-segment="${i}" aria-pressed="${selected===i}"><strong>S${i+1}</strong><span>${s.type}</span><span class="meters"></span></button><div class="device ${i===chain.length-1?"endpoint":""}">${i===chain.length-1?"ПК B":"R"+(i+1)}</div>`).join("");
  renderEditor();
  renderResults();
}

el("preset").addEventListener("change",e=>{chain=copy(examples[e.target.value]);selected=Math.min(3,chain.length-1);renderAll();});
el("topology").addEventListener("click",e=>{const b=e.target.closest("[data-segment]");if(b){selected=Number(b.dataset.segment);renderAll();el("topology").querySelector('[aria-pressed="true"]').focus();}});
el("editor").addEventListener("input",e=>{if(e.target.id==="length"){chain[selected].meters=e.target.valueAsNumber;renderResults();}});
el("editor").addEventListener("change",e=>{if(e.target.id==="type"){chain[selected].type=e.target.value;renderAll();el("type").focus();}if(e.target.id==="margin"){margin=Number(e.target.value);renderResults();}});
el("editor").addEventListener("click",e=>{
  if(e.target.id==="add"&&chain.length<20){chain.splice(selected+1,0,segment("10BASE-T",50));selected++;renderAll();}
  if(e.target.id==="remove"&&chain.length>2){chain.splice(selected,1);selected=Math.min(selected,chain.length-1);renderAll();}
});
el("calculation").addEventListener("click",e=>{if(e.target.dataset.view!==undefined){view=Number(e.target.dataset.view);renderResults();el("calculation").querySelector('[aria-pressed="true"]').focus();}});
el("baseline").addEventListener("click",()=>{const r=evaluate(chain,margin);if(r.pdv!==null&&r.pvv!==null){saved={pdv:r.pdv,pvv:r.pvv};renderResults();}});
el("run").addEventListener("click",()=>{renderResults();el("results").scrollIntoView({block:"nearest"});});
renderAll();
