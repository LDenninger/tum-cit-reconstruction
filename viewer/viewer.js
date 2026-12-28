import * as T from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';

const $ = s => document.querySelector(s);
const status = $('#status'), canvas = $('canvas');
const shots = [...document.querySelectorAll('.shots button')];
const levels = [...document.querySelectorAll('[data-z]')];
const movie = $('#movie'), video = $('video');
$('#about').onclick = () => $('#info').showModal();
$('#tour').onclick = () => {movie.showModal(); video.play().catch(()=>{});};
movie.onclose = () => video.pause();
for(const dialog of document.querySelectorAll('dialog')){
  dialog.onclick = e => {if(e.target === dialog) dialog.close();};
}

// Coordinates are Blender metres, including Z up. Interior poses follow the film.
const views = [
  [[144,255,190], [0,-6,6], 36],
  [[37,-10.3,5.55], [7,-6.16,5.64], 62],
  [[-17.08,-9.21,13.75], [4.11,-7.35,1.35], 66],
  [[-74.24,-30.2,4.33], [-81.34,-19.67,4.28], 66],
  [[75.37,-6.55,1.75], [95.1,1.88,-.65], 65]
];

async function unpack(){
  const raw = atob(window.buildingData);
  delete window.buildingData;
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const data = new DataView(buffer);
  const model = new T.Group();
  for(let offset=0;offset<buffer.byteLength;){
    const count=data.getUint32(offset,true), size=data.getUint32(offset+4,true);
    const color=new T.Color().setRGB(...[0,1,2].map(i=>data.getUint8(offset+8+i)/255),T.SRGBColorSpace);
    const glass=!!data.getUint8(offset+11);
    offset+=12;
    const points=new Float32Array(count*3);
    const delta=new Int16Array(buffer,offset,count*3);
    for(let axis=0;axis<3;axis++){
      let total=0;
      for(let i=0;i<count;i++){
        total=((total+delta[axis*count+i])<<16)>>16;
        points[i*3+axis]=total/(axis===2?1000:250);
      }
    }
    offset+=count*6;
    const ids=new Uint32Array(size);
    for(let i=0,last=0;i<size;i++,offset+=4){
      last+=data.getInt32(offset,true);
      if(last<0 || last>=count) throw Error('Invalid mesh');
      ids[i]=last;
    }
    const geo=new T.BufferGeometry();
    geo.setIndex(new T.BufferAttribute(ids,1));
    geo.setAttribute('position',new T.BufferAttribute(points,3));
    const mat=new T.MeshPhongMaterial({
      color:glass?0x8dbbd4:color,flatShading:true, shininess:glass?60:8,
      specular:glass?0xaac0d0:0x101010, transparent:glass,
      opacity:glass?.36:1,depthWrite:!glass
    });
    const mesh=new T.Mesh(geo,mat);
    mesh.castShadow=!glass;
    mesh.receiveShadow=true;
    model.add(mesh);
  }
  return model;
}

async function start(){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.08,1400);
  camera.up.set(0,0,1);
  const orbit=new OrbitControls(camera,canvas);
  orbit.zoomToCursor=true;
  orbit.minDistance=.3;
  orbit.maxDistance=850;
  orbit.maxPolarAngle=Math.PI*.94;
  const plane=new T.Plane(new T.Vector3(0,0,-1),30);
  const sun=new T.DirectionalLight(0xffefd7,2.4);
  sun.position.set(65,118,180);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-138,right:138,bottom:-138,top:138,near:40,far:420});
  sun.shadow.bias=-.0002;
  sun.shadow.normalBias=.035;
  const sky=new T.HemisphereLight(0xf4f9ff,0xded7cd,1.95);
  sky.position.set(0,0,1);
  scene.add(sun,sky);
  const ground=new T.Mesh(new T.PlaneGeometry(460,460),new T.ShadowMaterial({opacity:.16}));
  ground.receiveShadow=true;
  scene.add(ground);
  const model=await unpack();
  scene.add(model);
  let current=0, floor=0, pending=false;
  function draw(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      renderer.render(scene,camera);
      status.hidden=true;
    });
  }
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    draw();
  }
  function view(i,cut=0){
    current=i;floor=cut;
    const [eye,target,fov]=views[i];
    orbit.target.fromArray(target);
    camera.position.fromArray(eye);
    const aspect=camera.aspect;
    if(i===0){
      const offset=camera.position.sub(orbit.target);
      if(cut) offset.set(-5,-70,326);
      const margin=aspect<.85 ? .055 : Math.min(.13,85/canvas.clientHeight);
      const span=Math.max(254/(aspect*.87), (cut?163:151)/(.87-2*margin));
      offset.setLength(span/(2*Math.tan(fov*Math.PI/360)));
      camera.position.add(orbit.target);
      camera.setViewOffset(canvas.width,canvas.height,0,canvas.height*margin,canvas.width,canvas.height);
    }else{
      camera.clearViewOffset();
    }
    camera.near=i ? .05 : .65;
    camera.fov=i && aspect<1 ? 83 : fov;
    camera.updateProjectionMatrix();
    plane.constant=Number(levels[cut].dataset.z);
    const clipping=cut?[plane]:[];
    renderer.localClippingEnabled=!!cut;
    for(const obj of model.children){
      obj.material.clippingPlanes=clipping;
      obj.material.clipShadows=true;
      obj.material.needsUpdate=true;
    }
    ground.visible=!i && cut!==5;
    ground.position.z=cut===5?-4.05:-.16;
    sky.intensity=i?2.35:1.77;
    renderer.shadowMap.needsUpdate=true;
    orbit.update();
    shots.forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
    levels.forEach((b,j)=>b.setAttribute('aria-pressed',j===cut));
    draw();
  }
  function zoom(factor){
    camera.position.sub(orbit.target).multiplyScalar(factor).add(orbit.target);
    orbit.update();
  }
  $('#plus').onclick=()=>zoom(.76);
  $('#minus').onclick=()=>zoom(1/.76);
  $('#reset').onclick=()=>view(current,floor);
  levels.forEach((b,j)=>b.onclick=()=>view(0,j));
  shots.forEach((b,i)=>b.onclick=()=>view(i));
  orbit.addEventListener('change',()=>{
    const near=orbit.getDistance()>80 ? 1 : .05;
    if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix();}
    draw();
  });
  orbit.addEventListener('start',()=>$('#hint').hidden=true);
  window.addEventListener('resize',()=>{resize();view(current,floor);});
  resize();view(0);
}
start().catch(e=>{
  console.error(e);
  status.textContent='3D needs WebGL 2 and a recent browser. You can still watch the tour, inspect sections or search the room atlas.';
  document.querySelectorAll('main button').forEach(b=>b.disabled=true);
});
