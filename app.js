const el = id => document.getElementById(id);
const fmt = (n, maximumFractionDigits = 4) => n===null ? "—" : new Intl.NumberFormat("ru",{maximumFractionDigits}).format(n);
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
  const reading = (name, value, limit, exceeds, description) => `<article class="panel metric">
    <span title="${description}"><b>${name}</b></span><div class="metric-reading"><strong>${fmt(value)}</strong><small>бит. инт.</small><span class="limit-badge ${exceeds?"exceeds":""}">${value===null?"":exceeds?"⚠ ":"✓ "}Предел ${limit}</span></div></article>`;
  el("results").innerHTML = `<div class="stats">
    ${reading("PDV",result.pdv,limits.pdv,pdvBad,"Круговая задержка")}
    ${reading("PVV",result.pvv,limits.pvv,pvvBad,"Сокращение межкадрового интервала")}
    <article class="panel metric ${result.ok?"good":"bad"}"><strong>${result.ok?"✓ Схема проходит":"⊗ Схема не проходит"}</strong><small>${result.ok?"Оба направления укладываются в пределы":reasons.join(" ")}</small></article></div>`;
  el("topology").querySelectorAll(".wire").forEach((item,i)=>{
    const segmentIssue = result.issues.some(issue=>issue.i===i);
    item.classList.toggle("issue",segmentIssue);
    item.querySelector(".meters").textContent=fmt(Number.isFinite(chain[i].meters)?chain[i].meters:null)+" м";
  });
  el("ethernet-direction").querySelectorAll("[data-view]").forEach(button => button.setAttribute("aria-pressed", String(Number(button.dataset.view)===view)));
  const deviceName = index => index===0 ? "ПК A" : index===chain.length ? "ПК B" : `R${index}`;
  el("calculation").innerHTML = `<table><thead><tr><th>Сегмент</th><th>Участок пути</th><th>Длина, м</th><th>База, бит. инт.</th><th>Коэфф.</th><th>SDV, бит. инт.</th><th>SVV, бит. инт.</th></tr></thead><tbody>
    ${result.routes[view].rows.map(r=>`<tr class="${r.i===selected?"row-selected":""}"><th scope="row">S${r.i+1}</th><td title="${roleNames[r.role]}">${deviceName(r.i+view)} — ${deviceName(r.i+1-view)}</td><td>${fmt(Number.isFinite(chain[r.i].meters)?chain[r.i].meters:null)}</td><td>${fmt(r.base)}</td><td>${fmt(r.rate)}</td><td>${fmt(r.delay)}</td><td>${fmt(r.shrink)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><th colspan="2">Итого · запас PDV ${margin}</th><td>${fmt(chain.every(item=>Number.isFinite(item.meters))?precise(chain.reduce((sum,item)=>sum+item.meters,0)):null)}</td><td>—</td><td>—</td><td>${fmt(result.routes[view].pdv)}</td><td>${fmt(result.routes[view].pvv)}</td></tr></tfoot></table>`;
  el("comparison").innerHTML = saved ? `<table><thead><tr><th>Показатель</th><th>До</th><th>Сейчас</th><th>Разница</th></tr></thead><tbody>${["pdv","pvv"].map(k=>`<tr><th>${k.toUpperCase()}</th><td>${fmt(saved[k])}</td><td>${fmt(result[k])}</td><td>${fmt(result[k]===null||saved[k]===null?null:precise(result[k]-saved[k]))}</td></tr>`).join("")}</tbody></table>` : `<div class="comparison-empty"><svg viewBox="0 0 32 40" aria-hidden="true"><path d="M5 2h13l9 9v26H5z M18 2v10h9 M10 18h12 M10 23h12 M10 28h8"/></svg><p>Нажмите «Запомнить „до“»,<br> чтобы начать сравнение.</p></div>`;
  renderLengthBudget();
  renderChart();
}

function renderLengthBudget() {
  el("length-budget").textContent = describeLengthBudget(chain, selected, margin);
}

function describeLengthBudget(segments, index, margin) {
  const segmentName = segments[index].id ?? `S${index + 1}`;
  const budget = lengthBudget(segments, index, margin);
  if (budget.blockers) {
    return `${segmentName} · подбор длины недоступен. ${budget.blockers.join(" ")}`;
  }

  const length = segments[index].meters;
  const difference = precise(budget.meters - length);
  let advice = "";
  if (Number.isFinite(length) && length > 0) {
    if (difference < 0) advice = ` Сократите на ${fmt(-difference, 8)} м.`;
    else if (difference > 0) advice = ` Осталось ${fmt(difference, 8)} м по длине.`;
    else advice = " Текущая длина на пределе.";
  }
  return `${segmentName} · допустимая длина до ${fmt(budget.meters)} м с шагом 0,01 м. Ограничение — ${budget.constraint}.${advice}`;
}

function renderChart() {
  const s = chain[selected];
  el("chart-note").textContent = `Сегмент S${selected+1} · ${s.type} · максимум PDV по двум направлениям`;
  drawPdvChart(el("chart"), chain, selected, margin);
}

function drawPdvChart(output, segments, index, margin, direction = null) {
  const s = segments[index];
  const maximum = media[s.type].max;
  const pdvAt = items => {
    const result = evaluate(items, margin);
    return direction === null ? result.pdv : result.routes[direction].pdv;
  };
  const values = Array.from({length:21},(_,i)=>{
    const candidate=copy(segments);
    candidate[index].meters=maximum*Math.max(i,.001)/20;
    return pdvAt(candidate);
  });
  if(values.some(v=>v===null)){ output.textContent="График появится после исправления параметров.";return; }
  const low=Math.floor((Math.min(...values,limits.pdv)-5)/10)*10;
  const high=Math.ceil((Math.max(...values,limits.pdv)+5)/10)*10;
  const x = t=>49+600*t;
  const y = v=>125-(v-low)/(high-low)*98;
  const path = values.map((v,i)=>`${i?"L":"M"}${x(i/20)},${y(v)}`).join(" ");
  const lines = Array.from({length:6},(_,i)=>low+(high-low)*i/5).map(v=>`<path d="M49 ${y(v)} H649" class="grid"/><text x="43" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`).join("");
  const ticks = Array.from({length:11},(_,i)=>`<path d="M${x(i/10)} 27V125" class="grid"/><text x="${x(i/10)}" y="141" text-anchor="middle">${fmt(maximum*i/10)}</text>`).join("");
  const points = values.map((v,i)=>i%2===0?`<circle class="chart-point" cx="${x(i/20)}" cy="${y(v)}" r="2.45"/>`:"").join("");
  const current = pdvAt(segments);
  const mark = current!==null && s.meters>0 && s.meters<=maximum ? `<circle class="chart-marker" cx="${x(s.meters/maximum)}" cy="${y(current)}" r="4.3"/><text x="${Math.min(x(s.meters/maximum)+7,646)}" y="${y(current)-7}" text-anchor="${s.meters>maximum*.8?'end':'start'}">${fmt(current)}</text>`:"";
  output.innerHTML = `<svg viewBox="0 0 671 157" role="img" aria-label="График PDV от длины кабеля">
    <text x="49" y="14">PDV, бит. инт.</text>${lines}${ticks}
    <path d="M49 ${y(limits.pdv)} H649" class="limit"/><text class="limit-label" x="646" y="${y(limits.pdv)-5}" text-anchor="end">Предел ${limits.pdv}</text>
    <path d="${path}" class="curve"/>${points}${mark}
    <text x="349" y="154" text-anchor="middle">Длина, м</text></svg>`;
}

function renderEditor() {
  const s=chain[selected];
  el("editor").innerHTML=`<strong class="editor-title">Сегмент S${selected+1}</strong>
    <label>Тип среды<select id="type">${Object.keys(media).map(t=>`<option value="${t}" ${s.type===t?"selected":""}>${t}</option>`).join("")}</select></label>
    <label>Длина, м<input id="length" type="number" step="any" min="0.01" value="${Number.isFinite(s.meters)?s.meters:""}"></label>
    <fieldset><legend>Запас PDV</legend>${[0,5].map(value=>`<label><input type="radio" name="margin" value="${value}" ${margin===value?"checked":""}> ${value}</label>`).join("")}</fieldset>
    <div class="editor-buttons"><button id="add" ${chain.length>=20?"disabled":""}>+ Сегмент</button><button id="remove" ${chain.length<=2?"disabled":""}>Удалить</button></div>`;
}

function deviceIcon(computer) {
  return computer
    ? '<svg viewBox="0 0 44 34" aria-hidden="true"><rect class="equip-shape" x="2" y="2" width="40" height="25" rx="3"/><rect x="7" y="7" width="30" height="15" rx="1" fill="#c6def8"/><path class="equip-detail" d="M20 27h4v4h7v3H13v-3h7z"/></svg>'
    : '<svg viewBox="0 0 41 25" aria-hidden="true"><rect class="equip-shape" x="2" y="3" width="37" height="19" rx="4"/><g class="equip-detail"><circle cx="11" cy="12.5" r="1.5"/><circle cx="20.5" cy="12.5" r="1.5"/><circle cx="30" cy="12.5" r="1.5"/></g></svg>';
}
function renderAll() {
  const device = (name,pc) => `<div class="device ${pc?"endpoint":""}">${deviceIcon(pc)}<span>${name}</span></div>`;
  const topology = el("topology");
  topology.style.minWidth=`${Math.max(100,chain.length*135+118)}px`;
  topology.innerHTML = device("ПК A",true)+chain.map((s,i)=>`<button class="wire" data-segment="${i}" aria-pressed="${selected===i}"><strong>S${i+1}</strong><span class="spec">${s.type} · <span class="meters"></span></span></button>${device(i===chain.length-1?"ПК B":"R"+(i+1),i===chain.length-1)}`).join("");
  renderEditor();
  renderResults();
}

el("preset").addEventListener("change",e=>{chain=copy(examples[e.target.value]);selected=Math.min(3,chain.length-1);renderAll();});
el("topology").addEventListener("click",e=>{const b=e.target.closest("[data-segment]");if(b){selected=Number(b.dataset.segment);renderAll();el("topology").querySelector('[aria-pressed="true"]').focus();}});
el("editor").addEventListener("input",e=>{if(e.target.id==="length"){chain[selected].meters=e.target.valueAsNumber;renderResults();}});
el("editor").addEventListener("change",e=>{if(e.target.id==="type"){chain[selected].type=e.target.value;renderAll();el("type").focus();}if(e.target.name==="margin"){margin=Number(e.target.value);renderResults();}});
el("editor").addEventListener("click",e=>{
  if(e.target.id==="add"&&chain.length<20){chain.splice(selected+1,0,segment("10BASE-T",50));selected++;renderAll();}
  if(e.target.id==="remove"&&chain.length>2){chain.splice(selected,1);selected=Math.min(selected,chain.length-1);renderAll();}
});
el("ethernet-direction").addEventListener("click",e=>{if(e.target.dataset.view!==undefined){view=Number(e.target.dataset.view);renderResults();}});
el("baseline").addEventListener("click",()=>{const r=evaluate(chain,margin);if(r.pdv!==null&&r.pvv!==null){saved={pdv:r.pdv,pvv:r.pvv};renderResults();}});
el("run").addEventListener("click",()=>{renderResults();el("results").scrollIntoView({block:"nearest"});});
el("linear-copy-builder").addEventListener("click", () => {
  const devices = Array.from({length: chain.length + 1}, (_, i) => ({
    id: i + 1, x: 95 + i * 145, y: 120,
    type: i === 0 || i === chain.length ? "pc" : "hub",
    name: i === 0 ? "ПК A" : i === chain.length ? "ПК B" : `R${i}`
  }));
  const links = chain.map((item, i) => ({...item, id: `S${i + 1}`, a: i + 1, b: i + 2}));
  document.dispatchEvent(new CustomEvent("network-builder:import", {
    detail: {devices, links, destination: el("linear-copy-target").value}
  }));
});
renderAll();
