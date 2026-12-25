// Cards occupy horizontal rows. Routes move across the gaps between rows
// and pass each intervening row in a clear vertical lane.
globalThis.routeTimelineEdges = function (cards, edges, width, height, rowGap) {
  const half=width/2, clearance=22, gap=rowGap-height;
  const byId=new Map(cards.map(card=>[card.id,card]));
  const rows=new Map();
  for(const card of cards){
    if(!rows.has(card.y))rows.set(card.y,{y:card.y,centers:[],used:[]});
    rows.get(card.y).centers.push(card.x);
  }
  const ordered=[...rows.values()].sort((a,b)=>a.y-b.y);
  const ports=new Map(), channels=new Map();

  // Spread links along each card edge, including those with a common target.
  function port(card,side,other){
    const y=card.y+(side>0?height:0);
    const key=card.id+':'+side;
    const used=ports.get(key)||[];
    const ideal=Math.max(-half+40,Math.min(half-40,(other.x-card.x)/2));
    const offset=Math.round(ideal/32)*32;
    for(let i=0;i<width/32;i++){
      for(const delta of [i,-i]){
        const x=card.x+offset+delta*32;
        if(Math.abs(x-card.x)>half-24||used.includes(x))continue;
        used.push(x);
        ports.set(key,used);
        return {x,y};
      }
    }
    return {x:card.x,y};
  }

  // Minimize horizontal travel and turns. Prefer unused lanes on busy rows.
  function verticalLanes(start,end,between,index){
    const candidates=new Set([start,end]);
    const margin=half+clearance+(index%4)*12;
    for(const row of between){
      for(const x of row.centers){candidates.add(x-margin);candidates.add(x+margin);}
    }
    let previous=[{x:start,cost:0}];
    for(const row of between){
      const next=[];
      for(const x of candidates){
        if(row.centers.some(center=>Math.abs(center-x)<half+clearance))continue;
        const reuse=row.used.some(lane=>Math.abs(lane-x)<10)?80:0;
        const best=step(previous,x);
        next.push({x,cost:best.cost+reuse,prev:best.prev});
      }
      previous=next;
    }
    let lane=step(previous,end).prev;
    const result=[];
    for(let i=between.length-1;i>=0;i--){
      between[i].used.push(lane.x);
      result[i]=lane.x;
      lane=lane.prev;
    }
    return result;
  }
  function step(options,x){
    let cost=Infinity, prev;
    for(const option of options){
      const score=option.cost+(x===option.x?0:Math.abs(x-option.x)+80);
      if(score<cost){cost=score;prev=option;}
    }
    return {cost,prev};
  }

  function across(points,x1,x2,y){
    if(x1===x2)return;
    const left=Math.min(x1,x2), right=Math.max(x1,x2);
    const used=channels.get(y)||[];
    const offsets=[0,-14,14,-7,7];
    const offset=offsets.find(d=>!used.some(line=>line.d===d&&line.left<right+10&&line.right>left-10))??0;
    used.push({left,right,d:offset});
    channels.set(y,used);
    points.push({x:x1,y:y+offset},{x:x2,y:y+offset});
  }

  function route(edge,index){
    const a=byId.get(edge.source), b=byId.get(edge.target);
    if(a.y===b.y){
      const dir=Math.sign(b.x-a.x);
      if(!rows.get(a.y).centers.some(x=>(x-a.x)*dir>0&&(b.x-x)*dir>0)){
        return [{x:a.x+dir*half,y:a.y+height/2},{x:b.x-dir*half,y:b.y+height/2}];
      }
      const start=port(a,-1,b), end=port(b,-1,a), points=[start];
      across(points,start.x,end.x,a.y-gap/2);
      return [...points,end];
    }
    // Compute from top to bottom. Restore the direction before drawing the arrow.
    const [top,bottom]=a.y<b.y?[a,b]:[b,a];
    const start=port(top,1,bottom), end=port(bottom,-1,top);
    const between=ordered.filter(row=>row.y>top.y&&row.y<bottom.y);
    const lanes=verticalLanes(start.x,end.x,between,index);
    const points=[start];
    let x=start.x;
    between.forEach((row,i)=>{
      across(points,x,lanes[i],row.y-gap/2);
      x=lanes[i];
    });
    across(points,x,end.x,end.y-gap/2);
    points.push(end);
    return a===top?points:points.reverse();
  }

  // A rounded bend stays inside the empty space on either side of the corner.
  function path(points){
    const first=points[0], last=points[points.length-1];
    let d='M'+first.x+','+first.y;
    for(let i=1;i<points.length-1;i++){
      const before=points[i-1], p=points[i], after=points[i+1];
      const radius=Math.min(10,Math.hypot(p.x-before.x,p.y-before.y)/2,Math.hypot(p.x-after.x,p.y-after.y)/2);
      const toward=q=>(p.x+Math.sign(q.x-p.x)*radius)+','+(p.y+Math.sign(q.y-p.y)*radius);
      d+=' L'+toward(before)+' Q'+p.x+','+p.y+' '+toward(after);
    }
    return d+' L'+last.x+','+last.y;
  }
  return edges.map((edge,index)=>path(route(edge,index)));
};
