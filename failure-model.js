"use strict";

const FailureLab = (() => {
  const switches = ["SW1", "SW2", "SW3", "SW4"];
  const vlans = {A:757, B:480};
  const hosts = Object.keys(vlans).flatMap(vlan => switches.map((sw, index) => ({
    id: `ПК ${vlan}${index + 1}`, vlan, sw
  })));
  const links = [
    {id:"12", a:"SW1", b:"SW2", members:["12"]},
    {id:"23", a:"SW2", b:"SW3", members:["23"]},
    {id:"34", a:"SW3", b:"SW4", members:["34a", "34b"]},
    {id:"41", a:"SW4", b:"SW1", members:["41"]},
    {id:"13", a:"SW1", b:"SW3", members:["13"]}
  ];
  const members = links.flatMap(link => link.members.map(id => ({
    id, label:`${link.a}–${link.b}${link.members.length > 1 ? " · линия " + id.at(-1).toUpperCase() : ""}`
  })));

  function tree(disabled = new Set(), preferred = "SW1", reserve = "SW2") {
    const bridgeOrder = [preferred, reserve, ...switches].filter((sw,i,all) => all.indexOf(sw) === i);
    const rank = name => bridgeOrder.indexOf(name);
    const root = Object.create(null);
    const distance = Object.create(null);
    const parent = Object.create(null);
    const edges = links.map(link => ({
      ...link, active: link.members.filter(member => !disabled.has(member))
    }));
    const neighbors = sw => edges.filter(edge => edge.active.length && (edge.a === sw || edge.b === sw));
    const other = (edge, sw) => edge.a === sw ? edge.b : edge.a;

    // All logical connections use equal cost in this teaching scenario.
    for (const candidate of bridgeOrder) {
      if (root[candidate]) continue;
      const queue = [candidate];
      root[candidate] = candidate;
      distance[candidate] = 0;
      for (let i = 0; i < queue.length; i++) {
        const sw = queue[i];
        for (const edge of neighbors(sw)) {
          const peer = other(edge, sw);
          if (root[peer]) continue;
          root[peer] = candidate;
          distance[peer] = distance[sw] + 1;
          queue.push(peer);
        }
      }
    }

    for (const sw of switches) {
      if (distance[sw] === 0) continue;
      parent[sw] = neighbors(sw)
        .filter(edge => distance[other(edge, sw)] === distance[sw] - 1)
        .sort((left, right) => rank(other(left, sw)) - rank(other(right, sw)))[0]?.id;
    }

    const orderOnLink = (a,b) => distance[a] - distance[b] || rank(a) - rank(b);
    for (const edge of edges) {
      edge.roles = {};
      if (!edge.active.length) {
        edge.state = "down";
        edge.roles[edge.a] = edge.roles[edge.b] = "отключён";
        continue;
      }
      const designated = orderOnLink(edge.a, edge.b) < 0 ? edge.a : edge.b;
      edge.roles[designated] = "назначенный";
      const peer = other(edge, designated);
      const forwarding = parent[peer] === edge.id;
      edge.roles[peer] = forwarding ? "корневой" : "резервный";
      edge.state = forwarding ? "forward" : "blocked";
    }
    return {edges, root, distance};
  }

  function path(result, from, to) {
    if (from.vlan !== to.vlan || result.root[from.sw] !== result.root[to.sw]) return null;
    const queue = [{nodes:[from.sw], edges:[]}];
    const seen = new Set([from.sw]);
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      const last = current.nodes.at(-1);
      if (last === to.sw) return current;
      for (const edge of result.edges) {
        if (edge.state !== "forward" || (edge.a !== last && edge.b !== last)) continue;
        const next = edge.a === last ? edge.b : edge.a;
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push({nodes:[...current.nodes,next],edges:[...current.edges,edge.id]});
      }
    }
    return null;
  }

  function audit(roots) {
    const initial = Object.fromEntries(Object.keys(vlans).map(vlan => [vlan, tree(new Set(), roots[vlan])]));
    return members.map(member => {
      const broken = new Set([member.id]);
      const after = Object.fromEntries(Object.keys(vlans).map(vlan => [vlan, tree(broken,roots[vlan])]));
      let changed = 0;
      const lost = [];
      hosts.forEach((source, i) => hosts.slice(i+1).forEach(target => {
        if (source.vlan !== target.vlan) return;
        const beforePath = path(initial[source.vlan], source, target);
        const afterPath = path(after[source.vlan], source, target);
        if (!afterPath) lost.push(`${source.id} ↔ ${target.id}`);
        else if (beforePath?.edges.join() !== afterPath.edges.join()) changed++;
      }));
      return {id:member.id, label:member.label, lost, changed,
        lag: after.A.edges.find(edge => edge.id === "34").active.length};
    });
  }

  return {switches,vlans,hosts,members,tree,path,audit};
})();
