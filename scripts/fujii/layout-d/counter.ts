function ovenStand(parent:THREE.Group){
 const steel=finish(0xb8c4cc,.62,.32);
 const base=new THREE.Group();
 base.name="oven-stand";
 base.position.x=contour.prepBayX-contour.ovenX;
 parent.add(base);
 block(base,steel,.84,.035,.80,0,.8325,0);
 for(const x of [-.38,.38])for(const z of [-.355,.355])block(base,steel,.036,.81,.036,x,.405,z);
 drawerFreezer(base,steel);

}
const tileBase = .123;
function litPlinth(parent, length, x, z, yaw, bottom=0) {
 const base = new THREE.Group();
 base.position.set(x,0,z);
 base.rotation.y = yaw;
 parent.add(base);
 const bronze = finish(0x574532,.58,.4);
 block(base,bronze,length,tileBase-bottom,.014,0,(tileBase+bottom)/2,.019,0);
 const diffuser = new THREE.MeshBasicMaterial({color:0xfff4dd,toneMapped:false});
 block(base,diffuser,length,.019,.006,0,.091,.008,.001).name="recessed-strip";
 // A soft strip of reflected light fades across the terrazzo.
 const canvas = document.createElement("canvas");
 canvas.width=1;
 canvas.height=128;
 const ctx=canvas.getContext("2d");
 const wash=ctx.createLinearGradient(0,0,0,128);
 wash.addColorStop(0,"rgba(255,230,197,0)");
 wash.addColorStop(.65,"rgba(255,230,197,.14)");
 wash.addColorStop(1,"rgba(255,230,197,.58)");
 ctx.fillStyle=wash;
 ctx.fillRect(0,0,1,128);
 const map=new THREE.CanvasTexture(canvas);
 map.colorSpace=THREE.SRGBColorSpace;
 const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
 const reflection=new THREE.Mesh(new THREE.PlaneGeometry(length,.32),material);
 reflection.rotation.x=-Math.PI/2;
 reflection.position.set(0,.008,-.158);
 base.add(reflection);
}
const worktopHeight=.85;
function pieGeometry() {
  const profile = [
    [0,0,0xbabcbd],[.047,0,0x999b9d],[.060,.027,0xc8c7bf],[.061,.029,0xebe4d6],
    [.063,.031,0x9e4718],[.064,.035,0xc96b22],[.062,.040,0xf0a63d],
    [.056,.041,0xd37c25],[.052,.039,0x9e4d18],[.050,.044,0xc77726],
    [.043,.050,0xf5b24d],[.030,.055,0xdf8526],[.015,.057,0xf7b449],[0,.058,0xe69636]
  ];
  const vertices=[], colors=[], indices=[];
  const segments=96;
  for(const [ring,[radius,y,tint]] of profile.entries()){
    for(let i=0;i<segments;i++){
      const a=i*2*Math.PI/segments;
      const crimp=Math.cos(24*a);
      const rim=ring>=4 && ring<=7;
      const r=radius+(rim ? .001*crimp:0);
      const h=y+(rim ? .0016*crimp:0);
      vertices.push(r*Math.cos(a),h,r*Math.sin(a));
      const shade=ring<4 ? .83+.16*crimp : .89+.09*Math.cos(7*a+ring)+.06*crimp;
      const color=new THREE.Color(tint).multiplyScalar(shade);
      colors.push(color.r,color.g,color.b);
      if(ring===0)continue;
      const k=ring*segments+i, next=ring*segments+(i+1)%segments;
      indices.push(k-segments,k,next,next,next-segments,k-segments);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
function stockPies(zone,levels) {
  const pastry=pieGeometry();
  const crust=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.52,side:THREE.DoubleSide});
  const score=new THREE.SphereGeometry(1,10,6);
  const filling=finish(0x632808);
  const transform=new THREE.Object3D();
  for(const [index,row] of contour.pieRows.entries()){
    const count=row.length*levels.length;
    const pies=new THREE.InstancedMesh(pastry,crust,count);
    const slits=new THREE.InstancedMesh(score,filling,count*3);
    const rack=new THREE.Group();
    rack.name="pie-row-"+index;
    rack.userData.capacity=count;
    zone.add(rack);
    rack.add(pies,slits);
    let i=0;
    for(const level of levels){
      for(const [x,z] of row){
        const yaw=.785+.12*Math.sin(i*5);
        transform.rotation.set(0,yaw,0);
        transform.scale.setScalar(1);
        transform.position.set(x,level,z);
        transform.updateMatrix();
        pies.setMatrixAt(i,transform.matrix);
        for(let j=-1;j<=1;j++){
          const offset=j*.014;
          transform.position.set(x+offset*Math.cos(yaw),level+.058-.001*Math.abs(j),z-offset*Math.sin(yaw));
          transform.scale.set(.0023,.0013,.012);
          transform.updateMatrix();
          slits.setMatrixAt(i*3+j+1,transform.matrix);
        }
        i++;
      }
    }
  }
}
function drinksFridge(parent){
 const steel=finish(0xbac6ce,.56,.31);
 const dark=finish(0x273743,.42,.33);
 const black=finish(0x131c24);
 const body=new THREE.Group();
 body.name="Hoshizaki RT-63PTE1";
 parent.add(body);
 block(body,steel,.63,.698,.399,0,.44,-.025,.008).name="rt_cabinet";
 block(body,steel,.63,.016,.45,0,.792,0,.004);
 for(const side of [-1,1])for(const z of [-.17,.17]){
   block(body,dark,.042,.094,.042,side*.266,.047,z,.005);
 }
 block(body,dark,.62,.677,.014,0,.443,.179);
 block(body,steel,.447,.655,.035,-.082,.44,.201,.006);
 block(body,black,.386,.047,.006,-.082,.72,.22,.003);
 block(body,steel,.382,.012,.008,-.082,.736,.221,.002);
 block(body,steel,.152,.655,.035,.229,.44,.201,.005);
 for(let i=0;i<15;i++)block(body,dark,.124,.008,.005,.229,.157+i*.021,.22,.002);
 block(body,black,.132,.052,.007,.229,.69,.219);
 block(body,new THREE.MeshBasicMaterial({color:0x83dfcf}),.043,.011,.004,.208,.69,.223);
 block(body,finish(0x265182),.083,.024,.005,-.213,.645,.22);
}
function oakTable(group,x,navy,brass,oak){
 const hook=part(group,new THREE.TorusGeometry(.025,.004,10,32,Math.PI*1.45),brass,x+.173,.656,.452);
 hook.rotation.z=Math.PI*.98;
 block(group,brass,.009,.037,.009,x+.148,.674,.452);
 for(const [w,d,r,y,h,mat] of [[.536,.466,.092,.688,.023,navy],[.545,.475,.095,.711,.004,brass],[.55,.48,.098,.715,.015,oak]]){
   const path=[];
   for(let k=0;k<4;k++)for(let j=0;j<=16;j++){
     const a=(k+j/16)*Math.PI/2;
     path.push([x+(k===0||k===3?1:-1)*(w/2-r)+r*Math.cos(a),.256+(k<2?1:-1)*(d/2-r)+r*Math.sin(a)]);
   }
   const surface=slab(group,path,y,y+h,mat);
   if(mat===oak){
     surface.name="banquette-table";
     surface.geometry.translate(-x,0,-.256);
     surface.position.x=x;surface.position.z=.256;
     surface.geometry.parameters={width:w,depth:d};
   }
 }
}
import iceMachineUrl from "../../../../../assets/bakery-mujoco/hoshizaki-im-25p/hoshizaki-im-25p.glb?url";
async function fitIceMachine(parent,loader,x,z,yaw){
  const machine = new THREE.Group();
  machine.name="Hoshizaki IM-25P";
  machine.position.set(x,0,z);
  machine.rotation.y=yaw;
  parent.add(machine);
  await appliance(machine,loader,iceMachineUrl,0,0,0);
  return machine;
}
function coldDisplay(room) {
  const {
    displayFront: front,
    displayBack: back,
    start,
    coffeeEdge,
    coffeeSplit,
  } = contour;
  const navy = finish(0x19344f);
  const trim = finish(0x424958, 0.48, 0.35);
  const glow = new THREE.MeshBasicMaterial({
    color: 0xffefd5,
    toneMapped: false,
  });
  const displayCount = contour.diagonal ? 2 : front.length;
  const outline = [...front.slice(0,displayCount), ...back.slice(0,displayCount).reverse()];
  const face = [
    [contour.west, contour.frontZ],
    ...front,
    ...coffeeEdge.slice(1),
  ];
  // The divider and both walnut shelves share the two glass bends.
  const splitA = front[1];
  const splitB = back[1];
  slab(room, outline, 0.04, 0.295, navy);
  // Keep each tile run flush with its straight display face.
  for (let i = 1; i < front.length; i++) {
    curvedFront(room, [front[i - 1], front[i]], tileBase, 0.295 - tileBase);
  }
  slab(room, outline, 0.827, 0.85, caseGlass).name = "display-glass-top";
  const hot = new THREE.Group();
  hot.name = "heated-pie-display";
  room.add(hot);
  for (const height of [0.32, 0.578]) {
    displayLighting(room, height);
    slab(room, outline, height - 0.023, height, trim);
    if (!contour.diagonal) slab(
      room,
      [splitA, front[2], back[2], splitB],
      height,
      height + 0.002,
      walnut,
    );
    curvedBand(room, front, glow, -0.005, 0.007, height + 0.228, 0.009);
    curvedBand(room, front, navy, -0.008, 0.008, height - 0.022, 0.022);
    if (!contour.diagonal && !contour.across) pastryTray(
      room,
      servicePoint(coffeeSplit - 0.362, 0.19),
      servicePoint(coffeeSplit - 0.014, 0.19),
      height + 0.004,
      height > 0.4 ? 1 : 0,
      4,
    );
  }
  for (const edge of [front, back, [front[0], back[0]]]) {
    ribbon(
      room,
      lineAt(edge.slice(0,displayCount), 0.827),
      lineAt(edge.slice(0,displayCount), 0.32),
      caseGlass,
      "display-glass",
    );
  }
  beam(room, splitA, splitB, 0.574, 0.506, 0.012, finish(0xc5b59c, 0.38, 0.4));
  if (!contour.diagonal) beam(room, front[2], back[2], 0.565, 0.54, 0.018, navy);
  stockPies(hot, [0.321, 0.579]);
  curvedFront(room, coffeeEdge, tileBase, 0.817 - tileBase);
  curvedBand(room, coffeeEdge, navy, -0.026, -0.003, 0.015, 0.802);
  slab(room, coffeeEdge, 0.816, 0.85, finish(0xfffbf2, 0, 0.22)).name =
    "rounded-coffee-top";
  curvedBand(room, face, glow, -0.008, 0.001, 0.08, 0.02);
  curvedBand(room, face, brass, -0.01, 0.004, 0.806, 0.006);
}
function servicePoint(distance, depth) {
  const { angle, displayFront } = contour;
  return [
    displayFront[1][0] + distance * Math.cos(angle) + depth * Math.sin(angle),
    displayFront[1][1] + distance * Math.sin(angle) - depth * Math.cos(angle),
  ];
}
function coffeeTools(room: THREE.Group) {
  const station = new THREE.Group();
  station.name = "Coffee tools";
  station.position.set(contour.knee, worktopHeight, contour.frontZ);
  station.rotation.y = -contour.angle;
  room.add(station);

  // Leave the front of the glass clear above the dessert trays.
  const porcelain = finish(0xfffbef, 0, 0.2);
  const profile = [
    [0, 0], [.029, 0], [.031, .004], [.031, .011],
    [.038, .027], [.042, .046], [.043, .066], [.042, .068],
    [.039, .068], [.038, .066], [.037, .046], [.033, .028],
    [.026, .014], [.019, .009], [0, .009],
  ];
  const bowl = new THREE.LatheGeometry(profile.map(([r,y]) => new THREE.Vector2(r, y)), 48);
  const handle = new THREE.TorusGeometry(.018, .004, 10, 28);
  for (const inset of [0.364, 0.242, 0.12]) {
    const x = contour.coffeeSplit - inset;
    part(station, bowl, porcelain, x, 0, -.345);
    part(station, handle, porcelain, x+.048, .039, -.345);
  }

  const silicone = finish(0x18232e, 0, .82);
  const steel = finish(0xd2d6d9, .82, .24);
  const mat = new THREE.Group();
  mat.name = "Silicone tamping mat";
  mat.position.set(contour.coffeeSplit - 0.205, 0, -0.53);
  station.add(mat);
  block(mat, silicone, .32, .008, .222, 0, .004, 0, .004);
  const tamper = new THREE.Group();
  tamper.name = "Tamper";
  tamper.position.set(-.103, .008, .01);
  mat.add(tamper);
  const ring = part(tamper, new THREE.TorusGeometry(.036,.003,10,48), silicone,0,.002,0);
  ring.rotation.x = Math.PI/2;
  disc(tamper, steel, .029, .014, .007);
  disc(tamper, brass, .016, .005, .0165);
  const grip = finish(0x875436, 0, .4);
  part(tamper, new THREE.CylinderGeometry(.012, .015, .044, 32), grip, 0, .041, 0);
  part(tamper, new THREE.SphereGeometry(.024, 32, 20), grip, 0, .072, 0).scale.y = .85;
}

async function checkoutD(parent, loader, grinderUrl, registerUrl) {
  const room = new THREE.Group();
  room.name = "fujii-counter";
  parent.add(room);
  if (contour.stations) entranceDisplay(room);
  else {
    coldDisplay(room);
    if (!contour.diagonal && !contour.across) coffeeTools(room);
  }
  const register = new THREE.Group();
  register.name = "pos";
  register.position.set(contour.registerX, worktopHeight, contour.frontZ - 0.44);
  // In the mirrored A–F run, positive yaw turns the payment screen toward the door.
  register.rotation.y = Math.PI + (contour.stations ? THREE.MathUtils.degToRad(40) : 0);
  room.add(register);
  await appliance(register, loader, registerUrl, 0, 0, 0);
  for (const [id, url, t, d] of [

    ["espresso", nordicUrl, contour.coffeeSplit + 0.407, contour.radius],
    ["grinder", grinderUrl, contour.coffeeSplit + 0.102, 0.38],
  ]) {
    const group = new THREE.Group();
    const [x, z] = contour.stations
      ? [id === "espresso" ? -0.62 : -0.91, contour.frontZ - d]
      : servicePoint(t, d);
    group.name = id;
    group.position.set(x, 0.85, z);
    group.rotation.y = Math.PI - contour.angle;
    room.add(group);
    await appliance(group, loader, url, 0, 0, 0);
  }
  if (contour.diagonal || contour.across) return levelKitchen(parent, room);
  if(contour.layoutA){
    await fitLongKitchen(parent,room,loader);
    return;
  }
  const steel = finish(0xc7d0d3, 0.52, 0.36);
  compactDishwasher(room, steel);
  await iceAndDrawers(room,loader,steel);
}
async function iceAndDrawers(room,loader,steel){
  block(room, steel, 0.86, 0.04, 0.79, -1.991, 0.83, -1.81, 0.004);
  for (const x of [-2.404, -1.576])
    block(room, steel, 0.025, 0.798, 0.76, x, 0.406, -1.81, 0.003);
  dryStorage(room, steel);
  await fitIceMachine(room, loader, -2.166, -1.645, 0);
}
function navyHandle() {
  return finish(0x18324a, 0.36, 0.36);
}
async function doughBench(parent, loader, id) {
  if (id === "portion") return drinksFridge(parent);
  if (!contour.across) await slidingFridge(parent, loader, "fujii");
  if (contour.stations) {
    block(parent,finish(0xc7d1d7,.56,.32),1.22,.05,.61,0,.825,0,.004).name="stainless-rolling-surface";
    return;
  }
  const navy = finish(0x173553);
  const steel = finish(0xc7d1d7, 0.56, 0.32);
  block(
    parent,
    steel,
    contour.doughLength,
    0.05,
    0.7,
    0,
    0.825,
    0,
    0.003,
  ).name = "stainless-rolling-surface";
  const width = contour.doughLength;
  const tileTop = worktopHeight + 0.168;
  block(parent, navy, width, tileTop - tileBase, 0.023, 0, (tileTop + tileBase) / 2, -0.338, 0);
  curvedFront(
    parent,
    [
      [-width / 2, -0.35],
      [width / 2, -0.35],
    ],
    tileBase,
    tileTop - tileBase,
  );
  block(
    parent,
    caseGlass,
    width,
    cabinetBase - tileTop,
    0.012,
    0,
    (cabinetBase + tileTop) / 2,
    -0.344,
    0,
  ).name = "dough-glass-partition";
}
function hotplate(parent, hob, pan) {
  const g = new THREE.Group();
  g.name = "induction-station";
  if(contour.stations) {
    g.position.set(-.965,0,.06);
    g.rotation.y=Math.PI;
  } else if(contour.inlinePrep || contour.layoutA) {
    g.position.set(.402,0,.012);
  } else {
    g.position.set(1.991 + contour.prepX, 0, contour.doughCentre + 1.81);
    g.rotation.y = Math.PI;
  }
  g.add(hob, pan);
  parent.add(g);
}
