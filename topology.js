"use strict";

(() => {
  const {access,trunk,demo,lanDemo,wlanDemo,trace,validVlan,parseVlans,defaultPortCount,maxPorts,
    validPortCount,normalizePorts,occupiedPorts,isRadio,portLabel,fromCalculation} = TopologyLab;
  const get = id=>document.getElementById(id);
  const modes = {ethernet:"",failure:"#failures",topology:"#builder"};
  const labels = {pc:"Компьютер",switch:"Коммутатор",hub:"Концентратор",ap:"Точка доступа",router:"Роутер",internet:"Интернет"};
  const storageKey = "ethernet-lab-topology-v1";
  const maxDevices = 16;
  const graphWidth = () => Math.max(720,...network.nodes.map(node=>Number.isFinite(node.x)?node.x+57:0));
  const escape = value => String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const preferred = Object.entries(modes).find(([,hash])=>location.hash===hash)?.[0] ?? "ethernet";
  function showMode(mode) {
    for (const id of Object.keys(modes)) {
      get(`${id}-mode`).hidden=id!==mode;
      get(`mode-${id}`).setAttribute("aria-pressed",String(id===mode));
    }
  }
  for(const [id,hash] of Object.entries(modes)) get(`mode-${id}`).onclick=()=>{
    try { history.replaceState(null,"",location.pathname+location.search+hash); } catch { /* Local file previews can still switch modes. */ }
    showMode(id);
  };

  function load() {
    try {
      const data=JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(data?.nodes) && Array.isArray(data?.links)) return normalizePorts(data);
    } catch { /* A fresh demonstration works if storage is unavailable. */ }
    return demo();
  }
  let network = load();
  let selected = network.links.find(link=>link.id===2)?{kind:"link",id:2}:null;
  let outcome = null;
  let checked = false;
  const nodeById = id=>network.nodes.find(node=>node.id===id);
  const cableName = link=>[link.a,link.b].map(id=>{
    const node=nodeById(id);
    return `${node.name}:${node.type==="router"?portLabel(node,link.jacks[id]):link.jacks[id]}`;
  }).join(" ↔ ");
  const linkFrom = get("builder-link-from");
  const linkTo = get("builder-link-to");
  const jackFrom = get("builder-jack-from");
  const jackTo = get("builder-jack-to");
  const source = get("builder-source");
  const target = get("builder-target");
  const sourcePort = get("builder-source-port");
  const targetPort = get("builder-target-port");
  const vlan = get("builder-vlan");
  const checkMode = get("builder-check-mode");
  const testHints = {
    lan:"Проводная проверка в обычной локальной сети. В этой модели используется VLAN 1.",
    vlan:"Проверка выбранной VLAN между Ethernet-портами двух ПК.",
    wlan:"Выбери Wi-Fi хотя бы на одном ПК. Чтобы подключить его к точке доступа, укажи SSID в настройках ПК."
  };
  const checkVlan = () => checkMode.value==="lan"?1:vlan.valueAsNumber;
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey+"-check"));
    if (Object.hasOwn(testHints,saved?.mode)) checkMode.value=saved.mode;
    if (validVlan(saved?.vlan)) vlan.value=String(saved.vlan);
  } catch { /* Optional display preferences. */ }
  const message = get("builder-message");
  function saveAnalysis() {
    try { localStorage.setItem(storageKey+"-check",JSON.stringify({mode:checkMode.value,vlan:vlan.valueAsNumber})); }
    catch { /* Optional display preferences. */ }
  }
  function save() {
    try { localStorage.setItem(storageKey,JSON.stringify(network)); } catch { /* Editing still works. */ }
  }

  function populate(select, nodes, fallback) {
    const current=Number(select.value);
    const chosen=nodes.some(node=>node.id===current)?current:fallback;
    select.replaceChildren(...nodes.map(node=>new Option(node.name,String(node.id))));
    if(chosen!==undefined) select.value=String(chosen);
    select.disabled=!nodes.length;
  }

  function portOptions(select,id,freeOnly=false,keep=true) {
    const node=nodeById(id);
    const used=occupiedPorts(network,id);
    const previous=keep?Number(select.value):0;
    const available=Array.from({length:node?.portCount??0},(_,i)=>i+1).filter(port=>!freeOnly||!used.has(port));
    const options=available.map(number=>new Option(`${portLabel(node,number)}${freeOnly||used.has(number)?"":" · без кабеля"}`,String(number)));
    select.replaceChildren(...(options.length?options:[new Option(node?"Нет свободных портов":"Выбери устройство","")]));
    if (available.includes(previous)) select.value=String(previous);
    else if (!freeOnly&&available.some(port=>used.has(port))) select.value=String(available.find(port=>used.has(port)));
    select.disabled=!available.length;
  }

  function connectionPorts(reset) {
    portOptions(jackFrom,Number(linkFrom.value),true,reset!==jackFrom);
    portOptions(jackTo,Number(linkTo.value),true,reset!==jackTo);
    get("builder-connect").querySelector("button").disabled=network.nodes.length<2 ||
      !jackFrom.value || !jackTo.value || linkFrom.value===linkTo.value;
  }

  function analysisPort(select,id,keep=true) {
    const previous=select.value;
    portOptions(select,id,false,keep);
    if (checkMode.value!=="wlan"||!nodeById(id)) return;
    const ap=nodeById(nodeById(id).wifiAp);
    select.add(new Option(isRadio(ap)?`Wi‑Fi · ${ap.ssid}`:"Wi‑Fi · не подключён","wifi"),0);
    if (keep&&(previous==="wifi"||Number(previous)>0)) {
      if(previous==="wifi") select.value=previous;
    } else if (isRadio(ap)) select.value="wifi";
  }

  function analysisMode() {
    get("builder-test-hint").textContent=testHints[checkMode.value];
    get("builder-vlan-field").hidden=checkMode.value==="lan";
    vlan.disabled=checkMode.value==="lan";
  }

  function controls() {
    const pcs=network.nodes.filter(node=>node.type==="pc");
    populate(linkFrom,network.nodes,network.nodes[0]?.id);
    populate(linkTo,network.nodes,network.nodes[1]?.id);
    populate(source,pcs,pcs[0]?.id);
    populate(target,pcs,pcs.at(-1)?.id);
    connectionPorts();
    analysisMode();
    analysisPort(sourcePort,Number(source.value));
    analysisPort(targetPort,Number(target.value));
    get("builder-check").querySelector("button").disabled=pcs.length<2;
    get("topology-copy-ethernet").disabled=!network.nodes.length;
    document.querySelectorAll("[data-device]").forEach(button=>button.disabled=network.nodes.length>=maxDevices);
  }

  get("topology-copy-ethernet").onclick=()=>document.dispatchEvent(new CustomEvent("ethernet-calculation:import", {
    detail: EthernetGraph.fromBuilder(network, false)
  }));

  function graphHeight() {
    return Math.max(205,125+Math.floor((network.nodes.length-1)/4)*108,
      ...network.nodes.map(node=>Number.isFinite(node.y)?node.y+54:0));
  }

  function restrictPosition(x,y) {
    return {
      x:Math.round(Math.max(57,Math.min(graphWidth()-57,x))),
      y:Math.round(Math.max(24,Math.min(graphHeight()-54,y)))
    };
  }

  function nodePosition(node,index) {
    if (Number.isFinite(node.x)&&Number.isFinite(node.y)) return restrictPosition(node.x,node.y);
    const columns=Math.min(4,network.nodes.length);
    return {x:720/(columns+1)*(index%columns+1),y:65+Math.floor(index/columns)*108};
  }

  function cableGeometry(link,positions) {
    const a=positions.get(link.a), b=positions.get(link.b);
    const group=network.links.filter(other=>(other.a===link.a&&other.b===link.b)||(other.a===link.b&&other.b===link.a));
    const offset=(group.indexOf(link)-(group.length-1)/2)*10;
    const orientation=link.a<link.b?1:-1;
    const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1;
    const x=-dy/length*offset*orientation,y=dx/length*offset*orientation;
    return {x1:a.x+x,y1:a.y+y,x2:b.x+x,y2:b.y+y};
  }

  const deviceIcons = {
    pc:'<rect x="-22" y="-19" width="44" height="28" rx="4"/><path d="M0 9v8m-11 0h22"/>',
    switch:'<rect x="-25" y="-15" width="50" height="30" rx="4"/><path d="M-19 0h38"/><g class="indicator"><path d="M-17-10h6v5h-6zm14 0h6v5h-6zm14 0h6v5h-6zM-17 5h6v5h-6zm14 0h6v5h-6zm14 0h6v5h-6z"/></g>',
    hub:'<rect x="-25" y="-12" width="50" height="24" rx="9"/><g class="indicator"><circle cx="-16" r="3.8"/><circle cx="-5" r="2"/><circle cx="3" r="2"/><circle cx="11" r="2"/><circle cx="19" r="2"/></g>',
    ap:'<rect x="-25" y="-17" width="50" height="34" rx="6"/><path d="M-14-4q14-12 28 0 M-9 2q9-8 18 0 M-4 8q4-4 8 0"/><circle class="indicator" cy="12" r="1.5"/>',
    router:'<rect x="-22" y="-8" width="44" height="22" rx="4"/><path d="M-15-8v-15m30 15v-15 M-13 3h4m6 0h4m6 0h4"/>',
    internet:'<circle r="17"/><path d="M-17 0h34 M0-17c-10 8-10 26 0 34m0-34c10 8 10 26 0 34" fill="none"/>'
  };

  function draw() {
    if (!network.nodes.length) {
      get("builder-canvas").innerHTML='<p class="builder-empty">Добавь два ПК и коммутатор или загрузи пример ошибки VLAN.</p>';
      return;
    }
    const positions = new Map(network.nodes.map((node,index)=>[node.id,nodePosition(node,index)]));
    const radio = network.nodes.filter(node=>node.type==="pc"&&isRadio(nodeById(node.wifiAp))).map(node=>{
      const {x:x1,y:y1}=positions.get(node.id), {x:x2,y:y2}=positions.get(node.wifiAp);
      const id=`wifi-${node.id}`;
      const state=outcome?.link===id||nodeById(node.wifiAp).wifi===false?"error":outcome?.links?.includes(id)?"route":"";
      return `<line class="builder-radio ${state}" data-radio-pc="${node.id}" data-radio-ap="${node.wifiAp}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><title>${escape(node.name)} · Wi-Fi · ${escape(nodeById(node.wifiAp).ssid)}</title></line>`;
    }).join("");
    const lines = network.links.map(link=>{
      const {x1,y1,x2,y2}=cableGeometry(link,positions);
      const classes=["builder-cable",!link.enabled?"off":"",
        outcome?.link===link.id?"error":outcome?.links?.includes(link.id)?"route":"",
        selected?.kind==="link"&&selected.id===link.id?"selected":""].join(" ");
      return `<g class="${classes}" role="button" tabindex="0" data-link="${link.id}" aria-label="Кабель ${escape(cableName(link))}">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="cable-hit"/>
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="cable-line"/>
        <title>${escape(cableName(link))}</title></g>`;
    }).join("");
    const nodes = network.nodes.map(node=>{
      const {x,y}=positions.get(node.id);
      return `<g class="builder-node node-${node.type} ${selected?.kind==="node"&&selected.id===node.id?"selected":""} ${outcome?.nodes?.includes(node.id)?"route":""}" transform="translate(${x},${y})" role="button" tabindex="0" data-node="${node.id}" aria-label="${escape(node.name)}">
        ${deviceIcons[node.type]}<text text-anchor="middle" y="34">${escape(node.name)}</text>
        <text class="builder-kind" text-anchor="middle" y="49">${node.type==="ap"?escape(node.ssid.slice(0,20)):labels[node.type]}</text></g>`;
    }).join("");
    const height=graphHeight();
    const width=graphWidth();
    get("builder-canvas").innerHTML=`<svg viewBox="0 0 ${width} ${height}" style="min-width:${Math.round(width*500/720)}px" role="group" aria-label="Схема сети">${radio}${lines}${nodes}</svg>`;
  }

  function portForm(link, node) {
    const port=link.ports[node.id];
    const isAccess=port.mode==="access";
    return `<fieldset class="port-fields"><legend>${escape(node.name)} · порт ${link.jacks[node.id]}</legend>
      <label>Режим<select data-port-mode="${node.id}"><option value="access" ${isAccess?"selected":""}>Access</option><option value="trunk" ${!isAccess?"selected":""}>Trunk</option></select></label>
      <label>${isAccess?"VLAN порта":"Разрешённые VLAN"}<input data-port-value="${node.id}" ${isAccess?'type="number" min="1" max="4094" step="1"':'type="text" placeholder="Например: 10, 20"'} value="${isAccess?port.vlan:port.allowed.join(", ")}"></label></fieldset>`;
  }

  function inspector() {
    const view=get("builder-inspector");
    const cableList=network.links.map(link=>`<button type="button" data-inspect="${link.id}" aria-pressed="${selected?.kind==="link"&&selected.id===link.id}">${escape(cableName(link))}${link.enabled?"":" · отключён"}</button>`).join("");
    const list=cableList?`<div class="builder-cable-list" aria-label="Кабели">${cableList}</div>`:"";
    if (selected?.kind==="link") {
      const link=network.links.find(item=>item.id===selected.id);
      if (link) {
        const ports=[nodeById(link.a),nodeById(link.b)].filter(node=>node.type==="switch");
        const parameters=link.ethernet;
        view.innerHTML=`${list}<form id="builder-port-form" class="builder-detail" novalidate>
          <h3>${escape(cableName(link))}</h3>
          ${parameters?`<p>${escape(parameters.type??"Тип не задан")} · ${parameters.meters===null?"длина не задана":`${parameters.autoLength?"≈ ":""}${fmt(parameters.meters)} м`}</p>`:""}
          <label class="builder-enabled"><input type="checkbox" id="builder-enabled" ${link.enabled?"checked":""}> Кабель включён</label>
          ${ports.length?ports.map(node=>portForm(link,node)).join(""):"<p>Параметры Access и Trunk задаются на коммутаторах.</p>"}
          <div class="builder-tools"><button class="primary" type="submit">Применить</button><button type="button" data-remove="link">Удалить кабель</button></div></form>`;
        return;
      }
    }
    const node=selected?.kind==="node"?nodeById(selected.id):null;
    const used=node?occupiedPorts(network,node.id):new Set();
    const apOptions=network.nodes.filter(isRadio);
    const wifiField=node?.type==="pc"?`<label>Подключение Wi-Fi<select id="builder-wifi-ap"><option value="">Не подключён</option>${apOptions.map(ap=>`<option value="${ap.id}" ${node.wifiAp===ap.id?"selected":""}>${escape(ap.ssid)} · ${escape(ap.name)}</option>`).join("")}</select></label>`
      : isRadio(node)?`<label>Имя сети (SSID)<input id="builder-ssid" type="text" maxlength="32" value="${escape(node.ssid)}"></label><label>VLAN точки доступа<input id="builder-ap-vlan" type="number" min="1" max="4094" step="1" value="${node.wifiVlan??1}"></label><label class="builder-enabled"><input id="builder-wifi-enabled" type="checkbox" ${node.wifi===false?"":"checked"}> Wi-Fi включён</label>`:"";
    view.innerHTML=list+(node?`<form id="builder-device-form" class="builder-detail" novalidate>
      <h3>${escape(node.name)}</h3><p>${labels[node.type]} · занято ${used.size} из ${node.portCount}</p>
      <label>Количество портов<input id="builder-port-count" type="number" min="1" max="${maxPorts}" step="1" value="${node.portCount}"></label>
      ${wifiField}
      <div class="builder-tools"><button class="primary" type="submit">${wifiField?"Сохранить настройки":"Сохранить порты"}</button><button type="button" data-remove="node">Удалить устройство</button></div>
      <p data-device-message role="status"></p></form>`:'<div class="builder-detail"><p>Выбери кабель, чтобы изменить VLAN или отключить линию.</p></div>');
  }

  function check() {
    const mode=checkMode.value;
    const selectedVlan=checkVlan();
    const readPort = select=>select.value==="wifi"?"wifi":Number(select.value);
    outcome=checked?trace(network,Number(source.value),Number(target.value),selectedVlan,readPort(sourcePort),readPort(targetPort),mode):null;
    const targetView=get("builder-result");
    if (!outcome) {
      targetView.innerHTML='<p class="builder-idle">Нажми «Проверить связь», чтобы увидеть результат на схеме.</p>';
      return;
    }
    const headings={pass:"Связь доступна",loop:"Путь найден, но есть петля",blocked:"Связь недоступна",input:"Проверь параметры"};
    const link=outcome.link===undefined?null:network.links.find(item=>item.id===outcome.link);
    const type=mode==="vlan"?`VLAN ${selectedVlan}`:mode.toUpperCase();
    const summary=outcome.kind==="pass"?`Кадры ${type} могут пройти между выбранными ПК.`
      : outcome.kind==="blocked"?`Кадры ${type} не могут пройти между выбранными ПК.`:"";
    targetView.innerHTML=`<div class="builder-outcome ${outcome.kind}"><strong>${headings[outcome.kind]}</strong>
      ${summary?`<p>${summary}</p>`:""}
      ${outcome.kind!=="pass"?`<p>${link?`<b>${escape(cableName(link))}.</b> `:""}${escape(outcome.reason)}</p>`:""}
      ${outcome.nodes?`<p class="builder-path">${outcome.nodes.map(id=>escape(nodeById(id).name)).join(" → ")}</p>`:""}
      ${link?`<button type="button" data-inspect="${link.id}">Открыть настройки кабеля</button>`:""}</div>`;
  }

  function render() { controls(); check(); draw(); inspector(); }
  function change(note="") { save(); message.textContent=note; render(); }
  function choose(kind,id) { selected={kind,id}; draw(); inspector(); }
  function nextId(items) { return Math.max(0,...items.map(item=>item.id))+1; }

  document.querySelector(".builder-tools").addEventListener("click",event=>{
    const button=event.target.closest("[data-device]");
    if(!button || network.nodes.length>=maxDevices) return;
    const type=button.dataset.device;
    const id=nextId(network.nodes);
    const prefix={pc:"ПК ",switch:"SW",hub:"HUB",ap:"AP"}[type];
    let number=1;
    while(network.nodes.some(node=>node.name===prefix+number)) number++;
    const node={id,type,name:prefix+number,portCount:defaultPortCount[type]};
    if(type==="ap") Object.assign(node,{ssid:`Ethernet Lab ${number}`,wifiVlan:validVlan(checkVlan())?checkVlan():1});
    network.nodes.push(node);
    selected={kind:"node",id};
    change(`${prefix+number} добавлен.`);
  });

  get("builder-connect").addEventListener("submit",event=>{
    event.preventDefault();
    const a=Number(linkFrom.value), b=Number(linkTo.value);
    if (!nodeById(a) || !nodeById(b) || a===b) {message.textContent="Выбери два разных устройства.";return;}
    const out=Number(jackFrom.value), incoming=Number(jackTo.value);
    if (!validPortCount(out)||out>nodeById(a).portCount||occupiedPorts(network,a).has(out)||
        !validPortCount(incoming)||incoming>nodeById(b).portCount||occupiedPorts(network,b).has(incoming)) {
      message.textContent="Выбери свободный порт на каждом устройстве.";return;
    }
    const id=nextId(network.links);
    const ports={};
    const switchToSwitch=nodeById(a).type==="switch"&&nodeById(b).type==="switch";
    const currentVlan=validVlan(checkVlan())?checkVlan():10;
    for(const nodeId of [a,b]) if(nodeById(nodeId).type==="switch") ports[nodeId]=switchToSwitch?trunk([currentVlan]):access(currentVlan);
    network.links.push({id,a,b,enabled:true,ports,jacks:{[a]:out,[b]:incoming}});
    selected={kind:"link",id};
    change(`Кабель подключён: ${nodeById(a).name}, порт ${out} ↔ ${nodeById(b).name}, порт ${incoming}.`);
  });

  const canvas=get("builder-canvas");
  function diagramAction(event) {
    const item=event.target.closest("[data-link],[data-node]");
    if (!item) return;
    const kind=item.dataset.link?"link":"node";
    const id=Number(item.dataset.link??item.dataset.node);
    choose(kind,id);
    canvas.querySelector(`[data-${kind}="${id}"]`)?.focus();
  }
  let drag = null;
  let suppressClick = false;

  function svgPoint(event) {
    const svg=canvas.querySelector("svg");
    const matrix=svg?.getScreenCTM();
    if(!matrix) return null;
    const point=svg.createSVGPoint();
    point.x=event.clientX;
    point.y=event.clientY;
    return point.matrixTransform(matrix.inverse());
  }

  function moveNode(id,x,y) {
    const node=nodeById(id);
    const position=restrictPosition(x,y);
    Object.assign(node,position);
    canvas.querySelector(`[data-node="${id}"]`).setAttribute("transform",`translate(${position.x},${position.y})`);
    const positions=new Map(network.nodes.map((item,index)=>[item.id,nodePosition(item,index)]));
    for (const link of network.links) {
      if (link.a!==id&&link.b!==id) continue;
      const geometry=cableGeometry(link,positions);
      for(const line of canvas.querySelectorAll(`[data-link="${link.id}"] line`)) {
        for(const [key,value] of Object.entries(geometry)) line.setAttribute(key,value);
      }
    }
    for (const [endpoint,part] of [["pc","1"],["ap","2"]]) {
      for (const line of canvas.querySelectorAll(`[data-radio-${endpoint}="${id}"]`)) {
        line.setAttribute("x"+part,position.x);
        line.setAttribute("y"+part,position.y);
      }
    }
  }

  canvas.addEventListener("pointerdown",event=>{
    const item=event.target.closest("[data-node]");
    if(!item||event.button!==0||drag||!event.isPrimary) return;
    const pointer=svgPoint(event);
    if(!pointer) return;
    const id=Number(item.dataset.node);
    const index=network.nodes.findIndex(node=>node.id===id);
    const initial=nodePosition(network.nodes[index],index);
    suppressClick=false;
    drag={id,pointerId:event.pointerId,offsetX:initial.x-pointer.x,offsetY:initial.y-pointer.y,
      startX:event.clientX,startY:event.clientY,moved:false};
  });
  canvas.addEventListener("pointermove",event=>{
    if(!drag||drag.pointerId!==event.pointerId) return;
    if(!drag.moved&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<4) return;
    if(!drag.moved) {
      drag.moved=true;
      canvas.setPointerCapture(event.pointerId);
      selected={kind:"node",id:drag.id};
      canvas.querySelectorAll(".builder-node.selected,.builder-cable.selected").forEach(item=>item.classList.remove("selected"));
      canvas.querySelector(`[data-node="${drag.id}"]`)?.classList.add("selected","dragging");
      inspector();
    }
    const pointer=svgPoint(event);
    if(pointer) moveNode(drag.id,pointer.x+drag.offsetX,pointer.y+drag.offsetY);
  });

  function endDrag(event) {
    if(!drag||drag.pointerId!==event.pointerId) return;
    if(drag.moved) {
      canvas.querySelector(`[data-node="${drag.id}"]`)?.classList.remove("dragging");
      if(canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      suppressClick=event.type==="pointerup";
      save();
    }
    drag=null;
  }
  canvas.addEventListener("pointerup",endDrag);
  canvas.addEventListener("pointercancel",endDrag);
  canvas.addEventListener("pointerleave",event=>{
    if(drag&&!drag.moved&&drag.pointerId===event.pointerId) drag=null;
  });
  canvas.addEventListener("click",event=>{
    if(suppressClick) {suppressClick=false;return;}
    diagramAction(event);
  });
  canvas.addEventListener("keydown",event=>{
    if (event.key==="Enter"||event.key===" ") {event.preventDefault();diagramAction(event);return;}
    const direction={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
    const item=event.target.closest("[data-node]");
    if (!item||!direction) return;
    event.preventDefault();
    const id=Number(item.dataset.node);
    const index=network.nodes.findIndex(node=>node.id===id);
    const {x,y}=nodePosition(network.nodes[index],index);
    const speed=event.shiftKey?24:8;
    moveNode(id,x+direction[0]*speed,y+direction[1]*speed);
    save();
  });
  const detail=get("builder-inspector");
  function selectCable(event) {
    const button=event.target.closest("[data-inspect]");
    if(button) {choose("link",Number(button.dataset.inspect));detail.querySelector("[data-inspect][aria-pressed=true]")?.focus();}
  }
  detail.addEventListener("click",event=>{
    selectCable(event);
    const remove=event.target.closest("[data-remove]");
    if(!remove||!selected) return;
    if(remove.dataset.remove==="link") network.links=network.links.filter(link=>link.id!==selected.id);
    else {
      network.nodes=network.nodes.filter(node=>node.id!==selected.id);
      network.links=network.links.filter(link=>link.a!==selected.id&&link.b!==selected.id);
      for (const node of network.nodes) if(node.wifiAp===selected.id) delete node.wifiAp;
    }
    selected=null;
    change("Элемент удалён.");
  });
  detail.addEventListener("change",event=>{
    const field=event.target;
    if(!field.dataset.portMode) return;
    const input=detail.querySelector(`[data-port-value="${field.dataset.portMode}"]`);
    input.type=field.value==="access"?"number":"text";
    input.value=validVlan(vlan.valueAsNumber)?String(vlan.valueAsNumber):"10";
    input.parentElement.firstChild.textContent=field.value==="access"?"VLAN порта":"Разрешённые VLAN";
  });
  detail.addEventListener("submit",event=>{
    if(event.target.id==="builder-device-form") {
      event.preventDefault();
      const node=nodeById(selected?.id);
      if(!node) return;
      const input=get("builder-port-count");
      const next=input.valueAsNumber;
      const feedback=event.target.querySelector("[data-device-message]");
      if(!validPortCount(next)) {feedback.textContent=`Укажи целое число от 1 до ${maxPorts}.`;input.focus();return;}
      const usedAbove=[...occupiedPorts(network,node.id)].filter(port=>port>next);
      if(usedAbove.length) {
        feedback.textContent=`Сначала удали кабели с портов: ${usedAbove.sort((a,b)=>a-b).join(", ")}.`;
        input.focus();
        return;
      }
      if(isRadio(node)) {
        const ssid=get("builder-ssid").value.trim();
        const wirelessVlan=get("builder-ap-vlan").valueAsNumber;
        if(!ssid||ssid.length>32||!validVlan(wirelessVlan)) {
          feedback.textContent="Укажи SSID от 1 до 32 символов и VLAN от 1 до 4094.";
          return;
        }
        node.ssid=ssid;
        node.wifiVlan=wirelessVlan;
        node.wifi=get("builder-wifi-enabled").checked;
      }
      if(node.type==="pc") {
        const ap=nodeById(Number(get("builder-wifi-ap").value));
        if(isRadio(ap)) node.wifiAp=ap.id;
        else delete node.wifiAp;
      }
      node.portCount=next;
      change(`${node.name}: настройки сохранены.`);
      get("builder-port-count").focus();
      return;
    }
    if(event.target.id!=="builder-port-form") return;
    event.preventDefault();
    const link=network.links.find(cable=>cable.id===selected?.id);
    if(!link) return;
    const next={};
    for(const field of detail.querySelectorAll("[data-port-mode]")) {
      const id=field.dataset.portMode;
      const input=detail.querySelector(`[data-port-value="${id}"]`);
      const allowed=field.value==="trunk"?parseVlans(input.value):null;
      if(field.value==="trunk"?!allowed:!validVlan(input.valueAsNumber)) {
        message.textContent=field.value==="trunk"?"Введи VLAN от 1 до 4094 через запятую.":"Укажи VLAN от 1 до 4094.";
        input.focus();
        return;
      }
      next[id]=field.value==="trunk"?trunk(allowed):access(input.valueAsNumber);
    }
    link.ports=next;
    link.enabled=get("builder-enabled").checked;
    change("Настройки кабеля сохранены.");
  });
  get("builder-check").addEventListener("submit",event=>{event.preventDefault();checked=true;check();draw();});
  linkFrom.onchange=()=>connectionPorts(jackFrom);
  linkTo.onchange=()=>connectionPorts(jackTo);
  source.onchange=()=>{analysisPort(sourcePort,Number(source.value),false);check();draw();};
  target.onchange=()=>{analysisPort(targetPort,Number(target.value),false);check();draw();};
  checkMode.onchange=()=>{
    if(checkMode.value==="wlan") vlan.value=String(nodeById(nodeById(Number(source.value))?.wifiAp)?.wifiVlan??
      nodeById(nodeById(Number(target.value))?.wifiAp)?.wifiVlan??1);
    saveAnalysis();
    analysisMode();
    analysisPort(sourcePort,Number(source.value),false);
    analysisPort(targetPort,Number(target.value),false);
    check();
    draw();
  };
  for (const input of [sourcePort,targetPort,vlan]) input.addEventListener("change",()=>{saveAnalysis();check();draw();});
  get("builder-result").addEventListener("click",selectCable);
  function replaceNetwork(newNetwork,mode="vlan",note="") {
    if (network.nodes.length && !window.confirm("Заменить текущую схему в расширенном L2?")) return false;
    network=newNetwork;
    checked=false;
    checkMode.value=mode;
    vlan.value=mode==="vlan"?"10":"1";
    saveAnalysis();
    source.value=target.value="";
    sourcePort.replaceChildren();
    targetPort.replaceChildren();
    const link=network.links.find(item=>item.id===2)??network.links[0];
    selected=link?{kind:"link",id:link.id}:null;
    change(note);
    return true;
  }
  document.addEventListener("network-builder:import",event=>{
    if (event.detail.destination!=="l2") return;
    let imported;
    try { imported=fromCalculation(event.detail); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      window.alert(error.message);
      return;
    }
    if (!replaceNetwork(imported,"lan","Копия из расчёта Ethernet открыта в расширенном L2.")) return;
    get("mode-topology").click();
    get("home-expert").click();
    get("home-expert").focus();
  });
  get("topology-demo").onclick=()=>replaceNetwork(demo());
  get("topology-lan-demo").onclick=()=>replaceNetwork(lanDemo(),"lan");
  get("topology-wlan-demo").onclick=()=>replaceNetwork(wlanDemo(),"wlan");
  get("topology-new").onclick=()=>replaceNetwork({nodes:[],links:[]});

  render();
  showMode(preferred);
})();
