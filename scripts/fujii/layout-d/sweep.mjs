import { GLTFLoader } from "../../../apps/portal/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { Vector3 } from "../../../apps/portal/node_modules/three/build/three.module.js";
import { readFileSync, writeFileSync } from "node:fs";
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const file = new URL(
  "../../../assets/bakery-mujoco/maruzen-mbco-4me/maruzen-mbco-4me.glb",
  import.meta.url,
);
const data = readFileSync(file);
const { scene } = await new GLTFLoader().parseAsync(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
  "",
);
const door =
  scene.getObjectByName("mbco4_door") ?? scene.getObjectByName("mbco_door");
const handle =
  scene.getObjectByName("mbco4_handle") ?? scene.getObjectByName("mbco_handle");
import * as g from "./geometry.mjs";
const x=g.ovenX,z=g.ovenZ,yaw=0;
const c=Math.cos(yaw),s=Math.sin(yaw);
function local(u,v){return [x+c*u+s*v,z-s*u+c*v]}
const stand=[local(-.42,-.4),local(.42,-.4),local(.42,.4),local(-.42,.4)];

const wall=[[g.west,g.rearZ],...g.displayBack];
function aisleGap(poly){return gap(poly,wall);}
const mm=n=>Math.round(n*1000);
function nearest(p,a,b){
 const dx=b[0]-a[0],dz=b[1]-a[1];
 const t=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz)));
 return [a[0]+t*dx,a[1]+t*dz];
}
function gap(a,b){
 let best=Infinity,ends;
 for(let flip=0;flip<2;flip++){
 for(const p of a)for(let i=1;i<b.length;i++){
 const q=nearest(p,b[i-1],b[i]);
 const dist=Math.hypot(p[0]-q[0],p[1]-q[1]);
 if(dist<best){best=dist;ends=flip?[q,p]:[p,q]}
 }
 ;[a,b]=[b,a];
 }
 return {mm:mm(best),ends}
}
function cross(a,b,o){return (b[0]-a[0])*(o[1]-a[1])-(b[1]-a[1])*(o[0]-a[0])}
function chain(list){
 const out=[];
 for(const p of list){
 while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();
 out.push(p);
 }
 out.pop();return out;
}
function hull(list){
 list.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const shape=[...chain(list),...chain(list.reverse())];
 return [...shape,shape[0]];
}
scene.position.set(x,.85,z);scene.rotation.y=yaw;
const v=new Vector3();
const surfaces=[];
door.traverse(mesh=>{if(mesh.isMesh)surfaces.push(mesh)});
const polygons=surfaces.map(mesh=>{
 const points=new Map(),pos=mesh.geometry.attributes.position;
 mesh.updateWorldMatrix(true,false)
 const im=door.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
 for(let k=0;k<pos.count;k++){
 v.fromBufferAttribute(pos,k).applyMatrix4(im);points.set(v.x+','+v.z,[v.x,v.z,v.y,k])
 }
 return {mesh,indices:hull([...points.values()]).map(p=>p[3])}
});
const standGap=aisleGap([...stand,stand[0]]);
function sweep(mirror){
 scene.scale.x=mirror;
 const results=[];
 for(let n=0;n<=400;n++){
 const angle=n/4;
 door.rotation.y=-angle*Math.PI/180;
 handle.rotation.z=.35*Math.sin(Math.PI*angle/100);
 scene.updateMatrixWorld(true);
 const cloud=[];
 for(const {mesh,indices} of polygons){
 const pos=mesh.geometry.attributes.position;
 const picks=angle>0&&angle<100&&handle.getObjectById(mesh.id)?Array.from({length:pos.count},(_,i)=>i):indices;
 for(const k of picks){
 v.fromBufferAttribute(pos,k).applyMatrix4(mesh.matrixWorld);cloud.push([v.x,v.z]);
 }
 }
 const leaf=hull(cloud);
 const doorGap=aisleGap(leaf);
 const pass=doorGap;

 results.push({angle,pass});
 }
 return results;
}
const samples=sweep(1);
console.log(standGap,samples[0],samples[400],Math.min(...samples.map(t=>t.pass.mm)));
writeFileSync("gap-series.json",JSON.stringify(samples.filter(item=>Number.isInteger(item.angle)).map(item=>item.pass.mm)));
console.log("tip",g.tipGap,"seating",g.windowBench);
