"use strict";

const HomeNetwork = (() => {
  const hardware = {
    internet:{label:"Интернет",ports:1},
    router:{label:"Роутер",ports:4},
    switch:{label:"Коммутатор",ports:5},
    hub:{label:"Концентратор",ports:4},
    ap:{label:"Точка Wi-Fi",ports:1},
    client:{label:"Устройство",ports:1}
  };
  const maxDevices=16;
  const maxLinks=40;
  const bounded=(value,min,max)=>Math.min(max,Math.max(min,value));
  const clone=value=>JSON.parse(JSON.stringify(value));
  const device=(id,type,name,x,y)=>({
    id,type,name,x,y,
    ...(type==="router"?{dhcp:true,wifi:true,ssid:"Домашняя сеть"}:{}),
    ...(type==="ap"?{wifi:true,ssid:"Домашняя сеть 2"}:{}),
    ...(type==="client"?{medium:"wire",ap:null}:{}),
    ...(type==="internet"?{online:true}:{})
  });
  const ends = link=>[[link.a,link.portA],[link.b,link.portB]];
  const portNames=node=>[
    ...(node.type==="router"?["WAN"]:[]),
    ...Array.from({length:node.lanPorts??hardware[node.type].ports},(_,i)=>`LAN ${i+1}`)
  ];
  const usedPorts=(network,id)=>new Set(network.links.flatMap(link=>ends(link).filter(([nodeId])=>nodeId===id).map(([,port])=>port)));
  const freePorts=(network,node)=>portNames(node).filter(port=>!usedPorts(network,node.id).has(port));
  const radio=node=>node&&(node.type==="router"||node.type==="ap");
  const canvasSize=network=>({
    width:Math.max(800,...network.devices.map(node=>node.x+54)),
    height:Math.max(414,...network.devices.map(node=>node.y+66))
  });

  function fromCalculation({devices,links}) {
    const minX=Math.min(...devices.map(node=>node.x));
    const minY=Math.min(...devices.map(node=>node.y));
    const nodes=devices.map(input=>{
      const {id,type,name,x,y,homeSettings}=input;
      const node=device(id,type==="pc"?"client":type,name,Math.round((x-minX)*0.82)+68,Math.round((y-minY)*0.85)+60);
      return {...node,...homeSettings};
    });
    const byId=new Map(nodes.map(node=>[node.id,node]));
    const used=new Map(nodes.map(node=>[node.id,new Set()]));
    const cables=links.filter(link=>link.kind!=="wifi").map((link,i)=>({
      id:i+1,a:link.a,b:link.b,enabled:link.enabled!==false,
      portA:link.portA,portB:link.portB,
      ethernet:{
        type:link.type??null,meters:Number.isFinite(link.meters)?link.meters:null,
        autoLength:link.autoLength===true,autoType:link.autoType===true
      }
    }));

    for (const link of cables) {
      for (const [end,other,field] of [[link.a,link.b,"portA"],[link.b,link.a,"portB"]]) {
        const node=byId.get(end);
        const ports=used.get(end);
        const requested=link[field];
        let port=Number.isSafeInteger(requested)&&requested>0?`LAN ${requested}`:requested;
        if (port===undefined&&node.type==="router"&&byId.get(other).type==="internet") port="WAN";
        const supported=port==="WAN"?node.type==="router":/^LAN [1-9]\d*$/.test(port??"");
        link[field]=supported&&!ports.has(port)?port:null;
        if (link[field]) ports.add(port);
      }
    }
    for (const link of cables) {
      for (const [id,field] of [[link.a,"portA"],[link.b,"portB"]]) {
        const ports=used.get(id);
        if (link[field]) continue;
        let number=1;
        while (ports.has(`LAN ${number}`)) number++;
        link[field]=`LAN ${number}`;
        ports.add(link[field]);
      }
    }
    for (const node of nodes) {
      const required=Math.max(0,...[...used.get(node.id)].filter(port=>port!=="WAN").map(port=>Number(port.slice(4))));
      if (required>hardware[node.type].ports) node.lanPorts=required;
    }
    for (const link of links) {
      if (link.kind!=="wifi") continue;
      const client=byId.get(link.a), ap=byId.get(link.b);
      if (client.type!=="client"||!radio(ap)) continue;
      client.medium="wifi";
      client.ap=ap.id;
      if (link.enabled===false) ap.wifi=false;
    }
    return {version:1,calculation:true,devices:nodes,links:cables};
  }
  function demo() {
    const devices=[
      device(1,"internet","Провайдер",105,194),
      device(2,"router","Домашний роутер",325,194),
      device(3,"client","Компьютер",592,100),
      device(4,"client","Ноутбук",592,290)
    ];
    Object.assign(devices[3],{medium:"wifi",ap:2});
    return {version:1,devices,links:[
      {id:1,a:1,b:2,portA:"LAN 1",portB:"WAN",enabled:true},
      {id:2,a:2,b:3,portA:"LAN 1",portB:"LAN 1",enabled:true}
    ]};
  }

  function validate(raw) {
    const calculation=raw?.calculation===true;
    if (raw?.version!==1||!Array.isArray(raw.devices)||!Array.isArray(raw.links)||
        (!calculation&&(raw.devices.length>maxDevices||raw.links.length>maxLinks))) throw Error("Выбери JSON-файл схемы Ethernet Lab.");
    const entries=new Map();
    const idOk=value=>Number.isSafeInteger(value)&&value>0&&value<1000000000;
    for(const input of raw.devices) {
      if(!input||!idOk(input.id)||entries.has(input.id)||!Object.hasOwn(hardware,input.type)||
         typeof input.name!=="string"||!input.name.trim()||(!calculation&&input.name.length>36)||
         !Number.isFinite(input.x)||!Number.isFinite(input.y)) throw Error("В файле есть некорректное устройство.");
      const node=device(input.id,input.type,input.name.trim(),bounded(input.x,54,calculation?Infinity:746),bounded(input.y,52,calculation?Infinity:348));
      if (calculation&&Number.isSafeInteger(input.lanPorts)&&input.lanPorts>0&&input.lanPorts<=Math.max(raw.links.length,48)) {
        node.lanPorts=input.lanPorts;
      }
      if(radio(node)) {
        if(typeof input.ssid!=="string"||!input.ssid.trim()||input.ssid.length>32)
          throw Error("У точки Wi-Fi должен быть SSID от 1 до 32 символов.");
        node.ssid=input.ssid.trim();
        node.wifi=input.wifi!==false;
      }
      if(node.type==="router") node.dhcp=input.dhcp!==false;
      if(node.type==="internet") node.online=input.online!==false;
      if(node.type==="client") {
        node.medium=input.medium==="wifi"?"wifi":"wire";
        node.ap=idOk(input.ap)?input.ap:null;
      }
      entries.set(node.id,node);
    }
    for(const node of entries.values()) if(node.type==="client"&&!radio(entries.get(node.ap))) node.ap=null;
    const ids=new Set(), jacks=new Set();
    const links=raw.links.map(link=>{
      if(!link||!idOk(link.id)||ids.has(link.id)||link.a===link.b) throw Error("В файле есть некорректное соединение.");
      for(const [id,port] of ends(link)) {
        const node=entries.get(id), key=`${id}:${port}`;
        if(!node||!portNames(node).includes(port)||jacks.has(key)) throw Error("Кабель подключён к отсутствующему или занятому порту.");
        jacks.add(key);
      }
      ids.add(link.id);
      const {id,a,b,portA,portB}=link;
      const cable={id,a,b,portA,portB,enabled:link.enabled!==false};
      if (link.ethernet&&(link.ethernet.type===null||Object.hasOwn(media,link.ethernet.type))) {
        const {type,meters,autoLength,autoType}=link.ethernet;
        cable.ethernet={type,meters:Number.isFinite(meters)?meters:null,autoLength:autoLength===true,autoType:autoType===true};
      }
      return cable;
    });
    return {version:1,...(calculation?{calculation}:{}),devices:[...entries.values()],links};
  }

  function analyze(network) {
    const byId=new Map(network.devices.map(node=>[node.id,node]));
    const wired=new Map(), cableIssues=new Map(), internet=new Map();
    function connect(a,b,id,kind) {
      if(!wired.has(a)) wired.set(a,[]);
      if(!wired.has(b)) wired.set(b,[]);
      wired.get(a).push({to:b,id,kind}); wired.get(b).push({to:a,id,kind});
    }
    for(const item of network.links) {
      if(!item.enabled) continue;
      const a=byId.get(item.a), b=byId.get(item.b);
      const provider=a.type==="internet"?a:b.type==="internet"?b:null;
      if(provider) {
        const other=provider===a?b:a;
        const port=provider===a?item.portB:item.portA;
        if(other.type==="router"&&port==="WAN") internet.set(other.id,{provider,link:item.id});
        else cableIssues.set(item.id,"Кабель провайдера подключают к WAN-порту роутера.");
        continue;
      }
      if([item.portA,item.portB].includes("WAN")) {
        cableIssues.set(item.id,"WAN-порт ожидает подключение провайдера. Домашние устройства подключают к LAN.");
        continue;
      }
      if((a.type==="client"&&a.medium==="wifi")||(b.type==="client"&&b.medium==="wifi")) continue;
      connect(a.id,b.id,item.id,"wire");
    }
    for(const node of network.devices) {
      const ap=byId.get(node.ap);
      if(node.type==="client"&&node.medium==="wifi"&&radio(ap)&&ap.wifi) connect(node.id,ap.id,node.id,"wifi");
    }
    function walk(start) {
      const seen=new Map([[start,null]]), queue=[start];
      let loop=false;
      for(let i=0;i<queue.length;i++) {
        const at=queue[i], prior=seen.get(at);
        if(at!==start&&byId.get(at).type==="client") continue;
        for(const hop of wired.get(at)??[]) {
          if(prior?.from===hop.to&&prior.id===hop.id&&prior.kind===hop.kind) continue;
          if(seen.has(hop.to)) {loop=true;continue;}
          seen.set(hop.to,{from:at,id:hop.id,kind:hop.kind});
          queue.push(hop.to);
        }
      }
      return {seen,loop};
    }
    function check(client) {
      const fail=(reason,cable)=>({device:client,local:false,online:false,reason,cable});
      if(!wired.has(client.id)) {
        if(client.medium==="wifi") {
          const ap=byId.get(client.ap);
          return fail(radio(ap)&&!ap.wifi?`Wi-Fi выключен на «${ap.name}».`:"Выбери точку доступа в настройках устройства.");
        }
        const link=network.links.find(item=>item.a===client.id||item.b===client.id);
        return fail(link&&!link.enabled?"Кабель отключён. Включи его в настройках.":link&&cableIssues.has(link.id)?
          cableIssues.get(link.id):"Подключи устройство кабелем к LAN роутера или коммутатору.",link?.id);
      }
      const {seen,loop}=walk(client.id);
      if(loop) return fail("В проводной схеме есть петля. Убери лишнее соединение или разомкни кольцо.");
      const routers=[...seen.keys()].map(id=>byId.get(id)).filter(node=>node.type==="router");
      const servers=routers.filter(node=>node.dhcp);
      if(!servers.length) return fail(routers.length?"DHCP выключен. Включи его на домашнем роутере.":
        "Нет пути к роутеру. Подключи коммутатор или точку Wi-Fi к LAN-порту роутера.");
      if(servers.length>1) return fail("В одной сети два активных DHCP-сервера. Оставь DHCP на одном роутере.");
      const router=servers[0];
      const uplink=internet.get(router.id);
      const path=[], devices=[];
      for(let at=router.id;at!==null;) {
        devices.unshift(at);
        const hop=seen.get(at);
        if(hop) path.unshift({kind:hop.kind,id:hop.id});
        at=hop?.from??null;
      }
      const badWAN=network.links.find(link=>cableIssues.has(link.id)&&ends(link).some(([id])=>id===router.id));
      const online=Boolean(uplink?.provider.online);
      let reason="Устройство получит IPv4 по DHCP и сможет выйти в интернет в этой схеме.";
      if(!uplink) reason=badWAN?cableIssues.get(badWAN.id):"Локальная сеть готова. Для интернета подключи провайдера к WAN-порту роутера.";
      else if(!online) reason="Локальная сеть готова, но линия провайдера недоступна.";
      if(online) {devices.push(uplink.provider.id); path.push({kind:"wire",id:uplink.link});}
      return {device:client,local:true,online,reason,path,devices,cable:badWAN?.id};
    }
    return {clients:network.devices.filter(node=>node.type==="client").map(check),cableIssues};
  }

  return {hardware,maxDevices,maxLinks,device,clone,demo,validate,portNames,freePorts,radio,analyze,canvasSize,fromCalculation};
})();
