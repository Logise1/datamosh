/* DATAMOSH · Versión PC
   Vídeo 1 se reproduce normal. Al terminar, se "tira" el I-frame del vídeo 2:
   sus vectores de movimiento (estimados por block matching) + su residuo
   se aplican sobre el último frame del vídeo 1, en WebGL2 a resolución completa. */
(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
var out=$("out"), v1=$("v1"), v2=$("v2");
var frameC=document.createElement("canvas"), fctx=frameC.getContext("2d",{willReadFrequently:true});
var small=document.createElement("canvas"), sctx=small.getContext("2d",{willReadFrequently:true});
var W=0,H=0,AW=0,AH=0,F=1;
var curG,prevG,mv,mvTmp,bs=8,smooth=false,bw=0,bh=0;
var phase="idle", hasPrev=false, lastT2=-1, lastRefresh=0, url1=null, url2=null;
var recorder=null, chunks=[], actx=null, adest=null;
var gl=null, P={}, T={}, fbo=null, perf=[], perfE=[], perfG=[];

window.__dm={get phase(){return phase}, refresh:function(){refresh()}, get size(){return [W,H]}, get perf(){return perf}, get perfE(){return perfE}, get perfG(){return perfG}, get engine(){return WC?"webcodecs-h264":"webgl"}, get errors(){return wcErrors}};

function setMsg(t){ $("msg").style.display=t?"flex":"none"; if(t) $("msg").innerHTML="<div>"+t+"</div>"; }
function setChip(t,on){ var c=$("chip"); c.style.display="block"; c.textContent=t; c.classList.toggle("on",!!on); document.body.classList.toggle("moshing",!!on); }

/* ---------- carga de vídeos ---------- */
function setupDrop(id,vid){
  var d=$(id), inp=d.querySelector("input"), th=d.querySelector("video.th");
  function load(file){
    if(!file) return;
    if(!/^video\//.test(file.type)&&!/\.(mp4|webm|mov|mkv|m4v|ogv|3gp)$/i.test(file.name)) return;
    var u=URL.createObjectURL(file);
    if(vid===v1){ if(url1)URL.revokeObjectURL(url1); url1=u; } else { if(url2)URL.revokeObjectURL(url2); url2=u; }
    vid.src=u; vid.load(); th.src=u; th.currentTime=0.1;
    d.classList.add("ok"); d.querySelector(".f").textContent=file.name;
    vid.addEventListener("loadedmetadata",check,{once:true});
  }
  inp.addEventListener("change",function(){load(inp.files[0])});
  d.addEventListener("dragover",function(e){e.preventDefault();d.classList.add("over")});
  d.addEventListener("dragleave",function(){d.classList.remove("over")});
  d.addEventListener("drop",function(e){e.preventDefault();d.classList.remove("over");load(e.dataTransfer.files[0])});
}
setupDrop("d1",v1); setupDrop("d2",v2);
function ready(){return v1.readyState>=1&&v2.readyState>=1&&v1.videoWidth&&v2.videoWidth}
function check(){ var r=ready(); $("bStart").disabled=!r; $("bExp").disabled=!r; if(r) setMsg('Listo. Pulsa <b>▶ Iniciar</b> (o <kbd>Espacio</kbd>).'); }

/* ---------- WebGL2 ---------- */
var VS="#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
var HEAD="#version 300 es\nprecision highp float;uniform vec2 size;out vec4 o;\n";
var FS_COPY=HEAD+"uniform sampler2D a;void main(){vec2 c=gl_FragCoord.xy/size;o=texture(a,c);}";
var FS_SHOW=HEAD+"uniform sampler2D a;void main(){vec2 c=gl_FragCoord.xy/size;o=vec4(texture(a,vec2(c.x,1.-c.y)).rgb,1.);}";
var FS_MOSH=HEAD+
 "uniform sampler2D mosh,cur,prev,mvT;uniform float k,bleed;\n"+
 "void main(){vec2 c=gl_FragCoord.xy/size;vec2 s=c+texture(mvT,c).xy/size;\n"+
 "vec3 m=texture(mosh,s).rgb;vec3 cu=texture(cur,c).rgb;vec3 r=cu-texture(prev,s).rgb;\n"+
 "r=sign(r)*max(abs(r)-0.09,0.);\n"+  /* como la cuantización de un códec: los residuos pequeños se descartan */
 "vec3 v=clamp(m+k*r,0.,1.);v=mix(v,cu,bleed);o=vec4(v,1.);}";
function sh(type,src){var s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw gl.getShaderInfoLog(s);return s;}
function prog(fs){var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,VS));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,fs));gl.bindAttribLocation(p,0,"p");gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw gl.getProgramInfoLog(p);return p;}
function initGL(){
  gl=out.getContext("webgl2",{preserveDrawingBuffer:true,antialias:false,premultipliedAlpha:false,alpha:false});
  if(!gl){ setMsg("Tu navegador no soporta <b>WebGL2</b>. Prueba con Chrome, Edge o Firefox actualizados."); return false; }
  P.copy=prog(FS_COPY); P.show=prog(FS_SHOW); P.mosh=prog(FS_MOSH);
  var b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  fbo=gl.createFramebuffer();
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  return true;
}
function tex(filter){var t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;}
function rgbaTex(){var t=tex(gl.NEAREST);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);return t;}
function draw(p,target,texs,uni){
  gl.useProgram(p);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target?fbo:null);
  if(target) gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
  gl.viewport(0,0,W,H);
  gl.uniform2f(gl.getUniformLocation(p,"size"),W,H);
  var i=0; for(var n in texs){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texs[n]);gl.uniform1i(gl.getUniformLocation(p,n),i);i++;}
  for(var u in (uni||{})) gl.uniform1f(gl.getUniformLocation(p,u),uni[u]);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
}
function upload(t){ gl.bindTexture(gl.TEXTURE_2D,t); gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,frameC); }
function show(){ draw(P.show,null,{a:T.mA}); }

