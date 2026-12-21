"use strict";

(() => {
  const H=HomeNetwork;
  const root=document.getElementById("topology-mode");
  if(!root) return;
  const advanced=document.createElement("section");
  advanced.id="home-advanced";
  advanced.append(...root.childNodes);
  root.innerHTML=`
    <div class="home-top"><div><p class="home-kicker">ETHERNET LAB</p><h1>Конструктор сети</h1></div>
    <div class="home-tabs" aria-label="Режим конструктора"><button id="home-simple" type="button" aria-pressed="true">Домашняя сеть</button><button id="home-expert" type="button" aria-pressed="false">Расширенный L2</button></div></div>
    <section id="home-planner">
      <div class="home-intro"><div><h2>Собери свою домашнюю сеть</h2><p>Добавь устройства, соедини их и проверь локальную сеть и интернет.</p></div><div class="home-actions">
      <button id="home-demo" type="button">Загрузить пример</button><button id="home-empty" type="button">Пустая схема</button>
      <button id="home-undo" type="button" disabled>Отменить</button><button id="home-export" type="button">Скачать JSON</button>
      <button id="home-copy-ethernet" type="button">Копировать в расчёт Ethernet</button>
      <label class="home-import" tabindex="0">Открыть JSON<input type="file" id="home-file" accept=".json,application/json"></label></div></div>
      <div class="home-grid">
        <aside class="home-card home-palette"><h3>Устройства</h3><div id="home-tools"></div><button id="home-connect" class="home-connect" type="button" aria-pressed="false">Соединить кабелем</button><p>Для Wi-Fi выбери устройство на схеме и укажи точку доступа.</p></aside>
        <section class="home-card home-canvas-card"><div class="home-card-head"><h3>Схема сети</h3><span>Перетаскивай устройства</span></div><div id="home-canvas"></div><div class="home-legend"><span><i></i>Кабель</span><span class="home-radio-key"><i></i>Wi-Fi</span><span class="home-break-key"><i></i>Проблемное или отключённое соединение</span></div></section>
        <aside class="home-card home-inspector"><h3>Настройки схемы</h3><div id="home-inspector"></div><p id="home-message" role="status"></p></aside>
      </div>
      <section class="home-card home-results"><div class="home-result-head"><div><h3>Что будет работать</h3><p>Проверка соединений и DHCP по нарисованной схеме.</p></div><button id="home-check" class="primary" type="button">Проверить сеть</button></div><div id="home-results" aria-live="polite"></div></section>
    </section>`;
  root.append(advanced);

  const get=id=>document.getElementById(id);
  const esc=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const savedKey="ethernet-lab-home-v1";
  let network=H.demo();
  try {const saved=localStorage.getItem(savedKey);if(saved) network=H.validate(JSON.parse(saved));} catch { /* Start with the demonstration. */ }
  let selected=null, first=null, connecting=false, checked=false, focusClient=null;
  const history=[];
  const canvas=get("home-canvas");
  const inspector=get("home-inspector");
  const byId=id=>network.devices.find(node=>node.id===id);
  const counter=items=>Math.max(0,...items.map(x=>x.id))+1;
  const icons={
    internet:'<circle r="17"/><path d="M-17 0h34 M0-17c-10 8-10 26 0 34m0-34c10 8 10 26 0 34"/>',
    router:'<rect x="-20" y="-8" width="40" height="20" rx="4"/><path d="M-14-8v-15m28 15v-15 M-13 3h3m5 0h3m5 0h3"/>',
    switch:'<rect x="-21" y="-11" width="42" height="24" rx="4"/><path d="M-14-3h5m5 0h5m5 0h5 M-14 5h5m5 0h5m5 0h5"/>',
    hub:'<rect x="-21" y="-11" width="42" height="24" rx="4"/><path d="M-12 5h4m6 0h4m6 0h4 M-12-4h24"/>',
    ap:'<path d="M-20-9q20-18 40 0M-13 0q13-12 26 0M-6 8q6-6 12 0"/><circle cy="15" r="2"/>',
    client:'<rect x="-19" y="-16" width="38" height="27" rx="3"/><path d="M0 11v7m-10 0h20"/>'
  };
  const icon=type=>`<svg viewBox="-25 -26 50 50" aria-hidden="true">${icons[type]}</svg>`;
  const message=(value="")=>{get("home-message").textContent=value;};
  function showHome(simple) {
    get("home-planner").hidden=!simple;
    advanced.hidden=simple;
    get("home-simple").setAttribute("aria-pressed",simple);
    get("home-expert").setAttribute("aria-pressed",!simple);
  }
  get("home-simple").onclick=()=>showHome(true);
  get("home-expert").onclick=()=>showHome(false);
  showHome(true);

  function save() { try {localStorage.setItem(savedKey,JSON.stringify(network));} catch { /* The JSON export still works. */ } }
  function remember() {
    history.push(H.clone(network));
    if(history.length>25) history.shift();
    get("home-undo").disabled=false;
  }
  function change(note="") { save(); message(note); render(); }
  function choose(kind,id) {selected={kind,id};message();render();}

  function draw(result) {
    const row=result.clients.find(item=>item.device.id===focusClient);
    const isPath=(kind,id)=>row?.path?.some(step=>step.kind===kind&&step.id===id);
    const links=network.links.map(link=>{
      const a=byId(link.a),b=byId(link.b);
      const classes=`home-wire ${!link.enabled||result.cableIssues.has(link.id)||row?.cable===link.id?"broken":""} ${isPath("wire",link.id)?"used":""}`;
      const label=`${a.name} · ${link.portA} ↔ ${b.name} · ${link.portB}`;
      return `<g role="button" tabindex="0" data-home-link="${link.id}" aria-label="${esc(label)}"><title>${esc(label)}</title>
      <line class="home-hit" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><line class="${classes}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/></g>`;
    }).join("");
    const wireless=network.devices.filter(node=>node.type==="client"&&node.medium==="wifi"&&H.radio(byId(node.ap))).map(node=>{
      const ap=byId(node.ap);
      return `<line data-home-radio="${node.id}" data-ap="${ap.id}" class="home-wire radio ${!ap.wifi?"broken":""} ${isPath("wifi",node.id)?"used":""}"
      x1="${node.x}" y1="${node.y}" x2="${ap.x}" y2="${ap.y}"><title>${esc(ap.ssid)}</title></line>`;
    }).join("");
    const nodes=network.devices.map(node=>`<g class="home-node kind-${node.type} ${selected?.kind==="device"&&selected.id===node.id?"selected":""} ${first===node.id?"link-start":""}"
      data-home-device="${node.id}" role="button" tabindex="0" aria-label="${esc(node.name)}" transform="translate(${node.x} ${node.y})">
      <rect x="-36" y="-35" width="72" height="65" rx="14"/><g class="home-node-icon">${icons[node.type]}</g>
      <text y="53" text-anchor="middle">${esc(node.name.length>21?node.name.slice(0,20)+"…":node.name)}</text></g>`).join("");
    const {width,height}=H.canvasSize(network);
    canvas.innerHTML=network.devices.length?`<svg viewBox="0 0 ${width} ${height}" style="min-width:${Math.round(width*470/800)}px" role="group" aria-label="Схема домашней сети">${wireless}${links}${nodes}</svg>`:
      '<div class="home-canvas-empty"><strong>Схема пуста</strong><span>Добавь роутер и устройство или загрузи пример.</span></div>';
  }

  function detail() {
    const node=selected?.kind==="device"?byId(selected.id):null;
    const link=selected?.kind==="wire"?network.links.find(item=>item.id===selected.id):null;
    const linkIndex=network.links.length?`<div class="home-link-list"><strong>Кабели на схеме</strong>${network.links.map(item=>`<button type="button" data-home-link-select="${item.id}">${esc(byId(item.a).name)} ↔ ${esc(byId(item.b).name)}${item.enabled?"":" · выкл."}</button>`).join("")}</div>`:"";
    if(link) {
      const field=(id,key)=>`<label>${esc(byId(id).name)}<select name="${key}">${[link[key],...H.freePorts(network,byId(id))].map(port=>`<option value="${port}">${port}</option>`).join("")}</select></label>`;
      const {ethernet}=link;
      const parameters=ethernet?`<p>${esc(ethernet.type??"Тип не задан")} · ${ethernet.meters===null?"длина не задана":`${ethernet.autoLength?"≈ ":""}${fmt(ethernet.meters)} м`}</p>`:"";
      inspector.innerHTML=`<form id="home-cable-form"><p>Для интернета кабель провайдера должен идти к порту WAN.</p>${parameters}
        ${field(link.a,"portA")}${field(link.b,"portB")}<label class="home-checkbox"><input type="checkbox" name="enabled" ${link.enabled?"checked":""}> Кабель включён</label>
        <div class="home-actions"><button class="primary" type="submit">Сохранить</button><button data-home-remove type="button">Удалить кабель</button></div></form>${linkIndex}`;
      return;
    }
    if(!node) {inspector.innerHTML='<p>Выбери устройство или кабель на схеме.</p>'+linkIndex;return;}
    const wifi=H.radio(node)?`<label>Имя Wi-Fi (SSID)<input name="ssid" value="${esc(node.ssid)}" maxlength="32" required></label>
      <label class="home-checkbox"><input type="checkbox" name="wifi" ${node.wifi?"checked":""}>Wi-Fi включён</label>`:"";
    const access=node.type==="client"?`<label>Как подключено<select name="medium"><option value="wire">Кабелем</option><option value="wifi" ${node.medium==="wifi"?"selected":""}>По Wi-Fi</option></select></label>
      <label>Точка доступа<select name="ap"><option value="">Не выбрана</option>${network.devices.filter(H.radio).map(ap=>`<option value="${ap.id}" ${ap.id===node.ap?"selected":""}>${esc(ap.ssid)} · ${esc(ap.name)}</option>`).join("")}</select></label>`:"";
    inspector.innerHTML=`<form id="home-device-form"><p>${H.hardware[node.type].label} · свободно портов: ${H.freePorts(network,node).length}</p>
      <label>Название<input name="name" maxlength="36" required value="${esc(node.name)}"></label>${wifi}${access}
      ${node.type==="router"?`<label class="home-checkbox"><input type="checkbox" name="dhcp" ${node.dhcp?"checked":""}>Выдавать адреса автоматически (DHCP)</label>`:""}
      ${node.type==="internet"?`<label class="home-checkbox"><input type="checkbox" name="online" ${node.online?"checked":""}>Линия провайдера работает</label>`:""}
      <div class="home-actions"><button class="primary" type="submit">Сохранить</button><button data-home-remove type="button">Удалить</button></div>
      </form>${linkIndex}`;
  }

  function report(result) {
    const out=get("home-results");
    if(!checked) {out.innerHTML='<p class="home-idle">Нажми «Проверить сеть», чтобы получить результат для каждого устройства.</p>';return;}
    if(!result.clients.length) {out.innerHTML='<p class="home-idle">Добавь хотя бы одно конечное устройство.</p>';return;}
    out.innerHTML=`<div class="home-report">${result.clients.map(row=>`<article class="home-check-row">
      <div><h4>${esc(row.device.name)}</h4><div class="home-badges"><span class="${row.local?"pass":"fail"}">Локальная сеть · ${row.local?"готова":"недоступна"}</span><span class="${row.online?"pass":"fail"}">Интернет · ${row.online?"доступен":"недоступен"}</span></div><p>${esc(row.reason)}</p></div>
      <button type="button" data-home-result="${row.device.id}">${row.path?"Показать путь":"Показать на схеме"}</button></article>`).join("")}</div>
      ${result.cableIssues.size?`<p class="home-errors">${[...new Set(result.cableIssues.values())].map(esc).join(" ")}</p>`:""}`;
  }

  function render() {
    const result=H.analyze(network);
    draw(result);detail();report(result);
    get("home-connect").setAttribute("aria-pressed",connecting);
    get("home-connect").textContent=connecting?"Отменить соединение":"Соединить кабелем";
    get("home-connect").disabled=network.devices.length<2;
    get("home-undo").disabled=!history.length;
    get("home-copy-ethernet").disabled=!network.devices.length;
    get("home-tools").querySelectorAll("button").forEach(button=>button.disabled=network.devices.length>=H.maxDevices);
  }

  get("home-copy-ethernet").onclick=()=>document.dispatchEvent(new CustomEvent("ethernet-calculation:import", {
    detail: EthernetGraph.fromBuilder(network, true)
  }));

  get("home-tools").innerHTML=Object.entries(H.hardware).map(([type,item])=>`<button type="button" data-home-add="${type}">${icon(type)}<span>${item.label}</span><b>+</b></button>`).join("");
  get("home-tools").onclick=event=>{
    const button=event.target.closest("[data-home-add]");
    if(!button||network.devices.length>=H.maxDevices) return;
    const type=button.dataset.homeAdd,id=counter(network.devices);
    const label=H.hardware[type].label;
    let suffix=1;
    while(network.devices.some(node=>node.name===`${label} ${suffix}`)) suffix++;
    const slots=Array.from({length:16},(_,i)=>[100+(i%4)*195,66+Math.floor(i/4)*91]);
    const [x,y]=slots.find(([x,y])=>network.devices.every(node=>Math.hypot(node.x-x,node.y-y)>90))??[402,195];
    remember();
    network.devices.push(H.device(id,type,`${label} ${suffix}`,x,y));
    selected={kind:"device",id};
    change("Устройство добавлено.");
  };

  function connect(a,b) {
    if(network.links.length>=H.maxLinks) {message("Достигнут предел соединений.");return;}
    const port=(node,peer)=>{
      const free=H.freePorts(network,node);
      if(node.type==="router") return peer.type==="internet"?free.find(item=>item==="WAN"):free.find(item=>item!=="WAN");
      return free[0];
    };
    const left=byId(a),right=byId(b);
    const portA=port(left,right),portB=port(right,left);
    if(!portA||!portB) {message(`У «${(!portA?left:right).name}» нет подходящего свободного порта.`);return;}
    remember();
    const id=counter(network.links);
    network.links.push({id,a,b,portA,portB,enabled:true});
    first=null;connecting=false;selected={kind:"wire",id};
    change(`Соединено: ${left.name} · ${portA} ↔ ${right.name} · ${portB}.`);
  }

  get("home-connect").onclick=()=>{
    connecting=!connecting;first=null;render();
    message(connecting?"Кликни по первому устройству на схеме.":"");
  };
  function selectNode(id) {
    if(!connecting) {choose("device",id);return;}
    if(first===null||first===id) {first=id;render();message("Теперь кликни по второму устройству.");return;}
    connect(first,id);
  }
  function diagramAction(event) {
    const target=event.target.closest("[data-home-device],[data-home-link]");
    if(!target) return;
    if(target.dataset.homeDevice) selectNode(Number(target.dataset.homeDevice));
    else choose("wire",Number(target.dataset.homeLink));
  }

  let drag=null, ignoreClick=false;
  const graphPoint=event=>{
    const svg=canvas.querySelector("svg"), matrix=svg?.getScreenCTM();
    if(!matrix) return null;
    const p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
    return p.matrixTransform(matrix.inverse());
  };
  function move(node,x,y) {
    const {width,height}=H.canvasSize(network);
    node.x=Math.round(Math.max(54,Math.min(width-54,x)));node.y=Math.round(Math.max(52,Math.min(height-66,y)));
    canvas.querySelector(`[data-home-device="${node.id}"]`)?.setAttribute("transform",`translate(${node.x} ${node.y})`);
    for(const link of network.links) {
      const end=link.a===node.id?1:link.b===node.id?2:0;
      if(end) for(const line of canvas.querySelectorAll(`[data-home-link="${link.id}"] line`)) {
        line.setAttribute("x"+end,node.x);line.setAttribute("y"+end,node.y);
      }
    }
    for(const [attribute,end] of [["radio",1],["ap",2]]) for(const line of canvas.querySelectorAll(`[data-${attribute==="radio"?"home-radio":"ap"}="${node.id}"]`)) {
      line.setAttribute("x"+end,node.x);line.setAttribute("y"+end,node.y);
    }
  }
  canvas.addEventListener("pointerdown",event=>{
    const item=event.target.closest("[data-home-device]");
    if(connecting||!item||event.button!==0||!event.isPrimary) return;
    const node=byId(Number(item.dataset.homeDevice)),point=graphPoint(event);
    if(point) {ignoreClick=false;drag={node,id:event.pointerId,x:point.x,y:point.y,ox:node.x-point.x,oy:node.y-point.y};}
  });
  canvas.addEventListener("pointermove",event=>{
    if(!drag||drag.id!==event.pointerId) return;
    const point=graphPoint(event);
    if(!point) return;
    if(!drag.moved) {
      if(Math.hypot(point.x-drag.x,point.y-drag.y)<5) return;
      drag.moved=true;remember();
      canvas.setPointerCapture(event.pointerId);
    }
    move(drag.node,point.x+drag.ox,point.y+drag.oy);
  });
  function endDrag(event) {
    if(!drag||drag.id!==event.pointerId) return;
    if(drag.moved) {
      if(canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      ignoreClick=event.type==="pointerup";save();
    }
    drag=null;
  }
  canvas.addEventListener("pointerup",endDrag);
  canvas.addEventListener("pointercancel",endDrag);
  canvas.addEventListener("pointerleave",event=>{if(drag&&!drag.moved) endDrag(event);});
  canvas.onclick=event=>{if(ignoreClick){ignoreClick=false;return;}diagramAction(event);};
  canvas.onkeydown=event=>{
    const item=event.target.closest("[data-home-device],[data-home-link]");
    if(!item) return;
    if(["Enter"," "].includes(event.key)) {event.preventDefault();diagramAction(event);return;}
    const vectors={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    const delta=vectors[event.key],node=byId(Number(item.dataset.homeDevice));
    if(!delta||!node||connecting) return;
    event.preventDefault();remember();move(node,node.x+delta[0]*10,node.y+delta[1]*10);save();
  };

  inspector.onclick=event=>{
    const pick=event.target.closest("[data-home-link-select]");
    if(pick) {choose("wire",Number(pick.dataset.homeLinkSelect));return;}
    if(!event.target.closest("[data-home-remove]")||!selected) return;
    remember(); const {kind,id}=selected;
    if(kind==="wire") network.links=network.links.filter(link=>link.id!==id);
    else {
      network.devices=network.devices.filter(node=>node.id!==id);
      network.links=network.links.filter(link=>link.a!==id&&link.b!==id);
      for(const node of network.devices) if(node.ap===id) node.ap=null;
    }
    selected=null;first=null;change("Элемент удалён. Его можно вернуть кнопкой «Отменить».");
  };
  inspector.onsubmit=event=>{
    event.preventDefault();
    if(!selected) return;
    const fields=new FormData(event.target);
    if(event.target.id==="home-cable-form") {
      const link=network.links.find(item=>item.id===selected.id);
      if(!link) return;
      remember();link.portA=fields.get("portA");link.portB=fields.get("portB");link.enabled=fields.has("enabled");
    } else {
      const node=byId(selected.id);
      if(!node) return;
      const name=String(fields.get("name")??"").trim(),ssid=String(fields.get("ssid")??"").trim();
      if(!name||(H.radio(node)&&!ssid)){message("Укажи название устройства и, если нужно, SSID.");return;}
      remember();node.name=name;
      if(H.radio(node)) {node.ssid=ssid;node.wifi=fields.has("wifi");}
      if(node.type==="router") node.dhcp=fields.has("dhcp");
      if(node.type==="internet") node.online=fields.has("online");
      if(node.type==="client") {node.medium=fields.get("medium");node.ap=Number(fields.get("ap"))||null;}
    }
    change("Настройки сохранены.");
  };
  get("home-check").onclick=()=>{checked=true;render();};
  get("home-results").onclick=event=>{
    const pick=event.target.closest("[data-home-result]");
    if(!pick) return;
    focusClient=Number(pick.dataset.homeResult);
    choose("device",focusClient);
    canvas.scrollIntoView({block:"nearest"});
  };

  function replace(next,note) {
    remember();network=next;selected=null;first=null;connecting=false;focusClient=null;checked=false;change(note);
  }
  document.addEventListener("network-builder:import",event=>{
    if(event.detail.destination!=="home") return;
    replace(H.fromCalculation(event.detail),"Копия из расчёта Ethernet открыта. Предыдущую схему можно вернуть кнопкой «Отменить».");
    get("mode-topology").click();
    showHome(true);
    canvas.scrollTo(0,0);
    get("home-simple").focus();
  });
  get("home-demo").onclick=()=>replace(H.demo(),"Пример загружен. Исходную схему можно вернуть кнопкой «Отменить».");
  get("home-empty").onclick=()=>replace({version:1,devices:[],links:[]},"Создана пустая схема.");
  get("home-undo").onclick=()=>{
    if(!history.length) return;
    network=history.pop();selected=null;first=null;connecting=false;focusClient=null;change("Последнее изменение отменено.");
  };
  get("home-export").onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(network,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="home-network.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const file=get("home-file");
  file.parentElement.onkeydown=event=>{if(["Enter"," "].includes(event.key)){event.preventDefault();file.click();}};
  file.onchange=async()=>{
    const item=file.files?.[0];file.value="";
    if(!item) return;
    try {
      if(item.size>100000) throw Error("Файл схемы слишком большой.");
      replace(H.validate(JSON.parse(await item.text())),"Схема открыта.");
    } catch(error) {message(error instanceof SyntaxError?"Файл не является корректным JSON.":error.message);}
  };
  render();
})();
