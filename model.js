// IEEE Std 802.3-2012, §13.4, tables 13–2 and 13–3.
const media = {
  "10BASE-T":  {max:100, base:[15.25,42,165], rate:.113, svv:[10.5,8]},
  "10BASE2":   {max:185, base:[11.75,46.5,169.5], rate:.1026, svv:[16,11]},
  "10BASE5":   {max:500, base:[11.75,46.5,169.5], rate:.0866, svv:[16,11]},
  "10BASE-FL": {max:2000, base:[12.25,33.5,156.5], rate:.1, svv:[10.5,8]},
  "10BASE-FB": {max:2000, base:[null,24,null], rate:.1, svv:[null,2]}
};
const limits = {pdv:575, pvv:49};
const copy = items => items.map(item => ({...item}));
const segment = (type, meters) => ({type, meters});
const examples = {
  "over": Array.from({length:7}, () => segment("10BASE-T",100)),
  "fixed": Array.from({length:7}, (_,i) => i===3 ? segment("10BASE-FB",1300) : segment("10BASE-T",100)),
  "mixed": [["10BASE2",185],["10BASE5",500],["10BASE-FL",450],["10BASE-FL",400],["10BASE-T",100]].map(p=>segment(...p)),
  "custom": Array.from({length:2}, () => segment("10BASE-T",50))
};
const precise = n => Number(n.toFixed(8));

function evaluate(segments, margin=0) {
  if (segments.length < 2) throw new RangeError("Нужно не менее двух сегментов");
  const issues = [];
  segments.forEach((s,i) => {
    const m = media[s.type];
    if (!m) throw new RangeError("Неизвестный тип сегмента");
    if (!Number.isFinite(s.meters) || s.meters <= 0) issues.push({i, text:`S${i+1}: укажите положительную длину.`});
    if (s.meters > m.max) issues.push({i, text:`S${i+1}: длина ${s.meters} м превышает предел ${m.max} м.`});
    if ((i===0 || i===segments.length-1) && m.base[0]===null) issues.push({i,text:`S${i+1}: 10BASE-FB применяется между повторителями.`});
  });
  const direction = reverse => {
    const rows = segments.map((_,j) => {
      const i = reverse ? segments.length-1-j : j;
      const s = segments[i];
      const m = media[s.type];
      const role = j===0 ? 0 : j===segments.length-1 ? 2 : 1;
      const base = m.base[role];
      return {i, role, base, rate:m.rate,
        delay:base===null || !Number.isFinite(s.meters) || s.meters<=0 ? null : precise(base+s.meters*m.rate),
        shrink:role===2 ? 0 : m.svv[role]
      };
    });
    const sum = key => rows.some(r=>r[key]===null) ? null : precise(rows.reduce((acc,r)=>acc+r[key],0)+(key==="delay"?margin:0));
    return {rows, pdv:sum("delay"), pvv:sum("shrink")};
  };
  const routes = [direction(false), direction(true)];
  const max = key => routes.some(r=>r[key]===null) ? null : Math.max(...routes.map(r=>r[key]));
  const pdv = max("pdv");
  const pvv = max("pvv");
  return {pdv,pvv,routes,issues,ok:!issues.length && pdv!==null && pvv!==null && pdv<=limits.pdv && pvv<=limits.pvv};
}
