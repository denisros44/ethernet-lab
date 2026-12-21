"use strict";

const TopologyLab = (() => {
  const validVlan = value => Number.isInteger(value) && value >= 1 && value <= 4094;

  function parseVlans(text) {
    const ids = text.trim().split(/[\s,;]+/).filter(Boolean);
    if (!ids.length || ids.some(id => !/^\d+$/.test(id) || !validVlan(Number(id)))) return null;
    return [...new Set(ids.map(Number))].sort((a,b) => a-b);
  }

  const access = (vlan = 10) => ({mode:"access", vlan});
  const trunk = (allowed = [10]) => ({mode:"trunk", allowed});

  const defaultPortCount = {pc:1,hub:4,switch:8,ap:1,router:5,internet:1};
  const maxPorts = 48;
  const validPortCount = value => Number.isInteger(value) && value>=1 && value<=maxPorts;
  const isRadio = node => node?.type==="ap" || node?.type==="router";
  const portLabel = (node,number) => node?.type==="router" ? (number===1?"WAN":`LAN ${number-1}`) : `Порт ${number}`;

  function normalizePorts(topology) {
    const devices=new Map(topology.nodes.map(node=>[node.id,node]));
    const occupied=new Map(topology.nodes.map(node=>[node.id,new Set()]));
    const missing=[];
    for (const link of topology.links) {
      link.jacks ??= {};
      for (const id of [link.a,link.b]) {
        const used=occupied.get(id);
        if (!used) continue;
        const number=link.jacks[id];
        if (!validPortCount(number)||used.has(number)) missing.push({link,id,used});
        else used.add(number);
      }
    }
    for (const {link,id,used} of missing) {
      let number=devices.get(id).type==="router"?2:1;
      while (used.has(number)) number++;
      link.jacks[id]=number;
      used.add(number);
    }
    for (const [id,node] of devices) {
      const configured=validPortCount(node.portCount)?node.portCount:defaultPortCount[node.type];
      node.portCount=Math.max(configured,...occupied.get(id));
    }
    return topology;
  }

  function fromCalculation({devices,links}) {
    const minX=Math.min(...devices.map(node=>node.x));
    const minY=Math.min(...devices.map(node=>node.y));
    const nodes=devices.map(({id,type,name,x,y,l2Settings,homeSettings})=>{
      const node={id,type,name,x:Math.round((x-minX)*0.82)+68,y:Math.round((y-minY)*0.85)+60,
        portCount:l2Settings?.portCount??defaultPortCount[type]};
      if (homeSettings) node.homeSettings={...homeSettings};
      if (isRadio(node)) Object.assign(node,{
        ssid: l2Settings?.ssid ?? homeSettings?.ssid ?? name.slice(0,32),
        wifiVlan: l2Settings?.wifiVlan ?? 1,
        wifi: l2Settings?.wifi ?? homeSettings?.wifi ?? true
      });
      return node;
    });
    const byId=new Map(nodes.map(node=>[node.id,node]));
    function jack(node,other,port) {
      if (Number.isInteger(port)) return port;
      if (node.type==="router"&&(port==="WAN"||(port===undefined&&other.type==="internet"))) return 1;
      const match=/^LAN ([1-9]\d*)$/.exec(port??"");
      return match ? Number(match[1])+(node.type==="router"?1:0) : undefined;
    }
    const cables=links.filter(link=>link.kind!=="wifi").map((link,i)=>{
      const a=byId.get(link.a), b=byId.get(link.b);
      const ports={};
      for (const node of [a,b]) {
        if (node.type==="switch") ports[node.id]=structuredClone(link.l2Ports?.[node.id]??access(1));
      }
      return {
        id:i+1,a:a.id,b:b.id,enabled:link.enabled!==false,ports,
        jacks:{[a.id]:jack(a,b,link.portA),[b.id]:jack(b,a,link.portB)},
        ethernet:{type:link.type??null,meters:Number.isFinite(link.meters)?link.meters:null,
          autoType:link.autoType===true,autoLength:link.autoLength===true}
      };
    });
    for (const link of links) {
      if (link.kind!=="wifi") continue;
      const pc=byId.get(link.a), ap=byId.get(link.b);
      if (pc.type!=="pc"||!isRadio(ap)) continue;
      pc.wifiAp=ap.id;
      if (link.enabled===false) ap.wifi=false;
    }
    const portLimitError=()=>new RangeError(`В расширенном L2 поддерживается до ${maxPorts} портов на устройство.`);
    if (cables.some(link=>Object.values(link.jacks).some(number=>number>maxPorts))) throw portLimitError();
    const topology=normalizePorts({nodes,links:cables});
    if (nodes.some(node=>node.portCount>maxPorts)) throw portLimitError();
    return topology;
  }

  function occupiedPorts(topology,id) {
    return new Set(topology.links.filter(link=>link.a===id||link.b===id).map(link=>link.jacks[id]));
  }

  function demo() {
    return normalizePorts({
      nodes: [{id:1,type:"pc",name:"ПК A"},{id:2,type:"switch",name:"SW1"},
        {id:3,type:"switch",name:"SW2"},{id:4,type:"pc",name:"ПК B"}],
      links: [{id:1,a:1,b:2,enabled:true,ports:{2:access()}},
        {id:2,a:2,b:3,enabled:true,ports:{2:trunk(),3:trunk([20])}},
        {id:3,a:3,b:4,enabled:true,ports:{3:access()}}]
    });
  }

  function lanDemo() {
    return normalizePorts({
      nodes:[{id:1,type:"pc",name:"ПК A"},{id:2,type:"switch",name:"SW1"},{id:3,type:"pc",name:"ПК B"}],
      links:[{id:1,a:1,b:2,enabled:true,ports:{2:access(1)}},{id:2,a:2,b:3,enabled:false,ports:{2:access(1)}}]
    });
  }

  function wlanDemo() {
    return normalizePorts({
      nodes:[{id:1,type:"pc",name:"ПК A",wifiAp:2},{id:2,type:"ap",name:"AP1",ssid:"Ethernet Lab",wifiVlan:1},
        {id:3,type:"switch",name:"SW1"},{id:4,type:"pc",name:"ПК B"}],
      links:[{id:1,a:2,b:3,enabled:true,ports:{3:access(1)}},{id:2,a:3,b:4,enabled:true,ports:{3:access(1)}}]
    });
  }

  function wireFormats(node, link, vlan) {
    if (node.type === "pc" || node.type === "internet" || (node.type === "router" && link.jacks?.[node.id]===1)) return {values:["untagged"]};
    if (node.type === "hub") return {values:["untagged","tagged"]};
    if (isRadio(node)) return (node.wifiVlan??1)===vlan
      ? {values:["untagged"]}
      : {values:[],reason:`${node.name}: точка доступа подключена к VLAN ${node.wifiVlan??1}.`};
    const port = link.ports[node.id];
    if (port.mode === "trunk") {
      return port.allowed.includes(vlan)
        ? {values:["tagged"]}
        : {values:[], reason:`${node.name}: VLAN ${vlan} отсутствует в списке разрешённых VLAN порта Trunk.`};
    }
    return port.vlan === vlan
      ? {values:["untagged"]}
      : {values:[], reason:`${node.name}: порт Access назначен в VLAN ${port.vlan}, а проверяется VLAN ${vlan}.`};
  }

  function search(adjacency, start) {
    const queue = [start];
    const previous = new Map([[start, null]]);
    let loop = false;
    for (let i=0; i<queue.length; i++) {
      const current = queue[i];
      for (const hop of adjacency.get(current) ?? []) {
        const last = previous.get(current);
        if (last?.link===hop.link && last.from===hop.to) continue;
        if (previous.has(hop.to)) {
          loop = true;
          continue;
        }
        previous.set(hop.to, {from:current, link:hop.link});
        queue.push(hop.to);
      }
    }
    return {previous, loop};
  }

  function trace(topology, source, target, vlan, sourcePort=1, targetPort=1, mode="vlan") {
    if (!validVlan(vlan)) return {kind:"input", reason:"Укажи VLAN от 1 до 4094."};
    const byId = new Map(topology.nodes.map(node=>[node.id,node]));
    if (source===target || byId.get(source)?.type!=="pc" || byId.get(target)?.type!=="pc") {
      return {kind:"input", reason:"Выбери два разных ПК."};
    }
    const endpoints=[[source,sourcePort],[target,targetPort]];
    if (mode==="wlan"&&endpoints.every(([,port])=>port!=="wifi")) {
      return {kind:"input",reason:"Выбери Wi-Fi хотя бы на одном из двух ПК."};
    }
    if (endpoints.some(([id,port])=>!(mode==="wlan"&&port==="wifi")&&
        (!validPortCount(port)||port>(byId.get(id).portCount??1)))) {
      return {kind:"input", reason:"Выбери существующий порт на каждом ПК."};
    }
    for (const [id,port] of endpoints) {
      const pc=byId.get(id);
      if (port==="wifi"&&!isRadio(byId.get(pc.wifiAp))) {
        return {kind:"blocked",reason:`${pc.name} не подключён к точке доступа. Выбери SSID в настройках ПК.`};
      }
    }
    const graph = new Map();
    const physical = new Map();
    const blocked = new Map();
    function connect(map, a, b, link) {
      if (!map.has(a)) map.set(a,[]);
      if (!map.has(b)) map.set(b,[]);
      map.get(a).push({to:b,link});
      map.get(b).push({to:a,link});
    }
    const pcState = (id,number) => `${id}:port:${number}`;
    const state = (node, link, encoding) => node.type==="pc"||node.type==="internet"||(node.type==="router"&&link.jacks?.[node.id]===1)
      ? pcState(node.id,link.jacks?.[node.id]??1)
      : node.type==="hub" && encoding ? `${node.id}:${encoding}` : String(node.id);

    for (const link of topology.links) {
      const a = byId.get(link.a), b = byId.get(link.b);
      if (!a || !b) continue;
      connect(physical,state(a,link),state(b,link),link.id);
      if (!link.enabled) {
        blocked.set(link.id,"Кабель отключён.");
        continue;
      }
      const left = wireFormats(a,link,vlan), right = wireFormats(b,link,vlan);
      const common = left.values.filter(encoding=>right.values.includes(encoding));
      if (!common.length) {
        blocked.set(link.id,[left.reason,right.reason].filter(Boolean).join(" ") ||
          "Один порт отправляет тегированные кадры, а другой принимает только кадры без тега.");
        continue;
      }
      for (const encoding of common) connect(graph,state(a,link,encoding),state(b,link,encoding),link.id);
    }

    if (mode==="wlan") for (const node of topology.nodes) {
      const ap=byId.get(node.wifiAp);
      if (node.type!=="pc"||!isRadio(ap)) continue;
      const link=`wifi-${node.id}`;
      const pc=pcState(node.id,"wifi"), station=String(ap.id);
      connect(physical,pc,station,link);
      if (ap.wifi!==false&&(ap.wifiVlan??1)===vlan) connect(graph,pc,station,link);
      else if (ap.wifi===false) blocked.set(link,`Wi-Fi выключен на «${ap.name}».`);
      else blocked.set(link,`${ap.name} (${ap.ssid??"Wi‑Fi"}): используется VLAN ${ap.wifiVlan??1}, а проверяется VLAN ${vlan}.`);
    }

    const start = pcState(source,sourcePort), end = pcState(target,targetPort);
    const {previous,loop} = search(graph,start);
    if (previous.has(end)) {
      const nodes = [], links = [];
      for (let cursor = end; cursor!==null;) {
        nodes.unshift(Number(cursor.split(":")[0]));
        const hop = previous.get(cursor);
        if (hop) links.unshift(hop.link);
        cursor = hop?.from ?? null;
      }
      return {kind:loop?"loop":"pass",nodes,links, reason:loop
        ? "Путь найден, но в доступной части VLAN есть петля. Отключи лишнюю линию или проверь STP в режиме «Сеть под отказом»."
        : `Кадры VLAN ${vlan} могут пройти между выбранными ПК.`};
    }

    const physicalPath = search(physical,start).previous;
    if (!physicalPath.has(end)) return {kind:"blocked", reason:mode==="wlan"
      ? "Между выбранными интерфейсами нет пути через точки доступа и кабели."
      : "Между выбранными портами ПК нет физической цепочки кабелей."};
    const candidates = [];
    for (let cursor = end; cursor!==start;) {
      const hop = physicalPath.get(cursor);
      candidates.unshift(hop.link);
      cursor = hop.from;
    }
    const blockedLink = candidates.find(id=>blocked.has(id));
    if (blockedLink!==undefined) {
      return {kind:"blocked", link:blockedLink, reason:blocked.get(blockedLink)};
    }
    const last = candidates.find(id => {
      const cable=topology.links.find(link=>link.id===id);
      if (!cable) return false;
      return [...previous.keys()].some(key=>key.split(":")[0]===String(cable.a) || key.split(":")[0]===String(cable.b)) &&
        ![...previous.values()].some(hop=>hop?.link===id);
    });
    return {kind:"blocked", link:last, reason:"На пути через концентратор формат кадра не совпадает. Концентратор передаёт кадры без изменения VLAN-тега."};
  }

  return {access,trunk,demo,lanDemo,wlanDemo,trace,validVlan,parseVlans,defaultPortCount,maxPorts,validPortCount,normalizePorts,occupiedPorts,fromCalculation,isRadio,portLabel};
})();
