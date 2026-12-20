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

function segmentIssues(segment, terminal) {
  const cable = media[segment.type];
  if (!cable) throw new RangeError("Неизвестный тип сегмента");
  const issues = [];
  if (!Number.isFinite(segment.meters) || segment.meters <= 0) issues.push("укажите положительную длину.");
  if (segment.meters > cable.max) issues.push(`длина ${segment.meters} м превышает предел ${cable.max} м.`);
  if (terminal && cable.base[0] === null) issues.push("10BASE-FB применяется между повторителями.");
  return issues;
}

function evaluate(segments, margin=0) {
  if (segments.length < 2) throw new RangeError("Нужно не менее двух сегментов");
  const issues = segments.flatMap((segment, i) =>
    segmentIssues(segment, i === 0 || i === segments.length - 1)
      .map(message => ({i, text: `${segment.id ?? `S${i + 1}`}: ${message}`}))
  );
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

function lengthBudget(segments, index, margin) {
  const candidate = copy(segments);
  const selected = candidate[index];
  const cableLimit = media[selected.type].max;
  const check = centimeters => {
    selected.meters = centimeters / 100;
    return evaluate(candidate, margin);
  };
  const minimum = check(1);
  const blockers = minimum.issues.map(issue => issue.text);
  if (minimum.pvv > limits.pvv) {
    blockers.push(`PVV выше ${limits.pvv} бит. инт. Изменение длины при том же типе кабеля не снизит PVV.`);
  }
  if (minimum.pdv > limits.pdv) {
    blockers.push(`PDV выше ${limits.pdv} бит. инт. даже при длине 0,01 м.`);
  }
  if (blockers.length) return {blockers};

  const upper = cableLimit * 100;
  const atCableLimit = check(upper);
  if (atCableLimit.ok) {
    return {meters: cableLimit, constraint: atCableLimit.pdv === limits.pdv ? "предел кабеля и PDV" : "предел для типа кабеля"};
  }

  // Find the last safe centimeter using the same two-direction check as the calculator.
  let low = 1;
  let high = upper;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (check(middle).ok) low = middle;
    else high = middle;
  }
  return {meters: low / 100, constraint: "предел PDV"};
}
