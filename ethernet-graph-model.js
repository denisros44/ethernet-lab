"use strict";

const EthernetGraph = (() => {
  const isWired = link => link.kind !== "wifi";
  const isActiveCable = link => isWired(link) && link.enabled !== false && !link.inactiveForWifi;
  const needsParameters = link => !link.type || link.meters === null;
  const defaultScale = 10;

  function cableIssues(link, terminal) {
    if (!isActiveCable(link)) return [];
    if (!link.type) return [link.meters === null ? "укажите тип среды и длину кабеля." : "укажите тип среды."];
    return segmentIssues(link, terminal);
  }

  function fromBuilder(network, home) {
    const nodes = home ? network.devices : network.nodes;
    const sourceDevices = new Map(nodes.map(node => [node.id, node]));
    const devices = nodes.map(({id, name, type, x, y, medium, ssid, wifi, dhcp, online, homeSettings, portCount, wifiVlan}, i) => ({
      id, name, type: type === "client" ? "pc" : type,
      x: Number.isFinite(x) ? Math.round(35 + x * 1.15) : 95 + (i % 5) * 170,
      y: Number.isFinite(y) ? Math.round(15 + y * 1.1) : 55 + Math.floor(i / 5) * 85,
      wifiOnly: home && type === "client" && medium === "wifi",
      ...(home ? {
        homeSettings: type === "client" ? {medium} : type === "router" ? {ssid, wifi, dhcp} :
          type === "ap" ? {ssid, wifi} : type === "internet" ? {online} : undefined
      } : {homeSettings: homeSettings && {...homeSettings}, l2Settings: {portCount, ssid, wifi, wifiVlan}})
    }));
    const portAt = (link, id) => {
      const number = link.jacks[id];
      return sourceDevices.get(id).type === "router" ? TopologyLab.portLabel(sourceDevices.get(id), number) : number;
    };
    const links = network.links.map(link => ({
      id: `S${link.id}`, a: link.a, b: link.b,
      type: link.ethernet?.type ?? null,
      meters: link.ethernet?.meters ?? null,
      autoLength: link.ethernet?.autoLength ?? true,
      autoType: link.ethernet?.autoType ?? true,
      portA: home ? link.portA : portAt(link, link.a),
      portB: home ? link.portB : portAt(link, link.b),
      l2Ports: !home && link.ports ? structuredClone(link.ports) : undefined,
      enabled: link.enabled !== false,
      inactiveForWifi: home && [link.a, link.b].some(id => sourceDevices.get(id).medium === "wifi")
    }));
    for (const node of nodes) {
      const accessPoint = home ? (node.medium === "wifi" ? node.ap : null) : node.wifiAp;
      const ap = sourceDevices.get(accessPoint);
      if (!ap) continue;
      links.push({id: `W${node.id}`, a: node.id, b: ap.id, kind: "wifi", type: null, meters: null, enabled: ap.wifi !== false});
    }
    return {devices, links};
  }

  function sample(number) {
    const layouts = {
      3: {
        hubs: [[426, 45], [155, 140], [562, 140], [155, 240], [426, 240], [697, 240]],
        pcs: [[155, 340], [426, 340], [697, 340]],
        links: [[1, 0, 1], [3, 0, 2], [4, 1, 3], [5, 2, 4], [6, 2, 5], [7, 3, 6], [8, 4, 7], [9, 5, 8]],
        hubNames: [1, 2, 4, 5, 6, 7],
        cables: [["-FL", 850], ["-FL", 850], ["-FB", 800], ["-FB", 800], ["-FB", 600], ["5", 480], ["2", 180], ["-T", 100]]
      },
      4: {
        hubs: [[492, 45], [291, 135], [783, 135], [103, 225], [289, 225], [475, 225], [783, 225], [475, 315]],
        pcs: [[103, 328], [289, 328], [475, 417], [783, 328]],
        links: [[1, 0, 1], [2, 0, 2], [3, 1, 3], [4, 1, 4], [5, 1, 5], [6, 2, 6], [7, 3, 8], [8, 4, 9], [9, 5, 7], [10, 6, 11], [11, 7, 10]],
        hubNames: [1, 2, 3, 4, 5, 6, 7, 8],
        cables: [["-FB", 1000], ["-FL", 600], ["-FB", 600], ["-FL", 500], ["-T", 95], ["2", 180], ["-T", 100], ["-T", 100], ["2", 185], ["-T", 100], ["-T", 100]]
      }
    };
    const {hubs, pcs, links, hubNames, cables} = layouts[number];
    const devices = [
      ...hubs.map(([x, y], i) => ({id: i + 1, type: "hub", name: `Концентратор ${hubNames[i]}`, x, y})),
      ...pcs.map(([x, y], i) => ({id: hubs.length + i + 1, type: "pc", name: `Узел ${i + 1}`, x, y}))
    ];
    return {
      devices,
      links: links.map(([id, a, b], i) => ({id: `S${id}`, a: a + 1, b: b + 1, type: `10BASE${cables[i][0]}`, meters: cables[i][1]}))
    };
  }

  function analyzePaths(devices, links, margin, connectivityOnly = false) {
    const byId = new Map(devices.map(device => [device.id, device]));
    const neighbors = new Map(devices.map(device => [device.id, []]));
    for (const link of links) {
      neighbors.get(link.a).push({peer: link.b, link});
      neighbors.get(link.b).push({peer: link.a, link});
    }

    function walk(start) {
      const via = new Map([[start, null]]);
      const queue = [start];
      for (let i = 0; i < queue.length; i++) {
        const node = queue[i];
        for (const {peer, link} of neighbors.get(node)) {
          if (via.has(peer)) continue;
          via.set(peer, {node, link});
          queue.push(peer);
        }
      }
      return via;
    }

    const componentOf = new Map();
    const cycles = [];
    for (const device of devices) {
      if (componentOf.has(device.id)) continue;
      const members = [...walk(device.id).keys()];
      const degreeSum = members.reduce((sum, id) => sum + neighbors.get(id).length, 0);
      const cyclic = degreeSum / 2 >= members.length;
      const component = {cyclic};
      members.forEach(id => componentOf.set(id, component));
      if (cyclic) cycles.push(members.find(id => byId.get(id).type === "hub") ?? device.id);
    }

    if (connectivityOnly) return {componentOf, cycles};
    const pcs = devices.filter(device => device.type === "pc");
    const issues = links.flatMap(link => {
      const terminal = byId.get(link.a).type === "pc" || byId.get(link.b).type === "pc";
      return cableIssues(link, terminal).map(message => `${link.id}: ${message}`);
    });
    const pairs = [];
    pcs.forEach((from, i) => {
      const component = componentOf.get(from.id);
      const via = walk(from.id);
      for (const to of pcs.slice(i + 1)) {
        const pair = {from, to, links: [], nodes: [], domain: component};
        pairs.push(pair);
        if (!via.has(to.id)) {
          pair.status = "disconnected";
          continue;
        }
        if (component.cyclic) {
          pair.status = "cycle";
          continue;
        }

        pair.nodes.push(to.id);
        for (let step = via.get(to.id); step; step = via.get(step.node)) {
          pair.links.push(step.link);
          pair.nodes.push(step.node);
        }
        pair.links.reverse();
        pair.nodes.reverse();
        if (pair.links.some(needsParameters)) {
          pair.status = "pending";
          continue;
        }
        if (pair.links.length === 1) {
          pair.status = "direct";
          pair.directIssues = segmentIssues(pair.links[0], true);
          continue;
        }
        pair.status = "calculated";
        pair.result = evaluate(pair.links, margin);
      }
    });

    return {pairs, cycles, issues};
  }

  function analyze(devices, allLinks, margin) {
    const links = allLinks.filter(isActiveCable);
    const wiredCount = new Map(devices.map(device => [device.id, 0]));
    for (const link of links) {
      wiredCount.set(link.a, wiredCount.get(link.a) + 1);
      wiredCount.set(link.b, wiredCount.get(link.b) + 1);
    }
    const wirelessDevices = new Set(allLinks.filter(link => !isWired(link)).map(link => link.a));
    const relevant = devices.filter(device => wiredCount.get(device.id) || (!device.wifiOnly && !wirelessDevices.has(device.id)));
    const boundaries = new Map(relevant.filter(device =>
      device.type !== "hub" && (device.type !== "pc" || wiredCount.get(device.id) > 1)
    ).map(device => [device.id, device]));
    if (!boundaries.size) return analyzePaths(relevant, links, margin);

    // Each wired port of a boundary device terminates a collision domain independently.
    const endpoints = relevant.filter(device => !boundaries.has(device.id));
    const portId = (id, link, side) => {
      const device = boundaries.get(id);
      if (!device) return id;
      const portLabel = side === "a" ? link.portA : link.portB;
      const port = {
        id: `${link.id}:${side}`,
        deviceId: id,
        type: "pc",
        name: `${device.name} / порт ${portLabel ?? link.id}`
      };
      endpoints.push(port);
      return port.id;
    };
    const segments = links.map(link => ({...link, a: portId(link.a, link, "a"), b: portId(link.b, link, "b")}));
    const domains = analyzePaths(endpoints, segments, margin);
    const physical = analyzePaths(relevant, links, margin, true);
    const pairs = domains.pairs.filter(pair => pair.status !== "disconnected");
    // Separate collision domains are intentional. Actual breaks are reported between PCs.
    const pcs = relevant.filter(device => device.type === "pc");
    pcs.forEach((from, i) => {
      for (const to of pcs.slice(i + 1)) {
        if (physical.componentOf.get(from.id) !== physical.componentOf.get(to.id)) {
          pairs.push({from, to, status: "disconnected", links: [], nodes: []});
        }
      }
    });
    return {pairs, cycles: physical.cycles, issues: domains.issues};
  }

  function violations(pair) {
    if (pair.status === "disconnected") return ["Нет пути"];
    if (pair.status === "cycle") return ["Петля"];
    if (pair.status === "pending") return ["Параметры кабеля"];
    if (pair.status === "direct") return pair.directIssues.length ? ["Параметры сегмента"] : [];
    const {pdv, pvv, issues} = pair.result;
    return [
      ...(pdv > limits.pdv ? ["PDV"] : []),
      ...(pvv > limits.pvv ? ["PVV"] : []),
      ...(issues.length ? ["Параметры сегмента"] : [])
    ];
  }

  function assess(devices, links, margin) {
    const report = analyze(devices, links, margin);
    if (report.issues.length || report.cycles.length) return null;
    const {pairs} = report;
    if (!pairs.length || pairs.some(pair => violations(pair).length)) return null;
    const checked = pairs.filter(pair => pair.result);
    const domains = new Map();
    for (const pair of pairs) {
      if (!domains.has(pair.domain)) domains.set(pair.domain, {pdv: null, pvv: null, devices: new Map()});
      const domain = domains.get(pair.domain);
      domain.devices.set(pair.from.id, pair.from.name);
      domain.devices.set(pair.to.id, pair.to.name);
      if (pair.result) {
        domain.pdv = Math.max(domain.pdv ?? 0, pair.result.pdv);
        domain.pvv = Math.max(domain.pvv ?? 0, pair.result.pvv);
      }
    }
    return {
      pairs: pairs.length,
      domains: [...domains.values()],
      pdv: checked.length ? Math.max(...checked.map(pair => pair.result.pdv)) : null,
      pvv: checked.length ? Math.max(...checked.map(pair => pair.result.pvv)) : null
    };
  }

  const severity = result => Math.max((result.pdv ?? 0) / limits.pdv, (result.pvv ?? 0) / limits.pvv);

  function bestCableReplacement(devices, links, margin, eligible, types) {
    let best = null;
    for (const link of eligible) {
      for (const type of types) {
        if (type === link.type || media[type].max < link.meters) continue;
        const updated = links.map(item => item === link ? {...item, type} : item);
        const result = assess(devices, updated, margin);
        if (result && (!best || severity(result) < severity(best.result))) best = {link, type, result};
      }
    }
    return best;
  }

  function estimateCables(devices, links, scale, margin, preserveExisting = false) {
    const positions = new Map(devices.map(device => [device.id, device]));
    const adjustableTypes = new Set();
    const updated = links.map(link => {
      const estimateLength = link.autoLength && (!preserveExisting || link.meters === null);
      const chooseType = link.autoType && (!preserveExisting || !link.type || estimateLength);
      if (!estimateLength && !chooseType) return link;
      const a = positions.get(link.a);
      const b = positions.get(link.b);
      if (chooseType) adjustableTypes.add(link.id);
      const meters = estimateLength ? Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) * scale / 100)) : link.meters;
      const type = chooseType
        ? meters > media["10BASE-T"].max ? "10BASE-FL" : "10BASE-T"
        : link.type;
      return {...link, meters, type};
    });

    const report = analyze(devices, updated, margin);
    if (report.cycles.length || report.pairs.some(pair => pair.status === "disconnected")) return updated;
    const failed = new Set(report.pairs.filter(pair => violations(pair).length).flatMap(pair => pair.links.map(link => link.id)));
    const eligible = updated.filter(link => adjustableTypes.has(link.id) && isActiveCable(link) && failed.has(link.id));
    const repair = bestCableReplacement(devices, updated, margin, eligible, ["10BASE-T", "10BASE-FL", "10BASE-FB"]);
    return repair ? updated.map(link => link === repair.link ? {...link, type: repair.type} : link) : updated;
  }

  function switchPlan(devices, links, steps) {
    const replacements = new Set(steps.filter(step => step.hub).map(step => step.hub.id));
    const divisions = new Set(steps.filter(step => step.link).map(step => step.link.id));
    const isSwitch = device => device.type === "switch" || replacements.has(device.id);
    const byId = new Map(devices.map(device => [device.id, device]));
    const updatedDevices = devices.map(device => replacements.has(device.id)
      ? {...device, type: "switch", name: device.name.replace(/^Концентратор(?= |$)/, "Коммутатор")}
      : device);
    let nextId = Math.max(0, ...devices.map(device => device.id)) + 1;
    const cables = [];
    const changes = [];
    const ports = new Map();
    const recordPort = ({id, name}, cable) => {
      const {interfaces} = ports.get(id) ?? {interfaces: []};
      interfaces.push(cable);
      ports.set(id, {name, interfaces});
    };
    for (const link of links) {
      if (!isActiveCable(link)) {
        cables.push(link);
        continue;
      }
      const a = byId.get(link.a);
      const b = byId.get(link.b);
      const divide = divisions.has(link.id);
      const type = (divide || isSwitch(a) || isSwitch(b)) && link.type === "10BASE-FB" ? "10BASE-FL" : link.type;
      if (replacements.has(a.id)) recordPort(a, type);
      if (replacements.has(b.id)) recordPort(b, type);
      if (type !== link.type) changes.push({id: link.id, from: link.type, to: type, meters: link.meters});
      if (!divide) {
        cables.push(type === link.type ? link : {...link, type, autoType: false});
        continue;
      }
      const device = {
        id: nextId++, name: `Коммутатор на ${link.id}`, type: "switch",
        x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2)
      };
      updatedDevices.push(device);
      recordPort(device, type);
      recordPort(device, type);
      cables.push(
        {id: `${link.id}а`, a: a.id, b: device.id, portA: link.portA, type, meters: link.meters / 2},
        {id: `${link.id}б`, a: device.id, b: b.id, portB: link.portB, type, meters: link.meters / 2}
      );
    }
    return {devices: updatedDevices, links: cables, changes, ports};
  }

  function recommend(devices, links, margin) {
    const active = links.filter(isActiveCable);
    if (active.some(needsParameters)) return {missingParameters: true};
    const baseline = analyze(devices, links, margin);
    if (baseline.cycles.length || baseline.pairs.some(pair => pair.status === "disconnected")) {
      return {blocked: true};
    }
    const failed = baseline.pairs.filter(pair => violations(pair).length);
    const relevant = new Set(failed.flatMap(pair => pair.links.map(link => link.id)));
    const badCable = link => segmentIssues(link, false).length > 0;
    const eligible = active.filter(link => relevant.has(link.id) || badCable(link) ||
      (link.type === "10BASE-FB" && [link.a, link.b].some(id => devices.some(device => device.id === id && device.type !== "hub"))));
    const cable = bestCableReplacement(devices, links, margin, eligible, Object.keys(media));

    const pilots = [
      ...devices.filter(device => device.type === "hub" && eligible.some(link => link.a === device.id || link.b === device.id)).map(hub => ({hub})),
      ...eligible.map(link => ({link}))
    ];
    let switches = null;
    const consider = steps => {
      const plan = switchPlan(devices, links, steps);
      const result = assess(plan.devices, plan.links, margin);
      if (!result) return;
      const score = plan.changes.length + steps.filter(step => step.link).length;
      if (!switches || score < switches.score || (score === switches.score && severity(result) < severity(switches.result))) {
        switches = {steps, plan, score, result};
      }
    };
    pilots.forEach(step => consider([step]));
    if (!switches) {
      pilots.forEach((step, i) => {
        for (let j = i + 1; j < pilots.length; j++) consider([step, pilots[j]]);
      });
    }
    return {cable, switches};
  }

  return {sample, analyze, violations, recommend, switchPlan, fromBuilder, isWired, isActiveCable, cableIssues, estimateCables, defaultScale};
})();