/* ---------- tamaños: el lienzo toma la proporción nativa del vídeo 1 ---------- */
function initSize(){
  var vw=v1.videoWidth, vh=v1.videoHeight, s=Math.min(1,1280/Math.max(vw,vh));
  W=Math.max(16,Math.round(vw*s/2)*2); H=Math.max(16,Math.round(vh*s/2)*2);
  out.width=frameC.width=W; out.height=frameC.height=H;
  F=Math.max(1,Math.ceil(Math.max(W,H)/400));        // análisis a ~400 px en el lado largo
  AW=Math.floor(W/F); AH=Math.floor(H/F); small.width=AW; small.height=AH;
  curG=new Uint8Array(AW*AH); prevG=new Uint8Array(AW*AH);
  if(!gl&&!initGL()) return false;
  ["cur","prev","mA","mB"].forEach(function(n){ if(T[n]) gl.deleteTexture(T[n]); T[n]=rgbaTex(); });
  setBS($("bs").value);
  return true;
}
function setBS(v){
  smooth=(v==="s"); bs=smooth?8:parseInt(v,10);
  if(!W) return;
  // limitar la rejilla a ~7000 vectores para ir en tiempo real (el campo se interpola en la GPU)
  bs=Math.max(bs,Math.sqrt(W*H/7000));
  bw=Math.ceil(W/bs); bh=Math.ceil(H/bs);
  mv=new Float32Array(bw*bh*2); mvTmp=new Float32Array(bw*bh*2);
  if(T.mv) gl.deleteTexture(T.mv);
  T.mv=tex(bs>=32?gl.NEAREST:gl.LINEAR);   // LINEAR = campo de vectores interpolado (suave)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG16F,bw,bh,0,gl.RG,gl.FLOAT,mv);
}

