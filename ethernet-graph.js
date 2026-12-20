"use strict";

(() => {
  const get = id => document.getElementById(id);
  const canvas = get("eg-canvas");
  const hint = get("eg-hint");
  const pairsTable = get("eg-pairs");
  const details = get("eg-details");
  const svgNS = "http://www.w3.org/2000/svg";
  const defaultHint = "Перетащите устройства по сетке. Кнопка «Соединить» позволяет связать два устройства.";
  const deviceLabels = {pc: "ПК", hub: "Концентратор", switch: "Коммутатор"};
  let {devices, links} = EthernetGraph.sample(4);
  let nextDevice = 13;
  let nextLink = 12;
  let margin = 0;
  let selected = null;
  let chosenPair = "";
  let connecting = false;
  let origin = null;
  let drag = null;
  let ignorePointerClick = false;
  let activePair;
  let nodeViolations = new Map();
  let adviceKey = "";
  let nodeButtons = new Map();
  let wireElements = new Map();

  function element(tag, content = "", className = "") {
    const node = document.createElement(tag);
    node.textContent = content;
    node.className = className;
    return node;
  }

  function button(content, className = "") {
    const node = element("button", content, className);
    node.type = "button";
    return node;
  }

  function setMode(branch) {
    get("eg-panel").hidden = !branch;
    get("ethernet-linear").hidden = branch;
    get("eg-branch").setAttribute("aria-pressed", String(branch));
    get("eg-linear").setAttribute("aria-pressed", String(!branch));
  }

  function layout() {
    const width = Math.max(900, ...devices.map(device => device.x + 98));
    const height = Math.max(475, ...devices.map(device => device.y + 48));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const deviceById = new Map(devices.map(device => [device.id, device]));
    for (const device of devices) {
      const node = nodeButtons.get(device.id);
      node.style.left = `${device.x}px`;
      node.style.top = `${device.y}px`;
    }
    for (const link of links) {
      const start = deviceById.get(link.a);
      const end = deviceById.get(link.b);
      const {line, label} = wireElements.get(link.id);
      line.setAttribute("x1", start.x);
      line.setAttribute("y1", start.y);
      line.setAttribute("x2", end.x);
      line.setAttribute("y2", end.y);
      label.style.left = `${(start.x + end.x) / 2}px`;
      label.style.top = `${(start.y + end.y) / 2}px`;
    }
  }

  function renderCanvas() {
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("aria-hidden", "true");
    const path = new Set(activePair?.links.map(link => link.id));
    const devicesById = new Map(devices.map(device => [device.id, device]));
    const labels = [];
    nodeButtons = new Map();
    wireElements = new Map();
    for (const link of links) {
      const line = document.createElementNS(svgNS, "line");
      line.classList.toggle("eg-route", path.has(link.id));
      line.classList.toggle("eg-picked", selected === link);
      const label = button(`${link.id} · ${fmt(Number.isFinite(link.meters) ? link.meters : null)} м`, "eg-wire");
      label.dataset.link = link.id;
      label.setAttribute("aria-label", `Сегмент ${link.id} · ${link.type} · ${label.textContent.split(" · ")[1]}`);
      label.setAttribute("aria-pressed", String(selected === link));
      label.disabled = connecting;
      const terminal = devicesById.get(link.a).type !== "hub" || devicesById.get(link.b).type !== "hub";
      const issues = segmentIssues(link, terminal);
      if (issues.length) {
        line.classList.add("eg-invalid-wire");
        label.classList.add("eg-invalid");
        label.title = issues.join(" ");
        label.setAttribute("aria-description", label.title);
      }
      svg.append(line);
      labels.push(label);
      wireElements.set(link.id, {line, label});
    }
    for (const device of devices) {
      const node = button(device.name, `eg-node eg-${device.type}`);
      node.dataset.node = device.id;
      node.setAttribute("aria-pressed", String(selected === device || origin === device));
      const criteria = nodeViolations.get(device.id);
      if (criteria?.size) {
        const label = node.appendChild(element("small", [...criteria].join(" · ")));
        label.setAttribute("aria-hidden", "true");
        node.classList.add("eg-invalid");
        node.title = `Нарушения в путях узла: ${[...criteria].join(", ")}`;
        node.setAttribute("aria-description", node.title);
      }
      nodeButtons.set(device.id, node);
    }
    const empty = element("p", "Добавьте ПК и концентраторы кнопками над схемой.", "eg-empty");
    canvas.replaceChildren(svg, ...labels, ...nodeButtons.values(), ...(!devices.length ? [empty] : []));
    layout();
  }

  function pairKey(pair) {
    return JSON.stringify([pair.from.id, pair.to.id]);
  }

  function status(pair) {
    if (pair.status === "disconnected") return "Нет пути";
    if (pair.status === "cycle") return "Петля";
    if (pair.status === "direct") return pair.directIssues.length ? "Ошибка сегмента" : "Прямая линия";
    const criteria = EthernetGraph.violations(pair);
    return criteria.length ? `Нарушение: ${criteria.join(", ")}` : "Проходит";
  }

  function appendCells(row, values, tag = "td") {
    for (const value of values) row.append(element(tag, value));
  }

  function renderDetails(pair) {
    details.hidden = !pair;
    details.replaceChildren();
    if (!pair) return;
    details.append(element("h3", `${pair.from.name} ↔ ${pair.to.name}`));
    if (pair.nodes.length) {
      const names = new Map(devices.map(device => [device.id, device.name]));
      names.set(pair.from.id, pair.from.name);
      names.set(pair.to.id, pair.to.name);
      details.append(element("p", pair.nodes.map(id => names.get(id)).join(" → ")));
    }
    if (!pair.result) {
      const explanations = {
        disconnected: "Соедините компоненты схемы, чтобы появился путь между ПК.",
        cycle: "Уберите петлю в этой части схемы, чтобы определить путь через концентраторы.",
        direct: "Для прямого соединения проверяется среда и длина кабеля. PDV и PVV здесь считаются для путей с концентраторами."
      };
      details.append(element("p", explanations[pair.status]));
      return;
    }
    if (pair.result.issues.length) {
      details.append(element("p", pair.result.issues.map(issue => issue.text).join(" "), "eg-invalid"));
    }
    pair.result.routes.forEach((route, direction) => {
      const [from, to] = direction === 0 ? [pair.from, pair.to] : [pair.to, pair.from];
      const heading = element("h4", `${from.name} → ${to.name} · `);
      for (const [label, value, limit] of [["PDV", route.pdv, limits.pdv], ["PVV", route.pvv, limits.pvv]]) {
        const exceeded = value > limit;
        const caption = exceeded ? `${label} ${fmt(value)} > ${limit} (+${fmt(precise(value - limit))})` : `${label} ${fmt(value)}`;
        heading.append(element("span", caption, exceeded ? "eg-invalid" : ""), " ");
      }
      details.append(heading);
      const table = element("table");
      const header = table.createTHead().insertRow();
      appendCells(header, ["Сегмент", "Тип", "Длина, м", "Роль", "SDV", "SVV"], "th");
      const body = table.createTBody();
      for (const item of route.rows) {
        const link = pair.links[item.i];
        appendCells(body.insertRow(), [link.id, link.type, fmt(Number.isFinite(link.meters) ? link.meters : null), roleNames[item.role], fmt(item.delay), fmt(item.shrink)]);
      }
      const container = element("div", "", "table-wrap");
      container.append(table);
      details.append(container);
    });
  }

  function renderReport() {
    const {pairs, cycles, issues} = EthernetGraph.analyze(devices, links, margin);
    const switched = devices.some(device => device.type === "switch");
    const domains = new Set(pairs.filter(pair => pair.links.length).map(pair => pair.domain)).size;
    get("eg-report-title").textContent = switched ? "Проверка доменов коллизий" : "Проверка всех пар ПК";
    activePair = pairs.find(pair => pairKey(pair) === chosenPair);
    const calculated = pairs.filter(pair => pair.status === "calculated");
    const passed = calculated.filter(pair => pair.result.ok).length;
    const direct = pairs.filter(pair => pair.status === "direct" && !pair.directIssues.length).length;
    const complete = pairs.length > 0 && passed + direct === pairs.length && !issues.length && !cycles.length;
    const summary = get("eg-summary");
    summary.textContent = pairs.length
      ? [complete ? "Схема проходит." : "Схема не проходит проверку.", switched ? `Доменов с проверенными путями: ${domains}.` : "", `Пар: ${pairs.length}. По PDV/PVV прошли: ${passed} из ${calculated.length}.`, direct ? `Исправных прямых линий: ${direct}.` : ""].filter(Boolean).join(" ")
      : "Соедините конечные интерфейсы ПК или портов коммутатора.";
    const devicesById = new Map(devices.map(device => [device.id, device.name]));
    issues.unshift(...cycles.map(id => `Петля в компоненте с устройством «${devicesById.get(id)}».`));
    const list = get("eg-issues");
    list.hidden = !issues.length;
    list.replaceChildren(...issues.map(issue => element("li", issue)));
    pairsTable.hidden = !pairs.length;
    const rows = pairsTable.tBodies[0];
    rows.replaceChildren();
    nodeViolations = new Map();
    for (const pair of pairs) {
      const criteria = EthernetGraph.violations(pair);
      for (const device of [pair.from, pair.to]) {
        const id = device.deviceId ?? device.id;
        const current = nodeViolations.get(id) ?? new Set();
        criteria.forEach(item => current.add(item));
        nodeViolations.set(id, current);
      }
      const row = rows.insertRow();
      const open = button(`${pair.from.name} ↔ ${pair.to.name}`, "eg-pair");
      open.setAttribute("aria-pressed", String(pair === activePair));
      open.setAttribute("aria-controls", "eg-details");
      open.dataset.pair = pairKey(pair);
      row.insertCell().append(open);
      appendCells(row, [pair.links.length || "—", fmt(pair.result?.pdv ?? null), fmt(pair.result?.pvv ?? null), status(pair)]);
      if (criteria.includes("PDV")) row.cells[2].classList.add("eg-invalid");
      if (criteria.includes("PVV")) row.cells[3].classList.add("eg-invalid");
      if (criteria.length) row.cells[4].classList.add("eg-invalid");
    }
    get("eg-advice").hidden = !issues.length && !pairs.some(pair => EthernetGraph.violations(pair).length);
    const key = JSON.stringify([devices.map(({id, name, type}) => [id, name, type]), links, margin]);
    if (key !== adviceKey) {
      adviceKey = key;
      get("eg-advice-results").replaceChildren();
    }
    renderDetails(activePair);
  }

  function showRecommendations() {
    const output = get("eg-advice-results");
    const {blocked, cable, switches} = EthernetGraph.recommend(devices, links, margin);
    output.replaceChildren();
    if (blocked) {
      output.append(element("p", "Для подбора исправления сначала уберите петли и соедините узлы, между которыми нет пути."));
      return;
    }
    if (!cable && !switches) {
      output.append(element("p", "Замена одного кабеля и варианты с одним или двумя коммутаторами не дали полного прохождения при текущих длинах."));
      return;
    }
    const scores = result => `Проверено пар: ${result.pairs}. Максимумы PDV ${fmt(result.pdv)}, PVV ${fmt(result.pvv)} бит. инт.`;
    if (cable) {
      const applyCable = button("Применить исправление кабеля", "eg-apply");
      applyCable.onclick = () => {
        links = links.map(link => link.id === cable.link.id ? {...link, type: cable.type} : link);
        finishRepair(`Исправление применено: ${cable.link.id} переведён на ${cable.type}.`);
      };
      output.append(
        element("h4", "Достаточно заменить один кабель"),
        element("p", `${cable.link.id}: ${cable.link.type} → ${cable.type}. Длина остаётся ${fmt(cable.link.meters)} м. Нужны совместимые интерфейсы на обоих концах.`),
        element("p", scores(cable.result)),
        applyCable
      );
    }
    if (switches) {
      const {steps, plan, result} = switches;
      const stepsList = element("ul");
      for (const step of steps) {
        if (step.hub) {
          stepsList.append(element("li", `Замените «${step.hub.name}» на коммутатор.`));
        } else {
          const cableType = plan.changes.find(change => change.id === step.link.id)?.to ?? step.link.type;
          stepsList.append(element("li", `Установите коммутатор в середине ${step.link.id}. Получатся два участка ${cableType} по ${fmt(step.link.meters / 2)} м.`));
        }
      }
      for (const {id, from, to} of plan.changes) {
        stepsList.append(element("li", `${id}: замените ${from} на ${to} и используйте совместимые порты на обоих концах.`));
      }
      for (const {name, interfaces} of plan.ports.values()) {
        stepsList.append(element("li", `Порты для «${name}»: ${interfaces.join(", ")}.`));
      }
      const table = element("table");
      appendCells(table.createTHead().insertRow(), ["Конечные интерфейсы домена", "Макс. PDV", "Макс. PVV"], "th");
      const body = table.createTBody();
      for (const domain of result.domains) {
        appendCells(body.insertRow(), [[...domain.devices.values()].join(", "), fmt(domain.pdv), fmt(domain.pvv)]);
      }
      const domainTable = element("div", "", "table-wrap");
      domainTable.append(table);
      const applySwitches = button("Применить исправление с коммутатором", "eg-apply");
      applySwitches.onclick = () => {
        const updated = EthernetGraph.switchPlan(devices, links, steps);
        devices = updated.devices;
        links = updated.links;
        nextDevice = Math.max(nextDevice, ...devices.map(device => device.id + 1));
        finishRepair("Исправление применено. Схема пересчитана по доменам коллизий.");
      };
      output.append(
        element("h4", cable ? "Вариант с коммутатором" : "Рекомендуемое разделение сети"),
        stepsList,
        element("p", `Порты коммутатора считаются конечными интерфейсами своих доменов на 10 Мбит/с в полудуплексе. Проверено доменов: ${result.domains.length}. ${scores(result)}`),
        domainTable,
        applySwitches
      );
    }
  }

  function finishRepair(message) {
    selected = null;
    chosenPair = "";
    connecting = false;
    origin = null;
    hint.textContent = message;
    render();
    get("eg-summary").focus();
  }

  function renderSelection() {
    get("eg-connect").setAttribute("aria-pressed", String(connecting));
    get("eg-connect").disabled = devices.length < 2;
    get("eg-selection").hidden = !selected;
    get("eg-no-selection").hidden = !!selected;
    if (!selected) return;

    const isLink = "meters" in selected;
    get("eg-name-field").hidden = isLink;
    get("eg-link-fields").hidden = !isLink;
    get("eg-object").textContent = isLink ? `Сегмент ${selected.id}` : deviceLabels[selected.type];
    if (isLink) {
      get("eg-medium").value = selected.type;
      get("eg-length").value = Number.isFinite(selected.meters) ? selected.meters : "";
    } else {
      get("eg-name").value = selected.name;
    }
  }

  function render() {
    renderReport();
    renderCanvas();
    renderSelection();
  }

  function addDevice(type) {
    const id = nextDevice++;
    let position = 0;
    let x, y;
    do {
      x = 95 + (position % 5) * 170;
      y = 55 + Math.floor(position / 5) * 85;
      position++;
    } while (devices.some(device => Math.abs(device.x - x) < 144 && Math.abs(device.y - y) < 54));
    const baseName = deviceLabels[type];
    let number = 1;
    while (devices.some(device => device.name === `${baseName} ${number}`)) number++;
    selected = {id, type, name: `${baseName} ${number}`, x, y};
    devices.push(selected);
    connecting = false;
    origin = null;
    hint.textContent = defaultHint;
    render();
    nodeButtons.get(id).scrollIntoView({block: "nearest", inline: "nearest"});
  }

  function connectTo(device) {
    if (!origin || origin === device) {
      origin = device;
      hint.textContent = `Выберите второе устройство для «${device.name}».`;
      return;
    }
    const attached = (link, end) => link.a === end.id || link.b === end.id;
    if (links.some(link => attached(link, device) && attached(link, origin))) {
      hint.textContent = "Между этими устройствами уже есть сегмент. Выберите другое устройство.";
      return;
    }
    const occupied = [origin, device].find(end => end.type === "pc" && links.some(link => attached(link, end)));
    if (occupied) {
      hint.textContent = `«${occupied.name}» уже подключён. Для разветвления добавьте концентратор.`;
      origin = null;
      return;
    }
    selected = {id: `S${nextLink++}`, a: origin.id, b: device.id, type: "10BASE-T", meters: 50};
    links.push(selected);
    origin = null;
    connecting = false;
    hint.textContent = `Добавлен сегмент ${selected.id}. Укажите тип среды и длину.`;
  }

  function move(device, x, y) {
    device.x = Math.max(83, Math.round(x));
    device.y = Math.max(25, Math.round(y));
    layout();
  }

  get("eg-branch").onclick = () => setMode(true);
  get("eg-recommend").onclick = showRecommendations;
  get("eg-linear").onclick = () => setMode(false);
  get("eg-add-pc").onclick = () => addDevice("pc");
  get("eg-add-hub").onclick = () => addDevice("hub");
  get("eg-add-switch").onclick = () => addDevice("switch");
  get("eg-load").onclick = () => {
    const template = get("eg-template").value;
    ({devices, links} = template === "empty" ? {devices: [], links: []} : EthernetGraph.sample(template));
    nextDevice = devices.length + 1;
    nextLink = Math.max(0, ...links.map(link => Number(link.id.slice(1)))) + 1;
    selected = null;
    chosenPair = "";
    origin = null;
    connecting = false;
    hint.textContent = template === "empty" ? defaultHint : "Шаблон загружен. Укажите длину и тип среды каждого сегмента.";
    render();
    get("eg-scroll").scrollTo(0, 0);
  };
  get("eg-connect").onclick = () => {
    connecting = !connecting;
    origin = connecting && selected && "name" in selected ? selected : null;
    hint.textContent = connecting
      ? origin ? `Выберите второе устройство для «${origin.name}».` : "Выберите первое устройство."
      : defaultHint;
    renderCanvas();
    renderSelection();
  };
  canvas.onclick = event => {
    if (ignorePointerClick && event.detail) return;
    const node = event.target.closest("[data-node]");
    const wire = event.target.closest("[data-link]");
    if (node) {
      const device = devices.find(item => item.id === Number(node.dataset.node));
      if (connecting) connectTo(device);
      else selected = device;
      render();
      if (selected && "meters" in selected && !connecting) wireElements.get(selected.id).label.focus();
      else nodeButtons.get(device.id).focus();
    } else if (wire) {
      selected = links.find(link => link.id === wire.dataset.link);
      renderCanvas();
      renderSelection();
      wireElements.get(selected.id).label.focus();
    }
  };
  canvas.onpointerdown = event => {
    ignorePointerClick = false;
    const node = event.target.closest("[data-node]");
    if (!node || connecting || event.button !== 0) return;
    const device = devices.find(item => item.id === Number(node.dataset.node));
    drag = {device, pointer: event.pointerId, x: event.clientX - device.x, y: event.clientY - device.y};
  };
  window.addEventListener("pointermove", event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!ignorePointerClick && Math.hypot(x - drag.device.x, y - drag.device.y) < 4) return;
    ignorePointerClick = true;
    move(drag.device, x, y);
  });
  const endDrag = event => {
    if (drag?.pointer !== event.pointerId) return;
    if (ignorePointerClick) {
      selected = drag.device;
      renderCanvas();
      renderSelection();
    }
    drag = null;
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  canvas.onkeydown = event => {
    const node = event.target.closest("[data-node]");
    const offset = {ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12]}[event.key];
    if (!node || !offset || connecting) return;
    event.preventDefault();
    const device = devices.find(item => item.id === Number(node.dataset.node));
    move(device, device.x + offset[0], device.y + offset[1]);
  };
  get("eg-remove").onclick = () => {
    if ("meters" in selected) links = links.filter(link => link !== selected);
    else {
      links = links.filter(link => link.a !== selected.id && link.b !== selected.id);
      devices = devices.filter(device => device !== selected);
    }
    selected = null;
    origin = null;
    connecting = false;
    hint.textContent = defaultHint;
    render();
    get("eg-add-pc").focus();
  };
  get("eg-name").onchange = event => {
    selected.name = event.target.value.trim() || selected.name;
    render();
  };
  get("eg-medium").onchange = event => {
    selected.type = event.target.value;
    render();
  };
  get("eg-length").oninput = event => {
    selected.meters = event.target.valueAsNumber;
    renderReport();
    renderCanvas();
  };
  get("eg-margin").onchange = event => {
    margin = Number(event.target.value);
    renderReport();
    renderCanvas();
  };
  pairsTable.onclick = event => {
    const open = event.target.closest("[data-pair]");
    if (!open) return;
    chosenPair = open.dataset.pair;
    renderReport();
    renderCanvas();
    pairsTable.querySelector('[aria-pressed="true"]').focus();
  };

  get("eg-medium").replaceChildren(...Object.keys(media).map(type => new Option(type, type)));
  hint.textContent = defaultHint;
  render();
})();
