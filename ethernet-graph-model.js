"use strict";

const EthernetGraph = (() => {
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
      return segmentIssues(link, terminal).map(message => `${link.id}: ${message}`);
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

  function analyze(devices, links, margin) {
    const switches = new Map(devices.filter(device => device.type === "switch").map(device => [device.id, device]));
    if (!switches.size) return analyzePaths(devices, links, margin);

    // Each switch port terminates its own shared Ethernet segment.
    const endpoints = devices.filter(device => !switches.has(device.id));
    const portId = (id, link, side) => {
      const device = switches.get(id);
      if (!device) return id;
      const port = {
        id: `${link.id}:${side}`,
        deviceId: id,
        type: "pc",
        name: `${device.name} / порт ${link.id}`
      };
      endpoints.push(port);
      return port.id;
    };
    const segments = links.map(link => ({...link, a: portId(link.a, link, "a"), b: portId(link.b, link, "b")}));
    const domains = analyzePaths(endpoints, segments, margin);
    const physical = analyzePaths(devices, links, margin, true);
    const pairs = domains.pairs.filter(pair => {
      if (pair.status !== "disconnected") return true;
      // Separate domains of a physically connected network are intentional.
      return pair.from.deviceId === undefined && pair.to.deviceId === undefined &&
        physical.componentOf.get(pair.from.id) !== physical.componentOf.get(pair.to.id);
    });
    return {pairs, cycles: physical.cycles, issues: domains.issues};
  }

  function violations(pair) {
    if (pair.status === "disconnected") return ["Нет пути"];
    if (pair.status === "cycle") return ["Петля"];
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
      const a = byId.get(link.a);
      const b = byId.get(link.b);
      const divide = divisions.has(link.id);
      const type = (divide || isSwitch(a) || isSwitch(b)) && link.type === "10BASE-FB" ? "10BASE-FL" : link.type;
      if (replacements.has(a.id)) recordPort(a, type);
      if (replacements.has(b.id)) recordPort(b, type);
      if (type !== link.type) changes.push({id: link.id, from: link.type, to: type, meters: link.meters});
      if (!divide) {
        cables.push({...link, type});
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
        {id: `${link.id}а`, a: a.id, b: device.id, type, meters: link.meters / 2},
        {id: `${link.id}б`, a: device.id, b: b.id, type, meters: link.meters / 2}
      );
    }
    return {devices: updatedDevices, links: cables, changes, ports};
  }

  function recommend(devices, links, margin) {
    const baseline = analyze(devices, links, margin);
    if (baseline.cycles.length || baseline.pairs.some(pair => pair.status === "disconnected") ||
      devices.some(device => !links.some(link => link.a === device.id || link.b === device.id))) {
      return {blocked: true};
    }
    const failed = baseline.pairs.filter(pair => violations(pair).length);
    const relevant = new Set(failed.flatMap(pair => pair.links.map(link => link.id)));
    const badCable = link => segmentIssues(link, false).length > 0;
    const eligible = links.filter(link => relevant.has(link.id) || badCable(link) ||
      (link.type === "10BASE-FB" && [link.a, link.b].some(id => devices.some(device => device.id === id && device.type !== "hub"))));
    const severity = result => Math.max((result.pdv ?? 0) / limits.pdv, (result.pvv ?? 0) / limits.pvv);

    let cable = null;
    for (const link of eligible) {
      for (const type of Object.keys(media)) {
        if (type === link.type || media[type].max < link.meters) continue;
        const updated = links.map(item => item === link ? {...item, type} : item);
        const result = assess(devices, updated, margin);
        if (result && (!cable || severity(result) < severity(cable.result))) cable = {link, type, result};
      }
    }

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

  return {sample, analyze, violations, recommend, switchPlan};
})();