/* dibujar vídeo en el lienzo: "cover" si las proporciones son casi iguales, si no "contain" (bandas negras) */
function drawFit(ctx,v,w,h){
  var vw=v.videoWidth,vh=v.videoHeight,ra=vw/vh,rb=w/h;
  var cover=Math.abs(Math.log(ra/rb))<0.12;
  var s=cover?Math.max(w/vw,h/vh):Math.min(w/vw,h/vh),dw=vw*s,dh=vh*s;
  if(!cover){ctx.fillStyle="#000";ctx.fillRect(0,0,w,h);}
  ctx.drawImage(v,(w-dw)/2,(h-dh)/2,dw,dh);
}
function grabFrame(v){ drawFit(fctx,v,W,H); }
function grabGray(){
  sctx.drawImage(frameC,0,0,AW,AH);
  var d=sctx.getImageData(0,0,AW,AH).data, n=AW*AH;
  var t=prevG; prevG=curG; curG=t;
  for(var i=0,p=0;i<n;i++,p+=4) curG[i]=(d[p]*77+d[p+1]*151+d[p+2]*28)>>8;
}

/* ---------- estimación de movimiento (block matching con ventana solapada) ---------- */
var win=8;
function sad(x,y,dx,dy,limit){
  var x0=x+dx,y0=y+dy,s=0;
  if(x0<0||y0<0||x0+win>AW||y0+win>AH) return 1e9;
  for(var j=0;j<win;j++){
    var a=(y+j)*AW+x,b=(y0+j)*AW+x0;
    for(var i=0;i<win;i++){var d=curG[a+i]-prevG[b+i]; s+=d<0?-d:d;}
    if(s>limit) return s;
  }
  return s;
}
function estimate(){
  win=Math.max(6,Math.min(16,Math.round(bs/F)+4));
  var thr=win*win*2.2+12, R=Math.round(48/F);
  for(var j=0;j<bh;j++)for(var i=0;i<bw;i++){
    var k=(j*bw+i)*2;
    var x=Math.round(((i+0.5)*bs)/F-win/2), y=Math.round(((j+0.5)*bs)/F-win/2);
    if(x<0)x=0; if(y<0)y=0; if(x>AW-win)x=AW-win; if(y>AH-win)y=AH-win;
    var s0=sad(x,y,0,0,1e9);
    if(s0<thr){mv[k]=0;mv[k+1]=0;continue;}
    var best=s0,cx=0,cy=0;
    // candidatos: vecino izquierdo, vecino de arriba y el vector anterior en este punto
    var cands=[mv[k]/F,mv[k+1]/F];
    if(i>0) cands.push(mv[k-2]/F,mv[k-1]/F);
    if(j>0) cands.push(mv[k-bw*2]/F,mv[k-bw*2+1]/F);
    for(var c=0;c<cands.length;c+=2){var px=Math.round(cands[c]),py=Math.round(cands[c+1]); if(px||py){var s=sad(x,y,px,py,best); if(s<best){best=s;cx=px;cy=py;}}}
    var steps=(cx||cy)?[2,1]:[8,4,2,1];
    for(var si=0;si<steps.length;si++){
      var st=steps[si],nx=cx,ny=cy;
      for(var oy=-1;oy<=1;oy++)for(var ox=-1;ox<=1;ox++){
        if(!ox&&!oy) continue;
        var tx=cx+ox*st,ty=cy+oy*st; if(tx>R||tx<-R||ty>R||ty<-R) continue;
        var s=sad(x,y,tx,ty,best);
        if(s<best){best=s;nx=tx;ny=ty;}
      }
      cx=nx;cy=ny;
    }
    if(best>s0-thr*0.25){cx=0;cy=0;}
    mv[k]=cx*F; mv[k+1]=cy*F;
  }
  if(smooth){ // suavizado 3x3 del campo de vectores
    for(var j=0;j<bh;j++)for(var i=0;i<bw;i++){
      var sx=0,sy=0,n=0;
      for(var b=-1;b<=1;b++)for(var a=-1;a<=1;a++){var ii=i+a,jj=j+b;if(ii<0||jj<0||ii>=bw||jj>=bh)continue;var q=(jj*bw+ii)*2;sx+=mv[q];sy+=mv[q+1];n++;}
      mvTmp[(j*bw+i)*2]=sx/n; mvTmp[(j*bw+i)*2+1]=sy/n;
    }
    var t=mv; mv=mvTmp; mvTmp=t;
  }
  gl.bindTexture(gl.TEXTURE_2D,T.mv);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,bw,bh,gl.RG,gl.FLOAT,mv);
}


