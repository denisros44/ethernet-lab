"use strict";

(() => {
  const {switches,vlans,hosts,members,tree,path,audit} = FailureLab;
  const get = id => document.getElementById(id);
  const roots = {A:"SW1",B:"SW1"};
  const disabled = new Set();
  const positions = {SW1:[155,78],SW2:[485,78],SW3:[485,253],SW4:[155,253]};
  const statusNames = {forward:"Передача",blocked:"Резерв STP",down:"Отключена"};
  let activeVlan = "A";
  let auditVisible = false;

  function setMode(fail) {
    get("failure-mode").hidden = !fail;
    get("ethernet-mode").hidden = fail;
    get("mode-failure").setAttribute("aria-pressed",String(fail));
    get("mode-ethernet").setAttribute("aria-pressed",String(!fail));
  }
  get("mode-failure").onclick = () => setMode(true);
  get("mode-ethernet").onclick = () => setMode(false);
  const label = host => `${host.id} · VLAN ${vlans[host.vlan]}`;
  function options() {
    return hosts.map((host,i) => `<option value="${i}">${label(host)}</option>`).join("");
  }
  const from = get("failure-from");
  const to = get("failure-to");
  from.innerHTML = to.innerHTML = options();
  from.value = "0";
  to.value = "2";

  function renderDiagram(result, route, start, end) {
    const lines = result.edges.map(edge => {
      const [x1,y1] = positions[edge.a];
      const [x2,y2] = positions[edge.b];
      const used = route?.edges.includes(edge.id);
      return edge.members.map((id,index) => {
        const d = edge.members.length>1 ? (index===0 ? -8 : 8) : 0;
        const state = disabled.has(id) ? "down" : used ? "used" : edge.state;
        return `<line x1="${x1}" y1="${y1+d}" x2="${x2}" y2="${y2+d}" class="${state}"><title>${members.find(m=>m.id===id).label}</title></line>`;
      }).join("");
    }).join("");

    const equipment = switches.map((sw,index) => {
      const [x,y] = positions[sw];
      const isRoot = result.root[sw] === sw;
      const isOutside = index<2;
      const hostY = y + (isOutside ? -50 : 50);
      return `<path class="host-wire" d="M${x},${y}V${hostY}"/>
        <rect class="switch-box ${isRoot?"root":""}" x="${x-39}" y="${y-18}" width="78" height="36" rx="8"/>
        <text class="switch-label" x="${x}" y="${y+5}" text-anchor="middle">${sw}</text>
        <rect class="host-box ${start.sw===sw || end.sw===sw?"selected-host":""}" x="${x-35}" y="${hostY-12}" width="70" height="24" rx="6"/>
        <text class="host-label" x="${x}" y="${hostY+4}" text-anchor="middle">ПК ${activeVlan}${index+1}</text>
        ${isRoot?`<text class="root-label" x="${x}" y="${y+(isOutside?33:-27)}" text-anchor="middle">ROOT</text>`:""}`;
    }).join("");
    get("failure-diagram").innerHTML = `<svg viewBox="0 0 640 332" role="img" aria-label="Сеть из четырёх коммутаторов, VLAN ${vlans[activeVlan]}">
      <g class="links-svg">${lines}</g>${equipment}
      <text class="channel-label" x="320" y="283" text-anchor="middle">Port-channel 1</text>
      </svg>`;
  }

  function renderMatrix(result) {
    const group = hosts.filter(host => host.vlan === activeVlan);
    get("failure-matrix").innerHTML = `<table><thead><tr><th>Откуда / куда</th>${group.map(h=>`<th>${h.id}</th>`).join("")}</tr></thead>
      <tbody>${group.map(source => `<tr><th scope="row">${source.id}</th>${group.map(target => {
        if (source===target) return '<td>—</td>';
        return path(result,source,target) ? '<td class="fail-ok">Есть</td>' : '<td class="fail-lost">Нет</td>';
      }).join("")}</tr>`).join("")}</tbody></table>
      <p class="matrix-note">Между VLAN 757 и 480 связи по L2 нет.</p>`;
  }

  function renderAudit() {
    if (!auditVisible) return;
    get("failure-audit-results").innerHTML = `<table><thead><tr><th>Отключённая линия</th><th>Потеряли связь</th><th>Сменили путь</th><th>Линии Port-channel</th><th>Сценарий</th></tr></thead>
      <tbody>${audit(roots).map(row=>`<tr><th scope="row">${row.label}</th><td>${row.lost.length ? row.lost.join(", ") : "0 из 12 пар"}</td><td>${row.changed} из 12</td><td>${row.lag} из 2</td><td><button type="button" data-audit="${row.id}" aria-label="Применить отказ ${row.label}">Применить</button></td></tr>`).join("")}</tbody></table>`;
  }

  function render() {
    const start = hosts[Number(from.value)];
    const end = hosts[Number(to.value)];
    const preferred = roots[activeVlan];
    const current = tree(disabled,preferred);
    const baseline = tree(new Set(),preferred);
    const filtered = start.vlan===end.vlan;
    const before = filtered ? path(tree(new Set(),roots[start.vlan]),start,end) : null;
    const after = filtered ? path(tree(disabled,roots[start.vlan]),start,end) : null;
    const lag = current.edges.find(edge => edge.id === "34").active.length;
    const sameHost = start===end;
    const route = start.vlan===activeVlan ? after : null;
    renderDiagram(current,route,start,end);
    renderMatrix(current);
    get("failure-links").innerHTML = members.map(item => {
      const edge = current.edges.find(link => link.members.includes(item.id));
      const isOff = disabled.has(item.id);
      const status = isOff ? "down" : edge.state;
      return `<button type="button" class="fail-link" data-member="${item.id}" aria-pressed="${isOff}">
        <span>${item.label}</span><small class="${status}">${statusNames[status]}</small></button>`;
    }).join("");
    const description = sameHost ? "Выберите два разных ПК." : !filtered ? "ПК находятся в разных VLAN." :
      !after ? "После отказов путь между ПК отсутствует." :
      before?.edges.join() === after.edges.join() ? "Маршрут сохранился." : "STP перестроил маршрут.";
    get("failure-summary").innerHTML = `<article class="panel metric ${sameHost?"":after?"good":"bad"}"><span>Связь выбранной пары</span><strong>${sameHost?"Один ПК":after?"Доступна":"Недоступна"}</strong><small>${description}</small></article>
      <article class="panel metric"><span>Port-channel 1 · SW3–SW4</span><strong>${lag} из 2</strong><small>Рабочих физических линий</small></article>
      <article class="panel metric"><span>VLAN ${vlans[activeVlan]} · STP</span><strong>${preferred}</strong><small>Корневой мост основной компоненты</small></article>`;
    const readable = item => sameHost ? "Выберите разные ПК." : item ? [start.id,...item.nodes,end.id].join(" → ") : "Путь отсутствует";
    get("failure-paths").innerHTML = `<dl class="fail-paths"><div><dt>До</dt><dd>${readable(before)}</dd></div><div><dt>После</dt><dd>${readable(after)}</dd></div></dl>`;
    get("failure-roles").innerHTML = `<table><thead><tr><th>Логическая линия</th><th>Первый порт</th><th>Второй порт</th><th>После сходимости</th></tr></thead><tbody>
      ${current.edges.map(edge=>`<tr><th scope="row">${edge.a}–${edge.b}${edge.id==='34'?" · Po1":""}</th><td>${edge.a} · ${edge.roles[edge.a]}</td><td>${edge.b} · ${edge.roles[edge.b]}</td><td>${statusNames[edge.state]}${baseline.edges.find(e=>e.id===edge.id).state!==edge.state?" · изменилось":""}</td></tr>`).join("")}</tbody></table>`;
  }

  function setVlan(vlan) {
    activeVlan = vlan;
    get("failure-vlan").value = vlan;
    get("failure-root").value = roots[vlan];
  }
  get("failure-vlan").onchange = e => {
    setVlan(e.target.value);
    const first = e.target.value==="A" ? 0 : 4;
    from.value = String(first);
    to.value = String(first+2);
    render();
  };
  get("failure-root").onchange = e => { roots[activeVlan]=e.target.value; render(); renderAudit(); };
  from.onchange = () => { setVlan(hosts[Number(from.value)].vlan); render(); };
  to.onchange = render;
  get("failure-links").onclick = event => {
    const button = event.target.closest("[data-member]");
    if (!button) return;
    const id = button.dataset.member;
    if (disabled.has(id)) disabled.delete(id);
    else disabled.add(id);
    render();
    get("failure-links").querySelector(`[data-member="${id}"]`).focus();
  };
  get("failure-reset").onclick = () => { disabled.clear(); render(); };
  get("failure-audit").onclick = () => { auditVisible=true; renderAudit(); };
  get("failure-audit-results").onclick = event => {
    const button = event.target.closest("[data-audit]");
    if (!button) return;
    disabled.clear();
    disabled.add(button.dataset.audit);
    render();
    get("failure-summary").scrollIntoView({block:"nearest"});
  };

  render();
  setMode(location.hash === "#failures");
})();