/* ---------- MOTOR CÓDEC REAL (WebCodecs H.264) ----------
   Truco del datamosh de verdad: el último frame del vídeo 1 se codifica como keyframe y
   entra en el decodificador. Del vídeo 2 se TIRA su keyframe y solo se le dan los P-frames
   (vectores de movimiento + residuo DCT reales), que se aplican sobre la imagen del vídeo 1. */
var WC=false, enc=null, dec=null, decOK=false, lastDC=null, decNeedsKey=true, acts=[], wts=0, needKey=false, wcErrors=0;
var AVC="avc1.42e028", HWA="prefer-software";
function encCfg(){
  var q=$("q").value/100, br=Math.round(150000*Math.pow(8000000/150000,q));
  return {codec:AVC,width:W,height:H,bitrate:br,framerate:30,latencyMode:"realtime",avc:{format:"annexb"},hardwareAcceleration:HWA};
}
async function detectWC(){
  if(!window.VideoEncoder||!window.VideoDecoder) return false;
  var hw=["prefer-software","no-preference"];
  for(var i=0;i<hw.length;i++){
    try{
      var c={codec:AVC,width:1280,height:720,bitrate:2e6,framerate:30,latencyMode:"realtime",avc:{format:"annexb"},hardwareAcceleration:hw[i]};
      var a=await VideoEncoder.isConfigSupported(c), b=await VideoDecoder.isConfigSupported({codec:AVC,hardwareAcceleration:hw[i]});
      if(a.supported&&b.supported){ HWA=hw[i]; return true; }
    }catch(e){}
  }
  return false;
}
function closeCodec(){
  try{ if(enc&&enc.state!=="closed") enc.close(); }catch(e){}
  try{ if(dec&&dec.state!=="closed") dec.close(); }catch(e){}
  enc=null; dec=null; decOK=false; acts=[];
}
function newDecoder(){
  try{ if(dec&&dec.state!=="closed") dec.close(); }catch(e){}
  decOK=false; decNeedsKey=true;
  dec=new VideoDecoder({
    output:function(f){
      if(phase==="mosh"||phase==="done"){
        gl.bindTexture(gl.TEXTURE_2D,T.mA);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,f);
        show();
      }
      f.close();
    },
    error:function(e){ wcErrors++; console.warn("decoder:",e&&e.message); needKey=true; setTimeout(newDecoder,0); }
  });
  if(lastDC){ try{ dec.configure(lastDC); decOK=true; }catch(e){} }
}
function setupCodec(){
  closeCodec(); wts=0; needKey=false; lastDC=null;
  newDecoder();
  enc=new VideoEncoder({
    output:function(chunk,meta){
      var a=acts.shift()||{feed:false,key:false};
      if(meta&&meta.decoderConfig&&dec&&!decOK){
        var dc=Object.assign({},meta.decoderConfig,{hardwareAcceleration:HWA});
        lastDC=dc; try{ dec.configure(dc); decOK=true; }catch(e){ console.warn(e); }
      }
      if(!a.feed||!decOK) return;
      if(chunk.type==="key"&&!a.key) return;          // keyframe no pedido: se tira para no romper el mosh
      if(decNeedsKey&&chunk.type!=="key") return;
      if(chunk.type==="key") decNeedsKey=false;
      try{ dec.decode(chunk); }catch(e){ console.warn(e); }
    },
    error:function(e){ wcErrors++; console.warn("encoder:",e&&e.message); }
  });
  enc.configure(encCfg());
}
function wcEncode(key,feed){
  if(!enc||enc.state!=="configured") return;
  var f=new VideoFrame(frameC,{timestamp:(wts++)*33333});
  acts.push({feed:feed,key:key});
  enc.encode(f,{keyFrame:key}); f.close();
}

/* ---------- control ---------- */
function start(){
  if(!ready()) return;
  v1.pause(); v2.pause();
  if(!initSize()) return;
  setMsg(""); ensureAudio();
  if(WC){ try{ setupCodec(); }catch(e){ console.warn(e); WC=false; setEngine(); } }
  phase="v1"; hasPrev=false; lastT2=-1;
  v2.currentTime=0; v1.currentTime=0;
  setChip("VÍDEO 1",false); $("bRef").disabled=false;
  v1.play().catch(function(){});
}
function toMosh(){
  if(phase!=="v1") return;
  grabFrame(v1); upload(T.cur); draw(P.copy,T.mA,{a:T.cur}); show();   // último frame del vídeo 1
  phase="mosh"; hasPrev=false; lastT2=-1; lastRefresh=performance.now();
  for(var i=0;i<mv.length;i++) mv[i]=0;
  if(WC) wcEncode(true,true);            // keyframe del último frame del vídeo 1 -> decodificador
  setChip("MOSH · SIN KEYFRAME",true);
  v2.play().catch(function(){});
}
function refresh(){
  if(phase!=="mosh"&&phase!=="done") return;
  if(v2.readyState>=2){
    grabFrame(v2);
    if(WC&&phase==="mosh"){ hasPrev=true; wcEncode(true,true); }   // keyframe real del vídeo 2
    else { upload(T.cur); draw(P.copy,T.mA,{a:T.cur}); show(); }
  }
  lastRefresh=performance.now();
  var c=$("chip"); c.textContent="REFRESCADO (KEYFRAME)"; c.classList.remove("on");
  setTimeout(function(){ if(phase==="mosh") setChip("MOSH · SIN KEYFRAME",true); },500);
}
v1.addEventListener("ended",toMosh);
v2.addEventListener("ended",function(){ if(phase==="mosh"){ phase="done"; setChip("FIN",false); document.body.classList.remove("moshing"); stopRec(); } });

function tick(){
  requestAnimationFrame(tick);
  if(phase==="v1"){
    if(v1.readyState>=2){ grabFrame(v1); upload(T.cur); draw(P.copy,T.mA,{a:T.cur}); show(); }
    setProg(v1.currentTime/(v1.duration+v2.duration));
  } else if(phase==="mosh"){
    if(v2.readyState<2) return;
    var t=v2.currentTime;
    if(t===lastT2) return;          // sin frame nuevo
    lastT2=t;
    var t0=performance.now();
    if(WC){
      if(enc&&enc.encodeQueueSize>2) return;   // PC lento: saltar frame
      grabFrame(v2);
      if(!hasPrev){ hasPrev=true; wcEncode(true,false); }   // keyframe del vídeo 2: se TIRA
      else if(needKey){ needKey=false; wcEncode(true,true); }
      else wcEncode(false,true);                             // P-frames -> sobre el vídeo 1
      perf.push(performance.now()-t0); if(perf.length>300) perf.shift();
      var a2=parseFloat($("auto").value);
      if(a2>0&&performance.now()-lastRefresh>a2*1000) refresh();
      setProg((v1.duration+t)/(v1.duration+v2.duration));
      return;
    }
    grabFrame(v2); var tG=performance.now(); grabGray(); perfG.push(performance.now()-tG); upload(T.cur);
    if(!hasPrev){ hasPrev=true; swapCP(); return; }    // primer frame del vídeo 2 = I-frame que tiramos
    var tE=performance.now(); estimate(); perfE.push(performance.now()-tE); if(perfE.length>300) perfE.shift();
    var inten=$("inten").value/100, k=$("kres").value/100;
    draw(P.mosh,T.mB,{mosh:T.mA,cur:T.cur,prev:T.prev,mvT:T.mv},{k:k,bleed:(1-inten)*(1-inten)*0.12});
    var x=T.mA;T.mA=T.mB;T.mB=x;
    show(); swapCP();
    perf.push(performance.now()-t0); if(perf.length>300) perf.shift();
    var a=parseFloat($("auto").value);
    if(a>0&&performance.now()-lastRefresh>a*1000) refresh();
    setProg((v1.duration+t)/(v1.duration+v2.duration));
  }
}
function swapCP(){ var x=T.cur;T.cur=T.prev;T.prev=x; }
requestAnimationFrame(tick);
function setProg(f){ $("prog").firstChild.style.width=(Math.max(0,Math.min(1,f))*100)+"%"; }

/* ---------- audio (para oírlo y grabarlo) ---------- */
function ensureAudio(){
  if(actx){ if(actx.state==="suspended") actx.resume(); return; }
  try{
    actx=new (window.AudioContext||window.webkitAudioContext)();
    adest=actx.createMediaStreamDestination();
    [v1,v2].forEach(function(v){ var s=actx.createMediaElementSource(v); s.connect(actx.destination); s.connect(adest); });
  }catch(e){ actx=null; }
}

/* ---------- exportar (misma proporción que el lienzo) ---------- */
function pickMime(){
  var l=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"];
  for(var i=0;i<l.length;i++) if(window.MediaRecorder&&MediaRecorder.isTypeSupported(l[i])) return l[i];
  return "";
}
function exportVid(){
  if(!ready()) return;
  if(!window.MediaRecorder){ alert("Tu navegador no soporta grabar vídeo (MediaRecorder)."); return; }
  start(); if(!gl) return;
  var tracks=out.captureStream(30).getVideoTracks().slice();
  if(adest) tracks=tracks.concat(adest.stream.getAudioTracks());
  var mime=pickMime(); chunks=[];
  recorder=new MediaRecorder(new MediaStream(tracks),mime?{mimeType:mime,videoBitsPerSecond:12e6}:{});
  recorder.ondataavailable=function(e){ if(e.data&&e.data.size) chunks.push(e.data); };
  recorder.onstop=function(){
    var blob=new Blob(chunks,{type:"video/webm"}), u=URL.createObjectURL(blob), a=$("dl");
    a.href=u; a.style.display="inline"; a.click();
    $("rec").style.display="none"; $("bExp").disabled=false;
    window.__dm.lastExportSize=blob.size;
  };
  recorder.start(250);
  $("rec").style.display="block"; $("bExp").disabled=true;
}
function stopRec(){ if(recorder&&recorder.state==="recording") recorder.stop(); }

$("bStart").addEventListener("click",start);
$("bRef").addEventListener("click",refresh);
$("bExp").addEventListener("click",exportVid);
$("inten").addEventListener("input",function(){ $("intenV").textContent=this.value; });
$("kres").addEventListener("input",function(){ $("kresV").textContent=this.value; });
$("q").addEventListener("input",function(){ $("qV").textContent=this.value; });
function setEngine(){
  document.body.classList.toggle("wc",WC);
  $("engine").textContent=WC?"Motor: códec H.264 real (WebCodecs) · sin keyframe de verdad":"Motor: simulación WebGL (tu navegador no tiene WebCodecs H.264)";
}
var forceGL=/[?&]motor=webgl/.test(location.search);
(forceGL?Promise.resolve(false):detectWC()).then(function(ok){ WC=ok; setEngine(); });
$("bs").addEventListener("change",function(){ setBS(this.value); });
document.addEventListener("keydown",function(e){
  if(e.target.tagName==="SELECT"||(e.target.tagName==="INPUT"&&e.target.type!=="range")) return;
  if(e.key==="r"||e.key==="R"){ refresh(); e.preventDefault(); }
  else if(e.code==="Space"){ if(!$("bStart").disabled) start(); e.preventDefault(); }
});
})();
